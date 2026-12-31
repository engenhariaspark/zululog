//! Controle do rotor de antena.
//!
//! Protocolos:
//! - `gs232`:   Yaesu GS-232A/B e os muitos controladores que imitam ele (ERC, ARS-USB, K3NG...);
//!              texto: "C" lê ("+0180" ou "AZ=180"), "M180" vira, "S" para.
//! - `spid`:    SPID Rot2Prog / MD-01 / MD-02 (binário de 13 bytes, 600 ou 460800 baud).
//! - `rotctld`: Hamlib rotctld pela rede (qualquer rotor que o Hamlib conheça).
//! - `pst`:     PstRotator pela rede (UDP 12000; ele responde na porta 12001).
//!
//! Um laço em segundo plano lê o azimute (e a elevação, se o rotor tiver) e manda o evento
//! `rotor-state` para a tela.
//!
//! Servidor rotctld: com `server`, o Papa Yankee Logger escuta na porta `server_port` falando o protocolo do
//! rotctld (p / P az el / S). Assim o Gpredict (ou outro programa de satélite) aponta a antena
//! pelo Papa Yankee Logger, que repassa ao rotor de verdade.

use serde::{Deserialize, Serialize};
use std::io::{BufRead, BufReader, Read, Write};
use std::net::{TcpListener, TcpStream, UdpSocket};
use std::sync::atomic::{AtomicBool, AtomicU32, Ordering};
use std::sync::mpsc::{self, Receiver, Sender};
use std::sync::{Arc, Mutex};
use std::thread::JoinHandle;
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter, State};

#[derive(Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct RotorConfig {
    pub kind: String,
    #[serde(default)]
    pub port: String,
    #[serde(default = "default_baud")]
    pub baud: u32,
    #[serde(default = "default_host")]
    pub host: String,
    #[serde(default = "default_tcp")]
    pub tcp_port: u16,
    #[serde(default)]
    pub dtr: bool,
    #[serde(default)]
    pub rts: bool,
    /// O rotor também tem elevação (az/el).
    #[serde(default)]
    pub elevation: bool,
    /// Servidor rotctld para o Gpredict e outros programas de satélite.
    #[serde(default)]
    pub server: bool,
    #[serde(default = "default_server_port")]
    pub server_port: u16,
    /// Graus somados ao que o indicador diz (indicador analógico gasto, mastro torto).
    #[serde(default)]
    pub offset: f64,
}

fn default_server_port() -> u16 {
    4535
}

fn default_baud() -> u32 {
    9600
}
fn default_host() -> String {
    "127.0.0.1".into()
}
fn default_tcp() -> u16 {
    4533
}

#[derive(Serialize, Clone, Default, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct RotorState {
    pub connected: bool,
    /// Azimute atual em graus (0–360; alguns rotores vão até 450).
    pub az: f64,
    /// Para onde mandamos virar (enquanto não chega).
    pub target: Option<f64>,
    pub error: Option<String>,
    /// Elevação atual (só rotor az/el).
    pub el: Option<f64>,
    /// Programas ligados no servidor rotctld (Gpredict…).
    pub clients: u32,
    /// Mandamos parar e não dá para dizer que parou: a antena pode estar virando. (0.48.1)
    pub stop_failed: bool,
    /// Número da ordem de parar: o aviso de uma, já fechado, não esconde o da próxima. (0.48.4)
    pub stop_order: u32,
}

trait Rotor: Send {
    fn read(&mut self) -> Result<f64, String>;
    fn goto(&mut self, az: f64) -> Result<(), String>;
    fn stop(&mut self) -> Result<(), String>;
    /// Azimute e elevação; quem não tem elevação devolve None.
    fn read_azel(&mut self) -> Result<(f64, Option<f64>), String> {
        self.read().map(|a| (a, None))
    }
    /// Vira em azimute e elevação; quem não tem elevação só vira o azimute.
    fn goto_azel(&mut self, az: f64, _el: f64) -> Result<(), String> {
        self.goto(az)
    }
}

// ---------------------------------------------------------------- GS-232

/// "+0180", "AZ=180", "AZ=180  EL=000", "+0180+0045" → 180.
pub(crate) fn parse_gs232(resp: &str) -> Option<f64> {
    let s = resp.trim();
    let s = s.strip_prefix("AZ=").or_else(|| s.strip_prefix("+")).unwrap_or(s);
    let d: String = s.chars().skip_while(|c| *c == ' ').take_while(|c| c.is_ascii_digit() || *c == '.').collect();
    d.parse().ok()
}

/// "AZ=180  EL=045" ou "+0180+0045" → (180, Some(45)).
pub(crate) fn parse_gs232_azel(resp: &str) -> Option<(f64, Option<f64>)> {
    let az = parse_gs232(resp)?;
    let s = resp.trim();
    let el = if let Some(i) = s.find("EL=") {
        s[i + 3..].trim().split(|c: char| !(c.is_ascii_digit() || c == '.')).next().and_then(|x| x.parse().ok())
    } else {
        // "+0180+0045": o segundo número
        let rest = s.strip_prefix('+').unwrap_or(s);
        rest.find(['+', '-']).and_then(|i| rest[i + 1..].trim().parse::<f64>().ok())
    };
    Some((az, el))
}

struct Gs232 {
    port: Box<dyn serialport::SerialPort>,
    el: bool,
}

impl Gs232 {
    fn send(&mut self, cmd: &str) -> Result<(), String> {
        self.port.write_all(format!("{cmd}\r").as_bytes()).map_err(|e| e.to_string())
    }
}

impl Gs232 {
    fn query(&mut self, cmd: &str) -> Result<String, String> {
        let _ = self.port.clear(serialport::ClearBuffer::Input);
        self.send(cmd)?;
        let end = Instant::now() + Duration::from_millis(800);
        let mut buf = Vec::new();
        let mut b = [0u8; 64];
        while Instant::now() < end {
            if let Ok(n) = self.port.read(&mut b) {
                buf.extend_from_slice(&b[..n]);
                let text = String::from_utf8_lossy(&buf).to_string();
                if (text.ends_with('\r') || text.ends_with('\n')) && text.split(['\r', '\n']).any(|l| parse_gs232(l).is_some()) {
                    return Ok(text);
                }
            }
        }
        if buf.is_empty() {
            Err(msg!("o rotor não respondeu (porta e velocidade certas?)"))
        } else {
            Ok(String::from_utf8_lossy(&buf).to_string())
        }
    }
}

