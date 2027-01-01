//! Controle do rádio (CAT).
//!
//! Protocolos:
//! - `kenwood`: Kenwood e Elecraft (texto, "FA;" / "MD;")
//! - `yaesu`:   Yaesu CAT novo (FT-991, FT-710, FTDX10, FT-891...; texto, "FA;" / "MD0;")
//! - `yaesu-old`: Yaesu CAT antigo de 5 bytes (FT-817, FT-818, FT-857, FT-897; binário, 8N2)
//! - `icom`:    Icom CI-V (binário)
//! - `rigctld`: Hamlib rigctld pela rede (qualquer rádio que o Hamlib conheça)
//!
//! Um laço em segundo plano lê frequência e modo e manda o evento `rig-state`
//! para a tela. Se o rádio cai, tenta de novo sozinho.

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use crate::panel::{knob, Knob, Meters, Panel, FT710};
use crate::rigshare::{run_server, Net, Shared};
use std::collections::VecDeque;
use std::io::{BufRead, BufReader, Read, Write};
use std::net::TcpStream;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::{self, Receiver, Sender};
use std::sync::{Arc, Mutex};
use std::thread::JoinHandle;
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter, State};

#[derive(Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct RigConfig {
    pub kind: String,
    #[serde(default)]
    pub port: String,
    #[serde(default = "default_baud")]
    pub baud: u32,
    /// Endereço CI-V do rádio (Icom), ex. 0x94 para IC-7300.
    #[serde(default = "default_civ")]
    pub civ_addr: u8,
    #[serde(default = "default_host")]
    pub host: String,
    #[serde(default = "default_tcp")]
    pub tcp_port: u16,
    #[serde(default = "default_data_bits")]
    pub data_bits: u8,
    #[serde(default = "default_stop_bits")]
    pub stop_bits: u8,
    /// none, even ou odd.
    #[serde(default = "default_none")]
    pub parity: String,
    /// none, hardware (RTS/CTS) ou software (XON/XOFF).
    #[serde(default = "default_none")]
    pub flow: String,
    #[serde(default)]
    pub dtr: bool,
    #[serde(default)]
    pub rts: bool,
    #[serde(default = "default_poll")]
    pub poll_ms: u64,
    /// Compartilhar o rádio com outros programas (servidor rigctld, ver rigshare.rs).
    #[serde(default)]
    pub share: bool,
    #[serde(default = "default_tcp")]
    pub share_port: u16,
    /// Minutos que outro programa pode transmitir sem parar; 0 = sem limite.
    #[serde(default = "default_share_max")]
    pub share_max_min: u32,
}

fn default_share_max() -> u32 {
    10
}

fn default_baud() -> u32 {
    38400
}
fn default_civ() -> u8 {
    0x94
}
fn default_data_bits() -> u8 {
    8
}
fn default_stop_bits() -> u8 {
    1
}
fn default_none() -> String {
    "none".into()
}
fn default_host() -> String {
    "127.0.0.1".into()
}
fn default_tcp() -> u16 {
    4532
}
fn default_poll() -> u64 {
    500
}

#[derive(Serialize, Clone, Default, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct RigState {
    pub connected: bool,
    pub freq_hz: u64,
    /// LSB, USB, CW, CW-R, AM, FM, RTTY, RTTY-R, DATA-U, DATA-L, DATA-FM, DV ou vazio.
    pub mode: String,
    /// Frequência de transmissão quando o rádio está em split; 0 = sem split.
    pub tx_hz: u64,
    /// Mostradores separados dos dois VFOs; 0 = o rádio não informa esse VFO.
    pub vfo_a_hz: u64,
    pub vfo_b_hz: u64,
    /// VFO que recebe e VFO que transmite: "A" ou "B" ("" quando desconectado).
    pub rx_vfo: String,
    pub tx_vfo: String,
    pub error: Option<String>,
}

/// Os dois VFOs lidos do rádio. `b = 0` = o rádio não informou o VFO B.
#[derive(Clone, Copy, Default, Debug, PartialEq)]
pub(crate) struct Vfos {
    pub a: u64,
    pub b: u64,
    pub rx_b: bool,
    pub tx_b: bool,
}

impl Vfos {
    /// Estado para a tela: frequência de recepção e a de TX (só com split).
    pub(crate) fn into_state(self, mode: String) -> RigState {
        let rx = if self.rx_b && self.b > 0 { self.b } else { self.a };
        let tx = if self.tx_b { self.b } else { self.a };
        let split = self.tx_b != self.rx_b && tx > 0;
        RigState {
            connected: true,
            freq_hz: rx,
            mode,
            tx_hz: if split { tx } else { 0 },
            vfo_a_hz: self.a,
            vfo_b_hz: self.b,
            rx_vfo: if self.rx_b { "B" } else { "A" }.into(),
            tx_vfo: if self.tx_b { "B" } else { "A" }.into(),
            error: None,
        }
    }
}

trait Rig: Send {
    fn read(&mut self) -> Result<(u64, String), String>;
    /// Leitura logo depois de uma ordem: trocando de banda o rádio pode ficar mudo, e quem pediu está esperando.
    fn read_soon(&mut self) -> Result<(u64, String), String> {
        self.read()
    }
    fn set_freq(&mut self, hz: u64) -> Result<(), String>;
    /// Troca o modo do rádio. `mode` no nosso nome: LSB, USB, CW, AM, FM, RTTY, DATA-U, DATA-L.
    fn set_mode(&mut self, _mode: &str) -> Result<(), String> {
        Err(msg!("este rádio não troca o modo pelo CAT"))
    }
    /// `Ok(Some(tx))` = split ligado transmitindo em `tx`; `Ok(None)` = sem split.
    /// `Err` = o rádio/protocolo não informa o split (o laço para de perguntar).
    fn read_split(&mut self) -> Result<Option<u64>, String> {
        Err(msg!("split não suportado"))
    }
    /// Lê os dois VFOs (A e B) e qual recebe/transmite. `cur` = frequência que
    /// `read` acabou de ler. `Err` = o rádio não informa o VFO B (o laço passa a
    /// usar só `read_split`).
    fn read_vfos(&mut self, _cur: u64) -> Result<Vfos, String> {
        Err(msg!("VFO B não suportado"))
    }
    /// Quantos caracteres de CW o rádio aceita por vez pelo CAT (0 = não manda CW pelo CAT).
    fn cw_max(&self) -> usize {
        0
    }
    /// Manda um pedaço de texto para o manipulador interno do rádio tocar.
    fn send_cw(&mut self, _text: &str, _wpm: u32) -> Result<(), String> {
        Err(msg!("este rádio não manda CW pelo CAT: use a linha DTR/RTS ou um WinKeyer"))
    }
    fn stop_cw(&mut self) -> Result<(), String> {
        Ok(())
    }
    /// Liga/desliga a linha DTR (ou RTS) da porta do CAT, para chavear CW.
    fn key_line(&mut self, _rts: bool, _on: bool) -> Result<(), String> {
        Err(msg!("o rádio não está numa porta COM"))
    }
    /// Transmitir (PTT) pelo CAT.
    fn ptt(&mut self, _on: bool) -> Result<(), String> {
        Err(msg!("este rádio não aceita PTT pelo CAT: use DTR/RTS ou o VOX"))
    }
    /// O painel do rádio (ver panel.rs) serve neste rádio? `None` = ele não respondeu agora.
    fn panel_ok(&mut self) -> Option<bool> {
        Some(false)
    }
    fn panel_get(&mut self, _k: &Knob) -> Result<i32, String> {
        Err(msg!("o painel do rádio só funciona com o FT-710"))
    }
    /// Pergunta de um medidor (ver METERS em panel.rs).
    fn meter_get(&mut self, _cmd: &str) -> Result<String, String> {
        Err(msg!("o painel do rádio só funciona com o FT-710"))
    }
    /// Muda um ajuste e devolve o que o rádio confirmou.
    fn panel_set(&mut self, _k: &Knob, _v: i32) -> Result<i32, String> {
        Err(msg!("o painel do rádio só funciona com o FT-710"))
    }
}

fn serial_line(port: &mut Box<dyn serialport::SerialPort>, rts: bool, on: bool) -> Result<(), String> {
    if rts { port.write_request_to_send(on) } else { port.write_data_terminal_ready(on) }.map_err(|e| e.to_string())
}

/// Velocidade do CW no Icom (0x14 0x0C): 0000–0255 em BCD para 6–48 WPM.
pub(crate) fn icom_wpm(wpm: u32) -> [u8; 2] {
    let v = ((wpm.clamp(6, 48) - 6) * 255 + 21) / 42;
    [(v / 100) as u8, (((v / 10) % 10) << 4 | (v % 10)) as u8]
}

// ---------------------------------------------------------------- texto (Kenwood / Yaesu)

#[derive(Clone, Copy, PartialEq, Debug)]
enum Ascii {
    Kenwood,
    Yaesu,
}

/// Número no meio da resposta ("FA00014074000;" → 14074000).
pub(crate) fn parse_fa(resp: &str) -> Option<u64> {
    let d: String = resp.trim_start_matches("FA").trim_start_matches("FB").trim_end_matches(';').chars().filter(|c| c.is_ascii_digit()).collect();
    if d.is_empty() {
        None
    } else {
        d.parse().ok()
    }
}

pub(crate) fn kenwood_mode(code: &str) -> String {
    match code {
        "1" => "LSB",
        "2" => "USB",
        "3" => "CW",
        "4" => "FM",
        "5" => "AM",
        "6" => "RTTY",
        "7" => "CW-R",
        "9" => "RTTY-R",
        _ => "",
    }
    .into()
}

pub(crate) fn yaesu_mode(code: &str) -> String {
    match code {
        "1" => "LSB",
        "2" => "USB",
        "3" => "CW",
        "4" | "B" => "FM",
        "5" | "D" => "AM",
        "6" => "RTTY",
        "7" => "CW-R",
        "8" => "DATA-L",
        "9" => "RTTY-R",
        "A" | "F" => "DATA-FM",
        "C" => "DATA-U",
        "E" => "DATA-U",
        _ => "",
    }
    .into()
}

/// O "ID;" do FT-991 e do FT-991A.
pub(crate) fn is_ft991(id: &str) -> bool {
    matches!(id, "ID0570;" | "ID0670;")
}

/// Comando de modo da Kenwood/Elecraft. DATA = USB/LSB com "DA1" (TS-590/890; quem não tem ignora).
pub(crate) fn kenwood_mode_cmd(mode: &str) -> Option<String> {
    let (md, da) = match mode {
        "LSB" => ("1", Some(0)),
        "USB" => ("2", Some(0)),
        "CW" => ("3", None),
        "FM" => ("4", None),
        "AM" => ("5", None),
        "RTTY" => ("6", None),
        "DATA-U" => ("2", Some(1)),
        "DATA-L" => ("1", Some(1)),
        _ => return None,
    };
    Some(match da {
        Some(d) => format!("MD{md};DA{d};"),
        None => format!("MD{md};"),
    })
}

/// Comando de modo da Yaesu nova (FT-991, FT-710, FTDX10/101, FT-891, FT-950…): "MD0x;".
pub(crate) fn yaesu_mode_cmd(mode: &str) -> Option<String> {
    let c = match mode {
        "LSB" => "1",
        "USB" => "2",
        "CW" => "3",
        "FM" => "4",
        "AM" => "5",
        "RTTY" => "6",
        "DATA-L" => "8",
        "DATA-U" => "C",
        _ => return None,
    };
    Some(format!("MD0{c};"))
}

/// Icom CI-V: byte do modo (comando 0x06) e se liga o modo DATA (0x1A 0x06).
pub(crate) fn icom_mode_code(mode: &str) -> Option<(u8, bool)> {
    Some(match mode {
        "LSB" => (0x00, false),
        "USB" => (0x01, false),
        "AM" => (0x02, false),
        "CW" => (0x03, false),
        "RTTY" => (0x04, false),
        "FM" => (0x05, false),
        "DATA-U" => (0x01, true),
        "DATA-L" => (0x00, true),
        _ => return None,
    })
}

/// LSB/USB/FM com o modo DATA ligado no rádio (Icom e Kenwood informam isso num comando à parte).
pub(crate) fn with_data(mode: String, data: bool) -> String {
    match (data, mode.as_str()) {
        (true, "USB") => "DATA-U".into(),
        (true, "LSB") => "DATA-L".into(),
        (true, "FM") => "DATA-FM".into(),
        _ => mode,
    }
}

/// Resposta da Icom ao 0x1A 0x06: [0x06, 00 ou 01, filtro]. `None` = não é essa resposta.
pub(crate) fn icom_data(resp: &[u8]) -> Option<bool> {
    match resp {
        [0x06, on @ (0 | 1), ..] => Some(*on == 1),
        _ => None,
    }
}

/// Quantas falhas seguidas antes de parar de perguntar o modo DATA (rádio que não tem o comando).
const DATA_TRIES: u8 = 2;

/// FT-817/857/897: byte do modo do comando 0x07 (DIG = 0x0A).
pub(crate) fn yaesu_old_mode_code(mode: &str) -> Option<u8> {
    Some(match mode {
        "LSB" => 0x00,
        "USB" => 0x01,
        "CW" => 0x02,
        "AM" => 0x04,
        "FM" => 0x08,
        "DATA-U" | "DATA-L" | "RTTY" => 0x0A,
        _ => return None,
    })
}

/// Hamlib (rigctld): nome do modo.
pub(crate) fn hamlib_mode_name(mode: &str) -> Option<&'static str> {
    Some(match mode {
        "LSB" => "LSB",
        "USB" => "USB",
        "CW" => "CW",
        "AM" => "AM",
        "FM" => "FM",
        "RTTY" => "RTTY",
        "DATA-U" => "PKTUSB",
        "DATA-L" => "PKTLSB",
        _ => return None,
    })
}

fn no_mode(mode: &str) -> String {
    msg!("modo {0} não existe neste rádio", mode)
}

/// Quanto se espera por uma resposta: na leitura de rotina e logo depois de uma ordem de outro programa.
const ASK_WAIT: Duration = Duration::from_millis(700);
const ASK_SOON: Duration = Duration::from_millis(250);

struct AsciiRig {
    /// Espera em uso no `ask`.
    wait: Duration,
    port: Box<dyn serialport::SerialPort>,
    kind: Ascii,
    buf: Vec<u8>,
    /// Dígitos da frequência que o rádio usa no FA: 9 nos Yaesu novos (FT-991, FT-710, FTDX10/101),
    /// 8 nos de antes (FT-450, FT-950, FT-2000, FTDX-1200/3000/5000/9000), 11 na Kenwood.
    /// Aprendido na primeira leitura, para mandar a frequência no mesmo formato.
    fa_digits: usize,
    /// Quantas vezes o rádio não respondeu ao "DA;" (Kenwood).
    data_fails: u8,
    /// O rádio está recebendo no VFO B (Kenwood): a frequência nova vai para ele.
    rx_b: bool,
    /// É um FT-710? `None` = ainda não perguntamos.
    ft710: Option<bool>,
    /// É um FT-991/991A, em que o modo E é C4FM? `None` = ainda não perguntamos.
    ft991: Option<bool>,
}

/// Quantos dígitos vieram no "FA...;" (0 se não for uma resposta de frequência).
pub(crate) fn fa_digit_count(resp: &str) -> usize {
    resp.trim_start_matches("FA").trim_end_matches(';').chars().filter(|c| c.is_ascii_digit()).count()
}

/// Comando de frequência no formato do rádio.
pub(crate) fn fa_command(kind_kenwood: bool, digits: usize, hz: u64, vfo_b: bool) -> String {
    let vfo = if vfo_b { "FB" } else { "FA" };
    if kind_kenwood {
        format!("{vfo}{hz:011};")
    } else if digits == 8 {
        format!("{vfo}{hz:08};")
    } else {
        format!("{vfo}{hz:09};")
    }
}

impl AsciiRig {
    /// Manda o comando e espera a resposta que começa com o mesmo prefixo
    /// (ignora mensagens automáticas do rádio no meio).
    fn ask(&mut self, cmd: &str, prefix: &str) -> Result<String, String> {
        let _ = self.port.clear(serialport::ClearBuffer::Input);
        self.buf.clear();
        self.port.write_all(cmd.as_bytes()).map_err(|e| msg!("erro ao escrever na porta: {0}", e))?;
        let deadline = Instant::now() + self.wait;
        let mut byte = [0u8; 64];
        while Instant::now() < deadline {
            match self.port.read(&mut byte) {
                Ok(n) if n > 0 => {
                    self.buf.extend_from_slice(&byte[..n]);
                    while let Some(pos) = self.buf.iter().position(|&b| b == b';') {
                        let msg: Vec<u8> = self.buf.drain(..=pos).collect();
                        let s = String::from_utf8_lossy(&msg).trim().to_string();
                        if s.starts_with(prefix) {
                            return Ok(s);
                        }
                        if s == "?;" {
                            return Err(msg!("o rádio não aceitou o comando {0}", cmd));
                        }
                    }
                }
                Ok(_) => {}
                Err(e) if e.kind() == std::io::ErrorKind::TimedOut => {}
                Err(e) => return Err(msg!("erro ao ler a porta: {0}", e)),
            }
        }
        Err(msg!("o rádio não respondeu (confira porta, velocidade e o menu CAT do rádio)"))
    }
}

