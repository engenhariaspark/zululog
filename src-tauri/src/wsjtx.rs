//! Escuta o WSJT-X / JTDX por UDP (porta 2237 por padrão).
//!
//! Mensagens usadas (protocolo NetworkMessage do WSJT-X, QDataStream big-endian):
//! - 1  Status: frequência do dial, modo, indicativo do DX → evento `wsjtx-status`
//! - 5  QSO Logged: campos do QSO → evento `wsjtx-qso`
//! - 12 Logged ADIF: o QSO em ADIF → evento `wsjtx-adif`
//! - 2  Decode: cada estação decodificada → evento `wsjtx-decode` (alertas, como o JTAlert)
//! - 6  Close: o programa fechou → evento `wsjtx-close`
//!   (qualquer mensagem, no máximo uma vez a cada 5 s, também manda `wsjtx-seen`: ele está vivo)
//! - 3  Clear: o operador limpou a janela → evento `wsjtx-clear`
//!
//! E manda de volta para o WSJT-X (para o endereço de onde ele falou):
//! - 4  Reply: responder a um CQ (como dar dois cliques na linha do WSJT-X)
//! - 13 Highlight Callsign: pintar o indicativo na janela Band Activity
//!
//! O socket é aberto com reutilização de endereço, para funcionar junto com
//! JTAlert, GridTracker e outros que escutam a mesma porta (melhor ainda com multicast).

use serde::{Deserialize, Serialize};
use socket2::{Domain, Protocol, SockAddr, Socket, Type};
use std::collections::HashMap;
use std::net::{Ipv4Addr, SocketAddr, SocketAddrV4, UdpSocket};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::thread::JoinHandle;
use std::time::Duration;
use tauri::{AppHandle, Emitter, State};

const MAGIC: u32 = 0xADBC_CBDA;

#[derive(Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct WsjtxConfig {
    #[serde(default = "default_port")]
    pub port: u16,
    /// Grupo multicast (ex. 224.0.0.1) ou vazio para unicast.
    #[serde(default)]
    pub multicast: String,
    /// Aceitar também de outros micros da rede (padrão: só deste PC).
    #[serde(default)]
    pub lan: bool,
}
fn default_port() -> u16 {
    2237
}

#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Status {
    pub id: String,
    pub dial_hz: u64,
    pub mode: String,
    pub dx_call: String,
    pub dx_grid: String,
    pub de_call: String,
    pub transmitting: bool,
}

#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct LoggedQso {
    pub id: String,
    pub time_on: Option<String>,
    pub time_off: Option<String>,
    pub dx_call: String,
    pub dx_grid: String,
    pub tx_freq_hz: u64,
    pub mode: String,
    pub report_sent: String,
    pub report_rcvd: String,
    pub tx_power: String,
    pub comments: String,
    pub name: String,
    pub my_call: String,
    pub my_grid: String,
}

#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct LoggedAdif {
    pub id: String,
    pub adif: String,
}

/// Uma linha decodificada (mensagem 2). Os campos voltam iguais no Reply.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Decode {
    pub id: String,
    pub is_new: bool,
    /// Hora do período em ms desde 0h UTC.
    pub time_ms: u32,
    pub snr: i32,
    pub dt: f64,
    pub df: u32,
    pub mode: String,
    pub message: String,
    pub low_confidence: bool,
    pub off_air: bool,
}

#[derive(Debug, PartialEq)]
pub enum Message {
    Status(Status),
    Decode(Decode),
    Clear(String),
    /// O programa foi fechado.
    Close(String),
    Qso(LoggedQso),
    Adif(LoggedAdif),
    /// Outra mensagem (o sinal de vida, por exemplo): tipo e programa.
    Other(u32, String),
}

impl Message {
    /// De qual programa veio ("WSJT-X", "JTDX", "WSJT-X - radio2").
    pub fn id(&self) -> &str {
        match self {
            Message::Status(s) => &s.id,
            Message::Decode(d) => &d.id,
            Message::Qso(q) => &q.id,
            Message::Adif(a) => &a.id,
            Message::Clear(id) | Message::Close(id) | Message::Other(_, id) => id,
        }
    }
}

/// Leitor de QDataStream (big-endian).
struct Rd<'a> {
    b: &'a [u8],
    p: usize,
}