impl Rotor for Gs232 {
    fn read_azel(&mut self) -> Result<(f64, Option<f64>), String> {
        if !self.el {
            return self.read().map(|a| (a, None));
        }
        let text = self.query("C2")?;
        text.split(['\r', '\n'])
            .rev()
            .find_map(parse_gs232_azel)
            .ok_or_else(|| msg!("resposta estranha do rotor"))
    }
    fn goto_azel(&mut self, az: f64, el: f64) -> Result<(), String> {
        if !self.el {
            return self.goto(az);
        }
        self.send(&format!("W{:03} {:03}", az.round() as i64, el.clamp(0.0, 180.0).round() as i64))
    }
    fn read(&mut self) -> Result<f64, String> {
        let _ = self.port.clear(serialport::ClearBuffer::Input);
        self.send("C")?;
        let end = Instant::now() + Duration::from_millis(800);
        let mut buf = Vec::new();
        let mut b = [0u8; 64];
        while Instant::now() < end {
            match self.port.read(&mut b) {
                Ok(n) if n > 0 => {
                    buf.extend_from_slice(&b[..n]);
                    let text = String::from_utf8_lossy(&buf);
                    // espera a linha inteira (\r ou \n) com número
                    if let Some(line) = text.split(['\r', '\n']).rev().find(|l| parse_gs232(l).is_some()) {
                        if text.ends_with('\r') || text.ends_with('\n') {
                            return parse_gs232(line).ok_or_else(|| msg!("resposta estranha"));
                        }
                    }
                }
                _ => {}
            }
        }
        if buf.is_empty() {
            Err(msg!("o rotor não respondeu (porta e velocidade certas?)"))
        } else {
            parse_gs232(&String::from_utf8_lossy(&buf)).ok_or_else(|| msg!("resposta estranha do rotor"))
        }
    }
    fn goto(&mut self, az: f64) -> Result<(), String> {
        self.send(&format!("M{:03}", az.round() as i64))
    }
    fn stop(&mut self) -> Result<(), String> {
        self.send("S")?;
        // ao desligar, a porta fecha logo depois: o "S" tem de sair antes
        self.port.flush().map_err(|e| e.to_string())
    }
}

// ---------------------------------------------------------------- SPID Rot2Prog

/// Pacote de 13 bytes do Rot2Prog. `k` = 0x1F lê, 0x0F para, 0x2F vira.
pub(crate) fn spid_packet(k: u8, az: f64) -> [u8; 13] {
    spid_packet_azel(k, az, 0.0)
}

/// Pacote com elevação (Rot2Prog az/el).
pub(crate) fn spid_packet_azel(k: u8, az: f64, el: f64) -> [u8; 13] {
    let h = ((az + 360.0) * 10.0).round() as u32; // resolução de 0,1°
    let v = ((el + 360.0) * 10.0).round() as u32;
    let d = |n: u32, i: u32| b'0' + ((n / 10u32.pow(3 - i)) % 10) as u8;
    [b'W', d(h, 0), d(h, 1), d(h, 2), d(h, 3), 10, d(v, 0), d(v, 1), d(v, 2), d(v, 3), 10, k, b' ']
}

/// Resposta de 12 bytes: 'W' H1..H4 PH V1..V4 PV ' ' (dígitos crus, 0–9).
pub(crate) fn spid_parse(b: &[u8]) -> Option<f64> {
    let i = b.iter().position(|&x| x == b'W')?;
    let r = b.get(i..i + 12)?;
    if r[1..5].iter().any(|&d| d > 9) {
        return None;
    }
    // H1 H2 H3 , H4 (décimos) − 360
    Some(r[1] as f64 * 100.0 + r[2] as f64 * 10.0 + r[3] as f64 + r[4] as f64 / 10.0 - 360.0)
}

/// Elevação da resposta de 12 bytes (V1..V4).
pub(crate) fn spid_parse_el(b: &[u8]) -> Option<f64> {
    let i = b.iter().position(|&x| x == b'W')?;
    let r = b.get(i..i + 12)?;
    if r[6..10].iter().any(|&d| d > 9) {
        return None;
    }
    Some(r[6] as f64 * 100.0 + r[7] as f64 * 10.0 + r[8] as f64 + r[9] as f64 / 10.0 - 360.0)
}

struct Spid {
    port: Box<dyn serialport::SerialPort>,
    el: bool,
}

impl Spid {
    fn raw(&mut self) -> Result<Vec<u8>, String> {
        let _ = self.port.clear(serialport::ClearBuffer::Input);
        self.port.write_all(&spid_packet(0x1F, 0.0)).map_err(|e| e.to_string())?;
        let end = Instant::now() + Duration::from_millis(800);
        let mut buf = Vec::new();
        let mut b = [0u8; 32];
        while Instant::now() < end && buf.len() < 12 {
            if let Ok(n) = self.port.read(&mut b) {
                buf.extend_from_slice(&b[..n]);
            }
        }
        Ok(buf)
    }
}

impl Rotor for Spid {
    fn read_azel(&mut self) -> Result<(f64, Option<f64>), String> {
        let buf = self.raw()?;
        let az = spid_parse(&buf).ok_or_else(|| if buf.is_empty() { msg!("o rotor não respondeu") } else { msg!("resposta estranha do rotor") })?;
        Ok((az, if self.el { spid_parse_el(&buf) } else { None }))
    }
    fn goto_azel(&mut self, az: f64, el: f64) -> Result<(), String> {
        let el = if self.el { el.clamp(0.0, 180.0) } else { 0.0 };
        self.port.write_all(&spid_packet_azel(0x2F, az, el)).map_err(|e| e.to_string())
    }
    fn read(&mut self) -> Result<f64, String> {
        let _ = self.port.clear(serialport::ClearBuffer::Input);
        self.port.write_all(&spid_packet(0x1F, 0.0)).map_err(|e| e.to_string())?;
        let end = Instant::now() + Duration::from_millis(800);
        let mut buf = Vec::new();
        let mut b = [0u8; 32];
        while Instant::now() < end && buf.len() < 12 {
            if let Ok(n) = self.port.read(&mut b) {
                buf.extend_from_slice(&b[..n]);
            }
        }
        spid_parse(&buf).ok_or_else(|| if buf.is_empty() { msg!("o rotor não respondeu") } else { msg!("resposta estranha do rotor") })
    }
    fn goto(&mut self, az: f64) -> Result<(), String> {
        self.port.write_all(&spid_packet(0x2F, az)).map_err(|e| e.to_string())
    }
    fn stop(&mut self) -> Result<(), String> {
        self.port.write_all(&spid_packet(0x0F, 0.0)).map_err(|e| e.to_string())?;
        let mut b = [0u8; 32];
        let _ = self.port.read(&mut b); // ele responde a posição
        Ok(())
    }
}

// ---------------------------------------------------------------- rotctld

struct Rotctld {
    addr: String,
    w: TcpStream,
    r: BufReader<TcpStream>,
    el: bool,
    /// Uma resposta se perdeu ou atrasou: ela chegaria no lugar da próxima, e a elevação viraria
    /// azimute. O comando seguinte começa numa conexão nova.
    broken: bool,
}

impl Rotctld {
    fn dial(addr: &str) -> Result<(BufReader<TcpStream>, TcpStream), String> {
        let w = crate::rig::connect_host(addr).map_err(|e| msg!("rotctld em {0}: {1}", addr, e))?;
        w.set_read_timeout(Some(Duration::from_secs(2))).ok();
        Ok((BufReader::new(w.try_clone().map_err(|e| e.to_string())?), w))
    }
    fn send(&mut self, cmd: &str) -> Result<(), String> {
        if self.broken {
            (self.r, self.w) = Self::dial(&self.addr)?;
            self.broken = false;
        }
        self.w.write_all(format!("{cmd}\n").as_bytes()).map_err(|e| {
            self.broken = true;
            e.to_string()
        })
    }
    fn line(&mut self) -> Result<String, String> {
        let mut s = String::new();
        self.r.read_line(&mut s).map_err(|e| {
            self.broken = true;
            e.to_string()
        })?;
        if s.is_empty() {
            self.broken = true;
            return Err(msg!("o rotctld fechou a conexão"));
        }
        Ok(s.trim().to_string())
    }
    fn cmd(&mut self, c: &str) -> Result<(), String> {
        self.send(c)?;
        let l = self.line()?;
        if l.starts_with("RPRT") && l != "RPRT 0" {
            return Err(msg!("rotctld: {0}", l));
        }
        Ok(())
    }
}

