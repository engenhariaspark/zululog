//! DX Cluster por telnet (DXSpider, AR-Cluster, CC Cluster, RBN).
//!
//! Conecta, responde o pedido de indicativo, lê linha a linha e manda:
//! - `cluster-spot`  para cada linha "DX de ..." reconhecida
//! - `cluster-line`  para as outras linhas (para o console do painel)
//! - `cluster-state` quando conecta, cai ou dá erro
//! Se a conexão cai, tenta de novo sozinho.
//!
//! Super Cluster: várias conexões ao mesmo tempo, cada uma com um `id` (o principal é "main").
//! Os spots e o estado levam o `source`; as linhas de texto só saem do principal.

use serde::{Deserialize, Serialize};
use std::io::{Read, Write};
use std::net::{TcpStream, ToSocketAddrs};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::{self, Receiver, Sender};
use std::sync::{Arc, Mutex};
use std::thread::JoinHandle;
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter, State};

#[derive(Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct ClusterConfig {
    /// "main" = o cluster do console; as outras fontes só mandam spots.
    #[serde(default = "main_id")]
    pub id: String,
    pub host: String,
    pub port: u16,
    pub call: String,
    /// Comandos mandados depois do login, um por linha (ex.: "set/dx/filter").
    #[serde(default)]
    pub init: String,
}

fn main_id() -> String {
    "main".into()
}

#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Spot {
    /// De qual conexão veio (id da fonte).
    pub source: String,
    pub spotter: String,
    pub freq_khz: f64,
    pub call: String,
    pub comment: String,
    /// "HHMM" em UTC, como veio do cluster.
    pub time: String,
}

#[derive(Serialize, Clone, Debug, Default)]
#[serde(rename_all = "camelCase")]
pub struct ClusterState {
    pub source: String,
    pub connected: bool,
    pub host: String,
    pub error: Option<String>,
}

/// Reconhece "DX de W3LPL:     14025.0  JA1XYZ       CW 559                  2130Z".
pub fn parse_spot(line: &str) -> Option<Spot> {
    let l = line.trim_end();
    let rest = l.strip_prefix("DX de ").or_else(|| l.strip_prefix("DX DE "))?;
    let colon = rest.find(':')?;
    let spotter = rest[..colon].trim().trim_end_matches("-#").to_string();
    // frequência, indicativo e o resto (comentário e a hora "2130Z" no fim), cada um no seu lugar:
    // o indicativo pode ser igual ao de quem mandou o spot
    let word = |s: &str| -> Option<(String, String)> {
        let s = s.trim_start();
        if s.is_empty() {
            return None;
        }
        let end = s.find(char::is_whitespace).unwrap_or(s.len());
        Some((s[..end].to_string(), s[end..].to_string()))
    };
    let (freq, after_freq) = word(&rest[colon + 1..])?;
    let freq_khz: f64 = freq.parse().ok()?;
    let (call, after_call) = word(&after_freq)?;
    let after_call = after_call.trim();
    let (comment, time) = match after_call.rsplit_once(char::is_whitespace) {
        Some((c, t)) if t.len() == 5 && t.ends_with('Z') && t[..4].chars().all(|c| c.is_ascii_digit()) => {
            (c.trim().to_string(), t[..4].to_string())
        }
        _ if after_call.len() == 5 && after_call.ends_with('Z') => (String::new(), after_call[..4].to_string()),
        _ => (after_call.to_string(), String::new()),
    };
    if freq_khz < 100.0 || call.len() < 3 {
        return None;
    }
    Some(Spot { source: String::new(), spotter, freq_khz, call, comment, time })
}

/// O servidor está pedindo o indicativo?
fn asks_login(text: &str) -> bool {
    let t = text.to_ascii_lowercase();
    t.contains("login:") || t.contains("enter your call") || t.contains("your callsign") || t.ends_with("call:")
        || t.contains("please enter your call")
}

enum Cmd {
    Send(String),
}

struct Running {
    stop: Arc<AtomicBool>,
    tx: Sender<Cmd>,
    join: Option<JoinHandle<()>>,
}

#[derive(Default)]
pub struct ClusterManager(Mutex<std::collections::HashMap<String, Running>>);