impl<'a> Rd<'a> {
    fn take(&mut self, n: usize) -> Option<&'a [u8]> {
        if self.p + n > self.b.len() {
            return None;
        }
        let s = &self.b[self.p..self.p + n];
        self.p += n;
        Some(s)
    }
    fn u8(&mut self) -> Option<u8> {
        self.take(1).map(|s| s[0])
    }
    fn bool(&mut self) -> Option<bool> {
        self.u8().map(|v| v != 0)
    }
    fn u32(&mut self) -> Option<u32> {
        self.take(4).map(|s| u32::from_be_bytes(s.try_into().unwrap()))
    }
    fn i32(&mut self) -> Option<i32> {
        self.take(4).map(|s| i32::from_be_bytes(s.try_into().unwrap()))
    }
    fn u64(&mut self) -> Option<u64> {
        self.take(8).map(|s| u64::from_be_bytes(s.try_into().unwrap()))
    }
    fn f64(&mut self) -> Option<f64> {
        self.take(8).map(|s| f64::from_be_bytes(s.try_into().unwrap()))
    }
    fn i64(&mut self) -> Option<i64> {
        self.take(8).map(|s| i64::from_be_bytes(s.try_into().unwrap()))
    }
    /// QByteArray em UTF-8; 0xFFFFFFFF = nulo.
    fn utf8(&mut self) -> Option<String> {
        let n = self.u32()?;
        if n == 0xFFFF_FFFF {
            return Some(String::new());
        }
        self.take(n as usize).map(|s| String::from_utf8_lossy(s).into_owned())
    }
    /// QDateTime: dia juliano (i64), ms desde a meia-noite (u32), timespec (u8) [+ offset].
    fn datetime(&mut self) -> Option<Option<String>> {
        let jd = self.i64()?;
        let ms = self.u32()?;
        let spec = self.u8()?;
        let mut offset = 0i64;
        if spec == 2 {
            offset = self.i32()? as i64;
        } else if spec == 3 {
            return None; // fuso por nome: não usado pelo WSJT-X
        }
        if jd <= 0 || ms == 0xFFFF_FFFF {
            return Some(None);
        }
        // passa para UTC quando veio com deslocamento
        let mut secs = (ms / 1000) as i64 - offset;
        let mut jd = jd;
        while secs < 0 {
            secs += 86_400;
            jd -= 1;
        }
        while secs >= 86_400 {
            secs -= 86_400;
            jd += 1;
        }
        let (y, m, d) = julian_to_ymd(jd);
        Some(Some(format!("{y:04}-{m:02}-{d:02}T{:02}:{:02}:{:02}Z", secs / 3600, (secs / 60) % 60, secs % 60)))
    }
}

/// Dia juliano → data (calendário gregoriano), como no Qt.
pub fn julian_to_ymd(jd: i64) -> (i64, i64, i64) {
    let a = jd + 32044;
    let b = (4 * a + 3) / 146_097;
    let c = a - (146_097 * b) / 4;
    let d = (4 * c + 3) / 1461;
    let e = c - (1461 * d) / 4;
    let m = (5 * e + 2) / 153;
    let day = e - (153 * m + 2) / 5 + 1;
    let month = m + 3 - 12 * (m / 10);
    let year = 100 * b + d - 4800 + m / 10;
    (year, month, day)
}