impl Rotor for Rotctld {
    fn read_azel(&mut self) -> Result<(f64, Option<f64>), String> {
        self.send("p")?;
        let az = self.line()?;
        if az.starts_with("RPRT") {
            return Err(msg!("rotctld: {0}", az));
        }
        let el = self.line()?;
        Ok((az.parse().map_err(|_| msg!("resposta estranha: {0}", az))?, if self.el { el.parse().ok() } else { None }))
    }
    fn goto_azel(&mut self, az: f64, el: f64) -> Result<(), String> {
        let el = if self.el { el } else { 0.0 };
        self.cmd(&format!("P {az:.1} {el:.1}"))
    }
    fn read(&mut self) -> Result<f64, String> {
        self.send("p")?;
        let az = self.line()?;
        if az.starts_with("RPRT") {
            return Err(msg!("rotctld: {0}", az));
        }
        let _el = self.line()?;
        az.parse().map_err(|_| msg!("resposta estranha: {0}", az))
    }
    fn goto(&mut self, az: f64) -> Result<(), String> {
        self.cmd(&format!("P {az:.1} 0"))
    }
    fn stop(&mut self) -> Result<(), String> {
        self.cmd("S")
    }
}

// ---------------------------------------------------------------- PstRotator

/// Número que pode ser uma posição: "NaN", "inf" ou 99999 não dizem onde a antena está. (0.48.7)
fn pos_ok(v: f64) -> Option<f64> {
    (v.is_finite() && v.abs() <= 720.0).then_some(v)
}

/// "AZ:180" ou "<PST><AZIMUTH>180</AZIMUTH></PST>" → 180.
pub(crate) fn parse_pst(s: &str) -> Option<f64> {
    if let Some(i) = s.find("AZ:") {
        return s[i + 3..].trim().split(|c: char| !(c.is_ascii_digit() || c == '.')).next()?.parse().ok().and_then(pos_ok);
    }
    let i = s.find("<AZIMUTH>")? + 9;
    let j = s[i..].find('<')? + i;
    s[i..j].trim().parse().ok().and_then(pos_ok)
}

/// "EL:45" ou "<ELEVATION>45</ELEVATION>" → 45.
pub(crate) fn parse_pst_el(s: &str) -> Option<f64> {
    if let Some(i) = s.find("EL:") {
        return s[i + 3..].trim().split(|c: char| !(c.is_ascii_digit() || c == '.')).next()?.parse().ok().and_then(pos_ok);
    }
    let i = s.find("<ELEVATION>")? + 11;
    let j = s[i..].find('<')? + i;
    s[i..j].trim().parse().ok().and_then(pos_ok)
}

struct Pst {
    sock: UdpSocket,
    to: std::net::SocketAddr,
    el: bool,
}

impl Rotor for Pst {
    fn read_azel(&mut self) -> Result<(f64, Option<f64>), String> {
        let az = self.read()?;
        if !self.el {
            return Ok((az, None));
        }
        let _ = self.sock.send_to(b"<PST>EL?</PST>", &self.to);
        let mut b = [0u8; 256];
        let el = self.sock.recv_from(&mut b).ok().and_then(|(n, _)| parse_pst_el(&String::from_utf8_lossy(&b[..n])));
        Ok((az, el))
    }
    fn goto_azel(&mut self, az: f64, el: f64) -> Result<(), String> {
        if !self.el {
            return self.goto(az);
        }
        let m = format!("<PST><AZIMUTH>{}</AZIMUTH><ELEVATION>{}</ELEVATION></PST>", az.round() as i64, el.clamp(0.0, 180.0).round() as i64);
        self.sock.send_to(m.as_bytes(), &self.to).map(|_| ()).map_err(|e| e.to_string())
    }
    fn read(&mut self) -> Result<f64, String> {
        self.sock.send_to(b"<PST>AZ?</PST>", &self.to).map_err(|e| e.to_string())?;
        let mut b = [0u8; 256];
        let (n, _) = self.sock.recv_from(&mut b).map_err(|_| msg!("o PstRotator não respondeu (porta 12001 livre?)"))?;
        parse_pst(&String::from_utf8_lossy(&b[..n])).ok_or_else(|| msg!("resposta estranha do PstRotator"))
    }
    fn goto(&mut self, az: f64) -> Result<(), String> {
        let m = format!("<PST><AZIMUTH>{}</AZIMUTH></PST>", az.round() as i64);
        self.sock.send_to(m.as_bytes(), &self.to).map(|_| ()).map_err(|e| e.to_string())
    }
    fn stop(&mut self) -> Result<(), String> {
        self.sock.send_to(b"<PST><STOP>1</STOP></PST>", &self.to).map(|_| ()).map_err(|e| e.to_string())
    }
}

// ---------------------------------------------------------------- abrir

fn open_serial(cfg: &RotorConfig, stop_bits: serialport::StopBits) -> Result<Box<dyn serialport::SerialPort>, String> {
    if cfg.port.is_empty() {
        return Err(msg!("escolha a porta COM do rotor"));
    }
    let mut p = serialport::new(&cfg.port, cfg.baud)
        .data_bits(serialport::DataBits::Eight)
        .stop_bits(stop_bits)
        .parity(serialport::Parity::None)
        .flow_control(serialport::FlowControl::None)
        .timeout(Duration::from_millis(150))
        .open()
        .map_err(|e| msg!("não abriu a {0}: {1}", cfg.port, e))?;
    let _ = p.write_data_terminal_ready(cfg.dtr);
    let _ = p.write_request_to_send(cfg.rts);
    Ok(p)
}

/// Rotor com o indicador fora do rumo: daqui para fora (tela, mapa, Gpredict) só existe o rumo de verdade.
struct Corrigido {
    rot: Box<dyn Rotor>,
    off: f64,
}

impl Rotor for Corrigido {
    fn read(&mut self) -> Result<f64, String> {
        self.rot.read().map(|a| (a + self.off).rem_euclid(360.0))
    }
    fn goto(&mut self, az: f64) -> Result<(), String> {
        self.rot.goto((az - self.off).rem_euclid(360.0))
    }
    fn stop(&mut self) -> Result<(), String> {
        self.rot.stop()
    }
    fn read_azel(&mut self) -> Result<(f64, Option<f64>), String> {
        self.rot.read_azel().map(|(a, e)| ((a + self.off).rem_euclid(360.0), e))
    }
    fn goto_azel(&mut self, az: f64, el: f64) -> Result<(), String> {
        self.rot.goto_azel((az - self.off).rem_euclid(360.0), el)
    }
}

fn open_rotor(cfg: &RotorConfig) -> Result<Box<dyn Rotor>, String> {
    let rot = open_raw(cfg)?;
    Ok(if cfg.offset == 0.0 || !cfg.offset.is_finite() { rot } else { Box::new(Corrigido { rot, off: cfg.offset }) })
}

