//! Manipulador de CW.
//!
//! Modos:
//! - `winkeyer`: K1EL WinKeyer (WK2/WK3) numa porta COM própria (1200 8N2, modo host).
//! - `serial`:   chaveia o rádio pela linha DTR ou RTS de uma porta COM (ex.: a "Standard COM"
//!   do FT-710 com o menu PC KEYING em DTR/RTS, ou uma interface com transistor).
//! - O CW pelo CAT (Kenwood/Elecraft "KY", Icom 0x17, rigctld "b") e pela linha DTR/RTS da
//!   própria porta do CAT ficam no laço do rádio (rig.rs), que já tem a porta aberta.
//!
//! O texto aceita prossinais entre < >: "<AR>", "<SK>", "<BK>" saem sem espaço entre letras.

use serde::{Deserialize, Serialize};
use std::collections::VecDeque;
use std::io::{Read, Write};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::{self, Receiver, Sender};
use std::sync::{Arc, Mutex};
use std::thread::JoinHandle;
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter, State};

// ---------------------------------------------------------------- Morse

fn morse(c: char) -> Option<&'static str> {
    Some(match c.to_ascii_uppercase() {
        'A' => ".-", 'B' => "-...", 'C' => "-.-.", 'D' => "-..", 'E' => ".", 'F' => "..-.",
        'G' => "--.", 'H' => "....", 'I' => "..", 'J' => ".---", 'K' => "-.-", 'L' => ".-..",
        'M' => "--", 'N' => "-.", 'O' => "---", 'P' => ".--.", 'Q' => "--.-", 'R' => ".-.",
        'S' => "...", 'T' => "-", 'U' => "..-", 'V' => "...-", 'W' => ".--", 'X' => "-..-",
        'Y' => "-.--", 'Z' => "--..",
        '0' => "-----", '1' => ".----", '2' => "..---", '3' => "...--", '4' => "....-",
        '5' => ".....", '6' => "-....", '7' => "--...", '8' => "---..", '9' => "----.",
        '/' => "-..-.", '?' => "..--..", '.' => ".-.-.-", ',' => "--..--", '=' => "-...-",
        '+' => ".-.-.", '-' => "-....-", '@' => ".--.-.", '!' => "-.-.--", '(' => "-.--.", ')' => "-.--.-",
        '\'' => ".----.", ':' => "---...", '"' => ".-..-.",
        _ => return None,
    })
}

/// Texto → lista de (ligado?, unidades). Uma unidade = um ponto.
/// Ponto 1, traço 3, entre elementos 1, entre letras 3, entre palavras 7.
pub(crate) fn elements(text: &str) -> Vec<(bool, u32)> {
    let mut out: Vec<(bool, u32)> = Vec::new();
    let gap = |out: &mut Vec<(bool, u32)>, n: u32| {
        if out.is_empty() {
            return;
        }
        match out.last_mut() {
            Some((false, u)) => *u = (*u).max(n),
            _ => out.push((false, n)),
        }
    };
    let mut in_pro = false;
    for c in text.chars() {
        match c {
            '<' => {
                gap(&mut out, 3);
                in_pro = true;
            }
            '>' => in_pro = false,
            ' ' | '\n' | '\t' => gap(&mut out, 7),
            _ => {
                let Some(code) = morse(c) else { continue };
                gap(&mut out, if in_pro { 1 } else { 3 });
                for (i, e) in code.chars().enumerate() {
                    if i > 0 {
                        out.push((false, 1));
                    }
                    out.push((true, if e == '-' { 3 } else { 1 }));
                }
            }
        }
    }
    while matches!(out.last(), Some((false, _))) {
        out.pop();
    }
    out
}

/// Duração do texto em milissegundos (para os modos que mandam o texto ao rádio).
pub(crate) fn duration_ms(text: &str, wpm: u32) -> u64 {
    let units: u32 = elements(text).iter().map(|e| e.1).sum::<u32>() + 7;
    units as u64 * 1200 / wpm.clamp(5, 60) as u64
}

/// Toca o texto chaveando `key(true/false)`. Para no meio se `abort()` disser.
/// Devolve false se foi interrompido.
pub(crate) fn play(text: &str, wpm: u32, key: &mut dyn FnMut(bool), abort: &mut dyn FnMut() -> bool) -> bool {
    let dot = Duration::from_micros(1_200_000 / wpm.clamp(5, 60) as u64);
    let mut t = Instant::now();
    for (on, units) in elements(text) {
        if abort() {
            key(false);
            return false;
        }
        key(on);
        t += dot * units;
        // dorme até o fim do elemento, olhando o "parar" a cada 20 ms
        loop {
            let now = Instant::now();
            if now >= t {
                break;
            }
            std::thread::sleep((t - now).min(Duration::from_millis(20)));
            if !on && abort() {
                return false;
            }
        }
    }
    key(false);
    true
}