fn run(app: AppHandle, cfg: ClusterConfig, stop: Arc<AtomicBool>, rx: Receiver<Cmd>) {
    let host = format!("{}:{}", cfg.host, cfg.port);
    let src = cfg.id.clone();
    let main = src == "main";
    let state = |connected: bool, error: Option<String>| ClusterState { source: src.clone(), connected, host: host.clone(), error };
    while !stop.load(Ordering::Relaxed) {
        let addr = match host.to_socket_addrs().ok().and_then(|mut a| a.next()) {
            Some(a) => a,
            None => {
                let _ = app.emit("cluster-state", state(false, Some(format!("não achei o endereço {host}"))));
                wait(&stop, Duration::from_secs(15));
                continue;
            }
        };
        let mut sock = match TcpStream::connect_timeout(&addr, Duration::from_secs(8)) {
            Ok(s) => s,
            Err(e) => {
                let _ = app.emit("cluster-state", state(false, Some(format!("não conectou em {host}: {e}"))));
                wait(&stop, Duration::from_secs(15));
                continue;
            }
        };
        sock.set_read_timeout(Some(Duration::from_millis(300))).ok();
        let _ = app.emit("cluster-state", state(true, None));

        let mut logged = false;
        let mut sent_init = false;
        let mut pending = String::new();
        let mut buf = [0u8; 4096];
        let mut last_data = Instant::now();
        let started = Instant::now();
        let err: Option<String> = loop {
            if stop.load(Ordering::Relaxed) {
                break None;
            }
            while let Ok(Cmd::Send(c)) = rx.try_recv() {
                if sock.write_all(format!("{c}\r\n").as_bytes()).is_err() {
                    break;
                }
            }
            match sock.read(&mut buf) {
                Ok(0) => break Some("o cluster fechou a conexão".into()),
                Ok(n) => {
                    last_data = Instant::now();
                    // tira os comandos de negociação do telnet (IAC ...)
                    let mut clean = Vec::with_capacity(n);
                    let mut i = 0;
                    while i < n {
                        if buf[i] == 255 && i + 2 < n {
                            i += 3;
                            continue;
                        }
                        clean.push(buf[i]);
                        i += 1;
                    }
                    pending.push_str(&String::from_utf8_lossy(&clean));
                    while let Some(pos) = pending.find('\n') {
                        let line: String = pending.drain(..=pos).collect();
                        let line = line.trim_end_matches(['\r', '\n']).trim_start_matches('\u{7}').to_string();
                        if line.is_empty() {
                            continue;
                        }
                        match parse_spot(&line) {
                            Some(mut sp) => {
                                sp.source = src.clone();
                                let _ = app.emit("cluster-spot", &sp);
                            }
                            None if main => {
                                let _ = app.emit("cluster-line", &line);
                            }
                            None => {}
                        }
                    }
                    // o pedido de login vem sem quebra de linha
                    if !logged && asks_login(pending.trim()) {
                        if main {
                            let _ = app.emit("cluster-line", pending.trim().to_string());
                        }
                        pending.clear();
                        let _ = sock.write_all(format!("{}\r\n", cfg.call).as_bytes());
                        logged = true;
                    }
                }
                Err(e) if e.kind() == std::io::ErrorKind::WouldBlock || e.kind() == std::io::ErrorKind::TimedOut => {}
                Err(e) => break Some(format!("conexão caiu: {e}")),
            }
            // alguns clusters não pedem login com texto: manda o indicativo depois de 4 s
            if !logged && started.elapsed() > Duration::from_secs(4) {
                let _ = sock.write_all(format!("{}\r\n", cfg.call).as_bytes());
                logged = true;
            }
            if logged && !sent_init && started.elapsed() > Duration::from_secs(6) {
                for c in cfg.init.lines().map(str::trim).filter(|c| !c.is_empty()) {
                    let _ = sock.write_all(format!("{c}\r\n").as_bytes());
                }
                sent_init = true;
            }
            // sem nada por 10 min: considera caída
            if last_data.elapsed() > Duration::from_secs(600) {
                break Some("sem dados há 10 minutos".into());
            }
        };
        let _ = sock.shutdown(std::net::Shutdown::Both);
        if stop.load(Ordering::Relaxed) {
            break;
        }
        let _ = app.emit("cluster-state", state(false, err));
        wait(&stop, Duration::from_secs(10));
    }
    let _ = app.emit("cluster-state", ClusterState { source: src, ..Default::default() });
}