fn open_raw(cfg: &RotorConfig) -> Result<Box<dyn Rotor>, String> {
    match cfg.kind.as_str() {
        "gs232" => Ok(Box::new(Gs232 { port: open_serial(cfg, serialport::StopBits::One)?, el: cfg.elevation })),
        "spid" => Ok(Box::new(Spid { port: open_serial(cfg, serialport::StopBits::One)?, el: cfg.elevation })),
        "rotctld" => {
            let addr = format!("{}:{}", cfg.host, cfg.tcp_port);
            let (r, w) = Rotctld::dial(&addr)?;
            Ok(Box::new(Rotctld { addr, w, r, el: cfg.elevation, broken: false }))
        }
        "pst" => {
            let sock = UdpSocket::bind("0.0.0.0:12001").map_err(|e| msg!("porta UDP 12001: {0}", e))?;
            sock.set_read_timeout(Some(Duration::from_millis(800))).ok();
            Ok(Box::new(Pst { sock, to: crate::rig::udp_v4(&format!("{}:{}", cfg.host.trim(), if cfg.tcp_port == 4533 { 12000 } else { cfg.tcp_port }))?, el: cfg.elevation }))
        }
        k => Err(msg!("rotor desconhecido: {0}", k)),
    }
}

// ---------------------------------------------------------------- laço

enum Cmd {
    Goto(f64),
    GotoAzEl(f64, f64),
    Stop,
}

/// O que sobrou na fila com o rotor fora: as posições velhas não valem mais (a antena sairia
/// andando sozinha, uma por uma). Só o "parar", se foi a última ordem: diz se ele ficou pendente.
fn drop_stale(rx: &Receiver<Cmd>, mut stop: bool) -> bool {
    while let Ok(cmd) = rx.try_recv() {
        stop = matches!(cmd, Cmd::Stop);
    }
    stop
}

/// Desligando (fechar o programa, trocar a configuração): manda parar se a antena ainda está indo para onde mandamos, ou se
/// um "parar" ficou na fila. Parada, não manda nada: outro programa pode estar usando o rotor. (0.43.1)
fn park_on_exit(rot: &mut dyn Rotor, moving: bool, rx: &Receiver<Cmd>, must_stop: bool) {
    if drop_stale(rx, must_stop) || moving {
        park(rot);
    }
}

/// Manda parar e insiste se der erro: uma falha na porta não pode deixar a antena virando. (0.47.1)
fn park(rot: &mut dyn Rotor) {
    for i in 0..3 {
        if i > 0 {
            std::thread::sleep(Duration::from_millis(150));
        }
        if rot.stop().is_ok() {
            return;
        }
    }
}

/// Quantas leituras seguidas o laço ainda tenta um "parar" que deu erro.
const STOP_TRIES: u32 = 10;

/// Para onde mandamos a antena, até ela chegar. O alvo da tela é só o azimute; aqui a elevação também conta, e isto
/// continua valendo se a conexão cair: a antena segue virando sem nós. (0.47.1)
struct Trip {
    az: f64,
    el: Option<f64>,
    last: Option<(f64, Option<f64>)>,
    still: u32,
}

impl Trip {
    fn new(az: f64, el: Option<f64>) -> Self {
        Trip { az, el, last: None, still: 0 }
    }
    /// Leu a posição: acabou? (chegou, ou não se mexe há 10 leituras)
    fn done(&mut self, az: f64, el: Option<f64>) -> bool {
        let far = |a: f64, b: f64| (a - b).rem_euclid(360.0).min((b - a).rem_euclid(360.0));
        let same = self.last.is_some_and(|(a, e)| far(a, az) < 0.5 && (e.unwrap_or(0.0) - el.unwrap_or(0.0)).abs() < 0.5);
        self.still = if same { self.still + 1 } else { 0 };
        self.last = Some((az, el));
        // sem leitura de elevação, só o azimute diz
        let el_ok = match (self.el, el) {
            (Some(t), Some(e)) => (t - e).abs() <= 2.0,
            _ => true,
        };
        (far(az, self.az) <= 2.0 && el_ok) || self.still >= 10
    }
}

/// O que se sabe da última ordem de parar. O aviso só sai quando um "parar" é aceito ou a antena fica imóvel: antes, o erro
/// sumia da tela na leitura seguinte, e desistir depois de 10 tentativas não avisava ninguém. (0.48.1)
#[derive(Default)]
struct Halt {
    /// Deu erro: tenta de novo a cada leitura.
    retry: bool,
    tries: u32,
    /// Parada não confirmada; acompanha a posição até a antena ficar imóvel.
    alarm: Option<Trip>,
    /// "Parar" aceito agora há pouco e onde a antena estava passado o embalo. Aceito não é parado: o GS-232 e o SPID não respondem.
    /// Azimute e elevação: um pode parar e o outro não. (0.48.3)
    sent: Option<(Instant, Option<(f64, Option<f64>)>)>,
}

/// O freio e o embalo da antena.
const HALT_COAST: Duration = Duration::from_secs(5);
/// Depois disto, se ela virar, foi outra pessoa ou outro programa.
const HALT_WATCH: Duration = Duration::from_secs(20);

impl Halt {
    /// Só a antena imóvel encerra: nenhum azimute é "o destino" de uma parada.
    fn watch() -> Trip {
        Trip::new(f64::NAN, None)
    }
    fn ordered(&mut self, ok: bool, now: Instant) {
        self.retry = !ok;
        self.tries = 0;
        if ok {
            self.alarm = None;
            self.sent = Some((now, None));
        } else {
            self.alarm = Some(Self::watch());
            self.sent = None;
        }
    }
    /// O que ficou na fila com o rotor fora.
    fn queued(&mut self, rx: &Receiver<Cmd>) {
        let was = self.retry;
        self.retry = drop_stale(rx, was);
        if self.retry && !was {
            self.tries = 0;
        }
    }
    /// A leitura caiu logo depois do "parar": ninguém viu a antena parar. (0.48.3)
    fn blind(&mut self) {
        if self.sent.take().is_some() {
            self.alarm.get_or_insert_with(Self::watch);
        }
    }
    /// Ao desligar: a parada ainda está em dúvida? Então manda parar mais uma vez. (0.48.3)
    fn doubt(&self, now: Instant) -> bool {
        self.retry || self.alarm.is_some() || self.sent.is_some_and(|(at, _)| now.duration_since(at) <= HALT_WATCH)
    }
    /// A cada leitura boa. true = um "parar" que tinha falhado foi aceito agora.
    fn reading(&mut self, rot: &mut dyn Rotor, now: Instant, az: f64, el: Option<f64>) -> bool {
        if self.retry {
            if rot.stop().is_ok() {
                self.ordered(true, now);
                return true;
            }
            self.tries += 1;
            self.retry = self.tries < STOP_TRIES;
            self.alarm.get_or_insert_with(Self::watch);
        }
        if let Some((at, base)) = self.sent {
            let t = now.duration_since(at);
            if t > HALT_WATCH {
                self.sent = None;
            } else if t >= HALT_COAST {
                match base {
                    None => self.sent = Some((at, Some((az, el)))),
                    Some((a, e))
                        if (az - a).rem_euclid(360.0).min((a - az).rem_euclid(360.0)) > 3.0
                            || matches!((e, el), (Some(x), Some(y)) if (x - y).abs() > 3.0) =>
                    {
                        self.sent = None;
                        self.alarm = Some(Self::watch());
                    }
                    _ => {}
                }
            }
        }
        if self.alarm.as_mut().is_some_and(|a| a.done(az, el)) {
            self.alarm = None;
        }
        false
    }
}

struct Running {
    stop: Arc<AtomicBool>,
    tx: Sender<Cmd>,
    join: Option<JoinHandle<()>>,
    server: Option<JoinHandle<()>>,
}