// ---------------------------------------------------------------- WinKeyer

/// Comandos do WinKeyer (modo host).
pub(crate) mod wk {
    pub const OPEN: [u8; 2] = [0x00, 0x02];
    pub const CLOSE: [u8; 2] = [0x00, 0x03];
    pub const CLEAR: [u8; 1] = [0x0A];
    pub fn speed(wpm: u32) -> [u8; 2] {
        [0x02, wpm.clamp(5, 99) as u8]
    }
    /// Texto que o WinKeyer entende: maiúsculas, prossinal "<AR>" vira o comando 0x1B + 2 letras.
    pub fn text(s: &str) -> Vec<u8> {
        let mut out = Vec::new();
        let mut chars = s.chars().peekable();
        while let Some(c) = chars.next() {
            if c == '<' {
                let pro: String = chars.by_ref().take_while(|&c| c != '>').collect();
                let mut p = pro.chars().filter(|c| c.is_ascii_alphanumeric()).map(|c| c.to_ascii_uppercase() as u8);
                if let (Some(a), Some(b)) = (p.next(), p.next()) {
                    out.extend_from_slice(&[0x1B, a, b]);
                }
                continue;
            }
            let u = c.to_ascii_uppercase();
            if u.is_ascii() && (u.is_ascii_alphanumeric() || " /?.,=+-@!()'\":".contains(u)) {
                out.push(u as u8);
            }
        }
        out
    }
}

// ---------------------------------------------------------------- laço

#[derive(Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct KeyerConfig {
    /// winkeyer ou serial
    pub kind: String,
    pub port: String,
    /// dtr ou rts (modo serial)
    #[serde(default)]
    pub line: String,
    #[serde(default)]
    pub invert: bool,
    pub wpm: u32,
}

#[derive(Serialize, Clone, Default, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct KeyerState {
    pub connected: bool,
    pub busy: bool,
    pub wpm: u32,
    /// Versão do WinKeyer (0 = não é WinKeyer).
    pub version: u8,
    pub error: Option<String>,
}

enum Cmd {
    Send(String),
    Stop,
    Wpm(u32),
}

struct Running {
    stop: Arc<AtomicBool>,
    tx: Sender<Cmd>,
    join: Option<JoinHandle<()>>,
}

#[derive(Default)]
pub struct KeyerManager(Mutex<Option<Running>>);

fn open(cfg: &KeyerConfig) -> Result<Box<dyn serialport::SerialPort>, String> {
    if cfg.port.is_empty() {
        return Err("escolha a porta COM do manipulador".into());
    }
    let wk = cfg.kind == "winkeyer";
    let mut p = serialport::new(&cfg.port, if wk { 1200 } else { 9600 })
        .stop_bits(if wk { serialport::StopBits::Two } else { serialport::StopBits::One })
        .timeout(Duration::from_millis(100))
        .open()
        .map_err(|e| format!("não consegui abrir {}: {e} (é a mesma porta do CAT? use 'pela porta do CAT')", cfg.port))?;
    if wk {
        // o WinKeyer é alimentado/resetado pelo DTR em algumas versões
        let _ = p.write_data_terminal_ready(true);
        let _ = p.write_request_to_send(false);
    } else {
        let _ = p.write_data_terminal_ready(cfg.invert);
        let _ = p.write_request_to_send(cfg.invert);
    }
    Ok(p)
}

/// Liga o manipulador. Se o cabo soltar, avisa e tenta de novo a cada 5 s; a primeira ligação que
/// não dá certo não se repete sozinha (a porta pode ser de outro aparelho).
fn run(app: AppHandle, cfg: KeyerConfig, stop: Arc<AtomicBool>, rx: Receiver<Cmd>) {
    let emit = |st: KeyerState| {
        let _ = app.emit("keyer-state", &st);
    };
    let mut ligou = false;
    while !stop.load(Ordering::Relaxed) {
        let erro = match session(&emit, &cfg, &stop, &rx, &mut ligou) {
            Ok(()) => return,
            Err(e) => e,
        };
        emit(KeyerState { error: Some(erro), ..Default::default() });
        if !ligou {
            return;
        }
        let fim = Instant::now() + Duration::from_secs(5);
        while Instant::now() < fim && !stop.load(Ordering::Relaxed) {
            std::thread::sleep(Duration::from_millis(50));
        }
        // o que pediram com o cabo solto não pode sair sozinho quando ele voltar
        while rx.try_recv().is_ok() {}
    }
}

