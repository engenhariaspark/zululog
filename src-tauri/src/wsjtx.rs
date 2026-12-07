//! Escuta o WSJT-X / JTDX por UDP (porta 2237 por padrão).
//!
//! Mensagens usadas (protocolo NetworkMessage do WSJT-X, QDataStream big-endian):
//! - 1  Status: frequência do dial, modo, indicativo do DX → evento `wsjtx-status`
//! - 5  QSO Logged: campos do QSO → evento `wsjtx-qso`
//! - 12 Logged ADIF: o QSO em ADIF → evento `wsjtx-adif`
//!
//! O socket é aberto com reutilização de endereço, para funcionar junto com
//! JTAlert, GridTracker e outros que escutam a mesma porta (melhor ainda com multicast).

use serde::{Deserialize, Serialize};
use socket2::{Domain, Protocol, SockAddr, Socket, Type};
use std::net::{Ipv4Addr, SocketAddrV4, UdpSocket};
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

#[derive(Debug, PartialEq)]
pub enum Message {
    Status(Status),
    Qso(LoggedQso),
    Adif(LoggedAdif),
    Other(u32),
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
        12 => Message::Adif(LoggedAdif { id, adif: r.utf8()? }),
        other => Message::Other(other),
    })
}

fn open_socket(cfg: &WsjtxConfig) -> Result<UdpSocket, String> {
    let s = Socket::new(Domain::IPV4, Type::DGRAM, Some(Protocol::UDP)).map_err(|e| e.to_string())?;
    s.set_reuse_address(true).map_err(|e| e.to_string())?;
    let bind = SocketAddrV4::new(Ipv4Addr::UNSPECIFIED, cfg.port);
    s.bind(&SockAddr::from(bind)).map_err(|e| format!("não consegui escutar a porta UDP {}: {e}", cfg.port))?;
    if !cfg.multicast.trim().is_empty() {
        let group: Ipv4Addr = cfg.multicast.trim().parse().map_err(|_| format!("grupo multicast inválido: {}", cfg.multicast))?;
        s.join_multicast_v4(&group, &Ipv4Addr::UNSPECIFIED).map_err(|e| format!("multicast {group}: {e}"))?;
    }
    let u: UdpSocket = s.into();
    u.set_read_timeout(Some(Duration::from_millis(300))).ok();
    Ok(u)
}

struct Running {
    stop: Arc<AtomicBool>,
    join: Option<JoinHandle<()>>,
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
    let stop = Arc::new(AtomicBool::new(false));
    let s2 = stop.clone();
    let join = std::thread::Builder::new()
        .name("wsjtx".into())
        .spawn(move || {
            let mut buf = vec![0u8; 65536];
            let mut last_status: Option<Status> = None;
            while !s2.load(Ordering::Relaxed) {
                let n = match sock.recv_from(&mut buf) {
                    Ok((n, _)) => n,
                    Err(_) => continue, // tempo esgotado: confere o stop
                };
                match parse(&buf[..n]) {
                    Some(Message::Status(st)) => {
                        if last_status.as_ref() != Some(&st) {
                            let _ = app.emit("wsjtx-status", &st);
                            last_status = Some(st);
                        }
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
    *mgr.0.lock().unwrap() = Some(Running { stop, join: Some(join) });
    Ok(())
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
    fn lixo_nao_quebra() {
        assert_eq!(parse(&[1, 2, 3]), None);
        assert_eq!(parse(&head(5)[..14]), None);
    }
}