/// Posição atual e quantos programas estão ligados no servidor (compartilhado com o servidor).
#[derive(Default)]
struct Shared {
    pos: Mutex<(f64, f64)>,
    /// O rotor está respondendo: só então uma posição pedida chega a ele. (0.48.3)
    live: AtomicBool,
    clients: AtomicU32,
}

#[derive(Default)]
pub struct RotorManager(Mutex<Option<Running>>);

fn run_loop(app: AppHandle, cfg: RotorConfig, stop: Arc<AtomicBool>, rx: Receiver<Cmd>, shared: Arc<Shared>) {
    let mut last = RotorState::default();
    let mut last_emit = Instant::now() - Duration::from_secs(10);
    let mut emit = |st: RotorState, force: bool| {
        if force || st != last || last_emit.elapsed() > Duration::from_secs(5) {
            let _ = app.emit("rotor-state", &st);
            last = st;
            last_emit = Instant::now();
        }
    };
    let mut halt = Halt::default();
    let mut stop_order = 0u32;
    let mut trip: Option<Trip> = None;
    let mut parked = false;
    while !stop.load(Ordering::Relaxed) {
        let mut rot = match open_rotor(&cfg) {
            Ok(r) => r,
            Err(e) => {
                emit(RotorState { error: Some(e), stop_failed: halt.alarm.is_some(), stop_order, ..Default::default() }, false);
                sleep_until_stop(&stop, Duration::from_secs(3));
                continue;
            }
        };
        let mut fails = 0;
        let mut az_now = 0.0;
        let mut el_now: Option<f64> = None;
        // só aceita ordens depois da primeira leitura boa
        let mut live = false;
        let mut target: Option<f64> = None;
        while !stop.load(Ordering::Relaxed) {
            if !live {
                halt.queued(&rx);
            }
            while let Ok(cmd) = rx.try_recv() {
                let r = match cmd {
                    Cmd::Goto(a) => {
                        target = Some(a);
                        trip = Some(Trip::new(a, None));
                        halt = Halt::default();
                        rot.goto(a)
                    }
                    Cmd::GotoAzEl(a, e) => {
                        target = Some(a);
                        trip = Some(Trip::new(a, Some(e)));
                        halt = Halt::default();
                        rot.goto_azel(a, e)
                    }
                    Cmd::Stop => {
                        target = None;
                        let r = rot.stop();
                        // deu erro: a antena pode seguir virando; tenta de novo a cada leitura
                        halt.ordered(r.is_ok(), Instant::now());
                        stop_order = stop_order.wrapping_add(1);
                        if r.is_ok() {
                            trip = None;
                        }
                        r
                    }
                };
                if let Err(e) = r {
                    emit(RotorState { connected: true, az: az_now, target, error: Some(e), el: el_now, clients: shared.clients.load(Ordering::Relaxed), stop_failed: halt.alarm.is_some(), stop_order }, true);
                }
            }
            match rot.read_azel() {
                Ok((az, el)) => {
                    live = true;
                    shared.live.store(true, Ordering::Relaxed);
                    if halt.reading(&mut *rot, Instant::now(), az, el) {
                        trip = None;
                    }
                    el_now = el;
                    *shared.pos.lock().unwrap() = (az, el.unwrap_or(0.0));
                    fails = 0;
                    if trip.as_mut().is_some_and(|t| t.done(az, el)) {
                        trip = None;
                    }
                    // chegou (ou parou de mexer): some o alvo
                    if let Some(t) = target {
                        let diff = ((az - t).rem_euclid(360.0)).min((t - az).rem_euclid(360.0));
                        if diff <= 2.0 || trip.is_none() {
                            target = None;
                        }
                    }
                    az_now = az;
                    emit(RotorState { connected: true, az, target, error: None, el, clients: shared.clients.load(Ordering::Relaxed), stop_failed: halt.alarm.is_some(), stop_order }, false);
                }
                Err(e) => {
                    fails += 1;
                    if fails >= 3 {
                        halt.blind();
                        shared.live.store(false, Ordering::Relaxed);
                        emit(RotorState { error: Some(e), stop_failed: halt.alarm.is_some(), stop_order, ..Default::default() }, false);
                        break;
                    }
                }
            }
            sleep_until_stop(&stop, Duration::from_millis(if trip.is_some() || halt.alarm.is_some() { 400 } else { 1000 }));
        }
        if stop.load(Ordering::Relaxed) {
            park_on_exit(&mut *rot, trip.is_some(), &rx, halt.doubt(Instant::now()));
            parked = true;
        }
        drop(rot);
        sleep_until_stop(&stop, Duration::from_secs(2));
    }
    // desligando com a conexão caída e a antena a caminho: uma última tentativa de parar (0.47.1)
    if !parked && (drop_stale(&rx, halt.doubt(Instant::now())) || trip.is_some()) {
        if let Ok(mut rot) = open_rotor(&cfg) {
            park(&mut *rot);
        }
    }
    let _ = app.emit("rotor-state", RotorState::default());
}

fn sleep_until_stop(stop: &AtomicBool, d: Duration) {
    let end = Instant::now() + d;
    while Instant::now() < end && !stop.load(Ordering::Relaxed) {
        std::thread::sleep(Duration::from_millis(50));
    }
}

/// Ao fechar o programa: a antena que mandamos virar não segue sozinha. Espera no máximo 3 s: um rotor que não responde não
/// pode prender o Papa Yankee Logger aberto. (0.43.1)
pub fn stop_on_exit(mgr: &RotorManager) {
    let Some(r) = mgr.0.lock().unwrap().take() else { return };
    r.stop.store(true, Ordering::Relaxed);
    let end = Instant::now() + Duration::from_secs(3);
    while r.join.as_ref().is_some_and(|j| !j.is_finished()) && Instant::now() < end {
        std::thread::sleep(Duration::from_millis(20));
    }
}

fn stop_running(mgr: &RotorManager) {
    let old = mgr.0.lock().unwrap().take();
    if let Some(mut r) = old {
        r.stop.store(true, Ordering::Relaxed);
        if let Some(j) = r.join.take() {
            let _ = j.join();
        }
        if let Some(j) = r.server.take() {
            let _ = j.join();
        }
    }
}

// ---------------------------------------------------------------- servidor rotctld

/// O que o programa de satélite pediu ao servidor.
#[derive(Debug, PartialEq)]
pub(crate) enum ServerCmd {
    GetPos,
    SetPos(f64, f64),
    Stop,
    Info,
    Quit,
    Unknown,
}

/// Uma linha do protocolo do rotctld (forma curta e longa).
pub(crate) fn parse_server_cmd(line: &str) -> ServerCmd {
    let l = line.trim().trim_start_matches('+');
    let mut it = l.split_whitespace();
    let head = it.next().unwrap_or("");
    let num = |s: Option<&str>| s.and_then(|x| x.replace(',', ".").parse::<f64>().ok());
    match head {
        "p" | "\\get_pos" => ServerCmd::GetPos,
        "P" | "\\set_pos" => match (num(it.next()), num(it.next())) {
            (Some(a), Some(e)) => ServerCmd::SetPos(a, e),
            (Some(a), None) => ServerCmd::SetPos(a, 0.0),
            _ => ServerCmd::Unknown,
        },
        "S" | "\\stop" => ServerCmd::Stop,
        "_" | "\\get_info" | "\\dump_state" => ServerCmd::Info,
        "q" | "Q" | "\\quit" => ServerCmd::Quit,
        _ => ServerCmd::Unknown,
    }
}