impl Rig for AsciiRig {
    fn read(&mut self) -> Result<(u64, String), String> {
        let fa = self.ask("FA;", "FA")?;
        let hz = parse_fa(&fa).ok_or_else(|| msg!("resposta de frequência inválida"))?;
        self.fa_digits = fa_digit_count(&fa);
        let mode = match self.kind {
            Ascii::Kenwood => {
                let md = self.ask("MD;", "MD")?;
                let mode = kenwood_mode(md.trim_start_matches("MD").trim_end_matches(';'));
                let mut data = false;
                if self.data_fails < DATA_TRIES && matches!(mode.as_str(), "LSB" | "USB" | "FM") {
                    match self.ask("DA;", "DA") {
                        Ok(r) => {
                            self.data_fails = 0;
                            data = r == "DA1;";
                        }
                        Err(_) => self.data_fails += 1,
                    }
                }
                with_data(mode, data)
            }
            Ascii::Yaesu => {
                let md = self.ask("MD0;", "MD0")?;
                let code = md.trim_start_matches("MD0").trim_end_matches(';');
                if code == "E" && self.ft991.is_none() {
                    self.ft991 = self.ask("ID;", "ID").ok().map(|r| is_ft991(&r));
                }
                // no FT-991 o E é C4FM (voz digital); nos outros, PSK (0.42.2)
                if code == "E" && self.ft991 == Some(true) { "DV".into() } else { yaesu_mode(code) }
            }
        };
        Ok((hz, mode))
    }

    fn read_soon(&mut self) -> Result<(u64, String), String> {
        // a Kenwood conta as falhas do "DA;" para sempre: lá a espera curta poderia desligar a leitura do modo DATA
        if self.kind == Ascii::Yaesu {
            self.wait = ASK_SOON;
        }
        let r = self.read();
        self.wait = ASK_WAIT;
        r
    }

    fn set_freq(&mut self, hz: u64) -> Result<(), String> {
        let cmd = fa_command(self.kind == Ascii::Kenwood, self.fa_digits, hz, self.rx_b);
        self.port.write_all(cmd.as_bytes()).map_err(|e| e.to_string())
    }

    fn set_mode(&mut self, mode: &str) -> Result<(), String> {
        let cmd = match self.kind {
            Ascii::Kenwood => kenwood_mode_cmd(mode),
            Ascii::Yaesu => yaesu_mode_cmd(mode),
        }
        .ok_or_else(|| no_mode(mode))?;
        self.port.write_all(cmd.as_bytes()).map_err(|e| e.to_string())
    }

    /// "FT;" diz qual VFO transmite (FT0 = A, FT1 = B). Kenwood também tem "FR;"
    /// (VFO que recebe): split = FR diferente de FT. Na Yaesu o FA é sempre o RX.
    fn read_split(&mut self) -> Result<Option<u64>, String> {
        let ft = self.ask("FT;", "FT")?;
        let tx_b = ascii_vfo(&ft, "FT")?;
        let rx_b = match self.kind {
            Ascii::Kenwood => ascii_vfo(&self.ask("FR;", "FR")?, "FR")?,
            Ascii::Yaesu => false,
        };
        self.rx_b = rx_b;
        if tx_b == rx_b {
            return Ok(None);
        }
        let (cmd, pre) = if tx_b { ("FB;", "FB") } else { ("FA;", "FA") };
        let r = self.ask(cmd, pre)?;
        Ok(parse_fa(&r).filter(|&hz| hz > 0))
    }

    /// FA = VFO A, FB = VFO B. FT diz quem transmite; FR (só Kenwood) quem recebe.
    /// Na Yaesu nova (FT-710, FTDX10, FT-991) o VFO A é sempre o que recebe: a tecla
    /// A/B troca o conteúdo dos dois.
    fn read_vfos(&mut self, cur: u64) -> Result<Vfos, String> {
        let b = parse_fa(&self.ask("FB;", "FB")?).ok_or_else(|| msg!("resposta do VFO B inválida"))?;
        let rx_b = match self.kind {
            Ascii::Kenwood => self.ask("FR;", "FR").and_then(|r| ascii_vfo(&r, "FR")).unwrap_or(false),
            Ascii::Yaesu => false,
        };
        self.rx_b = rx_b;
        let tx_b = self.ask("FT;", "FT").and_then(|r| ascii_vfo(&r, "FT")).unwrap_or(rx_b);
        Ok(Vfos { a: cur, b, rx_b, tx_b })
    }

    /// Kenwood/Elecraft: "KY texto;" (até 24 letras) e velocidade "KSnnn;".
    /// A Yaesu nova não aceita texto livre pelo CAT.
    fn cw_max(&self) -> usize {
        if self.kind == Ascii::Kenwood { 24 } else { 0 }
    }

    fn send_cw(&mut self, text: &str, wpm: u32) -> Result<(), String> {
        if self.kind != Ascii::Kenwood {
            return Err(msg!("a Yaesu não manda CW digitado pelo CAT: ligue o menu PC KEYING em DTR ou RTS e escolha 'linha DTR/RTS'"));
        }
        let cmd = format!("KS{:03};KY {};", wpm.clamp(5, 60), cat_text(text, false));
        self.port.write_all(cmd.as_bytes()).map_err(|e| e.to_string())
    }

    fn stop_cw(&mut self) -> Result<(), String> {
        self.port.write_all(b"RX;").map_err(|e| e.to_string())
    }

    fn key_line(&mut self, rts: bool, on: bool) -> Result<(), String> {
        serial_line(&mut self.port, rts, on)
    }

    /// Kenwood/Elecraft "TX;"/"RX;"; Yaesu nova "TX1;"/"TX0;".
    fn ptt(&mut self, on: bool) -> Result<(), String> {
        self.port.write_all(ascii_ptt(self.kind == Ascii::Kenwood, on).as_bytes()).map_err(|e| e.to_string())
    }

    fn panel_ok(&mut self) -> Option<bool> {
        if self.kind != Ascii::Yaesu {
            return Some(false);
        }
        if self.ft710.is_none() {
            self.ft710 = self.ask("ID;", "ID").ok().map(|r| r == FT710);
        }
        self.ft710
    }

    fn panel_get(&mut self, k: &Knob) -> Result<i32, String> {
        let r = self.ask(&format!("{};", k.read), k.read)?;
        k.parse(&r)
    }

    fn meter_get(&mut self, cmd: &str) -> Result<String, String> {
        // só no FT-710: na Kenwood o "TX;" não é uma pergunta, é transmitir
        if self.panel_ok() != Some(true) || !crate::panel::METERS.iter().any(|m| m.1 == cmd) {
            return Err(msg!("o painel do rádio só funciona com o FT-710"));
        }
        self.ask(&format!("{cmd};"), cmd)
    }

    fn panel_set(&mut self, k: &Knob, v: i32) -> Result<i32, String> {
        let cmd = k.command(v)?;
        // antes de qualquer coisa: na Kenwood o "TX;" abaixo não é uma pergunta, é transmitir
        match self.panel_ok() {
            Some(true) => {}
            Some(false) => return Err(msg!("o painel do rádio só funciona com o FT-710")),
            None => return Err(msg!("o rádio não respondeu (confira porta, velocidade e o menu CAT do rádio)")),
        }
        // transmitindo pelo microfone ou pelo manipulador o Papa Yankee Logger não sabe: pergunta ao rádio
        if self.ask("TX;", "TX")? != "TX0;" {
            return Err(msg!("o rádio está transmitindo: mude o ajuste em RX"));
        }
        // com a antena ATAS o comando do sintonizador é outro: a leitura recusa
        self.panel_get(k)?;
        self.port.write_all(cmd.as_bytes()).map_err(|e| msg!("erro ao escrever na porta: {0}", e))?;
        // o rádio não responde à mudança (ou responde "?;"): quem diz se ela aconteceu é a leitura
        let mut got = Err(String::new());
        for _ in 0..3 {
            std::thread::sleep(Duration::from_millis(40));
            got = self.panel_get(k);
            if got == Ok(v) {
                return got;
            }
        }
        got.and_then(|_| Err(msg!("o rádio não aceitou o ajuste e ficou como estava")))
    }
}

pub(crate) fn ascii_ptt(kenwood: bool, on: bool) -> &'static str {
    match (kenwood, on) {
        (true, true) => "TX;",
        (true, false) => "RX;",
        (false, true) => "TX1;",
        (false, false) => "TX0;",
    }
}

/// "FT1;" → true (VFO B). Só 0 e 1 valem; outro valor = não sabemos.
pub(crate) fn ascii_vfo(resp: &str, prefix: &str) -> Result<bool, String> {
    match resp.trim_start_matches(prefix).trim_end_matches(';') {
        "0" => Ok(false),
        "1" => Ok(true),
        o => Err(msg!("resposta {0} inesperada: {1}", prefix, o)),
    }
}

// ---------------------------------------------------------------- Yaesu CAT antigo (FT-817/857/897)

/// Frequência em BCD de 4 bytes, mais significativo primeiro, em unidades de 10 Hz.
pub(crate) fn yaesu_old_bcd_to_hz(b: &[u8]) -> u64 {
    let mut v = 0u64;
    for byte in b.iter().take(4) {
        v = v * 100 + ((byte >> 4) as u64) * 10 + (byte & 0x0F) as u64;
    }
    v * 10
}

pub(crate) fn yaesu_old_hz_to_bcd(hz: u64) -> [u8; 4] {
    let mut v = hz / 10;
    let mut out = [0u8; 4];
    for b in out.iter_mut().rev() {
        let lo = (v % 10) as u8;
        v /= 10;
        let hi = (v % 10) as u8;
        v /= 10;
        *b = (hi << 4) | lo;
    }
    out
}

pub(crate) fn yaesu_old_mode(code: u8) -> String {
    match code {
        0x00 => "LSB",
        0x01 => "USB",
        0x02 | 0x82 => "CW",
        0x03 | 0x83 => "CW-R",
        0x04 | 0x84 => "AM",
        0x06 | 0x08 | 0x88 => "FM",
        0x0A | 0x8A => "DATA-U",
        0x0C | 0x8C => "DATA-FM",
        _ => "",
    }
    .into()
}

struct YaesuOld {
    port: Box<dyn serialport::SerialPort>,
    /// O rádio ainda não respondeu ao último PTT: o byte pode chegar no meio da próxima resposta.
    owed: bool,
}

/// Quanto o PTT espera pela resposta do rádio, que é de 1 byte.
const OLD_PTT_ACK: Duration = Duration::from_millis(150);

impl YaesuOld {
    fn new(port: Box<dyn serialport::SerialPort>) -> Self {
        Self { port, owed: false }
    }

    /// Um byte, se chegar dentro do prazo.
    fn byte(&mut self, wait: Duration) -> Option<u8> {
        let deadline = Instant::now() + wait;
        let mut b = [0u8; 1];
        while Instant::now() < deadline {
            match self.port.read(&mut b) {
                Ok(1) => return Some(b[0]),
                Ok(_) => {}
                Err(e) if e.kind() == std::io::ErrorKind::TimedOut => {}
                Err(_) => return None,
            }
        }
        None
    }

    fn cmd(&mut self, frame: [u8; 5], want: usize) -> Result<Vec<u8>, String> {
        let _ = self.port.clear(serialport::ClearBuffer::Input);
        self.port.write_all(&frame).map_err(|e| msg!("erro ao escrever na porta: {0}", e))?;
        let deadline = Instant::now() + Duration::from_millis(700);
        let mut acc = Vec::new();
        let mut tmp = [0u8; 16];
        while Instant::now() < deadline && acc.len() < want {
            match self.port.read(&mut tmp) {
                Ok(n) => acc.extend_from_slice(&tmp[..n]),
                Err(e) if e.kind() == std::io::ErrorKind::TimedOut => {}
                Err(e) => return Err(msg!("erro ao ler a porta: {0}", e)),
            }
        }
        if acc.len() < want {
            return Err(msg!("o rádio não respondeu (confira porta, velocidade 4800/9600/38400 e o menu CAT RATE)"));
        }
        // sobrou um byte: o primeiro era a resposta atrasada do PTT, e não da pergunta (0.48.0)
        if std::mem::take(&mut self.owed) {
            acc.extend(self.byte(Duration::from_millis(60)));
            let extra = acc.len() - want;
            acc.drain(..extra);
        }
        Ok(acc)
    }
}

impl Rig for YaesuOld {
    fn read(&mut self) -> Result<(u64, String), String> {
        let r = self.cmd([0, 0, 0, 0, 0x03], 5)?;
        let hz = yaesu_old_bcd_to_hz(&r[..4]);
        if hz == 0 {
            return Err(msg!("resposta de frequência inválida"));
        }
        Ok((hz, yaesu_old_mode(r[4])))
    }

    fn set_freq(&mut self, hz: u64) -> Result<(), String> {
        let b = yaesu_old_hz_to_bcd(hz);
        self.cmd([b[0], b[1], b[2], b[3], 0x01], 1).map(|_| ())
    }

    fn set_mode(&mut self, mode: &str) -> Result<(), String> {
        let c = yaesu_old_mode_code(mode).ok_or_else(|| no_mode(mode))?;
        self.cmd([c, 0, 0, 0, 0x07], 1).map(|_| ())
    }

    fn key_line(&mut self, rts: bool, on: bool) -> Result<(), String> {
        serial_line(&mut self.port, rts, on)
    }

    /// FT-817/857/897: 0x08 = PTT ligado, 0x88 = desligado. O rádio responde com 1 byte: sem tirá-lo da porta, ele
    /// entrava na leitura seguinte e a frequência saía errada (0.48.0). Sem resposta, a ordem vale do mesmo jeito.
    fn ptt(&mut self, on: bool) -> Result<(), String> {
        let _ = self.port.clear(serialport::ClearBuffer::Input);
        self.port.write_all(&[0, 0, 0, 0, if on { 0x08 } else { 0x88 }]).map_err(|e| e.to_string())?;
        self.owed = self.byte(OLD_PTT_ACK).is_none();
        Ok(())
    }
}

// ---------------------------------------------------------------- Icom CI-V

const CIV_PC: u8 = 0xE0;

/// BCD (5 bytes; 6 a partir de 10 GHz, no IC-905), do menos para o mais significativo.
pub(crate) fn bcd_to_hz(b: &[u8]) -> u64 {
    let mut hz = 0u64;
    for (i, byte) in b.iter().enumerate() {
        let lo = (byte & 0x0F) as u64;
        let hi = (byte >> 4) as u64;
        hz += lo * 10u64.pow((i * 2) as u32) + hi * 10u64.pow((i * 2 + 1) as u32);
    }
    hz
}

pub(crate) fn hz_to_bcd(mut hz: u64) -> Vec<u8> {
    let mut out = vec![0u8; if hz >= 10_000_000_000 { 6 } else { 5 }];
    for b in out.iter_mut() {
        let lo = (hz % 10) as u8;
        hz /= 10;
        let hi = (hz % 10) as u8;
        hz /= 10;
        *b = (hi << 4) | lo;
    }
    out
}

pub(crate) fn icom_mode(code: u8) -> String {
    match code {
        0x00 => "LSB",
        0x01 => "USB",
        0x02 => "AM",
        0x03 => "CW",
        0x04 => "RTTY",
        0x05 => "FM",
        0x07 => "CW-R",
        0x08 => "RTTY-R",
        0x17 => "DV",
        _ => "",
    }
    .into()
}

/// Separa os quadros CI-V (FE FE ... FD) de um bloco de bytes.
pub(crate) fn civ_frames(buf: &[u8]) -> Vec<Vec<u8>> {
    let mut out = Vec::new();
    let mut i = 0;
    while i + 1 < buf.len() {
        if buf[i] == 0xFE && buf[i + 1] == 0xFE {
            let mut j = i + 2;
            while j < buf.len() && buf[j] == 0xFE {
                j += 1;
            }
            if let Some(end) = buf[j..].iter().position(|&b| b == 0xFD) {
                out.push(buf[j..j + end].to_vec());
                i = j + end + 1;
                continue;
            } else {
                break;
            }
        }
        i += 1;
    }
    out
}

struct IcomRig {
    port: Box<dyn serialport::SerialPort>,
    addr: u8,
    /// Quantas vezes o rádio não respondeu se o modo DATA está ligado.
    data_fails: u8,
}