fn wait(stop: &AtomicBool, d: Duration) {
    let end = Instant::now() + d;
    while Instant::now() < end && !stop.load(Ordering::Relaxed) {
        std::thread::sleep(Duration::from_millis(100));
    }
}

/// Desliga uma fonte (`Some(id)`) ou todas (`None`).
fn stop_running(mgr: &ClusterManager, id: Option<&str>) {
    let old: Vec<Running> = {
        let mut m = mgr.0.lock().unwrap();
        match id {
            Some(i) => m.remove(i).into_iter().collect(),
            None => m.drain().map(|(_, r)| r).collect(),
        }
    };
    for r in &old {
        r.stop.store(true, Ordering::Relaxed);
    }
    for mut r in old {
        if let Some(j) = r.join.take() {
            let _ = j.join();
        }
    }
}

#[tauri::command]
pub fn cluster_connect(app: AppHandle, mgr: State<'_, ClusterManager>, config: ClusterConfig) -> Result<(), String> {
    if config.call.trim().is_empty() {
        return Err("configure o seu indicativo antes".into());
    }
    let id = config.id.clone();
    stop_running(&mgr, Some(&id));
    let stop = Arc::new(AtomicBool::new(false));
    let (tx, rx) = mpsc::channel();
    let s2 = stop.clone();
    let join = std::thread::Builder::new()
        .name(format!("cluster-{id}"))
        .spawn(move || run(app, config, s2, rx))
        .map_err(|e| e.to_string())?;
    mgr.0.lock().unwrap().insert(id, Running { stop, tx, join: Some(join) });
    Ok(())
}

/// Sem `id` desliga todas as fontes.
#[tauri::command]
pub fn cluster_disconnect(mgr: State<'_, ClusterManager>, id: Option<String>) {
    stop_running(&mgr, id.as_deref());
}

/// Fontes ligadas agora.
#[tauri::command]
pub fn cluster_sources(mgr: State<'_, ClusterManager>) -> Vec<String> {
    mgr.0.lock().unwrap().keys().cloned().collect()
}

#[tauri::command]
pub fn cluster_send(mgr: State<'_, ClusterManager>, text: String) -> Result<(), String> {
    match mgr.0.lock().unwrap().get("main") {
        Some(r) => r.tx.send(Cmd::Send(text)).map_err(|e| e.to_string()),
        None => Err("cluster desligado".into()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn spot_de_si_mesmo() {
        // o indicativo do spot dentro do de quem mandou: o comentário não pode levar o resto da linha
        let s = parse_spot("DX de PR8EP-2:    14025.0  PR8EP        CQ DX                  2130Z").unwrap();
        assert_eq!((s.call.as_str(), s.comment.as_str(), s.time.as_str()), ("PR8EP", "CQ DX", "2130"));
        let s = parse_spot("DX de PR8EP:      14025.0  PR8EP                               2130Z").unwrap();
        assert_eq!((s.comment.as_str(), s.time.as_str()), ("", "2130"));
    }

    #[test]
    fn spot_dxspider() {
        let s = parse_spot("DX de W3LPL:     14025.0  JA1XYZ       CW 559 up 1                 2130Z").unwrap();
        assert_eq!(s.spotter, "W3LPL");
        assert_eq!(s.freq_khz, 14025.0);
        assert_eq!(s.call, "JA1XYZ");
        assert_eq!(s.comment, "CW 559 up 1");
        assert_eq!(s.time, "2130");
    }

    #[test]
    fn spot_rbn_e_sem_comentario() {
        let s = parse_spot("DX de PY2XB-#:   7074.0  PR8EP        FT8 -12 dB                     0012Z").unwrap();
        assert_eq!(s.spotter, "PY2XB");
        assert_eq!(s.call, "PR8EP");
        let s = parse_spot("DX de K1TTT:     28074.0  ZS6ABC                                       1515Z").unwrap();
        assert_eq!(s.comment, "");
        assert_eq!(s.time, "1515");
    }

    #[test]
    fn nao_e_spot() {
        assert!(parse_spot("WWV de W0MU <18>:   SFI=150, A=5, K=1").is_none());
        assert!(parse_spot("Hello PR8EP").is_none());
    }

    #[test]
    fn pedido_de_login() {
        assert!(asks_login("login:"));
        assert!(asks_login("Please enter your call:"));
        assert!(!asks_login("Welcome to the cluster"));
    }
}