fn caiu(e: impl std::fmt::Display) -> String {
    format!("o manipulador de CW parou de responder (cabo solto?): {e}")
}

/// Um período com a porta aberta. `Err`: a porta falhou (o CW não saiu, ou não saiu inteiro).
fn session(emit: &dyn Fn(KeyerState), cfg: &KeyerConfig, stop: &AtomicBool, rx: &Receiver<Cmd>, ligou: &mut bool) -> Result<(), String> {
    let mut port = open(cfg)?;
    let mut wpm = cfg.wpm.clamp(5, 60);
    let mut version = 0u8;
    if cfg.kind == "winkeyer" {
        std::thread::sleep(Duration::from_millis(300));
        let _ = port.clear(serialport::ClearBuffer::Input);
        let _ = port.write_all(&wk::OPEN);
        let deadline = Instant::now() + Duration::from_millis(1000);
        let mut b = [0u8; 8];
        while Instant::now() < deadline && version == 0 {
            if let Ok(n) = port.read(&mut b) {
                if let Some(&v) = b[..n].iter().find(|&&v| v > 0 && v < 0x40) {
                    version = v;
                }
            }
        }
        if version == 0 {
            return Err("o WinKeyer não respondeu (porta certa? 1200 bps)".into());
        }
        port.write_all(&wk::speed(wpm)).map_err(caiu)?;
    }
    *ligou = true;
    let base = KeyerState { connected: true, wpm, version, ..Default::default() };
    emit(base.clone());
    let line_rts = cfg.line == "rts";
    let inv = cfg.invert;
    // o que chega enquanto uma mensagem sai (outra mensagem, velocidade) espera aqui: antes se perdia
    let mut later: VecDeque<Cmd> = VecDeque::new();
    while !stop.load(Ordering::Relaxed) {
        let cmd = match later.pop_front() {
            Some(c) => c,
            None => match rx.recv_timeout(Duration::from_millis(200)) {
                Ok(c) => c,
                Err(mpsc::RecvTimeoutError::Timeout) => {
                    // cabo solto aparece aqui, e não só na hora de transmitir
                    port.bytes_to_read().map_err(caiu)?;
                    continue;
                }
                Err(_) => break,
            },
        };
        match cmd {
            Cmd::Wpm(w) => {
                wpm = w.clamp(5, 60);
                if cfg.kind == "winkeyer" {
                    port.write_all(&wk::speed(wpm)).map_err(caiu)?;
                }
                emit(KeyerState { wpm, ..base.clone() });
            }
            Cmd::Stop => {
                if cfg.kind == "winkeyer" {
                    port.write_all(&wk::CLEAR).map_err(caiu)?;
                }
                emit(KeyerState { wpm, ..base.clone() });
            }
            Cmd::Send(text) => {
                emit(KeyerState { busy: true, wpm, ..base.clone() });
                if cfg.kind == "winkeyer" {
                    port.write_all(&wk::text(&text)).map_err(caiu)?;
                    // o WinKeyer toca sozinho; esperamos o tempo do texto (ou um "parar")
                    let end = Instant::now() + Duration::from_millis(duration_ms(&text, wpm));
                    while Instant::now() < end {
                        match rx.recv_timeout(Duration::from_millis(50)) {
                            Ok(Cmd::Stop) => {
                                let _ = port.write_all(&wk::CLEAR);
                                later.clear();
                                break;
                            }
                            Ok(Cmd::Wpm(w)) => {
                                wpm = w.clamp(5, 60);
                                let _ = port.write_all(&wk::speed(wpm));
                            }
                            Ok(c) => later.push_back(c),
                            Err(_) => {
                                port.bytes_to_read().map_err(caiu)?;
                            }
                        }
                    }
                } else {
                    let falha: std::cell::RefCell<Option<String>> = Default::default();
                    let mut key = |on: bool| {
                        let v = on != inv;
                        let r = if line_rts { port.write_request_to_send(v) } else { port.write_data_terminal_ready(v) };
                        if let Err(e) = r {
                            falha.borrow_mut().get_or_insert(caiu(e));
                        }
                    };
                    let mut abort = || loop {
                        if falha.borrow().is_some() {
                            break true;
                        }
                        match rx.try_recv() {
                            Ok(Cmd::Stop) => {
                                later.clear();
                                break true;
                            }
                            Ok(c) => later.push_back(c),
                            Err(_) => break stop.load(Ordering::Relaxed),
                        }
                    };
                    play(&text, wpm, &mut key, &mut abort);
                    if let Some(e) = falha.take() {
                        return Err(e);
                    }
                    // velocidade trocada no meio: vale já para a próxima mensagem
                    later.retain(|c| {
                        if let Cmd::Wpm(w) = c {
                            wpm = (*w).clamp(5, 60);
                            return false;
                        }
                        true
                    });
                }
                // outra mensagem na fila: continua ocupado (o {LOG} só grava depois da última)
                let busy = later.iter().any(|c| matches!(c, Cmd::Send(_)));
                emit(KeyerState { wpm, busy, ..base.clone() });
            }
        }
    }
    if cfg.kind == "winkeyer" {
        let _ = port.write_all(&wk::CLEAR);
        let _ = port.write_all(&wk::CLOSE);
    } else {
        let _ = port.write_data_terminal_ready(inv);
        let _ = port.write_request_to_send(inv);
    }
    emit(KeyerState::default());
    Ok(())
}