impl IcomRig {
    /// Manda um comando e devolve os dados da resposta do rádio para o mesmo comando.
    fn ask(&mut self, cmd: u8, data: &[u8]) -> Result<Vec<u8>, String> {
        let _ = self.port.clear(serialport::ClearBuffer::Input);
        let mut frame = vec![0xFE, 0xFE, self.addr, CIV_PC, cmd];
        frame.extend_from_slice(data);
        frame.push(0xFD);
        self.port.write_all(&frame).map_err(|e| msg!("erro ao escrever na porta: {0}", e))?;
        let deadline = Instant::now() + Duration::from_millis(700);
        let mut acc = Vec::new();
        let mut tmp = [0u8; 64];
        while Instant::now() < deadline {
            match self.port.read(&mut tmp) {
                Ok(n) if n > 0 => {
                    acc.extend_from_slice(&tmp[..n]);
                    for f in civ_frames(&acc) {
                        // f = [para, de, comando, dados...]; o eco do nosso comando vem "de" E0
                        if f.len() >= 3 && f[0] == CIV_PC && f[1] == self.addr {
                            if f[2] == 0xFA {
                                return Err(msg!("o rádio recusou o comando (NG)"));
                            }
                            if f[2] == cmd || f[2] == 0xFB {
                                return Ok(f[3..].to_vec());
                            }
                        }
                    }
                }
                Ok(_) => {}
                Err(e) if e.kind() == std::io::ErrorKind::TimedOut => {}
                Err(e) => return Err(msg!("erro ao ler a porta: {0}", e)),
            }
        }
        Err(msg!("o rádio não respondeu (confira porta, velocidade e o endereço CI-V)"))
    }
}

impl Rig for IcomRig {
    fn read(&mut self) -> Result<(u64, String), String> {
        let f = self.ask(0x03, &[])?;
        if f.len() < 5 {
            return Err(msg!("resposta de frequência curta"));
        }
        let hz = bcd_to_hz(&f[..f.len().min(6)]);
        let m = self.ask(0x04, &[])?;
        let mode = m.first().map(|&c| icom_mode(c)).unwrap_or_default();
        let mut data = false;
        if self.data_fails < DATA_TRIES && matches!(mode.as_str(), "LSB" | "USB" | "FM") {
            match self.ask(0x1A, &[0x06]).ok().and_then(|r| icom_data(&r)) {
                Some(on) => {
                    self.data_fails = 0;
                    data = on;
                }
                None => self.data_fails += 1,
            }
        }
        Ok((hz, with_data(mode, data)))
    }

    fn set_freq(&mut self, hz: u64) -> Result<(), String> {
        self.ask(0x05, &hz_to_bcd(hz)).map(|_| ())
    }

    /// 0x06 = modo; 0x1A 0x06 = modo DATA (IC-7300, IC-705, IC-7610, IC-9700…). Rádio sem o
    /// comando DATA só reclama quando pedimos DATA ligado.
    fn set_mode(&mut self, mode: &str) -> Result<(), String> {
        let (code, data) = icom_mode_code(mode).ok_or_else(|| no_mode(mode))?;
        self.ask(0x06, &[code])?;
        if matches!(code, 0x00 | 0x01) {
            let r = self.ask(0x1A, &if data { [0x06, 0x01, 0x01] } else { [0x06, 0x00, 0x00] });
            if data {
                r?;
            }
        }
        Ok(())
    }

    /// 0x0F = split (00 desligado, 01 ligado). 0x25 01 = frequência do VFO que
    /// não está selecionado (IC-7300, IC-705, IC-9700…); sem ele não mostramos TX.
    fn read_split(&mut self) -> Result<Option<u64>, String> {
        let s = self.ask(0x0F, &[])?;
        if s.first().copied().unwrap_or(0) != 0x01 {
            return Ok(None);
        }
        match self.ask(0x25, &[0x01]) {
            Ok(f) if f.len() >= 6 => Ok(Some(bcd_to_hz(&f[1..f.len().min(7)])).filter(|&hz| hz > 0)),
            _ => Ok(None),
        }
    }

    /// 0x25 01 = o VFO que não está selecionado (IC-7300, IC-705, IC-9700…).
    /// O CI-V não diz se o selecionado é o A ou o B: o selecionado aparece como A.
    fn read_vfos(&mut self, cur: u64) -> Result<Vfos, String> {
        let f = self.ask(0x25, &[0x01])?;
        if f.len() < 6 {
            return Err(msg!("resposta do VFO B curta"));
        }
        let b = bcd_to_hz(&f[1..f.len().min(7)]);
        let split = self.ask(0x0F, &[]).map(|s| s.first().copied() == Some(0x01)).unwrap_or(false);
        Ok(Vfos { a: cur, b, rx_b: false, tx_b: split })
    }

    /// 0x17 = mandar CW (até 30 letras); 0x17 0xFF para. Velocidade em 0x14 0x0C.
    fn cw_max(&self) -> usize {
        30
    }

    fn send_cw(&mut self, text: &str, wpm: u32) -> Result<(), String> {
        let _ = self.ask(0x14, &[0x0C, icom_wpm(wpm)[0], icom_wpm(wpm)[1]]);
        self.ask(0x17, cat_text(text, true).as_bytes()).map(|_| ())
    }

    fn stop_cw(&mut self) -> Result<(), String> {
        self.ask(0x17, &[0xFF]).map(|_| ())
    }

    fn key_line(&mut self, rts: bool, on: bool) -> Result<(), String> {
        serial_line(&mut self.port, rts, on)
    }

    /// 0x1C 0x00 = transmitir (01) / receber (00).
    fn ptt(&mut self, on: bool) -> Result<(), String> {
        self.ask(0x1C, &[0x00, on as u8]).map(|_| ())
    }
}

// ---------------------------------------------------------------- Hamlib rigctld

pub(crate) fn hamlib_mode(m: &str) -> String {
    match m.trim() {
        "LSB" => "LSB",
        "USB" => "USB",
        "CW" => "CW",
        "CWR" => "CW-R",
        "AM" | "SAM" => "AM",
        "FM" | "WFM" => "FM",
        "RTTY" => "RTTY",
        "RTTYR" => "RTTY-R",
        "PKTUSB" => "DATA-U",
        "PKTLSB" => "DATA-L",
        "PKTFM" => "DATA-FM",
        _ => "",
    }
    .into()
}

struct Rigctld {
    addr: String,
    reader: BufReader<TcpStream>,
    writer: TcpStream,
    /// Uma resposta se perdeu ou atrasou: ela chegaria no lugar da próxima, e o filtro viraria
    /// frequência. O comando seguinte começa numa conexão nova.
    broken: bool,
}

impl Rigctld {
    fn dial(addr: &str) -> Result<(BufReader<TcpStream>, TcpStream), String> {
        let s = connect_host(addr).map_err(|e| msg!("não consegui conectar no rigctld em {0}: {1}", addr, e))?;
        s.set_read_timeout(Some(Duration::from_secs(2))).ok();
        s.set_nodelay(true).ok();
        let writer = s.try_clone().map_err(|e| e.to_string())?;
        Ok((BufReader::new(s), writer))
    }
    fn open(addr: String) -> Result<Self, String> {
        let (reader, writer) = Self::dial(&addr)?;
        Ok(Rigctld { addr, reader, writer, broken: false })
    }
    fn send(&mut self, cmd: &str) -> Result<(), String> {
        if self.broken {
            (self.reader, self.writer) = Self::dial(&self.addr)?;
            self.broken = false;
        }
        self.writer.write_all(cmd.as_bytes()).map_err(|e| {
            self.broken = true;
            e.to_string()
        })
    }
    fn line(&mut self) -> Result<String, String> {
        let mut s = String::new();
        let n = self.reader.read_line(&mut s).map_err(|e| {
            self.broken = true;
            format!("rigctld: {e}")
        })?;
        if n == 0 {
            self.broken = true;
            return Err(msg!("rigctld fechou a conexão"));
        }
        let s = s.trim().to_string();
        if let Some(code) = s.strip_prefix("RPRT ") {
            if code != "0" {
                return Err(msg!("rigctld respondeu erro {0}", code));
            }
        }
        Ok(s)
    }
}

impl Rig for Rigctld {
    fn read(&mut self) -> Result<(u64, String), String> {
        self.send("f\n")?;
        let f = self.line()?;
        let hz: u64 = f.trim().parse::<f64>().map_err(|_| msg!("frequência inválida: {0}", f))? as u64;
        self.send("m\n")?;
        let m = self.line()?;
        let _passband = self.line()?;
        Ok((hz, hamlib_mode(&m)))
    }

    fn set_freq(&mut self, hz: u64) -> Result<(), String> {
        self.send(&format!("F {hz}\n"))?;
        self.line().map(|_| ())
    }

    /// "M modo 0" (0 = filtro padrão do rádio para o modo).
    fn set_mode(&mut self, mode: &str) -> Result<(), String> {
        let m = hamlib_mode_name(mode).ok_or_else(|| no_mode(mode))?;
        self.send(&format!("M {m} 0\n"))?;
        self.line().map(|_| ())
    }

    /// "s" = split (0/1) + VFO de TX; "i" = frequência de TX.
    fn read_split(&mut self) -> Result<Option<u64>, String> {
        self.send("s\n")?;
        let on = self.line()?;
        let _tx_vfo = self.line()?;
        if on.trim() != "1" {
            return Ok(None);
        }
        self.send("i\n")?;
        let f = self.line()?;
        Ok(f.trim().parse::<f64>().ok().map(|v| v as u64).filter(|&hz| hz > 0))
    }

    fn ptt(&mut self, on: bool) -> Result<(), String> {
        self.send(if on { "T 1\n" } else { "T 0\n" })?;
        self.line().map(|_| ())
    }

    /// "b texto" = send_morse; "L KEYSPD n" = velocidade.
    fn cw_max(&self) -> usize {
        60
    }

    fn send_cw(&mut self, text: &str, wpm: u32) -> Result<(), String> {
        self.send(&format!("L KEYSPD {}\n", wpm.clamp(5, 60)))?;
        let _ = self.line();
        self.send(&format!("b {}\n", cat_text(text, false)))?;
        self.line().map(|_| ())
    }

    fn stop_cw(&mut self) -> Result<(), String> {
        self.send("\\stop_morse\n")?;
        self.line().map(|_| ())
    }
}

// ---------------------------------------------------------------- abrir

fn open_serial(cfg: &RigConfig) -> Result<Box<dyn serialport::SerialPort>, String> {
    if cfg.port.is_empty() {
        return Err(msg!("escolha a porta COM do rádio"));
    }
    let mut p = serialport::new(&cfg.port, cfg.baud)
        .data_bits(match cfg.data_bits {
            7 => serialport::DataBits::Seven,
            _ => serialport::DataBits::Eight,
        })
        .stop_bits(if cfg.stop_bits == 2 { serialport::StopBits::Two } else { serialport::StopBits::One })
        .parity(match cfg.parity.as_str() {
            "even" => serialport::Parity::Even,
            "odd" => serialport::Parity::Odd,
            _ => serialport::Parity::None,
        })
        .flow_control(match cfg.flow.as_str() {
            "hardware" => serialport::FlowControl::Hardware,
            "software" => serialport::FlowControl::Software,
            _ => serialport::FlowControl::None,
        })
        .timeout(Duration::from_millis(100))
        .open()
        .map_err(|e| msg!("não consegui abrir {0}: {1} (outro programa está usando a porta?)", cfg.port, e))?;
    // RTS/DTR desligados por padrão: em vários rádios eles fazem PTT ou CW.
    // Com controle de fluxo por hardware, o RTS é do sistema.
    let _ = p.write_data_terminal_ready(cfg.dtr);
    if cfg.flow != "hardware" {
        let _ = p.write_request_to_send(cfg.rts);
    }
    Ok(p)
}

/// Aceita número ou nome ("localhost", "radio.local") e tenta cada endereço do nome.
pub(crate) fn connect_host(addr: &str) -> Result<TcpStream, String> {
    let list = std::net::ToSocketAddrs::to_socket_addrs(addr).map_err(|e| msg!("endereço inválido: {0}", e))?;
    let mut last = msg!("endereço inválido");
    for a in list {
        match TcpStream::connect_timeout(&a, Duration::from_secs(2)) {
            Ok(s) => return Ok(s),
            Err(e) => last = e.to_string(),
        }
    }
    Err(last)
}

/// Endereço para mandar UDP por um soquete IPv4. "localhost" vira primeiro ::1 no Windows, que esse
/// soquete não alcança.
pub(crate) fn udp_v4(addr: &str) -> Result<std::net::SocketAddr, String> {
    std::net::ToSocketAddrs::to_socket_addrs(addr)
        .map_err(|e| msg!("endereço inválido: {0}", e))?
        .find(|a| a.is_ipv4())
        .ok_or_else(|| msg!("{0} não tem endereço IPv4", addr))
}

/// Texto que o manipulador do rádio aceita. Os prossinais "<SK>" não vão crus: o Icom recusa o
/// "<" (e a mensagem inteira), e o K3 entra em TX TEST até o ">". No Icom "^" junta as letras;
/// nos outros elas saem separadas. O que não é Morse sai (um ";" cortaria o comando "KY").
pub(crate) fn cat_text(text: &str, join: bool) -> String {
    text.chars()
        .filter_map(|c| match c {
            '<' => join.then_some('^'),
            '>' => None,
            ' ' => Some(' '),
            c if c.is_ascii_alphanumeric() || "/?.,='+-".contains(c) => Some(c.to_ascii_uppercase()),
            c if join && "():\"@".contains(c) => Some(c),
            _ => None,
        })
        .collect()
}

fn open_rig(cfg: &RigConfig) -> Result<Box<dyn Rig>, String> {
    match cfg.kind.as_str() {
        "kenwood" => Ok(Box::new(AsciiRig { port: open_serial(cfg)?, kind: Ascii::Kenwood, buf: Vec::new(), fa_digits: 11, data_fails: 0, rx_b: false, ft710: None, ft991: None, wait: ASK_WAIT })),
        "yaesu" => Ok(Box::new(AsciiRig { port: open_serial(cfg)?, kind: Ascii::Yaesu, buf: Vec::new(), fa_digits: 9, data_fails: 0, rx_b: false, ft710: None, ft991: None, wait: ASK_WAIT })),
        "yaesu-old" => Ok(Box::new(YaesuOld::new(open_serial(cfg)?))),
        "icom" => Ok(Box::new(IcomRig { port: open_serial(cfg)?, addr: cfg.civ_addr, data_fails: 0 })),
        "rigctld" => Ok(Box::new(Rigctld::open(format!("{}:{}", cfg.host, cfg.tcp_port))?)),
        other => Err(msg!("tipo de rádio desconhecido: {0}", other)),
    }
}

// ---------------------------------------------------------------- laço e comandos

pub(crate) enum Cmd {
    /// Pedido de outro programa (rádio compartilhado): responde quando termina.
    Net(Net),
    SetFreq(u64),
    SetMode(String),
    /// CW pelo rádio: `line` vazio = texto pelo CAT; "dtr"/"rts" = chaveia a linha da porta do CAT.
    SendCw { text: String, wpm: u32, line: String },
    StopCw,
    /// Ajuste do painel do rádio (ver panel.rs).
    Panel(String, i32),
    /// PTT: `line` "cat", "dtr" ou "rts". `who` = quem pediu: 0 é a voz do Papa Yankee Logger e KEY a tecla de PTT; os outros
    /// programas têm um número cada.
    Ptt { on: bool, line: String, who: u64 },
}

/// A tecla de PTT do Papa Yankee Logger. É outra dona, separada da voz: soltar a tecla não corta a mensagem, nem o contrário.
pub(crate) const KEY: u64 = u64::MAX;

/// Avisos para a tela (evento, dados). Assim o laço roda também nos testes, sem janela.
type Events<'a> = &'a (dyn Fn(&str, Value) + Send + Sync);

/// Divide o CW em pedaços que o rádio aceita por vez, sem cortar palavra. Cada pedaço vai com um
/// espaço no fim, que também conta no limite do rádio.
pub(crate) fn cw_chunks(text: &str, max: usize) -> Vec<String> {
    let room = max.saturating_sub(1).max(1);
    let mut out: Vec<String> = Vec::new();
    for w in text.split_whitespace() {
        // palavra maior que o limite: vai em partes
        let letters: Vec<char> = w.chars().collect();
        for part in letters.chunks(room) {
            match out.last_mut() {
                Some(c) if c.chars().count() + 1 + part.len() <= room => {
                    c.push(' ');
                    c.extend(part);
                }
                _ => out.push(part.iter().collect()),
            }
        }
    }
    out
}

/// O que sobrou na fila enquanto o rádio estava fora: nada disso vale mais quando ele volta
/// (apertaria o PTT, mudaria a frequência ou tocaria CW sozinho), só soltar o PTT.
/// Devolve as linhas a soltar e se havia CW.
fn drop_stale(rx: &Receiver<Cmd>) -> (Vec<String>, bool) {
    let (mut release, mut cw) = (Vec::new(), false);
    while let Ok(cmd) = rx.try_recv() {
        match cmd {
            Cmd::Ptt { on: false, line, .. } => release.push(line),
            Cmd::SendCw { .. } => cw = true,
            // sem resposta, quem pediu recebe erro; soltar o PTT fica anotado, mas ainda não foi feito
            Cmd::Net(n) => {
                if let Cmd::Ptt { on: false, line, .. } = *n.cmd {
                    release.push(line);
                    let _ = n.done.send(Err(msg!("o rádio não está respondendo pelo CAT")));
                }
            }
            _ => {}
        }
    }
    (release, cw)
}