/// A resposta do rotctld a uma ordem: feita, ou erro de comunicação (RIG_EIO).
fn done(ok: bool) -> &'static str {
    if ok {
        "RPRT 0\n"
    } else {
        "RPRT -6\n"
    }
}

fn serve_client(sock: TcpStream, tx: Sender<Cmd>, shared: Arc<Shared>, stop: Arc<AtomicBool>) {
    sock.set_read_timeout(Some(Duration::from_millis(300))).ok();
    let mut w = match sock.try_clone() {
        Ok(w) => w,
        Err(_) => return,
    };
    let mut r = BufReader::new(sock);
    let mut line = String::new();
    while !stop.load(Ordering::Relaxed) {
        line.clear();
        match r.read_line(&mut line) {
            Ok(0) => break,
            Ok(_) => {}
            Err(e) if e.kind() == std::io::ErrorKind::WouldBlock || e.kind() == std::io::ErrorKind::TimedOut => continue,
            Err(_) => break,
        }
        let reply = match parse_server_cmd(&line) {
            ServerCmd::GetPos => {
                // rotor fora: a última posição não é a de agora (0.48.4)
                if shared.live.load(Ordering::Relaxed) {
                    let (a, e) = *shared.pos.lock().unwrap();
                    format!("{a:.6}\n{e:.6}\n")
                } else {
                    done(false).into()
                }
            }
            ServerCmd::SetPos(a, e) => {
                // sem o rotor a posição seria descartada: dizer "feito" enganaria o programa de satélite (0.48.3)
                let ok = shared.live.load(Ordering::Relaxed) && tx.send(Cmd::GotoAzEl(a.rem_euclid(360.0), e.clamp(0.0, 180.0))).is_ok();
                done(ok).into()
            }
            ServerCmd::Stop => {
                // vai para a fila mesmo sem o rotor: é a primeira ordem quando ele voltar
                let ok = tx.send(Cmd::Stop).is_ok() && shared.live.load(Ordering::Relaxed);
                done(ok).into()
            }
            ServerCmd::Info => "Papa Yankee Logger\n".into(),
            ServerCmd::Quit => break,
            ServerCmd::Unknown => "RPRT -4\n".into(),
        };
        if w.write_all(reply.as_bytes()).is_err() {
            break;
        }
    }
}

fn run_server(port: u16, tx: Sender<Cmd>, shared: Arc<Shared>, stop: Arc<AtomicBool>, app: AppHandle) {
    let l = match TcpListener::bind(("127.0.0.1", port)) {
        Ok(l) => l,
        Err(e) => {
            let _ = app.emit("rotor-server-error", msg!("porta {0}: {1}", port, e));
            return;
        }
    };
    l.set_nonblocking(true).ok();
    while !stop.load(Ordering::Relaxed) {
        match l.accept() {
            Ok((s, _)) => {
                s.set_nonblocking(false).ok();
                let (tx, sh, st) = (tx.clone(), shared.clone(), stop.clone());
                std::thread::spawn(move || {
                    sh.clients.fetch_add(1, Ordering::Relaxed);
                    serve_client(s, tx, sh.clone(), st);
                    sh.clients.fetch_sub(1, Ordering::Relaxed);
                });
            }
            Err(_) => std::thread::sleep(Duration::from_millis(200)),
        }
    }
}