pub fn parse(buf: &[u8]) -> Option<Message> {
    let mut r = Rd { b: buf, p: 0 };
    if r.u32()? != MAGIC {
        return None;
    }
    let _schema = r.u32()?;
    let kind = r.u32()?;
    let id = r.utf8()?;
    Some(match kind {
        1 => {
            let dial_hz = r.u64()?;
            let mode = r.utf8()?;
            let dx_call = r.utf8()?;
            let _report = r.utf8()?;
            let _tx_mode = r.utf8()?;
            let _tx_enabled = r.bool()?;
            let transmitting = r.bool()?;
            let _decoding = r.bool()?;
            let _rx_df = r.u32()?;
            let _tx_df = r.u32()?;
            let de_call = r.utf8().unwrap_or_default();
            let _de_grid = r.utf8().unwrap_or_default();
            let dx_grid = r.utf8().unwrap_or_default();
            Message::Status(Status { id, dial_hz, mode, dx_call, dx_grid, de_call, transmitting })
        }
        5 => {
            let time_off = r.datetime()?;
            let dx_call = r.utf8()?;
            let dx_grid = r.utf8()?;
            let tx_freq_hz = r.u64()?;
            let mode = r.utf8()?;
            let report_sent = r.utf8()?;
            let report_rcvd = r.utf8()?;
            let tx_power = r.utf8()?;
            let comments = r.utf8()?;
            let name = r.utf8()?;
            let time_on = r.datetime().unwrap_or(None);
            let _operator = r.utf8().unwrap_or_default();
            let my_call = r.utf8().unwrap_or_default();
            let my_grid = r.utf8().unwrap_or_default();
            Message::Qso(LoggedQso {
                id,
                time_on,
                time_off,
                dx_call,
                dx_grid,
                tx_freq_hz,
                mode,
                report_sent,
                report_rcvd,
                tx_power,
                comments,
                name,
                my_call,
                my_grid,
            })
        }
        2 => {
            let is_new = r.bool()?;
            let time_ms = r.u32()?;
            let snr = r.i32()?;
            let dt = r.f64()?;
            let df = r.u32()?;
            let mode = r.utf8()?;
            let message = r.utf8()?;
            let low_confidence = r.bool().unwrap_or(false);
            let off_air = r.bool().unwrap_or(false);
            Message::Decode(Decode { id, is_new, time_ms, snr, dt, df, mode, message, low_confidence, off_air })
        }
        3 => Message::Clear(id),
        6 => Message::Close(id),
        12 => Message::Adif(LoggedAdif { id, adif: r.utf8()? }),
        other => Message::Other(other, id),
    })
}

// ---------------------------------------------------------------- envio para o WSJT-X

/// Escritor de QDataStream (big-endian).
struct Wr(Vec<u8>);

impl Wr {
    fn head(kind: u32, id: &str) -> Wr {
        let mut w = Wr(Vec::new());
        w.u32(MAGIC);
        w.u32(2); // esquema 2: aceito por WSJT-X 2.x e JTDX
        w.u32(kind);
        w.utf8(id);
        w
    }
    fn u8(&mut self, v: u8) {
        self.0.push(v);
    }
    fn bool(&mut self, v: bool) {
        self.0.push(v as u8);
    }
    fn u16(&mut self, v: u16) {
        self.0.extend_from_slice(&v.to_be_bytes());
    }
    fn u32(&mut self, v: u32) {
        self.0.extend_from_slice(&v.to_be_bytes());
    }
    fn i32(&mut self, v: i32) {
        self.0.extend_from_slice(&v.to_be_bytes());
    }
    fn f64(&mut self, v: f64) {
        self.0.extend_from_slice(&v.to_be_bytes());
    }
    fn utf8(&mut self, v: &str) {
        self.u32(v.len() as u32);
        self.0.extend_from_slice(v.as_bytes());
    }
    /// QColor: spec (1 = RGB), alfa, R, G, B (16 bits cada) e preenchimento; None = cor inválida (limpa).
    fn color(&mut self, c: Option<[u8; 3]>) {
        match c {
            Some([r, g, b]) => {
                self.u8(1);
                self.u16(0xFFFF);
                self.u16(r as u16 * 257);
                self.u16(g as u16 * 257);
                self.u16(b as u16 * 257);
                self.u16(0);
            }
            None => {
                self.u8(0);
                for _ in 0..5 {
                    self.u16(0);
                }
            }
        }
    }
}

/// Mensagem 12 (Logged ADIF): para repassar um QSO a outro programa (GridTracker…).
pub fn encode_logged_adif(id: &str, adif: &str) -> Vec<u8> {
    let mut w = Wr::head(12, id);
    w.utf8(&format!("<ADIF_VER:5>3.1.4\n<PROGRAMID:18>Papa Yankee Logger\n<EOH>\n{adif}"));
    w.0
}

/// Mensagem 4 (Reply): o WSJT-X age como se o operador desse dois cliques na linha.
pub fn encode_reply(d: &Decode, modifiers: u8) -> Vec<u8> {
    let mut w = Wr::head(4, &d.id);
    w.u32(d.time_ms);
    w.i32(d.snr);
    w.f64(d.dt);
    w.u32(d.df);
    w.utf8(&d.mode);
    w.utf8(&d.message);
    w.bool(d.low_confidence);
    w.u8(modifiers);
    w.0
}