/// Toca o CW pelo rádio, no laço do CAT (que tem a porta aberta). Para com StopCw.
/// O que chega enquanto toca (outra mensagem, frequência, PTT) vai para `later`: antes se perdia.
/// `key_held`: a tecla de PTT está apertada; soltá-la para o CW na hora, em vez de esperar o fim do texto.
#[allow(clippy::too_many_arguments)]
fn rig_cw(ev: Events, rig: &mut Box<dyn Rig>, rx: &Receiver<Cmd>, stop: &AtomicBool, later: &mut VecDeque<Cmd>, key_held: bool, text: &str, wpm: u32, line: &str) {
    use crate::keyer::{duration_ms, play, KeyerState};
    let emit = |busy: bool, error: Option<String>| {
        ev("keyer-state", json!(KeyerState { connected: true, busy, wpm, version: 0, error }));
    };
    emit(true, None);
    let mut stopped = false;
    let mut abort = || {
        while !stopped {
            match rx.try_recv() {
                Ok(Cmd::StopCw) => {
                    stopped = true;
                    later.retain(|c| !matches!(c, Cmd::SendCw { .. })); // parar cala também as da fila
                }
                Ok(c) => {
                    if key_held && is_key_off(&c) {
                        stopped = true;
                        later.retain(|c| !matches!(c, Cmd::SendCw { .. }));
                    }
                    later.push_back(c);
                }
                Err(_) => break,
            }
        }
        stopped || stop.load(Ordering::Relaxed)
    };
    let result: Result<(), String> = if line == "dtr" || line == "rts" {
        let rts = line == "rts";
        let mut err = None;
        let mut key = |on: bool| {
            if let Err(e) = rig.key_line(rts, on) {
                err.get_or_insert(e);
            }
        };
        play(text, wpm, &mut key, &mut abort);
        err.map_or(Ok(()), Err)
    } else {
        let max = rig.cw_max();
        if max == 0 {
            rig.send_cw(text, wpm)
        } else {
            let mut r = Ok(());
            'all: for c in cw_chunks(text, max) {
                if let Err(e) = rig.send_cw(&format!("{c} "), wpm) {
                    r = Err(e);
                    break;
                }
                let end = Instant::now() + Duration::from_millis(duration_ms(&c, wpm));
                while Instant::now() < end {
                    if abort() {
                        let _ = rig.stop_cw();
                        break 'all;
                    }
                    std::thread::sleep(Duration::from_millis(20));
                }
            }
            r
        }
    };
    // outra mensagem na fila: continua ocupado (o {LOG} só grava depois da última)
    let err = result.err();
    if err.is_some() || !later.iter().any(|c| matches!(c, Cmd::SendCw { .. })) {
        later.retain(|c| !matches!(c, Cmd::SendCw { .. }));
        emit(false, err);
    }
}

struct Running {
    stop: Arc<AtomicBool>,
    /// O rádio está respondendo agora.
    live: Arc<AtomicBool>,
    tx: Sender<Cmd>,
    join: Option<JoinHandle<()>>,
    server: Option<JoinHandle<()>>,
    shared: Arc<Shared>,
}

impl Running {
    /// Só vai para a fila com o rádio respondendo: senão o comando sairia sozinho quando ele voltasse.
    fn send_live(&self, cmd: Cmd) -> Result<(), String> {
        if !self.live.load(Ordering::Relaxed) {
            return Err(msg!("o rádio não está respondendo pelo CAT"));
        }
        self.tx.send(cmd).map_err(|e| e.to_string())
    }

    /// Põe na fila e devolve a espera pelo resultado. Soltar o PTT vale mesmo com o rádio fora do ar.
    fn ask(&self, cmd: Cmd, wait: Duration) -> Result<impl FnOnce() -> Result<(), String>, String> {
        let undo = if let Cmd::Ptt { on: true, line, who } = &cmd { Some(Cmd::Ptt { on: false, line: line.clone(), who: *who }) } else { None };
        let off = matches!(cmd, Cmd::Ptt { on: false, .. });
        let (done, back) = mpsc::channel();
        let gone = Arc::new(AtomicBool::new(false));
        let net = Cmd::Net(Net { cmd: Box::new(cmd), done, gone: gone.clone(), ui: true, at: Instant::now() });
        if off {
            self.tx.send(net).map_err(|e| e.to_string())?;
        } else {
            self.send_live(net)?;
        }
        let tx = self.tx.clone();
        Ok(move || match back.recv_timeout(wait) {
            Ok(r) => r,
            Err(mpsc::RecvTimeoutError::Disconnected) => Err(msg!("o rádio não está respondendo pelo CAT")),
            Err(mpsc::RecvTimeoutError::Timeout) => {
                gone.store(true, Ordering::Relaxed);
                // o laço pode ter começado a apertar bem agora: quem pediu já desistiu, então solta
                if let Some(c) = undo {
                    let _ = tx.send(c);
                }
                Err(msg!("o rádio demorou a responder"))
            }
        })
    }
}

#[derive(Default)]
pub struct RigManager(Mutex<Option<Running>>);

fn set_ptt(rig: &mut Box<dyn Rig>, line: &str, on: bool) -> Result<(), String> {
    match line {
        "dtr" => rig.key_line(false, on),
        "rts" => rig.key_line(true, on),
        _ => rig.ptt(on),
    }
}

fn is_key_off(c: &Cmd) -> bool {
    match c {
        Cmd::Ptt { on: false, who: KEY, .. } => true,
        Cmd::Net(n) => is_key_off(&n.cmd),
        _ => false,
    }
}

/// PTT que o rádio ainda não soltou. `left` = tentativas que faltam; `None` = até soltar.
struct Pending {
    line: String,
    left: Option<u32>,
    /// O apertar e o soltar falharam os dois: não se sabe se o rádio está transmitindo.
    doubt: bool,
}

/// Quem está transmitindo, em que linha, e o que falta soltar. Só um transmite de cada vez, e só quem
/// apertou solta: o "T 0" que um segundo programa manda ao abrir não corta a transmissão do primeiro.
#[derive(Default)]
struct PttDesk {
    keyed: Vec<(String, u64)>,
    pending: Vec<Pending>,
    /// Desde quando está apertado.
    since: Option<Instant>,
}

impl PttDesk {
    fn on_air(&self) -> bool {
        !self.keyed.is_empty() || !self.pending.is_empty()
    }

    fn hold(&mut self, line: String, left: Option<u32>) {
        match self.pending.iter_mut().find(|p| p.line == line) {
            Some(p) if left.is_none() => p.left = None,
            Some(_) => {}
            None => self.pending.push(Pending { line, left, doubt: false }),
        }
    }

    fn set(&mut self, rig: &mut Box<dyn Rig>, line: String, on: bool, who: u64) -> Result<(), String> {
        let other = self.keyed.iter().any(|k| k.1 != who);
        if on {
            if !self.pending.is_empty() {
                return Err(msg!("o rádio ainda não soltou o PTT de antes"));
            }
            if other {
                return Err(msg!("outro programa já está transmitindo"));
            }
            let r = set_ptt(rig, &line, true);
            if r.is_ok() {
                if self.keyed.is_empty() {
                    self.since = Some(Instant::now());
                }
                if !self.keyed.iter().any(|k| k.0 == line) {
                    self.keyed.push((line, who));
                }
            } else if set_ptt(rig, &line, false).is_err() {
                // a resposta pode ter se perdido com o rádio já transmitindo
                self.hold(line.clone(), Some(20));
                if let Some(p) = self.pending.iter_mut().find(|p| p.line == line) {
                    p.doubt = true;
                }
            }
            return r;
        }
        if other {
            return Ok(());
        }
        let was = self.keyed.iter().any(|k| k.0 == line);
        self.keyed.retain(|k| k.0 != line);
        let r = set_ptt(rig, &line, false);
        if r.is_ok() {
            self.pending.retain(|p| p.line != line);
        } else if was {
            self.hold(line, None);
        }
        r
    }

    /// O CW não pode sair agora? A tecla de PTT do próprio operador não impede.
    fn blocks_cw(&self) -> bool {
        !self.pending.is_empty() || self.keyed.iter().any(|k| k.1 != KEY)
    }

    /// Outro programa transmite há mais de `max`: travou, e a conexão aberta não deixa perceber. Solta por ele.
    /// `true` = cortou.
    fn expire(&mut self, rig: &mut Box<dyn Rig>, max: Duration) -> bool {
        let net: Vec<_> = self.keyed.iter().filter(|k| k.1 != 0 && k.1 != KEY).cloned().collect();
        if max.is_zero() || net.is_empty() || self.since.is_none_or(|t| t.elapsed() < max) {
            return false;
        }
        for (line, who) in net {
            let _ = self.set(rig, line, false, who); // se o rádio recusar, fica anotado e é repetido
        }
        true
    }

    /// Tenta de novo soltar o que ficou preso. `Some(true)` = soltou tudo agora; `Some(false)` = desistiu sem saber
    /// se o rádio está transmitindo.
    fn retry(&mut self, rig: &mut Box<dyn Rig>) -> Option<bool> {
        if self.pending.is_empty() {
            return None;
        }
        let mut gave_up = false;
        self.pending.retain_mut(|p| {
            if set_ptt(rig, &p.line, false).is_ok() {
                return false;
            }
            if let Some(n) = &mut p.left {
                *n = n.saturating_sub(1);
            }
            gave_up |= p.left == Some(0) && p.doubt;
            p.left != Some(0)
        });
        if gave_up {
            Some(false)
        } else {
            self.pending.is_empty().then_some(true)
        }
    }

    /// O laço vai fechar a porta: solta tudo o que está apertado. O que foi apertado continua anotado, porque
    /// a ordem pode ter ido para um cabo já solto; é repetida quando o rádio voltar.
    fn close(&mut self, rig: &mut Box<dyn Rig>, queued: Vec<String>) -> Option<Result<(), String>> {
        for l in queued {
            self.hold(l, Some(5));
        }
        for (l, _) in std::mem::take(&mut self.keyed) {
            self.hold(l, None);
        }
        let mut out = None;
        for p in &self.pending {
            let mut r = Err(String::new());
            for i in 0..3 {
                if i > 0 {
                    std::thread::sleep(Duration::from_millis(100));
                }
                r = set_ptt(rig, &p.line, false);
                if r.is_ok() {
                    break;
                }
            }
            if !matches!(out, Some(Err(_))) {
                out = Some(r);
            }
        }
        out
    }
}

/// Troca pedida por outro programa que o rádio ainda não mostrou: trocando de banda ele fica mudo, e às vezes
/// perde a ordem (os Yaesu e Kenwood não confirmam). Enquanto durar, a espera é curta e a ordem é repetida (0.49.1).
struct Wanted {
    hz: Option<u64>,
    mode: Option<String>,
    /// O que o rádio mostrava antes: se ainda mostra, a ordem se perdeu. Outro valor é o rádio ou o operador que escolheu.
    old_hz: Vec<u64>,
    old_mode: Vec<String>,
    /// Quando o pedido chegou e quanto esperou para sair pela porta.
    at: Instant,
    queue_ms: u64,
    until: Instant,
    again: u8,
}

/// Quanto se insiste numa troca, e quantas vezes a ordem é repetida.
const WANTED_MAX: Duration = Duration::from_secs(6);
const WANTED_AGAIN: u8 = 2;

impl Wanted {
    /// O que o rádio mostrou agora resolve o pedido? `false` = ainda mostra o de antes.
    fn done(&self, hz: u64, mode: &str) -> bool {
        let f = self.hz.is_none_or(|w| w == hz || !self.old_hz.contains(&hz));
        let m = self.mode.as_ref().is_none_or(|w| w == mode || !self.old_mode.iter().any(|o| o == mode));
        f && m
    }
    /// Manda outra vez o que ainda não pegou.
    fn repeat(&mut self, rig: &mut Box<dyn Rig>, hz: u64, mode: &str) {
        self.again += 1;
        if let Some(w) = self.hz.filter(|w| *w != hz) {
            let _ = rig.set_freq(w);
        }
        if let Some(w) = self.mode.as_ref().filter(|w| *w != mode) {
            let _ = rig.set_mode(w);
        }
    }
    /// Quanto demorou, para a tela de Configurações → Rádio.
    fn report(&self, ok: bool) -> Value {
        json!({ "hz": self.hz, "queueMs": self.queue_ms, "ms": self.at.elapsed().as_millis() as u64, "again": self.again, "ok": ok })
    }
}

/// Troca a frequência ou o modo e conta ao servidor o que o rádio passou a mostrar: o outro programa
/// pergunta logo em seguida, e a leitura de antes diria o valor velho. `blind` = o rádio não confirma ordens, e
/// `wanted` guarda a que ele ainda não mostrou.
fn set_and_check(rig: &mut Box<dyn Rig>, cmd: &Cmd, sh: &Shared, at: Instant, blind: bool, wanted: &mut Option<Wanted>, ev: Events) -> Result<(), String> {
    let mut st = sh.state.lock().unwrap().clone();
    let queue_ms = at.elapsed().as_millis() as u64;
    match cmd {
        Cmd::SetFreq(hz) => rig.set_freq(*hz)?,
        Cmd::SetMode(m) => rig.set_mode(m)?,
        _ => return Ok(()),
    }
    let (old_hz, old_mode) = (st.freq_hz, st.mode.clone());
    let moved = match cmd {
        Cmd::SetFreq(hz) => *hz != old_hz,
        Cmd::SetMode(m) => *m != old_mode,
        _ => false,
    };
    // vale o pedido até o rádio mostrar o que fez
    match cmd {
        Cmd::SetFreq(hz) => st.freq_hz = *hz,
        Cmd::SetMode(m) => st.mode = m.clone(),
        _ => {}
    }
    // a leitura simples é a do VFO A: recebendo no B, fica o pedido até a próxima volta do laço
    if st.rx_vfo == "B" {
        sh.set(&st);
        return Ok(());
    }
    let waiting = wanted.is_some();
    let mut w = wanted.take().unwrap_or(Wanted { hz: None, mode: None, old_hz: vec![], old_mode: vec![], at, queue_ms, until: at, again: 0 });
    match cmd {
        Cmd::SetFreq(hz) => {
            (w.hz, w.at, w.queue_ms) = (Some(*hz), at, queue_ms);
            w.old_hz.retain(|o| o != hz);
            if moved {
                w.old_hz.push(old_hz);
            }
        }
        Cmd::SetMode(m) => {
            w.mode = Some(m.clone());
            w.old_mode.retain(|o| o != m);
            if moved {
                w.old_mode.push(old_mode);
            }
        }
        _ => {}
    }
    (w.until, w.again) = (Instant::now() + WANTED_MAX, 0);
    // já se sabe que o rádio está mudo: a ordem saiu, e quem pediu não espera por ele
    if waiting {
        sh.set(&st);
        *wanted = Some(w);
        return Ok(());
    }
    for turn in 0..3 {
        let Ok((hz, mode)) = rig.read_soon() else { break };
        if w.done(hz, &mode) || !blind && turn > 0 {
            (st.freq_hz, st.mode) = (hz, mode);
            sh.set(&st);
            if moved && w.hz.is_some() {
                ev("rig-change", w.report(true));
            }
            return Ok(());
        }
        // ainda o de antes: dá um tempo, e na segunda vez repete a ordem
        if turn == 1 {
            w.repeat(rig, hz, &mode);
        }
        std::thread::sleep(Duration::from_millis(60));
    }
    sh.set(&st);
    *wanted = Some(w);
    Ok(())
}

/// Quanto se espera pela ordem seguinte do outro programa antes de voltar à leitura de rotina.
const NEXT_ORDER: Duration = Duration::from_millis(120);