#[tauri::command]
pub async fn rotor_test(mgr: State<'_, RotorManager>, config: RotorConfig) -> Result<f64, String> {
    stop_running(&mgr);
    tauri::async_runtime::spawn_blocking(move || {
        let mut r = open_rotor(&config)?;
        let mut last = String::new();
        for _ in 0..3 {
            match r.read() {
                Ok(az) => return Ok(az),
                Err(e) => last = e,
            }
            std::thread::sleep(Duration::from_millis(200));
        }
        Err(last)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub fn rotor_connect(app: AppHandle, mgr: State<'_, RotorManager>, config: RotorConfig) -> Result<(), String> {
    stop_running(&mgr);
    let stop = Arc::new(AtomicBool::new(false));
    let (tx, rx) = mpsc::channel();
    let s2 = stop.clone();
    let shared = Arc::new(Shared::default());
    let server = if config.server {
        let (tx2, sh, st, app2, port) = (tx.clone(), shared.clone(), stop.clone(), app.clone(), config.server_port);
        std::thread::Builder::new().name("rotor-server".into()).spawn(move || run_server(port, tx2, sh, st, app2)).ok()
    } else {
        None
    };
    let join = std::thread::Builder::new()
        .name("rotor".into())
        .spawn(move || run_loop(app, config, s2, rx, shared))
        .map_err(|e| e.to_string())?;
    *mgr.0.lock().unwrap() = Some(Running { stop, tx, join: Some(join), server });
    Ok(())
}

#[tauri::command]
pub fn rotor_disconnect(mgr: State<'_, RotorManager>) {
    stop_running(&mgr);
}

#[tauri::command]
pub fn rotor_goto(mgr: State<'_, RotorManager>, az: f64) -> Result<(), String> {
    match mgr.0.lock().unwrap().as_ref() {
        Some(r) => r.tx.send(Cmd::Goto(az.rem_euclid(360.0))).map_err(|e| e.to_string()),
        None => Err(msg!("rotor não conectado")),
    }
}

#[tauri::command]
pub fn rotor_stop(mgr: State<'_, RotorManager>) -> Result<(), String> {
    match mgr.0.lock().unwrap().as_ref() {
        Some(r) => r.tx.send(Cmd::Stop).map_err(|e| e.to_string()),
        None => Err(msg!("rotor não conectado")),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Rotor cujo "parar" falha até `ok` virar true.
    struct Teimoso(bool, u32);
    impl Rotor for Teimoso {
        fn read(&mut self) -> Result<f64, String> {
            Ok(0.0)
        }
        fn goto(&mut self, _az: f64) -> Result<(), String> {
            Ok(())
        }
        fn stop(&mut self) -> Result<(), String> {
            self.1 += 1;
            if self.0 { Ok(()) } else { Err("porta".into()) }
        }
    }

    #[test]
    fn parada_que_falha_avisa_ate_a_antena_ficar_imovel() {
        let (t0, mut r, mut h) = (Instant::now(), Teimoso(false, 0), Halt::default());
        h.ordered(false, t0);
        // virando: desiste de insistir, mas o aviso fica
        for i in 0..40 {
            h.reading(&mut r, t0, i as f64 * 3.0, None);
            assert!(h.alarm.is_some());
        }
        assert_eq!((r.1, h.retry), (STOP_TRIES, false));
        for _ in 0..12 {
            h.reading(&mut r, t0, 117.0, None);
        }
        assert!(h.alarm.is_none());
    }

    #[test]
    fn parada_aceita_na_segunda_tentativa_tira_o_aviso() {
        let (t0, mut r, mut h) = (Instant::now(), Teimoso(false, 0), Halt::default());
        h.ordered(false, t0);
        assert!(!h.reading(&mut r, t0, 10.0, None) && h.alarm.is_some());
        r.0 = true;
        assert!(h.reading(&mut r, t0, 13.0, None) && h.alarm.is_none() && !h.retry);
    }

    #[test]
    fn parada_vigia_a_elevacao_a_queda_e_a_saida() {
        let t0 = Instant::now();
        let sec = |s| t0 + Duration::from_secs(s);
        let (mut r, mut h) = (Teimoso(true, 0), Halt::default());
        h.ordered(true, t0);
        assert!(h.doubt(sec(1)) && !h.doubt(sec(21)));
        assert!((0..15).any(|s| {
            h.reading(&mut r, sec(s), 100.0, Some(s as f64 * 2.0));
            h.alarm.is_some()
        }));
        // caiu a leitura antes de alguém ver a antena parada
        let mut h = Halt::default();
        h.blind();
        assert!(h.alarm.is_none());
        h.ordered(true, t0);
        h.blind();
        assert!(h.alarm.is_some() && h.doubt(sec(60)));
    }

    #[test]
    fn parada_aceita_mas_a_antena_segue_virando() {
        let t0 = Instant::now();
        let run = |az: &dyn Fn(u64) -> f64| {
            let (mut r, mut h) = (Teimoso(true, 0), Halt::default());
            h.ordered(true, t0);
            (0..30).any(|s| {
                h.reading(&mut r, t0 + Duration::from_secs(s), az(s), None);
                h.alarm.is_some()
            })
        };
        assert!(run(&|s| (350 + s * 6) as f64 % 360.0), "não parou");
        assert!(!run(&|s| 100.0 + s.min(3) as f64 * 5.0), "só o embalo");
        assert!(!run(&|s| 100.0 + (s % 2) as f64), "indicador tremendo");
        assert!(!run(&|s| if s > 22 { 200.0 } else { 100.0 }), "outra pessoa virou depois");
    }

    #[test]
    fn gs232_respostas() {
        assert_eq!(parse_gs232("+0180"), Some(180.0));
        assert_eq!(parse_gs232("AZ=045"), Some(45.0));
        assert_eq!(parse_gs232("AZ=270  EL=000"), Some(270.0));
        assert_eq!(parse_gs232("+0359+0045"), Some(359.0));
        assert_eq!(parse_gs232("?>"), None);
    }

    #[test]
    fn spid_pacotes() {
        // 123,5° → H = (123,5 + 360) × 10 = 4835
        let p = spid_packet(0x2F, 123.5);
        assert_eq!(&p[0..5], b"W4835");
        assert_eq!(p[5], 10);
        assert_eq!(&p[6..10], b"3600");
        assert_eq!(p[11], 0x2F);
        assert_eq!(p[12], b' ');
        // resposta: 4 8 3 5 (dígitos crus), PH=10 → 483,5 − 360 = 123,5
        let r = [b'W', 4, 8, 3, 5, 10, 3, 6, 0, 0, 10, b' '];
        assert_eq!(spid_parse(&r), Some(123.5));
    }

    /// rotctld de mentira: guarda o azimute pedido e devolve na leitura.
    #[test]
    fn rotctld_simulado() {
        use std::net::TcpListener;
        let l = TcpListener::bind("127.0.0.1:0").unwrap();
        let port = l.local_addr().unwrap().port();
        std::thread::spawn(move || {
            let (s, _) = l.accept().unwrap();
            let mut w = s.try_clone().unwrap();
            let mut az = 10.0f64;
            for line in BufReader::new(s).lines() {
                let line = line.unwrap();
                let r = if line == "p" {
                    format!("{az:.6}
0.000000
")
                } else if let Some(rest) = line.strip_prefix("P ") {
                    az = rest.split(' ').next().unwrap().parse().unwrap();
                    "RPRT 0
".into()
                } else if line == "S" {
                    "RPRT 0
".into()
                } else {
                    "RPRT -1
".into()
                };
                w.write_all(r.as_bytes()).unwrap();
            }
        });
        let cfg = RotorConfig {
            kind: "rotctld".into(),
            port: String::new(),
            baud: 0,
            host: "127.0.0.1".into(),
            tcp_port: port,
            dtr: false,
            rts: false,
            elevation: true,
            server: false,
            server_port: 4535,
            offset: 0.0,
        };
        let mut r = open_rotor(&cfg).unwrap();
        assert_eq!(r.read().unwrap(), 10.0);
        r.goto(233.0).unwrap();
        assert_eq!(r.read().unwrap(), 233.0);
        r.stop().unwrap();
    }

    #[test]
    fn correcao_vale_na_leitura_e_no_comando() {
        struct Falso(f64, f64, bool);
        impl Rotor for Falso {
            fn read(&mut self) -> Result<f64, String> {
                Ok(self.0)
            }
            fn goto(&mut self, az: f64) -> Result<(), String> {
                assert!((0.0..360.0).contains(&az), "{az}");
                self.0 = az;
                Ok(())
            }
            fn stop(&mut self) -> Result<(), String> {
                self.2 = true;
                Ok(())
            }
            fn read_azel(&mut self) -> Result<(f64, Option<f64>), String> {
                Ok((self.0, Some(self.1)))
            }
            fn goto_azel(&mut self, az: f64, el: f64) -> Result<(), String> {
                self.1 = el;
                self.goto(az)
            }
        }
        // o indicador diz 80 e a antena está em 90
        let mut r = Corrigido { rot: Box::new(Falso(80.0, 0.0, false)), off: 10.0 };
        assert_eq!(r.read().unwrap(), 90.0);
        for off in [10.0, -10.0, 180.0, -0.5] {
            r.off = off;
            for az in [0.0, 5.0, 90.0, 180.0, 355.0] {
                r.goto(az).unwrap();
                assert_eq!(r.read().unwrap(), az, "off {off}");
                r.goto_azel(az, 30.0).unwrap();
                assert_eq!(r.read_azel().unwrap(), (az, Some(30.0)));
            }
        }
        // configuração de antes, sem o campo
        let c: RotorConfig = serde_json::from_str(r#"{"kind":"gs232"}"#).unwrap();
        assert_eq!(c.offset, 0.0);
    }

    #[test]
    fn desligar_para_a_antena_que_esta_virando() {
        struct Conta(u32);
        impl Rotor for Conta {
            fn read(&mut self) -> Result<f64, String> {
                Ok(0.0)
            }
            fn goto(&mut self, _: f64) -> Result<(), String> {
                Ok(())
            }
            fn stop(&mut self) -> Result<(), String> {
                self.0 += 1;
                Ok(())
            }
        }
        let run = |moving: bool, cmds: Vec<Cmd>, must: bool| {
            let (tx, rx) = mpsc::channel();
            cmds.into_iter().for_each(|c| tx.send(c).unwrap());
            let mut r = Conta(0);
            park_on_exit(&mut r, moving, &rx, must);
            r.0
        };
        assert_eq!(run(true, vec![], false), 1);
        assert_eq!(run(false, vec![Cmd::Stop], false), 1);
        assert_eq!(run(false, vec![], true), 1);
        // parada: não atrapalha outro programa; ordem de virar que nem saiu não vira nada
        assert_eq!(run(false, vec![], false), 0);
        assert_eq!(run(false, vec![Cmd::Goto(90.0)], false), 0);
    }

    #[test]
    fn a_viagem_so_acaba_com_a_elevacao() {
        // azimute já no lugar, elevação subindo: ainda está virando
        let mut t = Trip::new(180.0, Some(45.0));
        assert!(!t.done(180.0, Some(0.0)));
        assert!(!t.done(180.0, Some(20.0)));
        assert!(t.done(180.0, Some(44.0)));
        // rotor sem elevação: só o azimute diz, e o norte não atrapalha
        assert!(Trip::new(359.0, Some(30.0)).done(1.0, None));
        // travou no caminho: desiste depois de 10 leituras iguais
        let mut t = Trip::new(90.0, None);
        assert_eq!((0..30).position(|_| t.done(10.0, None)), Some(10));
    }

    #[test]
    fn parar_insiste_se_der_erro() {
        struct Ruim(u32, u32);
        impl Rotor for Ruim {
            fn read(&mut self) -> Result<f64, String> {
                Ok(0.0)
            }
            fn goto(&mut self, _: f64) -> Result<(), String> {
                Ok(())
            }
            fn stop(&mut self) -> Result<(), String> {
                self.1 += 1;
                if self.1 > self.0 { Ok(()) } else { Err("porta".into()) }
            }
        }
        for (erros, chamadas) in [(0, 1), (1, 2), (9, 3)] {
            let mut r = Ruim(erros, 0);
            park(&mut r);
            assert_eq!(r.1, chamadas);
        }
    }

    #[test]
    fn elevacao() {
        assert_eq!(parse_gs232_azel("AZ=180  EL=045"), Some((180.0, Some(45.0))));
        assert_eq!(parse_gs232_azel("+0180+0045"), Some((180.0, Some(45.0))));
        assert_eq!(parse_gs232_azel("+0090"), Some((90.0, None)));
        let p = spid_packet_azel(0x2F, 123.5, 30.0);
        assert_eq!(&p[6..10], b"3900");
        let r = [b'W', 4, 8, 3, 5, 10, 3, 9, 0, 0, 10, b' '];
        assert_eq!(spid_parse_el(&r), Some(30.0));
        assert_eq!(parse_pst_el("EL:12"), Some(12.0));
        assert_eq!(parse_pst_el("<PST><ELEVATION>33</ELEVATION></PST>"), Some(33.0));
    }

    #[test]
    fn servidor_rotctld() {
        assert_eq!(parse_server_cmd("p"), ServerCmd::GetPos);
        assert_eq!(parse_server_cmd("P 180.00 45.50"), ServerCmd::SetPos(180.0, 45.5));
        assert_eq!(parse_server_cmd("\\set_pos 10,5 2,0"), ServerCmd::SetPos(10.5, 2.0));
        assert_eq!(parse_server_cmd("S"), ServerCmd::Stop);
        assert_eq!(parse_server_cmd("q"), ServerCmd::Quit);
        assert_eq!(parse_server_cmd("X 1"), ServerCmd::Unknown);
        // um cliente de verdade conversando com o servidor
        let shared = Arc::new(Shared::default());
        *shared.pos.lock().unwrap() = (123.0, 10.0);
        shared.live.store(true, Ordering::Relaxed);
        let (tx, rx) = mpsc::channel();
        let stop = Arc::new(AtomicBool::new(false));
        let l = TcpListener::bind("127.0.0.1:0").unwrap();
        let port = l.local_addr().unwrap().port();
        let (sh, st) = (shared.clone(), stop.clone());
        std::thread::spawn(move || {
            let (s, _) = l.accept().unwrap();
            serve_client(s, tx, sh, st);
        });
        let mut c = TcpStream::connect(("127.0.0.1", port)).unwrap();
        let mut r = BufReader::new(c.try_clone().unwrap());
        c.write_all(b"p\n").unwrap();
        let (mut a, mut e) = (String::new(), String::new());
        r.read_line(&mut a).unwrap();
        r.read_line(&mut e).unwrap();
        assert_eq!(a.trim().parse::<f64>().unwrap(), 123.0);
        assert_eq!(e.trim().parse::<f64>().unwrap(), 10.0);
        c.write_all(b"P 200.0 35.0\n").unwrap();
        let mut ok = String::new();
        r.read_line(&mut ok).unwrap();
        assert_eq!(ok.trim(), "RPRT 0");
        match rx.recv_timeout(Duration::from_secs(2)).unwrap() {
            Cmd::GotoAzEl(a, e) => assert_eq!((a, e), (200.0, 35.0)),
            _ => panic!("esperava GotoAzEl"),
        }
        // rotor fora: a posição não entra na fila, o "parar" entra, e nenhum dos dois diz que foi feito
        shared.live.store(false, Ordering::Relaxed);
        for cmd in [&b"P 10.0 5.0\n"[..], b"S\n", b"p\n"] {
            c.write_all(cmd).unwrap();
            ok.clear();
            r.read_line(&mut ok).unwrap();
            assert_eq!(ok.trim(), "RPRT -6");
        }
        assert!(matches!(rx.recv_timeout(Duration::from_secs(2)).unwrap(), Cmd::Stop) && rx.try_recv().is_err());
        stop.store(true, Ordering::Relaxed);
    }

    #[test]
    fn pst_respostas() {
        assert_eq!(parse_pst("AZ:180"), Some(180.0));
        assert_eq!(parse_pst("<PST><AZIMUTH>275</AZIMUTH></PST>"), Some(275.0));
        for x in ["NaN", "inf", "1e9", ""] {
            assert_eq!(parse_pst(&format!("<PST><AZIMUTH>{x}</AZIMUTH></PST>")), None);
            assert_eq!(parse_pst_el(&format!("<PST><ELEVATION>{x}</ELEVATION></PST>")), None);
        }
        assert_eq!(parse_pst("AZ:99999"), None);
    }

    #[test]
    fn fila_com_o_rotor_fora_nao_volta() {
        let (tx, rx) = mpsc::channel();
        for az in 0..50 {
            tx.send(Cmd::GotoAzEl(az as f64, 10.0)).unwrap();
        }
        assert!(!drop_stale(&rx, false));
        assert!(rx.try_recv().is_err());
        tx.send(Cmd::Goto(90.0)).unwrap();
        tx.send(Cmd::Stop).unwrap();
        assert!(drop_stale(&rx, false));
        assert!(drop_stale(&rx, true));
        tx.send(Cmd::Stop).unwrap();
        tx.send(Cmd::Goto(90.0)).unwrap();
        assert!(!drop_stale(&rx, false));
    }

    #[test]
    fn rotctld_atrasado_nao_troca_elevacao_por_azimute() {
        let l = TcpListener::bind("127.0.0.1:0").unwrap();
        let port = l.local_addr().unwrap().port();
        std::thread::spawn(move || {
            for (n, s) in l.incoming().enumerate() {
                let s = s.unwrap();
                let mut w = s.try_clone().unwrap();
                std::thread::spawn(move || {
                    for (i, _) in BufReader::new(s).lines().map_while(Result::ok).enumerate() {
                        if n == 0 && i == 1 {
                            std::thread::sleep(Duration::from_millis(2500));
                        }
                        if w.write_all(b"180.0\n45.0\n").is_err() {
                            break;
                        }
                    }
                });
            }
        });
        let cfg: RotorConfig = serde_json::from_str(&format!(r#"{{"kind":"rotctld","host":"127.0.0.1","tcpPort":{port},"elevation":true}}"#)).unwrap();
        let mut r = open_rotor(&cfg).unwrap();
        assert_eq!(r.read_azel(), Ok((180.0, Some(45.0))));
        assert!(r.read_azel().is_err());
        for _ in 0..3 {
            assert_eq!(r.read_azel(), Ok((180.0, Some(45.0))));
        }
    }
}