/// Mensagem 13 (Highlight Callsign): fundo e letra; as duas None tiram o destaque.
pub fn encode_highlight(id: &str, call: &str, bg: Option<[u8; 3]>, fg: Option<[u8; 3]>, last_only: bool) -> Vec<u8> {
    let mut w = Wr::head(13, id);
    w.utf8(call);
    w.color(bg);
    w.color(fg);
    w.bool(last_only);
    w.0
}

fn open_socket(cfg: &WsjtxConfig) -> Result<UdpSocket, String> {
    let s = Socket::new(Domain::IPV4, Type::DGRAM, Some(Protocol::UDP)).map_err(|e| e.to_string())?;
    s.set_reuse_address(true).map_err(|e| e.to_string())?;
    let bind = SocketAddrV4::new(Ipv4Addr::UNSPECIFIED, cfg.port);
    s.bind(&SockAddr::from(bind)).map_err(|e| msg!("não consegui escutar a porta UDP {0}: {1}", cfg.port, e))?;
    if !cfg.multicast.trim().is_empty() {
        let group: Ipv4Addr = cfg.multicast.trim().parse().map_err(|_| msg!("grupo multicast inválido: {0}", cfg.multicast))?;
        s.join_multicast_v4(&group, &Ipv4Addr::UNSPECIFIED).map_err(|e| format!("multicast {group}: {e}"))?;
    }
    let u: UdpSocket = s.into();
    u.set_read_timeout(Some(Duration::from_millis(300))).ok();
    Ok(u)
}

struct Running {
    stop: Arc<AtomicBool>,
    join: Option<JoinHandle<()>>,
    /// Socket para responder e o endereço de cada programa (pelo Id: "WSJT-X", "JTDX"...).
    sock: UdpSocket,
    peers: Arc<Mutex<HashMap<String, SocketAddr>>>,
}

#[derive(Default)]
pub struct WsjtxManager(Mutex<Option<Running>>);

fn stop_running(mgr: &WsjtxManager) {
    let old = mgr.0.lock().unwrap().take();
    if let Some(mut r) = old {
        r.stop.store(true, Ordering::Relaxed);
        if let Some(j) = r.join.take() {
            let _ = j.join();
        }
    }
}

#[tauri::command]
pub fn wsjtx_start(app: AppHandle, mgr: State<'_, WsjtxManager>, config: WsjtxConfig) -> Result<(), String> {
    stop_running(&mgr);
    let sock = open_socket(&config)?;
    let send_sock = sock.try_clone().map_err(|e| e.to_string())?;
    let peers: Arc<Mutex<HashMap<String, SocketAddr>>> = Arc::default();
    let p2 = peers.clone();
    let stop = Arc::new(AtomicBool::new(false));
    let s2 = stop.clone();
    let mut origem = crate::origem::Origem::new(config.lan);
    let join = std::thread::Builder::new()
        .name("wsjtx".into())
        .spawn(move || {
            let mut buf = vec![0u8; 65536];
            // por programa: com duas janelas do WSJT-X, o estado de uma não é mudança da outra
            let mut last_status: HashMap<String, Status> = HashMap::new();
            let mut seen: HashMap<String, std::time::Instant> = HashMap::new();
            while !s2.load(Ordering::Relaxed) {
                let (n, from) = match sock.recv_from(&mut buf) {
                    Ok(x) => x,
                    Err(_) => continue, // tempo esgotado: confere o stop
                };
                if !origem.aceita(from.ip()) {
                    if let Some(r) = origem.recusa(from.ip(), from.port(), "WSJT-X/JTDX") {
                        let _ = app.emit("udp-recusado", &r);
                    }
                    continue;
                }
                let msg = parse(&buf[..n]);
                if let Some(id) = match &msg {
                    Some(Message::Status(st)) => Some(&st.id),
                    Some(Message::Decode(d)) => Some(&d.id),
                    _ => None,
                } {
                    p2.lock().unwrap().insert(id.clone(), from);
                }
                // vivo mesmo sem nada mudar: antes a luz do WSJT-X apagava com ele só escutando
                if let Some(id) = msg.as_ref().filter(|m| !matches!(m, Message::Close(_))).map(Message::id) {
                    if seen.get(id).is_none_or(|t| t.elapsed() > Duration::from_secs(5)) {
                        seen.insert(id.to_string(), std::time::Instant::now());
                        let _ = app.emit("wsjtx-seen", id);
                    }
                }
                match msg {
                    Some(Message::Decode(d)) => {
                        let _ = app.emit("wsjtx-decode", &d);
                    }
                    Some(Message::Clear(id)) => {
                        let _ = app.emit("wsjtx-clear", &id);
                    }
                    Some(Message::Status(st)) => {
                        if last_status.get(&st.id) != Some(&st) {
                            let _ = app.emit("wsjtx-status", &st);
                            last_status.insert(st.id.clone(), st);
                        }
                    }
                    Some(Message::Close(id)) => {
                        last_status.remove(&id);
                        seen.remove(&id);
                        p2.lock().unwrap().remove(&id);
                        let _ = app.emit("wsjtx-close", &id);
                    }
                    Some(Message::Qso(q)) => {
                        let _ = app.emit("wsjtx-qso", &q);
                    }
                    Some(Message::Adif(a)) => {
                        let _ = app.emit("wsjtx-adif", &a);
                    }
                    _ => {}
                }
            }
        })
        .map_err(|e| e.to_string())?;
    *mgr.0.lock().unwrap() = Some(Running { stop, join: Some(join), sock: send_sock, peers });
    Ok(())
}