fn run_loop(ev: Events, cfg: RigConfig, stop: Arc<AtomicBool>, live: Arc<AtomicBool>, rx: Receiver<Cmd>, sh: Arc<Shared>) {
    let mut last = RigState::default();
    let mut last_emit = Instant::now() - Duration::from_secs(10);
    let mut emit = |st: RigState, force: bool| {
        if st.connected && st.freq_hz > 0 {
            sh.set(&st);
        }
        if force || st != last || last_emit.elapsed() > Duration::from_secs(5) {
            ev("rig-state", json!(st));
            last = st;
            last_emit = Instant::now();
        }
    };
    // vale também entre uma queda e outra: o rádio pode ter caído transmitindo
    let mut desk = PttDesk::default();
    while !stop.load(Ordering::Relaxed) {
        let mut rig = match open_rig(&cfg) {
            Ok(r) => r,
            Err(e) => {
                emit(RigState { error: Some(e), ..Default::default() }, false);
                sleep_until_stop(&stop, Duration::from_secs(3));
                continue;
            }
        };
        let mut fails = 0;
        // Se o rádio não responde ao split uma vez, não perguntamos de novo
        // (evita esperar a resposta que não vem a cada leitura).
        let mut split_ok = true;
        let mut vfos_ok = true;
        let mut vfo_fails = 0;
        let mut later: VecDeque<Cmd> = VecDeque::new();
        let mut panel = Panel::default();
        let mut meters = Meters::default();
        let mut wanted: Option<Wanted> = None;
        let blind = matches!(cfg.kind.as_str(), "yaesu" | "kenwood");
        // com PTT por soltar, não espera o intervalo inteiro
        let pause = |d: &PttDesk| Duration::from_millis(if d.pending.is_empty() { cfg.poll_ms.clamp(200, 5000) } else { 200 });
        while !stop.load(Ordering::Relaxed) {
            if !live.load(Ordering::Relaxed) {
                let (lines, cw) = drop_stale(&rx);
                for l in lines {
                    desk.hold(l, Some(5));
                }
                if cw {
                    let error = Some(msg!("o rádio não está respondendo pelo CAT"));
                    ev("keyer-state", json!(crate::keyer::KeyerState { connected: true, busy: false, wpm: 0, version: 0, error }));
                }
            }
            while let Some(cmd) = later.pop_front().or_else(|| rx.try_recv().ok()) {
                // de outro programa: faz e responde, sem aviso de erro na tela
                let (cmd, done) = match cmd {
                    Cmd::Net(n) => {
                        let off = matches!(*n.cmd, Cmd::Ptt { on: false, .. });
                        if n.gone.load(Ordering::Relaxed) && !off {
                            continue;
                        }
                        if !n.ui && !matches!(*n.cmd, Cmd::Ptt { .. }) {
                            let _ = n.done.send(set_and_check(&mut rig, &n.cmd, &sh, n.at, blind, &mut wanted, ev));
                            // o outro programa manda a ordem seguinte (o modo, o split) assim que recebe esta resposta:
                            // começar a leitura de rotina agora faria essa ordem esperar por ela (0.49.1)
                            if later.is_empty() {
                                wait_cmd(&rx, &mut later, &stop, NEXT_ORDER);
                            }
                            continue;
                        }
                        (*n.cmd, Some(n.done))
                    }
                    c => (c, None),
                };
                if matches!(cmd, Cmd::SetFreq(_) | Cmd::SetMode(_)) {
                    wanted = None; // o operador mandou outra coisa pela tela
                }
                match cmd {
                    Cmd::Net(_) => {}
                    Cmd::SetFreq(hz) => {
                        let r = rig.set_freq(hz);
                        if let Some(d) = done {
                            let _ = d.send(r.clone());
                        }
                        if let Err(e) = r {
                            emit(RigState { connected: true, error: Some(e), ..Default::default() }, true);
                        }
                    }
                    Cmd::SetMode(m) => {
                        let r = rig.set_mode(&m);
                        if let Some(d) = done {
                            let _ = d.send(r.clone());
                        }
                        if let Err(e) = r {
                            emit(RigState { connected: true, error: Some(e), ..Default::default() }, true);
                        }
                    }
                    Cmd::SendCw { .. } if desk.blocks_cw() => {
                        later.retain(|c| !matches!(c, Cmd::SendCw { .. }));
                        let error = Some(msg!("o rádio já está transmitindo: o CW não saiu"));
                        ev("keyer-state", json!(crate::keyer::KeyerState { connected: true, busy: false, wpm: 0, version: 0, error }));
                    }
                    Cmd::SendCw { text, wpm, line } => rig_cw(ev, &mut rig, &rx, &stop, &mut later, !desk.keyed.is_empty(), &text, wpm, &line),
                    Cmd::StopCw => {
                        let _ = rig.stop_cw();
                    }
                    Cmd::Panel(name, v) => {
                        let r = if desk.on_air() || !desk.pending.is_empty() {
                            Err(msg!("o rádio está transmitindo: mude o ajuste em RX"))
                        } else {
                            knob(&name).and_then(|k| rig.panel_set(k, v).map(|got| ev("rig-panel", json!(panel.confirm(k.name, got)))))
                        };
                        if let Some(d) = done {
                            let _ = d.send(r);
                        }
                    }
                    Cmd::Ptt { on, line, who } => {
                        let r = desk.set(&mut rig, line, on, who);
                        sh.ptt.store(desk.on_air(), Ordering::Relaxed);
                        if let Some(d) = done {
                            let _ = d.send(r.clone());
                        }
                        ev("rig-ptt", json!(PttState { on: desk.on_air(), error: r.err(), warn: false }));
                    }
                }
            }
            // trocando de banda: só a leitura curta, sem contar o silêncio como queda nem ler o resto
            if let Some(mut w) = wanted.take_if(|w| !desk.on_air() || Instant::now() >= w.until) {
                let now = rig.read_soon();
                let late = Instant::now() >= w.until;
                match now {
                    Ok((hz, mode)) if w.done(hz, &mode) => {
                        if w.hz.is_some() {
                            ev("rig-change", w.report(true));
                        }
                    }
                    Ok((hz, mode)) if !late && blind && w.again < WANTED_AGAIN => {
                        w.repeat(&mut rig, hz, &mode);
                        wanted = Some(w);
                    }
                    Err(_) if !late => wanted = Some(w),
                    // desistiu: daqui em diante vale o que o rádio diz
                    _ => {
                        if w.hz.is_some() {
                            ev("rig-change", w.report(false));
                        }
                    }
                }
                if wanted.is_some() {
                    wait_cmd(&rx, &mut later, &stop, Duration::from_millis(100));
                    continue;
                }
            }
            match rig.read() {
                Ok((hz, mode)) => {
                    fails = 0;
                    if desk.expire(&mut rig, Duration::from_secs(cfg.share_max_min as u64 * 60)) {
                        let error = Some(msg!("outro programa transmitiu por mais de {0} minutos sem parar: soltei o PTT. Confira esse programa e o rádio", cfg.share_max_min));
                        ev("rig-ptt", json!(PttState { on: desk.on_air(), error, warn: true }));
                    }
                    match desk.retry(&mut rig) {
                        Some(true) => ev("rig-ptt", json!(PttState { on: false, error: None, warn: false })),
                        Some(false) => {
                            let error = Some(msg!("o rádio não confirmou que parou de transmitir: confira se ele está em RX"));
                            ev("rig-ptt", json!(PttState { on: desk.on_air(), error, warn: true }));
                        }
                        None => {}
                    }
                    sh.ptt.store(desk.on_air(), Ordering::Relaxed);
                    live.store(true, Ordering::Relaxed);
                    if vfos_ok {
                        match rig.read_vfos(hz) {
                            Ok(v) => {
                                vfo_fails = 0;
                                emit(v.into_state(mode), false);
                                panel_turn(ev, &mut rig, &desk, &sh, &mut panel);
                                wait_metering(ev, &mut rig, &desk, &sh, &mut meters, (&rx, &mut later, &stop), pause(&desk));
                                continue;
                            }
                            Err(_) => {
                                // uma resposta perdida não é falta de suporte: só desiste depois de 3 seguidas
                                vfo_fails += 1;
                                vfos_ok = vfo_fails < 3;
                            }
                        }
                    }
                    let mut tx_hz = 0;
                    if split_ok {
                        match rig.read_split() {
                            Ok(tx) => tx_hz = tx.unwrap_or(0),
                            Err(_) => split_ok = false,
                        }
                    }
                    // Sem leitura do VFO B: o B só aparece quando o split diz onde transmite.
                    emit(Vfos { a: hz, b: tx_hz, rx_b: false, tx_b: tx_hz > 0 }.into_state(mode), false);
                    panel_turn(ev, &mut rig, &desk, &sh, &mut panel);
                    wait_metering(ev, &mut rig, &desk, &sh, &mut meters, (&rx, &mut later, &stop), pause(&desk));
                    continue;
                }
                Err(e) => {
                    fails += 1;
                    if fails >= 3 {
                        emit(RigState { error: Some(e), ..Default::default() }, false);
                        break; // reabre a porta
                    }
                }
            }
            wait_cmd(&rx, &mut later, &stop, pause(&desk));
        }
        live.store(false, Ordering::Relaxed);
        sh.ptt.store(false, Ordering::Relaxed);
        let mut queued = Vec::new();
        while let Some(cmd) = later.pop_front().or_else(|| rx.try_recv().ok()) {
            let cmd = if let Cmd::Net(n) = cmd { *n.cmd } else { cmd };
            if let Cmd::Ptt { on: false, line, .. } = cmd {
                queued.push(line);
            }
        }
        if let Some(r) = desk.close(&mut rig, queued) {
            let error = r.err().map(|e| msg!("não consegui soltar o PTT, confira o rádio: {0}", e));
            let warn = error.is_some();
            ev("rig-ptt", json!(PttState { on: false, error, warn }));
        }
        drop(rig);
        sleep_until_stop(&stop, Duration::from_secs(2));
    }
    ev("rig-state", json!(RigState::default()));
}

/// Lê um pedaço do painel, se ele estiver na tela. Transmitindo, não: a vez é do PTT.
fn panel_turn(ev: Events, rig: &mut Box<dyn Rig>, desk: &PttDesk, sh: &Shared, panel: &mut Panel) {
    if desk.on_air() || !desk.pending.is_empty() {
        return;
    }
    let on = sh.panel.load(Ordering::Relaxed);
    if on && sh.panel_again.swap(false, Ordering::Relaxed) {
        panel.resend();
    }
    let ok = if on && panel.view.supported.is_none() { rig.panel_ok() } else { None };
    if let Some(v) = panel.step(on, &mut |k| rig.panel_get(k), &mut || ok) {
        ev("rig-panel", json!(v));
    }
}

/// De quanto em quanto tempo os medidores são lidos.
const METER_EVERY: Duration = Duration::from_millis(250);

/// A espera entre duas leituras do rádio, lendo os medidores se eles estiverem na tela, também em transmissão.
/// Um comando que chega (o PTT do WSJT-X) espera no máximo uma pergunta, uns 20 ms.
fn wait_metering(ev: Events, rig: &mut Box<dyn Rig>, desk: &PttDesk, sh: &Shared, meters: &mut Meters, (rx, later, stop): (&Receiver<Cmd>, &mut VecDeque<Cmd>, &AtomicBool), d: Duration) {
    let end = Instant::now() + d;
    let have = |later: &mut VecDeque<Cmd>| {
        if later.is_empty() {
            later.extend(rx.try_recv().ok());
        }
        !later.is_empty() || stop.load(Ordering::Relaxed)
    };
    // com PTT por soltar, a vez é dele
    while sh.meters.load(Ordering::Relaxed) && desk.pending.is_empty() && !have(later) {
        if sh.meters_again.swap(false, Ordering::Relaxed) {
            meters.resend();
        }
        if rig.panel_ok() != Some(true) {
            break;
        }
        if let Some(v) = meters.step(Instant::now(), &mut |c| rig.meter_get(c), &mut || have(later)) {
            ev("rig-meter", json!(v));
        }
        let left = end.saturating_duration_since(Instant::now());
        wait_cmd(rx, later, stop, left.min(METER_EVERY));
        if left <= METER_EVERY {
            return;
        }
    }
    wait_cmd(rx, later, stop, end.saturating_duration_since(Instant::now()));
}

/// Espera a hora da próxima leitura, mas acorda assim que chega um comando: o PTT do WSJT-X e o clique
/// num spot não esperam o intervalo inteiro.
fn wait_cmd(rx: &Receiver<Cmd>, later: &mut VecDeque<Cmd>, stop: &AtomicBool, d: Duration) {
    let end = Instant::now() + d;
    while !stop.load(Ordering::Relaxed) && later.is_empty() {
        let left = end.saturating_duration_since(Instant::now());
        if left.is_zero() {
            return;
        }
        if let Ok(c) = rx.recv_timeout(left.min(Duration::from_millis(50))) {
            later.push_back(c);
        }
    }
}

fn sleep_until_stop(stop: &AtomicBool, d: Duration) {
    let end = Instant::now() + d;
    while Instant::now() < end && !stop.load(Ordering::Relaxed) {
        std::thread::sleep(Duration::from_millis(50));
    }
}