pub(crate) fn stop_running(mgr: &KeyerManager) {
    if let Some(mut r) = mgr.0.lock().unwrap().take() {
        r.stop.store(true, Ordering::Relaxed);
        let _ = r.tx.send(Cmd::Stop);
        if let Some(j) = r.join.take() {
            let _ = j.join();
        }
    }
}

fn send(mgr: &KeyerManager, c: Cmd) -> Result<(), String> {
    match mgr.0.lock().unwrap().as_ref() {
        Some(r) => r.tx.send(c).map_err(|e| e.to_string()),
        None => Err("manipulador de CW não conectado".into()),
    }
}

#[tauri::command]
pub fn keyer_connect(app: AppHandle, mgr: State<'_, KeyerManager>, config: KeyerConfig) -> Result<(), String> {
    stop_running(&mgr);
    let stop = Arc::new(AtomicBool::new(false));
    let (tx, rx) = mpsc::channel();
    let s2 = stop.clone();
    let join = std::thread::Builder::new()
        .name("keyer".into())
        .spawn(move || run(app, config, s2, rx))
        .map_err(|e| e.to_string())?;
    *mgr.0.lock().unwrap() = Some(Running { stop, tx, join: Some(join) });
    Ok(())
}

#[tauri::command]
pub fn keyer_disconnect(mgr: State<'_, KeyerManager>) {
    stop_running(&mgr);
}

#[tauri::command]
pub fn keyer_send(mgr: State<'_, KeyerManager>, text: String) -> Result<(), String> {
    send(&mgr, Cmd::Send(text))
}

#[tauri::command]
pub fn keyer_stop(mgr: State<'_, KeyerManager>) -> Result<(), String> {
    send(&mgr, Cmd::Stop)
}

#[tauri::command]
pub fn keyer_wpm(mgr: State<'_, KeyerManager>, wpm: u32) -> Result<(), String> {
    send(&mgr, Cmd::Wpm(wpm))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn tempos_do_morse() {
        // "PARIS " = 50 unidades: a palavra padrão do WPM
        let u: u32 = elements("PARIS").iter().map(|e| e.1).sum::<u32>() + 7;
        assert_eq!(u, 50);
        assert_eq!(elements("E"), vec![(true, 1)]);
        assert_eq!(elements("EE"), vec![(true, 1), (false, 3), (true, 1)]);
        assert_eq!(elements("E E"), vec![(true, 1), (false, 7), (true, 1)]);
        // prossinal: AR sem espaço de letra
        assert_eq!(elements("<AR>"), elements("+"));
        assert!(elements("é#").is_empty());
        // 20 WPM: ponto de 60 ms, PARIS em 3 s
        assert_eq!(duration_ms("PARIS", 20), 3000);
    }

    #[test]
    fn toca_e_para() {
        let mut keys = Vec::new();
        let ok = play("EE", 60, &mut |on| keys.push(on), &mut || false);
        assert!(ok);
        assert_eq!(keys, vec![true, false, true, false]);
        let mut n = 0;
        let ok = play("TEST", 60, &mut |_| {}, &mut || {
            n += 1;
            n > 2
        });
        assert!(!ok);
    }

    #[test]
    fn winkeyer() {
        assert_eq!(wk::speed(25), [0x02, 25]);
        assert_eq!(wk::text("cq de pr8ep"), b"CQ DE PR8EP".to_vec());
        assert_eq!(wk::text("73 <SK>"), vec![b'7', b'3', b' ', 0x1B, b'S', b'K']);
        assert_eq!(wk::text("ação"), b"AO".to_vec());
    }
}