/// Endereço da janela `id`. Sem ela, erro: mandar para outra janela faria a tela dizer "chamando" sem ninguém chamar (0.34.2).
fn peer_for<A: Copy>(peers: &HashMap<String, A>, id: &str) -> Result<A, String> {
    if peers.is_empty() {
        return Err(msg!("ainda não ouvi o WSJT-X"));
    }
    peers.get(id).copied().ok_or_else(|| msg!("a janela {0} não está mais aberta", id))
}

fn send_to_peer(mgr: &WsjtxManager, id: &str, bytes: &[u8]) -> Result<(), String> {
    let g = mgr.0.lock().unwrap();
    let r = g.as_ref().ok_or_else(|| msg!("o WSJT-X não está ligado no Papa Yankee Logger"))?;
    let addr = peer_for(&r.peers.lock().unwrap(), id)?;
    r.sock.send_to(bytes, addr).map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
pub fn wsjtx_reply(mgr: State<'_, WsjtxManager>, decode: Decode, modifiers: Option<u8>) -> Result<(), String> {
    send_to_peer(&mgr, &decode.id, &encode_reply(&decode, modifiers.unwrap_or(0)))
}

#[tauri::command]
pub fn wsjtx_highlight(
    mgr: State<'_, WsjtxManager>,
    id: String,
    call: String,
    bg: Option<[u8; 3]>,
    fg: Option<[u8; 3]>,
) -> Result<(), String> {
    send_to_peer(&mgr, &id, &encode_highlight(&id, &call, bg, fg, true))
}

#[tauri::command]
pub fn wsjtx_stop(mgr: State<'_, WsjtxManager>) {
    stop_running(&mgr);
}

#[cfg(test)]
mod tests {
    use super::*;

    fn s(out: &mut Vec<u8>, v: &str) {
        out.extend_from_slice(&(v.len() as u32).to_be_bytes());
        out.extend_from_slice(v.as_bytes());
    }
    fn head(kind: u32) -> Vec<u8> {
        let mut b = Vec::new();
        b.extend_from_slice(&MAGIC.to_be_bytes());
        b.extend_from_slice(&3u32.to_be_bytes());
        b.extend_from_slice(&kind.to_be_bytes());
        s(&mut b, "WSJT-X");
        b
    }
    fn dt(b: &mut Vec<u8>, jd: i64, ms: u32) {
        b.extend_from_slice(&jd.to_be_bytes());
        b.extend_from_slice(&ms.to_be_bytes());
        b.push(1); // UTC
    }

    #[test]
    fn dia_juliano() {
        // 2026-12-07 = JD 2461382
        assert_eq!(julian_to_ymd(2_461_382), (2026, 12, 7));
        assert_eq!(julian_to_ymd(2_451_545), (2000, 1, 1));
    }

    #[test]
    fn status() {
        let mut b = head(1);
        b.extend_from_slice(&14_074_000u64.to_be_bytes());
        s(&mut b, "FT8");
        s(&mut b, "JA1XYZ");
        s(&mut b, "-12");
        s(&mut b, "FT8");
        b.extend_from_slice(&[1, 0, 1]);
        b.extend_from_slice(&1500u32.to_be_bytes());
        b.extend_from_slice(&1500u32.to_be_bytes());
        s(&mut b, "PR8EP");
        s(&mut b, "GI75");
        s(&mut b, "PM95");
        match parse(&b) {
            Some(Message::Status(st)) => {
                assert_eq!(st.dial_hz, 14_074_000);
                assert_eq!(st.mode, "FT8");
                assert_eq!(st.dx_call, "JA1XYZ");
                assert_eq!(st.dx_grid, "PM95");
            }
            other => panic!("{other:?}"),
        }
    }

    #[test]
    fn qso_logged() {
        let mut b = head(5);
        dt(&mut b, 2_461_382, (20 * 3600 + 15) * 1000);
        s(&mut b, "JA1XYZ");
        s(&mut b, "PM95");
        b.extend_from_slice(&14_075_500u64.to_be_bytes());
        s(&mut b, "FT8");
        s(&mut b, "-08");
        s(&mut b, "-12");
        s(&mut b, "100");
        s(&mut b, "");
        s(&mut b, "");
        dt(&mut b, 2_461_382, 20 * 3600 * 1000);
        s(&mut b, "");
        s(&mut b, "PR8EP");
        s(&mut b, "GI75");
        match parse(&b) {
            Some(Message::Qso(q)) => {
                assert_eq!(q.dx_call, "JA1XYZ");
                assert_eq!(q.time_on.as_deref(), Some("2026-12-07T20:00:00Z"));
                assert_eq!(q.time_off.as_deref(), Some("2026-12-07T20:00:15Z"));
                assert_eq!(q.report_rcvd, "-12");
            }
            other => panic!("{other:?}"),
        }
    }

    #[test]
    fn adif() {
        let mut b = head(12);
        s(&mut b, "<call:6>JA1XYZ <eor>");
        assert_eq!(parse(&b), Some(Message::Adif(LoggedAdif { id: "WSJT-X".into(), adif: "<call:6>JA1XYZ <eor>".into() })));
    }

    #[test]
    fn decode_e_reply() {
        let mut b = head(2);
        b.push(1);
        b.extend_from_slice(&((12 * 3600 + 15) * 1000u32).to_be_bytes());
        b.extend_from_slice(&(-12i32).to_be_bytes());
        b.extend_from_slice(&0.3f64.to_be_bytes());
        b.extend_from_slice(&1234u32.to_be_bytes());
        s(&mut b, "~");
        s(&mut b, "CQ JA1XYZ PM95");
        b.extend_from_slice(&[0, 0]);
        let d = match parse(&b) {
            Some(Message::Decode(d)) => d,
            other => panic!("{other:?}"),
        };
        assert_eq!(d.message, "CQ JA1XYZ PM95");
        assert_eq!(d.snr, -12);
        assert_eq!(d.df, 1234);
        assert!((d.dt - 0.3).abs() < 1e-9);
        // o Reply leva os mesmos campos, na mesma ordem, e o modificador no fim
        let r = encode_reply(&d, 0);
        assert_eq!(&r[8..12], &4u32.to_be_bytes());
        let tail = &b[b.len() - 2 - (4 + 14) - (4 + 1) - 4 - 8 - 4 - 4..b.len() - 1];
        assert_eq!(&r[r.len() - tail.len() - 1..r.len() - 1], tail);
        assert_eq!(*r.last().unwrap(), 0);
    }

    #[test]
    fn highlight() {
        let h = encode_highlight("WSJT-X", "JA1XYZ", Some([255, 0, 0]), None, true);
        assert_eq!(&h[8..12], &13u32.to_be_bytes());
        // id (4+6) + call (4+6) + cor (11) + cor (11) + bool
        assert_eq!(h.len(), 12 + 10 + 10 + 11 + 11 + 1);
        let c = &h[12 + 10 + 10..12 + 10 + 10 + 11];
        assert_eq!(c, &[1, 0xFF, 0xFF, 0xFF, 0xFF, 0, 0, 0, 0, 0, 0]);
        assert_eq!(&h[h.len() - 12..h.len() - 1], &[0u8; 11]);
    }

    /// Ida e volta pela rede de verdade (porta livre): decode chega, o endereço do WSJT-X é guardado
    /// e o destaque volta para ele — o mesmo caminho do wsjtx_start/send_to_peer.
    #[test]
    fn rede_ida_e_volta() {
        let zulu = open_socket(&WsjtxConfig { port: 0, multicast: String::new(), lan: false }).unwrap();
        let port = zulu.local_addr().unwrap().port();
        let wsjtx = UdpSocket::bind("127.0.0.1:0").unwrap();
        wsjtx.set_read_timeout(Some(Duration::from_secs(2))).unwrap();

        let mut b = head(2);
        b.push(1);
        b.extend_from_slice(&1000u32.to_be_bytes());
        b.extend_from_slice(&(-5i32).to_be_bytes());
        b.extend_from_slice(&0.1f64.to_be_bytes());
        b.extend_from_slice(&800u32.to_be_bytes());
        s(&mut b, "~");
        s(&mut b, "CQ ZL2XX RF70");
        b.extend_from_slice(&[0, 0]);
        wsjtx.send_to(&b, ("127.0.0.1", port)).unwrap();

        let mut buf = [0u8; 2048];
        let (n, from) = zulu.recv_from(&mut buf).unwrap();
        let d = match parse(&buf[..n]) {
            Some(Message::Decode(d)) => d,
            other => panic!("{other:?}"),
        };
        assert_eq!(from.port(), wsjtx.local_addr().unwrap().port());

        let mgr = WsjtxManager::default();
        let peers: Arc<Mutex<HashMap<String, SocketAddr>>> = Arc::default();
        peers.lock().unwrap().insert(d.id.clone(), from);
        *mgr.0.lock().unwrap() = Some(Running { stop: Arc::new(AtomicBool::new(true)), join: None, sock: zulu.try_clone().unwrap(), peers });
        send_to_peer(&mgr, &d.id, &encode_highlight(&d.id, "ZL2XX", Some([255, 64, 129]), Some([255, 255, 255]), true)).unwrap();
        send_to_peer(&mgr, &d.id, &encode_reply(&d, 0)).unwrap();

        let (n, _) = wsjtx.recv_from(&mut buf).unwrap();
        assert_eq!(&buf[8..12], &13u32.to_be_bytes());
        assert!(String::from_utf8_lossy(&buf[..n]).contains("ZL2XX"));
        let (n, _) = wsjtx.recv_from(&mut buf).unwrap();
        assert_eq!(&buf[8..12], &4u32.to_be_bytes());
        assert!(String::from_utf8_lossy(&buf[..n]).contains("CQ ZL2XX RF70"));
    }

    #[test]
    fn clear() {
        assert_eq!(parse(&head(3)), Some(Message::Clear("WSJT-X".into())));
    }

    #[test]
    fn fechou_e_sinal_de_vida() {
        assert_eq!(parse(&head(6)), Some(Message::Close("WSJT-X".into())));
        // o sinal de vida (tipo 0) diz de quem é
        assert_eq!(parse(&head(0)).unwrap().id(), "WSJT-X");
    }

    #[test]
    fn lixo_nao_quebra() {
        assert_eq!(parse(&[1, 2, 3]), None);
        assert_eq!(parse(&head(5)[..14]), None);
    }

    /// 0.34.2: resposta para uma janela que fechou não vai para a outra que está aberta.
    #[test]
    fn resposta_so_para_a_janela_certa() {
        let mut peers: HashMap<String, SocketAddr> = HashMap::new();
        assert!(peer_for(&peers, "WSJT-X").unwrap_err().contains("ainda não ouvi"));
        let jtdx: SocketAddr = "127.0.0.1:50001".parse().unwrap();
        peers.insert("JTDX".into(), jtdx);
        assert_eq!(peer_for(&peers, "JTDX"), Ok(jtdx));
        assert!(peer_for(&peers, "WSJT-X").unwrap_err().contains("WSJT-X"));
    }

    /// 0.34.2: com dois sockets de verdade, pedir para uma janela ausente não manda nada para a outra.
    #[test]
    fn nada_chega_na_outra_janela() {
        let outra = UdpSocket::bind("127.0.0.1:0").unwrap();
        outra.set_read_timeout(Some(Duration::from_millis(200))).unwrap();
        let eu = UdpSocket::bind("127.0.0.1:0").unwrap();
        let mut peers = HashMap::new();
        peers.insert("JTDX".to_string(), outra.local_addr().unwrap());
        let r = peer_for(&peers, "WSJT-X").and_then(|a| eu.send_to(b"x", a).map(|_| ()).map_err(|e| e.to_string()));
        assert!(r.is_err());
        let mut buf = [0u8; 8];
        assert!(outra.recv_from(&mut buf).is_err());
    }
}