pub(crate) fn stop_running(mgr: &RigManager) {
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

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PortInfo {
    pub name: String,
    /// Nome do cabo/adaptador, ex. "Silicon Labs CP210x ... Enhanced COM Port".
    pub desc: String,
}

#[tauri::command]
pub fn list_serial_ports() -> Vec<PortInfo> {
    let mut v: Vec<PortInfo> = serialport::available_ports()
        .unwrap_or_default()
        .into_iter()
        .map(|p| {
            let desc = match p.port_type {
                serialport::SerialPortType::UsbPort(u) => {
                    let mut d = u.product.unwrap_or_default();
                    if let Some(m) = u.manufacturer {
                        if !d.contains(&m) {
                            d = format!("{m} {d}");
                        }
                    }
                    d.trim().to_string()
                }
                serialport::SerialPortType::BluetoothPort => "Bluetooth".into(),
                serialport::SerialPortType::PciPort => "Porta da placa".into(),
                serialport::SerialPortType::Unknown => String::new(),
            };
            PortInfo { name: p.port_name, desc }
        })
        .collect();
    v.sort_by(|a, b| {
        let n = |s: &str| s.trim_start_matches("COM").parse::<u32>().unwrap_or(u32::MAX);
        n(&a.name).cmp(&n(&b.name)).then(a.name.cmp(&b.name))
    });
    v
}

/// Abre o rádio, lê frequência e modo uma vez e fecha. Para o botão "Testar conexão".
/// Desliga antes o rádio em uso, porque a porta COM só abre uma vez.
#[tauri::command]
pub async fn rig_test(mgr: State<'_, RigManager>, config: RigConfig) -> Result<RigState, String> {
    stop_running(&mgr);
    tauri::async_runtime::spawn_blocking(move || {
        let mut rig = open_rig(&config)?;
        let mut last = String::new();
        for _ in 0..3 {
            match rig.read() {
                Ok((hz, mode)) => return Ok(Vfos { a: hz, ..Default::default() }.into_state(mode)),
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
pub fn rig_connect(app: AppHandle, mgr: State<'_, RigManager>, config: RigConfig) -> Result<(), String> {
    stop_running(&mgr);
    let stop = Arc::new(AtomicBool::new(false));
    let (tx, rx) = mpsc::channel();
    let s2 = stop.clone();
    let live = Arc::new(AtomicBool::new(false));
    let l2 = live.clone();
    let shared = Arc::new(Shared::default());
    // o rigctld já é um servidor que os outros programas podem usar direto
    let server = if config.share && config.kind != "rigctld" {
        let (tx, sh, l3, s3, app, port) = (tx.clone(), shared.clone(), live.clone(), stop.clone(), app.clone(), config.share_port);
        let notify = Arc::new(move |clients: u32, error: Option<String>| {
            let _ = app.emit("rig-share", ShareState { clients, error });
        });
        std::thread::Builder::new().name("rig-server".into()).spawn(move || run_server(port, tx, sh, l3, s3, notify)).ok()
    } else {
        None
    };
    let sh = shared.clone();
    let join = std::thread::Builder::new()
        .name("rig".into())
        .spawn(move || {
            let ev = |name: &str, v: Value| {
                let _ = app.emit(name, v);
            };
            run_loop(&ev, config, s2, l2, rx, sh)
        })
        .map_err(|e| e.to_string())?;
    *mgr.0.lock().unwrap() = Some(Running { stop, live, tx, join: Some(join), server, shared });
    Ok(())
}

#[tauri::command]
pub fn rig_disconnect(mgr: State<'_, RigManager>) {
    stop_running(&mgr);
}

/// Manda ao laço do CAT e espera o rádio dizer se deu certo (só entrar na fila não é ter sido feito).
fn ask(mgr: &RigManager, cmd: Cmd, wait: Duration) -> Result<impl FnOnce() -> Result<(), String>, String> {
    let g = mgr.0.lock().unwrap();
    let r = g.as_ref().ok_or_else(|| msg!("rádio não conectado"))?;
    r.ask(cmd, wait)
}

async fn done(wait: impl FnOnce() -> Result<(), String> + Send + 'static) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(wait).await.map_err(|e| e.to_string())?
}

/// Frequência e modo podem ter de esperar o fim de uma mensagem de CW.
const WAIT_TUNE: Duration = Duration::from_secs(60);
const WAIT_PTT: Duration = Duration::from_secs(4);
/// Um ajuste atrasado (fim de uma mensagem de CW) não vale mais: o operador já tentou de novo.
const WAIT_PANEL: Duration = Duration::from_secs(8);

#[tauri::command]
pub async fn rig_set_freq(mgr: State<'_, RigManager>, hz: u64) -> Result<(), String> {
    let w = ask(&mgr, Cmd::SetFreq(hz), WAIT_TUNE)?;
    done(w).await
}

/// Muda um ajuste do painel do rádio. O valor confirmado chega pelo evento `rig-panel`.
#[tauri::command]
pub async fn rig_panel_set(mgr: State<'_, RigManager>, knob: String, value: i32) -> Result<(), String> {
    let w = ask(&mgr, Cmd::Panel(knob, value), WAIT_PANEL)?;
    done(w).await
}

/// O painel entrou na tela ou saiu dela.
#[tauri::command]
pub fn rig_panel_watch(mgr: State<'_, RigManager>, on: bool, meters: bool) {
    if let Some(r) = mgr.0.lock().unwrap().as_ref() {
        r.shared.panel_again.store(on, Ordering::Relaxed);
        r.shared.panel.store(on, Ordering::Relaxed);
        r.shared.meters_again.store(on && meters, Ordering::Relaxed);
        r.shared.meters.store(on && meters, Ordering::Relaxed);
    }
}

/// Troca o modo do rádio (LSB, USB, CW, AM, FM, RTTY, DATA-U, DATA-L).
#[tauri::command]
pub async fn rig_set_mode(mgr: State<'_, RigManager>, mode: String) -> Result<(), String> {
    let w = ask(&mgr, Cmd::SetMode(mode), WAIT_TUNE)?;
    done(w).await
}

/// CW pelo rádio do CAT (texto pelo CAT ou linha DTR/RTS da mesma porta).
#[tauri::command]
pub fn rig_send_cw(mgr: State<'_, RigManager>, text: String, wpm: u32, line: String) -> Result<(), String> {
    match mgr.0.lock().unwrap().as_ref() {
        Some(r) => r.send_live(Cmd::SendCw { text, wpm, line }),
        None => Err(msg!("rádio não conectado: o CW pelo CAT precisa do rádio ligado")),
    }
}

/// Rádio compartilhado: quantos programas estão ligados, ou por que a porta não abriu.
#[derive(Serialize, Clone)]
pub struct ShareState {
    pub clients: u32,
    pub error: Option<String>,
}

#[derive(Serialize, Clone)]
pub struct PttState {
    pub on: bool,
    pub error: Option<String>,
    /// Ninguém está esperando esta resposta: o operador precisa ser avisado.
    pub warn: bool,
}

/// Transmitir/receber (mensagens de voz). `line`: "cat", "dtr" ou "rts" da porta do CAT.
#[tauri::command]
pub async fn rig_ptt(mgr: State<'_, RigManager>, on: bool, line: String, key: Option<bool>) -> Result<(), String> {
    if mgr.0.lock().unwrap().is_none() {
        return if on { Err(msg!("rádio não conectado: o PTT precisa do rádio ligado pelo CAT")) } else { Ok(()) };
    }
    let w = ask(&mgr, Cmd::Ptt { on, line, who: if key == Some(true) { KEY } else { 0 } }, WAIT_PTT)?;
    done(w).await
}

#[tauri::command]
pub fn rig_stop_cw(mgr: State<'_, RigManager>) -> Result<(), String> {
    match mgr.0.lock().unwrap().as_ref() {
        Some(r) => r.tx.send(Cmd::StopCw).map_err(|e| e.to_string()),
        None => Ok(()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn modo_data_do_icom_e_da_kenwood() {
        assert_eq!(with_data("USB".into(), true), "DATA-U");
        assert_eq!(with_data("LSB".into(), true), "DATA-L");
        assert_eq!(with_data("USB".into(), false), "USB");
        assert_eq!(with_data("CW".into(), true), "CW");
        assert_eq!(icom_data(&[0x06, 0x01, 0x01]), Some(true));
        assert_eq!(icom_data(&[0x06, 0x00, 0x00]), Some(false));
        assert_eq!(icom_data(&[]), None);
        assert_eq!(icom_data(&[0x05, 0x01]), None);
    }

    #[test]
    fn texto_de_cw_para_o_radio() {
        assert_eq!(cat_text("tu 73 de PR8EP <SK>", true), "TU 73 DE PR8EP ^SK");
        assert_eq!(cat_text("TU 73 <SK>", false), "TU 73 SK");
        assert_eq!(cat_text("A;B#C", false), "ABC");
        assert_eq!(cat_text("(X)", true), "(X)");
        assert_eq!(cat_text("(X)", false), "X");
    }

    #[test]
    fn rigctld_por_nome() {
        let l = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let p = l.local_addr().unwrap().port();
        assert!(connect_host(&format!("localhost:{p}")).is_ok());
        assert!(connect_host(&format!("127.0.0.1:{p}")).is_ok());
        assert!(connect_host("sem porta").is_err());
    }

    #[test]
    fn comandos_de_modo() {
        assert_eq!(yaesu_mode_cmd("USB").as_deref(), Some("MD02;"));
        assert_eq!(yaesu_mode_cmd("DATA-U").as_deref(), Some("MD0C;"));
        assert_eq!(yaesu_mode_cmd("CW").as_deref(), Some("MD03;"));
        assert_eq!(kenwood_mode_cmd("LSB").as_deref(), Some("MD1;DA0;"));
        assert_eq!(kenwood_mode_cmd("DATA-U").as_deref(), Some("MD2;DA1;"));
        assert_eq!(kenwood_mode_cmd("CW").as_deref(), Some("MD3;"));
        assert_eq!(icom_mode_code("DATA-U"), Some((0x01, true)));
        assert_eq!(icom_mode_code("USB"), Some((0x01, false)));
        assert_eq!(yaesu_old_mode_code("DATA-U"), Some(0x0A));
        assert_eq!(hamlib_mode_name("DATA-U"), Some("PKTUSB"));
        assert_eq!(yaesu_mode_cmd("DV"), None);
        // ida e volta com a leitura do modo
        for m in ["LSB", "USB", "CW", "FM", "AM", "RTTY", "DATA-U", "DATA-L"] {
            let c = yaesu_mode_cmd(m).unwrap();
            assert_eq!(yaesu_mode(&c[3..c.len() - 1]), m);
            assert_eq!(hamlib_mode(hamlib_mode_name(m).unwrap()), m);
        }
    }

    #[test]
    fn ptt_ascii() {
        assert_eq!(ascii_ptt(true, true), "TX;");
        assert_eq!(ascii_ptt(true, false), "RX;");
        assert_eq!(ascii_ptt(false, true), "TX1;");
        assert_eq!(ascii_ptt(false, false), "TX0;");
    }

    #[test]
    fn velocidade_cw_icom() {
        assert_eq!(icom_wpm(6), [0x00, 0x00]);
        assert_eq!(icom_wpm(48), [0x02, 0x55]);
        assert_eq!(icom_wpm(27), [0x01, 0x28]);
    }

    #[test]
    fn frequencia_kenwood_e_yaesu() {
        assert_eq!(parse_fa("FA00014074000;"), Some(14_074_000));
        assert_eq!(parse_fa("FA014074000;"), Some(14_074_000));
        assert_eq!(parse_fa("FA;"), None);
    }

    #[test]
    fn digitos_da_frequencia() {
        assert_eq!(fa_digit_count("FA14074000;"), 8);
        assert_eq!(fa_digit_count("FA014074000;"), 9);
        assert_eq!(fa_command(false, 8, 7_074_000, false), "FA07074000;");
        assert_eq!(fa_command(false, 9, 7_074_000, false), "FA007074000;");
        assert_eq!(fa_command(true, 11, 7_074_000, false), "FA00007074000;");
        // recebendo no VFO B, o spot vai para o B
        assert_eq!(fa_command(true, 11, 7_074_000, true), "FB00007074000;");
    }

    #[test]
    fn vfo_do_split() {
        assert_eq!(ascii_vfo("FT0;", "FT"), Ok(false));
        assert_eq!(ascii_vfo("FT1;", "FT"), Ok(true));
        assert!(ascii_vfo("FT2;", "FT").is_err());
        assert_eq!(parse_fa("FB014077000;"), Some(14_077_000));
    }

    #[test]
    fn dois_vfos() {
        // sem split: recebe e transmite no A
        let s = Vfos { a: 14_074_000, b: 7_074_000, rx_b: false, tx_b: false }.into_state("USB".into());
        assert_eq!((s.freq_hz, s.tx_hz, s.vfo_a_hz, s.vfo_b_hz), (14_074_000, 0, 14_074_000, 7_074_000));
        assert_eq!((s.rx_vfo.as_str(), s.tx_vfo.as_str()), ("A", "A"));
        // split: recebe no A, transmite no B
        let s = Vfos { a: 14_195_000, b: 14_200_000, rx_b: false, tx_b: true }.into_state("USB".into());
        assert_eq!((s.freq_hz, s.tx_hz), (14_195_000, 14_200_000));
        // Kenwood recebendo no B
        let s = Vfos { a: 14_074_000, b: 21_074_000, rx_b: true, tx_b: true }.into_state("USB".into());
        assert_eq!((s.freq_hz, s.tx_hz, s.rx_vfo.as_str()), (21_074_000, 0, "B"));
        // rádio sem VFO B (FT-897): B = 0, sem split
        let s = Vfos { a: 7_074_000, ..Default::default() }.into_state("USB".into());
        assert_eq!((s.freq_hz, s.tx_hz, s.vfo_b_hz), (7_074_000, 0, 0));
    }

    #[test]
    fn modos_texto() {
        assert_eq!(kenwood_mode("2"), "USB");
        assert_eq!(kenwood_mode("3"), "CW");
        assert_eq!(yaesu_mode("C"), "DATA-U");
        assert_eq!(yaesu_mode("1"), "LSB");
    }

    #[test]
    fn bcd_icom() {
        // 14.074.000 Hz = 00 40 07 14 00
        assert_eq!(bcd_to_hz(&[0x00, 0x40, 0x07, 0x14, 0x00]), 14_074_000);
        assert_eq!(hz_to_bcd(14_074_000), [0x00, 0x40, 0x07, 0x14, 0x00]);
        assert_eq!(bcd_to_hz(&hz_to_bcd(432_174_500)), 432_174_500);
        // IC-905: a partir de 10 GHz são 6 bytes
        assert_eq!(hz_to_bcd(5_760_100_000).len(), 5);
        assert_eq!(hz_to_bcd(10_368_100_000), [0x00, 0x00, 0x10, 0x68, 0x03, 0x01]);
        assert_eq!(bcd_to_hz(&hz_to_bcd(10_368_100_000)), 10_368_100_000);
        assert!(is_ft991("ID0570;") && is_ft991("ID0670;") && !is_ft991("ID0800;"));
    }

    #[test]
    fn quadros_civ_com_eco() {
        // eco do nosso pedido + resposta do IC-7300 (0x94)
        let buf = [
            0xFE, 0xFE, 0x94, 0xE0, 0x03, 0xFD, // eco
            0xFE, 0xFE, 0xE0, 0x94, 0x03, 0x00, 0x40, 0x07, 0x14, 0x00, 0xFD,
        ];
        let f = civ_frames(&buf);
        assert_eq!(f.len(), 2);
        assert_eq!(f[1][0..3], [0xE0, 0x94, 0x03]);
        assert_eq!(bcd_to_hz(&f[1][3..8]), 14_074_000);
    }

    #[test]
    fn yaesu_antigo_ft897() {
        // 14.074,00 MHz → 01 40 74 00 (unidades de 10 Hz)
        assert_eq!(yaesu_old_bcd_to_hz(&[0x01, 0x40, 0x74, 0x00]), 14_074_000);
        assert_eq!(yaesu_old_hz_to_bcd(14_074_000), [0x01, 0x40, 0x74, 0x00]);
        assert_eq!(yaesu_old_hz_to_bcd(432_174_500), [0x43, 0x21, 0x74, 0x50]);
        assert_eq!(yaesu_old_bcd_to_hz(&yaesu_old_hz_to_bcd(7_074_000)), 7_074_000);
        assert_eq!(yaesu_old_mode(0x01), "USB");
        assert_eq!(yaesu_old_mode(0x0A), "DATA-U");
        assert_eq!(yaesu_old_mode(0x82), "CW");
    }

    #[test]
    fn modos_hamlib() {
        assert_eq!(hamlib_mode("PKTUSB"), "DATA-U");
        assert_eq!(hamlib_mode("CW"), "CW");
    }

    #[test]
    fn cw_cabe_no_limite_do_radio() {
        // um pedaço de 24 letras exatas, mais o espaço do fim, passava do "KY" da Kenwood
        let text = "CQ CQ CQ DE PR8EP/P CQ12 K";
        for max in [24usize, 30, 60] {
            let parts = cw_chunks(text, max);
            assert!(parts.iter().all(|c| format!("{c} ").len() <= max), "{parts:?}");
            assert_eq!(parts.join(" "), text);
        }
        assert_eq!(cw_chunks("ABCDEFGH", 5), ["ABCD", "EFGH"]);
        assert!(cw_chunks("  ", 24).is_empty());
    }

    #[test]
    fn fila_com_o_radio_fora_nao_volta() {
        let (tx, rx) = mpsc::channel();
        let live = Arc::new(AtomicBool::new(false));
        let r = Running { stop: Arc::new(AtomicBool::new(false)), live: live.clone(), tx, join: None, server: None, shared: Default::default() };
        assert!(r.send_live(Cmd::Ptt { on: true, line: "cat".into(), who: 0 }).is_err());
        assert!(rx.try_recv().is_err());
        live.store(true, Ordering::Relaxed);
        r.send_live(Cmd::Ptt { on: true, line: "rts".into(), who: 0 }).unwrap();
        r.send_live(Cmd::SetFreq(7_000_000)).unwrap();
        r.send_live(Cmd::SendCw { text: "CQ".into(), wpm: 20, line: String::new() }).unwrap();
        r.tx.send(Cmd::Ptt { on: false, line: "rts".into(), who: 0 }).unwrap();
        assert_eq!(drop_stale(&rx), (vec!["rts".to_string()], true));
        assert!(rx.try_recv().is_err());
        assert_eq!(drop_stale(&rx), (vec![], false));
    }

    #[test]
    fn rigctld_atrasado_nao_troca_frequencia_por_filtro() {
        let l = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let port = l.local_addr().unwrap().port();
        std::thread::spawn(move || {
            for (n, s) in l.incoming().enumerate() {
                let s = s.unwrap();
                let mut w = s.try_clone().unwrap();
                std::thread::spawn(move || {
                    for (i, line) in BufReader::new(s).lines().map_while(Result::ok).enumerate() {
                        if n == 0 && i == 2 {
                            std::thread::sleep(Duration::from_millis(2500));
                        }
                        let r: &[u8] = if line == "f" { b"14074000\n" } else { b"USB\n2400\n" };
                        if w.write_all(r).is_err() {
                            break;
                        }
                    }
                });
            }
        });
        let cfg: RigConfig = serde_json::from_str(&format!(r#"{{"kind":"rigctld","host":"127.0.0.1","tcpPort":{port}}}"#)).unwrap();
        let mut r = open_rig(&cfg).unwrap();
        let good = Ok((14_074_000, "USB".to_string()));
        assert_eq!(r.read(), good);
        assert!(r.read().is_err());
        for _ in 0..4 {
            assert_eq!(r.read(), good);
        }
    }

    /// Prova com programa de verdade: `ZL_PORT=/dev/pts/N ZL_KIND=yaesu ZL_SECS=60 cargo test --lib prova_no_ar -- --ignored --nocapture`,
    /// e o WSJT-X (ou `rigctl -m 2`) em 127.0.0.1:4532.
    #[test]
    #[ignore]
    fn prova_no_ar() {
        let env = |k: &str| std::env::var(k).unwrap_or_default();
        let cfg: RigConfig = serde_json::from_value(json!({ "kind": env("ZL_KIND"), "port": env("ZL_PORT"), "share": true, "sharePort": 4532 })).unwrap();
        let (stop, live, sh) = (Arc::new(AtomicBool::new(false)), Arc::new(AtomicBool::new(false)), Arc::new(Shared::default()));
        let (tx, rx) = mpsc::channel();
        let (sh2, live2, stop2) = (sh.clone(), live.clone(), stop.clone());
        let notify = Arc::new(|n: u32, e: Option<String>| println!("clientes {n} {e:?}"));
        let srv = std::thread::spawn(move || run_server(4532, tx, sh2, live2, stop2, notify));
        let s3 = stop.clone();
        std::thread::spawn(move || {
            std::thread::sleep(Duration::from_secs(env("ZL_SECS").parse().unwrap_or(20)));
            s3.store(true, Ordering::Relaxed);
        });
        let ev = |n: &str, v: Value| println!("{n} {v}");
        run_loop(&ev, cfg, stop, live, rx, sh);
        srv.join().unwrap();
    }

    /// rigctld falso: guarda o que recebeu; `bad(linha, n)` = recusa.
    fn fake(bad: fn(&str, usize) -> bool) -> (RigConfig, Arc<Mutex<Vec<String>>>) {
        let l = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let port = l.local_addr().unwrap().port();
        let log = Arc::new(Mutex::new(Vec::new()));
        let lg = log.clone();
        std::thread::spawn(move || for s in l.incoming() {
            let (s, lg) = (s.unwrap(), lg.clone());
            let mut w = s.try_clone().unwrap();
            std::thread::spawn(move || for line in BufReader::new(s).lines().map_while(Result::ok) {
                let set = line.starts_with(['F', 'M', 'T']);
                let n = { let mut g = lg.lock().unwrap(); let n = g.iter().filter(|x| **x == line).count(); if set { g.push(line.clone()); } n };
                let r = if set { if bad(&line, n) { "RPRT -9\n".into() } else { "RPRT 0\n".to_string() } }
                    else if line == "f" { "14074000\n".into() } else if line == "m" { "USB\n2400\n".into() } else { "RPRT -11\n".into() };
                if w.write_all(r.as_bytes()).is_err() { break; }
            });
        });
        (serde_json::from_str(&format!(r#"{{"kind":"rigctld","host":"127.0.0.1","tcpPort":{port},"pollMs":200}}"#)).unwrap(), log)
    }
    type Ev = Arc<Mutex<Vec<String>>>;
    fn start(cfg: RigConfig, pre: Vec<Cmd>) -> (Running, Ev) {
        let (stop, live, sh) = (Arc::new(AtomicBool::new(false)), Arc::new(AtomicBool::new(false)), Arc::new(Shared::default()));
        let (tx, rx) = mpsc::channel();
        for c in pre { tx.send(c).unwrap(); }
        let ev: Ev = Default::default();
        let (e2, s2, l2) = (ev.clone(), stop.clone(), live.clone());
        let join = std::thread::spawn(move || run_loop(&move |n: &str, v: Value| if n == "rig-ptt" { e2.lock().unwrap().push(v.to_string()) }, cfg, s2, l2, rx, sh));
        (Running { stop, live, tx, join: Some(join), server: None, shared: Default::default() }, ev)
    }
    fn wait_live(r: &Running) { for _ in 0..100 { if r.live.load(Ordering::Relaxed) { return; } std::thread::sleep(Duration::from_millis(30)); } panic!("sem radio") }
    fn end(mut r: Running) { r.stop.store(true, Ordering::Relaxed); r.join.take().unwrap().join().unwrap(); }
    fn cat(on: bool) -> Cmd { Cmd::Ptt { on, line: "cat".into(), who: 0 } }

    fn offs(log: &Mutex<Vec<String>>) -> usize {
        log.lock().unwrap().iter().filter(|x| *x == "T 0").count()
    }
    fn wait_offs(log: &Mutex<Vec<String>>, n: usize) {
        for _ in 0..100 {
            if offs(log) >= n {
                return;
            }
            std::thread::sleep(Duration::from_millis(30));
        }
        panic!("só {} T 0", offs(log));
    }
    fn go(r: &Running, cmd: Cmd) -> Result<(), String> {
        r.ask(cmd, Duration::from_secs(3)).and_then(|w| w())
    }
    fn by(who: u64, on: bool) -> Cmd {
        Cmd::Ptt { on, line: "cat".into(), who }
    }

    #[test]
    fn frequencia_recusada_volta_como_erro() {
        let (cfg, log) = fake(|l, _| l.starts_with('F'));
        let (r, _) = start(cfg, vec![]);
        wait_live(&r);
        assert!(go(&r, Cmd::SetFreq(7_000_000)).is_err());
        assert!(go(&r, Cmd::SetMode("LSB".into())).is_ok());
        end(r);
        assert_eq!(*log.lock().unwrap(), ["F 7000000", "M LSB 0"]);
    }

    /// O rádio recusa soltar duas vezes: o laço insiste sozinho, e até soltar ninguém transmite.
    #[test]
    fn ptt_que_nao_soltou_e_tentado_de_novo() {
        let (cfg, log) = fake(|l, n| l == "T 0" && n < 2);
        let (r, ev) = start(cfg, vec![]);
        wait_live(&r);
        go(&r, cat(true)).unwrap();
        assert!(go(&r, cat(false)).is_err());
        assert!(go(&r, cat(true)).is_err());
        wait_offs(&log, 3);
        std::thread::sleep(Duration::from_millis(700));
        assert_eq!(offs(&log), 3, "soltou: não repete mais");
        go(&r, cat(true)).unwrap();
        go(&r, cat(false)).unwrap();
        end(r);
        assert_eq!(log.lock().unwrap().iter().filter(|x| *x == "T 1").count(), 2);
        assert!(ev.lock().unwrap().iter().any(|e| e.contains("\"on\":true") && !e.contains("\"error\":null")));
    }

    #[test]
    fn soltar_pendente_na_volta_do_radio_insiste() {
        let (cfg, log) = fake(|l, n| l == "T 0" && n == 0);
        let (r, _) = start(cfg, vec![cat(false)]);
        wait_live(&r);
        wait_offs(&log, 2);
        end(r);
    }

    /// Rádio que não aceita PTT pelo CAT: não fica tentando soltar para sempre.
    #[test]
    fn radio_sem_ptt_nao_fica_em_laco() {
        let (cfg, log) = fake(|l, _| l == "T 0");
        let (r, _) = start(cfg, vec![cat(false)]);
        wait_live(&r);
        std::thread::sleep(Duration::from_millis(2500));
        assert_eq!(offs(&log), 5);
        assert!(go(&r, cat(false)).is_err());
        go(&r, cat(true)).unwrap();
        end(r);
    }

    #[test]
    fn so_quem_apertou_solta_o_ptt() {
        let (cfg, log) = fake(|_, _| false);
        let (r, _) = start(cfg, vec![]);
        wait_live(&r);
        go(&r, by(1, true)).unwrap();
        go(&r, by(2, false)).unwrap(); // o segundo programa abre e manda T 0
        go(&r, by(0, false)).unwrap(); // a tela não apertou nada
        assert!(go(&r, by(2, true)).is_err());
        assert!(go(&r, by(0, true)).is_err());
        assert_eq!(offs(&log), 0);
        go(&r, by(1, false)).unwrap();
        assert_eq!(offs(&log), 1);
        go(&r, by(2, true)).unwrap();
        end(r); // fechar o programa solta, seja de quem for
        assert_eq!(*log.lock().unwrap(), ["T 1", "T 0", "T 1", "T 0"]);
    }

    /// Quem pediu desistiu no meio: a ordem de soltar vai atrás.
    #[test]
    fn ptt_que_demorou_e_solto() {
        let (tx, rx) = mpsc::channel();
        let r = Running { stop: Default::default(), live: Arc::new(AtomicBool::new(true)), tx, join: None, server: None, shared: Default::default() };
        assert!(r.ask(cat(true), Duration::from_millis(20)).unwrap()().is_err());
        assert!(matches!(rx.try_recv(), Ok(Cmd::Net(n)) if n.gone.load(Ordering::Relaxed)));
        assert!(matches!(rx.try_recv(), Ok(Cmd::Ptt { on: false, .. })));
    }

    /// Apertar e soltar falharam os dois: depois de insistir, o operador é avisado, em vez de ver "RX" sem mais nada.
    #[test]
    fn ptt_incerto_avisa() {
        let (cfg, log) = fake(|l, _| l.starts_with('T'));
        let (r, ev) = start(cfg, vec![]);
        wait_live(&r);
        assert!(go(&r, cat(true)).is_err());
        wait_offs(&log, 5);
        assert!(!ev.lock().unwrap().iter().any(|e| e.contains("\"warn\":true")));
        for _ in 0..300 {
            if ev.lock().unwrap().iter().any(|e| e.contains("\"warn\":true")) {
                break;
            }
            std::thread::sleep(Duration::from_millis(30));
        }
        let last = ev.lock().unwrap().last().cloned().unwrap();
        assert!(last.contains("\"on\":false") && last.contains("\"warn\":true") && last.contains("confirmou"), "{last}");
        end(r);
    }

    /// A tecla e a voz são donas diferentes: soltar uma não corta a outra.
    #[test]
    fn tecla_e_voz_nao_se_cortam() {
        let (cfg, log) = fake(|_, _| false);
        let (r, _) = start(cfg, vec![]);
        wait_live(&r);
        go(&r, by(0, true)).unwrap(); // mensagem de voz
        assert!(go(&r, by(KEY, true)).is_err());
        go(&r, by(KEY, false)).unwrap();
        assert_eq!(offs(&log), 0);
        go(&r, by(0, false)).unwrap();
        go(&r, by(KEY, true)).unwrap();
        go(&r, by(KEY, false)).unwrap();
        end(r);
        assert_eq!(*log.lock().unwrap(), ["T 1", "T 0", "T 1", "T 0"]);
    }

    /// Programa travado com o PTT apertado e a conexão aberta: o PTT dele é solto; o do operador não.
    #[test]
    fn programa_travado_perde_o_ptt() {
        let (cfg, log) = fake(|_, _| false);
        let mut rig = open_rig(&cfg).unwrap();
        let mut d = PttDesk::default();
        let max = Duration::from_millis(80);
        d.set(&mut rig, "cat".into(), true, 1).unwrap();
        assert!(!d.expire(&mut rig, max));
        assert!(!d.expire(&mut rig, Duration::ZERO), "0 = sem limite");
        std::thread::sleep(max);
        assert!(!d.expire(&mut rig, Duration::ZERO));
        assert!(d.expire(&mut rig, max));
        assert!(!d.on_air() && !d.expire(&mut rig, max));
        assert_eq!(*log.lock().unwrap(), ["T 1", "T 0"]);
        for who in [0, KEY] {
            d.set(&mut rig, "cat".into(), true, who).unwrap();
            std::thread::sleep(max);
            assert!(!d.expire(&mut rig, max));
            d.set(&mut rig, "cat".into(), false, who).unwrap();
        }
    }

    /// Rádio que só anota o CW e o PTT.
    struct CwRig(Arc<Mutex<Vec<String>>>);
    impl Rig for CwRig {
        fn read(&mut self) -> Result<(u64, String), String> { Ok((14_020_000, "CW".into())) }
        fn set_freq(&mut self, _: u64) -> Result<(), String> { Ok(()) }
        fn cw_max(&self) -> usize { 24 }
        fn send_cw(&mut self, t: &str, _: u32) -> Result<(), String> { self.0.lock().unwrap().push(t.trim().into()); Ok(()) }
        fn stop_cw(&mut self) -> Result<(), String> { self.0.lock().unwrap().push("STOP".into()); Ok(()) }
        fn ptt(&mut self, on: bool) -> Result<(), String> { self.0.lock().unwrap().push(format!("T {}", on as u8)); Ok(()) }
    }

    #[test]
    fn cw_espera_o_ptt_dos_outros() {
        let log = Arc::new(Mutex::new(Vec::new()));
        let mut rig: Box<dyn Rig> = Box::new(CwRig(log.clone()));
        let mut d = PttDesk::default();
        for (who, blocked) in [(1, true), (0, true), (KEY, false)] {
            d.set(&mut rig, "cat".into(), true, who).unwrap();
            assert_eq!(d.blocks_cw(), blocked, "{who}");
            d.set(&mut rig, "cat".into(), false, who).unwrap();
            assert!(!d.blocks_cw());
        }
        // soltar a tecla de PTT no meio do CW para na hora; o "T 0" de outro programa não
        let cw = |who: u64, held: bool| {
            log.lock().unwrap().clear();
            let (tx, rx) = mpsc::channel();
            let (done, _keep) = mpsc::channel();
            let c = Box::new(by(who, false));
            tx.send(Cmd::Net(Net { cmd: c, done, gone: Default::default(), ui: true, at: Instant::now() })).unwrap();
            let mut later = VecDeque::new();
            let mut rig: Box<dyn Rig> = Box::new(CwRig(log.clone()));
            let t = Instant::now();
            rig_cw(&|_, _| {}, &mut rig, &rx, &AtomicBool::new(false), &mut later, held, "E E E", 40, "");
            assert_eq!(later.len(), 1, "o soltar continua na fila");
            (log.lock().unwrap().contains(&"STOP".to_string()), t.elapsed())
        };
        assert!(cw(KEY, true).0);
        assert!(!cw(KEY, false).0);
        assert!(!cw(1, true).0);
    }

    /// O laço recusa o CW enquanto outro programa transmite.
    #[test]
    fn cw_recusado_com_outro_no_ar() {
        let (cfg, _log) = fake(|_, _| false);
        let (stop, live, sh) = (Arc::new(AtomicBool::new(false)), Arc::new(AtomicBool::new(false)), Arc::new(Shared::default()));
        let (tx, rx) = mpsc::channel();
        let ev: Ev = Default::default();
        let (e2, s2, l2) = (ev.clone(), stop.clone(), live.clone());
        let join = std::thread::spawn(move || run_loop(&move |n: &str, v: Value| if n == "keyer-state" { e2.lock().unwrap().push(v.to_string()) }, cfg, s2, l2, rx, sh));
        let r = Running { stop, live, tx, join: Some(join), server: None, shared: Default::default() };
        wait_live(&r);
        go(&r, by(1, true)).unwrap();
        r.send_live(Cmd::SendCw { text: "CQ".into(), wpm: 20, line: String::new() }).unwrap();
        go(&r, by(1, false)).unwrap();
        end(r);
        let e = ev.lock().unwrap();
        assert_eq!(e.len(), 1, "{e:?}");
        assert!(e[0].contains("o CW não saiu"), "{e:?}");
    }

    /// FT-897D de mentira: responde ao PTT com 1 byte, `lag` depois da ordem, como o rádio pela porta USB.
    #[cfg(unix)]
    fn ft897(lag: Option<u64>) -> (YaesuOld, Arc<Mutex<Vec<u8>>>) {
        use serialport::SerialPort;
        let (mut m, s) = serialport::TTYPort::pair().unwrap();
        m.set_timeout(Duration::from_millis(50)).unwrap();
        let seen = Arc::new(Mutex::new(Vec::new()));
        let s2 = seen.clone();
        std::thread::spawn(move || {
            let (mut buf, mut b) = (Vec::new(), [0u8; 64]);
            loop {
                match m.read(&mut b) {
                    Ok(n) => buf.extend_from_slice(&b[..n]),
                    Err(e) if e.kind() == std::io::ErrorKind::TimedOut => continue,
                    Err(_) => return,
                }
                while buf.len() >= 5 {
                    let c: Vec<u8> = buf.drain(..5).collect();
                    s2.lock().unwrap().push(c[4]);
                    let r: &[u8] = match (c[4], lag) {
                        (0x03, _) => &[0x01, 0x40, 0x74, 0x00, 0x0A],
                        (_, None) => &[], // rádio que não responde ao PTT
                        (_, Some(ms)) => {
                            std::thread::sleep(Duration::from_millis(ms));
                            &[0x00]
                        }
                    };
                    if m.write_all(r).is_err() { return; }
                }
            }
        });
        (YaesuOld::new(Box::new(s)), seen)
    }

    #[cfg(unix)]
    #[test]
    fn ft897_a_resposta_do_ptt_nao_entra_na_frequencia() {
        // 20 ms: resposta normal; 260 ms: chega depois de o PTT ter desistido de esperar
        for lag in [20, 260] {
            let (mut r, seen) = ft897(Some(lag));
            for on in [true, false] {
                r.ptt(on).unwrap();
                for _ in 0..3 {
                    assert_eq!(r.read().unwrap(), (14_074_000, "DATA-U".into()), "lag {lag} ptt {on}");
                }
            }
            assert_eq!(seen.lock().unwrap().iter().filter(|c| **c != 0x03).copied().collect::<Vec<_>>(), [0x08, 0x88]);
        }
    }

    #[cfg(unix)]
    #[test]
    fn ft897_mudo_no_ptt_continua_soltando() {
        let (mut r, seen) = ft897(None);
        let t = Instant::now();
        r.ptt(true).unwrap();
        r.ptt(false).unwrap();
        assert!(t.elapsed() < Duration::from_millis(900), "{:?}", t.elapsed());
        assert_eq!(r.read().unwrap().0, 14_074_000);
        assert_eq!(*seen.lock().unwrap(), [0x08, 0x88, 0x03]);
    }

    /// FT-710 de mentira numa porta serial virtual: guarda os ajustes, responde como o manual e anota o que recebe.
    #[cfg(unix)]
    fn ft710(id: &'static str) -> (RigConfig, Arc<Mutex<Vec<String>>>, Arc<Mutex<std::collections::HashMap<String, String>>>) {
        use serialport::SerialPort;
        let (mut m, s) = serialport::TTYPort::pair().unwrap();
        let port = s.name().unwrap();
        m.set_timeout(Duration::from_millis(50)).unwrap();
        let log = Arc::new(Mutex::new(Vec::new()));
        let st: std::collections::HashMap<String, String> = [("FA", "014200000"), ("FB", "007100000"), ("FT", "0"), ("MD0", "2"), ("TX", "0"), ("PC", "050"), ("SH0", "013"), ("NB0", "0"), ("NR0", "0"), ("RL0", "05"), ("BC0", "0"), ("RA0", "0"), ("PA0", "1"), ("GT0", "6"), ("AC", "000"), ("SM0", "130"), ("RM5", "147000"), ("RM6", "052000"), ("RM4", "030000")]
            .map(|(k, v)| (k.to_string(), v.to_string())).into();
        let st = Arc::new(Mutex::new(st));
        let (l2, s2) = (log.clone(), st.clone());
        std::thread::spawn(move || {
            let _keep = s; // sem ninguém na outra ponta a porta virtual fecharia
            let (mut buf, mut b) = (Vec::new(), [0u8; 64]);
            loop {
                match m.read(&mut b) {
                    Ok(n) => buf.extend_from_slice(&b[..n]),
                    Err(e) if e.kind() == std::io::ErrorKind::TimedOut => continue,
                    Err(_) => return,
                }
                while let Some(p) = buf.iter().position(|&c| c == b';') {
                    let c: Vec<u8> = buf.drain(..=p).collect();
                    let c = String::from_utf8(c).unwrap();
                    let c = c.trim_end_matches(';');
                    let mut st = s2.lock().unwrap();
                    let r = if c == "ID" { id.to_string() } else if let Some(v) = st.get(c) { format!("{c}{v};") } else {
                        l2.lock().unwrap().push(c.to_string());
                        let k = st.keys().filter(|k| c.starts_with(k.as_str())).max_by_key(|k| k.len()).cloned();
                        match k {
                            // 90 W: este rádio de mentira não aceita, para testar a recusa
                            Some(k) if c != "PC090" => { st.insert(k.clone(), c[k.len()..].to_string()); String::new() }
                            _ => "?;".into(),
                        }
                    };
                    if m.write_all(r.as_bytes()).is_err() { return; }
                }
            }
        });
        let cfg = serde_json::from_value(json!({ "kind": "yaesu", "port": port, "pollMs": 200 })).unwrap();
        (cfg, log, st)
    }

    /// FT-710 que fica mudo ao trocar de banda e, com `deaf`, ignora as primeiras ordens de frequência. Anota quando cada ordem chegou.
    #[cfg(unix)]
    fn ft710_muda(mute: u64, deaf: usize) -> (RigConfig, Arc<Mutex<Vec<(String, Instant)>>>) {
        use serialport::SerialPort;
        let (mut m, s) = serialport::TTYPort::pair().unwrap();
        let port = s.name().unwrap();
        m.set_timeout(Duration::from_millis(10)).unwrap();
        let log: Arc<Mutex<Vec<(String, Instant)>>> = Default::default();
        let l2 = log.clone();
        std::thread::spawn(move || {
            let _keep = s;
            let (mut buf, mut b) = (Vec::new(), [0u8; 64]);
            let (mut fa, mut md, mut deaf) = ("014074000".to_string(), "C".to_string(), deaf);
            let mut quiet = Instant::now();
            loop {
                match m.read(&mut b) {
                    Ok(n) => buf.extend_from_slice(&b[..n]),
                    Err(e) if e.kind() == std::io::ErrorKind::TimedOut => continue,
                    Err(_) => return,
                }
                while let Some(p) = buf.iter().position(|&c| c == b';') {
                    let c: Vec<u8> = buf.drain(..=p).collect();
                    let c = String::from_utf8(c).unwrap().trim_end_matches(';').to_string();
                    let set = (c.starts_with("FA") && c.len() > 2) || (c.starts_with("MD0") && c.len() > 3);
                    if set {
                        l2.lock().unwrap().push((c.clone(), Instant::now()));
                        if let Some(f) = c.strip_prefix("FA") {
                            if deaf > 0 { deaf -= 1; continue; }
                            if f[..4] != fa[..4] { quiet = Instant::now() + Duration::from_millis(mute); }
                            fa = f.into();
                        } else {
                            md = c[3..].into();
                        }
                        continue;
                    }
                    if Instant::now() < quiet { continue; }
                    std::thread::sleep(Duration::from_millis(15));
                    let r = match c.as_str() { "ID" => "ID0800;".into(), "FA" => format!("FA{fa};"), "FB" => "FB007100000;".into(), "FT" => "FT0;".into(), "MD0" => format!("MD0{md};"), "TX" => "TX0;".into(), "SM0" => "SM0130;".into(), _ => "?;".to_string() };
                    if m.write_all(r.as_bytes()).is_err() { return; }
                }
            }
        });
        (serde_json::from_value(json!({ "kind": "yaesu", "port": port, "pollMs": 500 })).unwrap(), log)
    }

    /// Como o WSJT-X: frequência e, logo depois da resposta, o modo. Devolve (ordem F no rádio, resposta F, ordem M no rádio, resposta M) em ms.
    #[cfg(unix)]
    fn troca_de_banda(mute: u64, deaf: usize, screen: bool) -> ([u128; 4], Vec<String>, u64, bool) {
        let (cfg, log) = ft710_muda(mute, deaf);
        let (stop, live, sh) = (Arc::new(AtomicBool::new(false)), Arc::new(AtomicBool::new(false)), Arc::new(Shared::default()));
        sh.panel.store(screen, Ordering::Relaxed);
        sh.meters.store(screen, Ordering::Relaxed);
        let (tx, rx) = mpsc::channel();
        let (s2, l2, h2) = (stop.clone(), live.clone(), sh.clone());
        let join = std::thread::spawn(move || run_loop(&|_: &str, _: Value| {}, cfg, s2, l2, rx, h2));
        let r = Running { stop, live: live.clone(), tx: tx.clone(), join: Some(join), server: None, shared: sh.clone() };
        wait_live(&r);
        std::thread::sleep(Duration::from_millis(1200));
        let t = Instant::now();
        let ask = |c: Cmd| {
            let (done, back) = mpsc::channel();
            tx.send(Cmd::Net(Net { cmd: Box::new(c), done, gone: Arc::new(AtomicBool::new(false)), ui: false, at: Instant::now() })).unwrap();
            back.recv_timeout(Duration::from_secs(9)).unwrap().unwrap();
            t.elapsed().as_millis()
        };
        let f = ask(Cmd::SetFreq(7_074_000));
        std::thread::sleep(Duration::from_millis(3));
        let m = ask(Cmd::SetMode("DATA-U".into()));
        let up = live.load(Ordering::Relaxed);
        std::thread::sleep(Duration::from_millis(mute + 2500));
        let l = log.lock().unwrap().clone();
        let at = |p: &str| l.iter().find(|x| x.0.starts_with(p)).map_or(99_999, |x| x.1.duration_since(t).as_millis());
        let hz = sh.state.lock().unwrap().freq_hz;
        let ok = up && live.load(Ordering::Relaxed);
        end(r);
        ([at("FA"), f, at("MD0"), m], l.into_iter().map(|x| x.0).collect(), hz, ok)
    }

    /// 0.49.1: o modo não espera a leitura de rotina, e a ordem que o rádio perdeu é repetida.
    #[cfg(unix)]
    #[test]
    fn troca_de_banda_sem_espera() {
        for (mute, deaf, screen) in [(0, 0, true), (1000, 0, true), (4000, 0, false), (0, 1, true), (0, 2, false)] {
            let ([_, f, m, m2], log, hz, ok) = troca_de_banda(mute, deaf, screen);
            let case = format!("mudo {mute} surdo {deaf}: {f} {m} {m2} {log:?}");
            assert!(f < 700 && m - f < 150 && m2 - f < 350, "{case}");
            assert_eq!((hz, ok), (7_074_000, true), "{case}");
            assert_eq!(log.iter().filter(|x| x.starts_with("FA")).count(), 1 + deaf, "{case}");
        }
    }

    /// Rádio que recusa de vez: desiste logo, e quem pergunta fica sabendo onde ele está.
    #[cfg(unix)]
    #[test]
    fn troca_recusada_desiste() {
        let (_, log, hz, ok) = troca_de_banda(0, 99, false);
        assert_eq!((hz, ok), (14_074_000, true));
        assert!(log.iter().filter(|x| x.starts_with("FA")).count() <= 4, "{log:?}");
    }

    /// Trocando de banda o rádio fica mudo: o WSJT-X recebe a resposta logo, e com a frequência nova.
    #[cfg(unix)]
    #[test]
    fn radio_mudo_na_troca_de_banda() {
        use serialport::SerialPort;
        let (mut m, s) = serialport::TTYPort::pair().unwrap();
        m.set_timeout(Duration::from_millis(20)).unwrap();
        let cfg: RigConfig = serde_json::from_value(json!({ "kind": "yaesu", "port": s.name().unwrap() })).unwrap();
        let mut rig = open_rig(&cfg).unwrap();
        let sh = Shared::default();
        sh.set(&RigState { connected: true, freq_hz: 14_074_000, mode: "DATA-U".into(), rx_vfo: "A".into(), ..Default::default() });
        let t = Instant::now();
        let mut wanted = None;
        set_and_check(&mut rig, &Cmd::SetFreq(7_074_000), &sh, t, true, &mut wanted, &|_, _| {}).unwrap();
        assert!(wanted.is_some());
        assert!(t.elapsed() < Duration::from_millis(900), "{:?}", t.elapsed());
        let st = sh.state.lock().unwrap().clone();
        assert_eq!((st.freq_hz, st.mode.as_str()), (7_074_000, "DATA-U"));
        // e a leitura de rotina volta a esperar o tempo normal
        let t = Instant::now();
        assert!(rig.read().is_err());
        assert!(t.elapsed() >= Duration::from_millis(650), "{:?}", t.elapsed());
    }

    #[cfg(unix)]
    #[test]
    fn painel_no_ft710() {
        let (cfg, log, st) = ft710("ID0800;");
        let mut rig = open_rig(&cfg).unwrap();
        let k = |n| knob(n).unwrap();
        assert_eq!(rig.panel_ok(), Some(true));
        assert_eq!([rig.panel_get(k("power")), rig.panel_get(k("width")), rig.panel_get(k("agc"))], [Ok(50), Ok(13), Ok(4)]);
        for (n, v) in [("power", 20), ("width", 16), ("nb", 1), ("nr", 1), ("nrLevel", 12), ("notch", 1), ("att", 2), ("preamp", 0), ("agc", 1), ("tuner", 1), ("tuner", 0)] {
            assert_eq!(rig.panel_set(k(n), v), Ok(v), "{n}");
        }
        assert_eq!(*log.lock().unwrap(), ["PC020", "SH0016", "NB01", "NR01", "RL012", "BC01", "RA02", "PA00", "GT01", "AC001", "AC000"]);
        log.lock().unwrap().clear();
        // recusado pelo rádio
        assert!(rig.panel_set(k("power"), 90).is_err());
        assert_eq!(rig.panel_get(k("power")), Ok(20));
        // fora da faixa, transmitindo ou com a ATAS: nada é mandado
        log.lock().unwrap().clear();
        assert!(rig.panel_set(k("tuner"), 2).is_err() && rig.panel_set(k("power"), 200).is_err());
        st.lock().unwrap().insert("TX".into(), "2".into());
        assert!(rig.panel_set(k("tuner"), 1).is_err());
        st.lock().unwrap().insert("TX".into(), "0".into());
        st.lock().unwrap().insert("AC".into(), "020".into());
        assert!(rig.panel_set(k("tuner"), 1).is_err());
        assert!(log.lock().unwrap().is_empty());
    }

    /// Outro Yaesu (FTDX10): o painel não aparece e nada é mandado.
    #[cfg(unix)]
    #[test]
    fn painel_so_no_ft710() {
        let (cfg, log, _) = ft710("ID0761;");
        let mut rig = open_rig(&cfg).unwrap();
        assert_eq!(rig.panel_ok(), Some(false));
        assert!(rig.panel_set(knob("nb").unwrap(), 1).is_err());
        assert!(log.lock().unwrap().is_empty());
        // Kenwood: o "TX;" não é pergunta, então nem ele pode sair
        let mut cfg2 = cfg.clone();
        drop(rig);
        cfg2.kind = "kenwood".into();
        let mut rig = open_rig(&cfg2).unwrap();
        assert!(rig.panel_set(knob("nb").unwrap(), 1).is_err());
        assert!(log.lock().unwrap().is_empty());
    }

    /// O laço inteiro: lê aos poucos só com o painel na tela, muda, e recusa com o PTT apertado.
    #[cfg(unix)]
    #[test]
    fn painel_no_laco() {
        let (cfg, log, _) = ft710("ID0800;");
        let (stop, live, sh) = (Arc::new(AtomicBool::new(false)), Arc::new(AtomicBool::new(false)), Arc::new(Shared::default()));
        let (tx, rx) = mpsc::channel();
        let ev: Arc<Mutex<Vec<Value>>> = Default::default();
        let (e2, s2, l2, h2) = (ev.clone(), stop.clone(), live.clone(), sh.clone());
        let join = std::thread::spawn(move || run_loop(&move |n: &str, v: Value| if n == "rig-panel" { e2.lock().unwrap().push(v) }, cfg, s2, l2, rx, h2));
        let r = Running { stop, live, tx, join: Some(join), server: None, shared: sh.clone() };
        wait_live(&r);
        std::thread::sleep(Duration::from_millis(700));
        assert!(ev.lock().unwrap().is_empty(), "sem o painel na tela, nada é lido");
        sh.panel.store(true, Ordering::Relaxed);
        let last = || ev.lock().unwrap().last().cloned().unwrap_or_default();
        for _ in 0..100 {
            if last()["values"].as_object().is_some_and(|o| o.len() == 10) { break; }
            std::thread::sleep(Duration::from_millis(50));
        }
        assert_eq!((last()["supported"].clone(), last()["values"]["power"].clone(), last()["values"]["preamp"].clone()), (json!(true), json!(50), json!(1)));
        go(&r, Cmd::Panel("power".into(), 25)).unwrap();
        assert_eq!(last()["values"]["power"], json!(25));
        assert!(go(&r, Cmd::Panel("nada".into(), 1)).is_err());
        // a barra saiu e voltou depressa: recebe tudo de novo, sem nada ter mudado
        ev.lock().unwrap().clear();
        std::thread::sleep(Duration::from_millis(1500));
        assert!(ev.lock().unwrap().is_empty());
        sh.panel_again.store(true, Ordering::Relaxed);
        std::thread::sleep(Duration::from_millis(700));
        assert_eq!(last()["values"].as_object().map(|o| o.len()), Some(10));
        go(&r, by(1, true)).unwrap(); // o WSJT-X transmitindo
        assert!(go(&r, Cmd::Panel("tuner".into(), 1)).is_err());
        go(&r, by(1, false)).unwrap();
        go(&r, Cmd::Panel("tuner".into(), 1)).unwrap();
        end(r);
        assert_eq!(*log.lock().unwrap(), ["PC025", "TX1", "TX0", "AC001"]);
    }

    /// Medidores no laço: S em RX, potência/SWR/ALC em TX, e o PTT não espera por eles.
    #[cfg(unix)]
    #[test]
    fn medidores_no_laco() {
        for id in ["ID0800;", "ID0761;"] {
            let (mut cfg, log, st) = ft710(id);
            cfg.poll_ms = 1000;
            let (stop, live, sh) = (Arc::new(AtomicBool::new(false)), Arc::new(AtomicBool::new(false)), Arc::new(Shared::default()));
            let (tx, rx) = mpsc::channel();
            let ev: Arc<Mutex<Vec<Value>>> = Default::default();
            let (e2, s2, l2, h2) = (ev.clone(), stop.clone(), live.clone(), sh.clone());
            let join = std::thread::spawn(move || run_loop(&move |n: &str, v: Value| if n == "rig-meter" { e2.lock().unwrap().push(v) }, cfg, s2, l2, rx, h2));
            let r = Running { stop, live, tx, join: Some(join), server: None, shared: sh.clone() };
            wait_live(&r);
            std::thread::sleep(Duration::from_millis(600));
            assert!(ev.lock().unwrap().is_empty(), "desligados, nada é lido");
            sh.meters.store(true, Ordering::Relaxed);
            std::thread::sleep(Duration::from_millis(1600));
            let last = || ev.lock().unwrap().last().cloned();
            if id != "ID0800;" {
                assert_eq!(last(), None, "outro rádio");
                end(r);
                assert!(log.lock().unwrap().is_empty());
                continue;
            }
            assert_eq!(last().unwrap(), json!({ "tx": false, "s": 130, "po": null, "swr": null, "alc": null }));
            // o ponteiro anda várias vezes entre duas leituras da frequência
            for v in ["050", "060", "070"] {
                st.lock().unwrap().insert("SM0".into(), v.into());
                std::thread::sleep(Duration::from_millis(400));
                assert_eq!(last().unwrap()["s"], json!(v.parse::<i32>().unwrap()));
            }
            let t = Instant::now();
            go(&r, by(1, true)).unwrap();
            assert!(t.elapsed() < Duration::from_millis(300), "{:?}", t.elapsed());
            std::thread::sleep(Duration::from_millis(700));
            assert_eq!(last().unwrap(), json!({ "tx": true, "s": null, "po": 147, "swr": 52, "alc": 30 }));
            let t = Instant::now();
            go(&r, by(1, false)).unwrap();
            assert!(t.elapsed() < Duration::from_millis(300), "{:?}", t.elapsed());
            std::thread::sleep(Duration::from_millis(700));
            assert_eq!(last().unwrap()["tx"], json!(false));
            end(r);
            assert_eq!(*log.lock().unwrap(), ["TX1", "TX0"], "os medidores não mandaram nada");
        }
    }
}
