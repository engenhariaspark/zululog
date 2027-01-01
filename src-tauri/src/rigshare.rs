//! Rádio compartilhado: o Papa Yankee Logger fica com a porta COM e atende os outros programas (WSJT-X, JTDX,
//! FLDigi...) pela rede, falando a mesma língua do `rigctld` do Hamlib. No outro programa, o rádio é
//! "Hamlib NET rigctl" em 127.0.0.1:4532.
//!
//! Ler (frequência, modo, split) sai do que o laço do CAT leu por último; mandar (frequência, modo,
//! PTT) entra na fila do laço e só responde depois de feito. Só atende este computador.

use crate::rig::{hamlib_mode, Cmd, RigState};
use std::io::{BufRead, BufReader, ErrorKind, Read, Write};
use std::net::{TcpListener, TcpStream};
use std::sync::atomic::{AtomicBool, AtomicU32, AtomicU64, Ordering};
use std::sync::mpsc::{self, Sender};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

/// Códigos de erro do Hamlib.
const EINVAL: i32 = -1;
const ENIMPL: i32 = -4;
const ETIMEOUT: i32 = -5;
const EIO: i32 = -6;
const ERJCTED: i32 = -9;
const ENAVAIL: i32 = -11;

/// Quanto o outro programa espera por um comando. O Hamlib desiste em uns 10 s.
const WAIT: Duration = Duration::from_secs(4);

/// O que o laço do CAT conta ao servidor.
#[derive(Default)]
pub(crate) struct Shared {
    pub state: Mutex<RigState>,
    pub ptt: AtomicBool,
    pub clients: AtomicU32,
    /// O painel do rádio está na tela: só então os ajustes são lidos.
    pub panel: AtomicBool,
    /// Uma barra nova entrou na tela e está vazia: manda tudo de novo, mesmo sem mudança.
    pub panel_again: AtomicBool,
    /// Os medidores estão na tela.
    pub meters: AtomicBool,
    pub meters_again: AtomicBool,
}

impl Shared {
    pub(crate) fn set(&self, st: &RigState) {
        *self.state.lock().unwrap() = st.clone();
    }
}

/// Pedido que espera resposta: o laço responde em `done`. `gone` = quem pediu já desistiu. `ui` = é da tela do
/// Papa Yankee Logger (e não de outro programa pela rede).
pub(crate) struct Net {
    pub cmd: Box<Cmd>,
    pub done: Sender<Result<(), String>>,
    pub gone: Arc<AtomicBool>,
    pub ui: bool,
    /// Quando o pedido chegou.
    pub at: Instant,
}

/// Nome do modo no Hamlib, para responder. Modo que não sabemos dizer: "NONE".
fn mode_out(mode: &str) -> &'static str {
    match mode {
        "LSB" => "LSB",
        "USB" => "USB",
        "CW" => "CW",
        "CW-R" => "CWR",
        "AM" => "AM",
        "FM" => "FM",
        "RTTY" => "RTTY",
        "RTTY-R" => "RTTYR",
        "DATA-U" => "PKTUSB",
        "DATA-L" => "PKTLSB",
        "DATA-FM" => "PKTFM",
        _ => "NONE",
    }
}

fn is_vfo(w: &str) -> bool {
    matches!(w, "VFOA" | "VFOB" | "VFOC" | "currVFO" | "VFO" | "MEM" | "Main" | "Sub" | "TX" | "RX" | "MainA" | "MainB" | "SubA" | "SubB")
}

fn width(mode: &str) -> u32 {
    match mode {
        "CW" | "CW-R" | "RTTY" | "RTTY-R" => 500,
        "AM" => 6000,
        "FM" | "DATA-FM" => 12000,
        _ => 3000,
    }
}

/// Descrição do rádio que o Hamlib pede ao conectar (protocolo 0): uma faixa só, de 30 kHz a 10 GHz, com
/// todos os modos que o Papa Yankee Logger conhece. Quem recusa frequência ou modo é o rádio de verdade.
fn dump_state() -> String {
    const MODES: &str = "0x1dbf";
    let range = format!("30000.000000 10000000000.000000 {MODES} -1 -1 0x3 0x1\n");
    let zeros = "0 0 0 0 0 0 0\n";
    let mut s = String::from("0\n2\n2\n");
    // faixas de recepção e de transmissão, cada lista terminada em zeros
    for _ in 0..2 {
        s += &range;
        s += zeros;
    }
    s += &format!("{MODES} 1\n0 0\n"); // passo de sintonia
    s += &format!("{MODES} 3000\n0 0\n"); // filtro
    s += "0\n0\n0\n0\n"; // RIT, XIT, IF shift, anúncios
    s += zeros; // preamp
    s += zeros; // atenuador
    s += "0x0\n0x0\n0x0\n0x0\n0x0\n0x0\n"; // funções, níveis e parâmetros: nenhum
    s
}

/// Resposta a uma linha. `None` = o cliente quer sair. `run` põe o comando no laço e espera o resultado.
pub(crate) fn answer(line: &str, sh: &Shared, live: bool, run: &mut dyn FnMut(Cmd) -> i32) -> Option<String> {
    let mut it = line.split_whitespace().peekable();
    let head = match it.next() {
        Some(h) => h,
        None => return Some(String::new()),
    };
    // "modo VFO" (o WSJT-X liga): o VFO vem antes do valor, "F VFOA 14074000". No V ele é o próprio valor
    let named = if matches!(head, "V" | "\\set_vfo") { None } else { it.next_if(|w| is_vfo(w)) };
    let arg = it.next().unwrap_or("");
    let code = |c: i32| Some(format!("RPRT {c}\n"));
    // o que não depende do rádio
    match head {
        "q" | "Q" | "\\quit" => return None,
        "\\chk_vfo" => return Some("CHKVFO 0\n".into()),
        "\\set_vfo_opt" => return code(0),
        "\\dump_state" => return Some(dump_state()),
        "\\get_powerstat" => return Some(if live { "1\n".into() } else { format!("RPRT {EIO}\n") }),
        "_" | "\\get_info" => return Some("Papa Yankee Logger\n".into()),
        // soltar o PTT vale sempre, mesmo com o rádio sem responder
        "T" | "\\set_ptt" if arg == "0" => return code(run(Cmd::Ptt { on: false, line: "cat".into(), who: 0 })),
        _ => {}
    }
    let st = sh.state.lock().unwrap().clone();
    if !live || st.freq_hz == 0 {
        return code(EIO);
    }
    let tx_hz = if st.tx_hz > 0 { st.tx_hz } else { st.freq_hz };
    let vfo = |v: &str| if v == "B" { "VFOB" } else { "VFOA" };
    // VFO pedido pelo nome que não é o que está recebendo: dá para ler, não para mandar
    let other = named.is_some_and(|v| matches!(v, "VFOA" | "VFOB" | "Sub") && v != vfo(&st.rx_vfo));
    if other && matches!(head, "F" | "\\set_freq" | "M" | "\\set_mode") {
        return code(ENAVAIL);
    }
    match head {
        "f" | "\\get_freq" if other => match if st.rx_vfo == "B" { st.vfo_a_hz } else { st.vfo_b_hz } {
            0 => code(ENAVAIL),
            hz => Some(format!("{hz}\n")),
        },
        "f" | "\\get_freq" => Some(format!("{}\n", st.freq_hz)),
        "m" | "\\get_mode" => Some(format!("{}\n{}\n", mode_out(&st.mode), width(&st.mode))),
        "v" | "\\get_vfo" => Some(format!("{}\n", vfo(&st.rx_vfo))),
        "s" | "\\get_split_vfo" => Some(format!("{}\n{}\n", u8::from(st.tx_hz > 0), vfo(&st.tx_vfo))),
        "i" | "\\get_split_freq" => Some(format!("{tx_hz}\n")),
        "x" | "\\get_split_mode" => Some(format!("{}\n{}\n", mode_out(&st.mode), width(&st.mode))),
        "t" | "\\get_ptt" => Some(format!("{}\n", u8::from(sh.ptt.load(Ordering::Relaxed)))),
        "F" | "\\set_freq" => match arg.parse::<f64>() {
            Ok(hz) if hz >= 1.0 && hz < 1e12 => code(run(Cmd::SetFreq(hz.round() as u64))),
            _ => code(EINVAL),
        },
        "M" | "\\set_mode" => {
            let mode = hamlib_mode(arg);
            if mode.is_empty() {
                code(EINVAL)
            } else {
                code(run(Cmd::SetMode(mode)))
            }
        }
        "T" | "\\set_ptt" => match arg {
            "1" | "2" | "3" => code(run(Cmd::Ptt { on: true, line: "cat".into(), who: 0 })),
            _ => code(EINVAL),
        },
        // o VFO em uso é o do rádio: só confirma, não troca
        "V" | "\\set_vfo" => code(if arg == "currVFO" || arg == "Main" || arg == vfo(&st.rx_vfo) { 0 } else { ENAVAIL }),
        // o split fica no rádio: "sem split" já é verdade ou não dá para mudar daqui
        "S" | "\\set_split_vfo" => code(if arg == "0" && st.tx_hz == 0 { 0 } else { ENAVAIL }),
        "I" | "X" | "\\set_split_freq" | "\\set_split_mode" => code(ENAVAIL),
        _ => code(ENIMPL),
    }
}

/// Manda um comando ao laço do CAT e espera ele ser feito.
fn run_cmd(tx: &Sender<Cmd>, cmd: Cmd, wait: Duration) -> i32 {
    let (done, back) = mpsc::channel();
    let gone = Arc::new(AtomicBool::new(false));
    if tx.send(Cmd::Net(Net { cmd: Box::new(cmd), done, gone: gone.clone(), ui: false, at: Instant::now() })).is_err() {
        return EIO;
    }
    match back.recv_timeout(wait) {
        Ok(Ok(())) => 0,
        Ok(Err(_)) => ERJCTED,
        // descartado: o rádio saiu do ar
        Err(mpsc::RecvTimeoutError::Disconnected) => EIO,
        Err(mpsc::RecvTimeoutError::Timeout) => {
            // quem pediu já vai receber erro: o comando não pode sair sozinho depois
            gone.store(true, Ordering::Relaxed);
            ETIMEOUT
        }
    }
}

/// Número de cada programa ligado (0 é o próprio Papa Yankee Logger): o PTT só é solto por quem apertou.
static NEXT: AtomicU64 = AtomicU64::new(1);

/// Programas ligados ao mesmo tempo; o maior pedido do protocolo cabe com folga em LINE_MAX.
const MAX_CLIENTS: u32 = 16;
const LINE_MAX: usize = 512;

fn serve_client(sock: TcpStream, tx: &Sender<Cmd>, sh: &Shared, live: &AtomicBool, stop: &AtomicBool) {
    sock.set_read_timeout(Some(Duration::from_millis(300))).ok();
    // quem não lê as respostas não pode prender o servidor
    sock.set_write_timeout(Some(Duration::from_secs(2))).ok();
    sock.set_nodelay(true).ok();
    let mut w = match sock.try_clone() {
        Ok(w) => w,
        Err(_) => return,
    };
    let mut r = BufReader::new(sock);
    let mut line = String::new();
    // este programa apertou o PTT: se ele sumir, o rádio não pode ficar transmitindo
    let mut keyed = false;
    let me = NEXT.fetch_add(1, Ordering::Relaxed);
    while !stop.load(Ordering::Relaxed) {
        let room = (LINE_MAX - line.len()) as u64;
        match r.by_ref().take(room).read_line(&mut line) {
            Ok(0) => break,
            // enche a memória sem nunca terminar a linha: não é um programa de rádio
            Ok(_) if line.len() >= LINE_MAX && !line.ends_with('\n') => break,
            Ok(_) => {}
            // a metade da linha que já chegou continua em `line`
            Err(e) if matches!(e.kind(), ErrorKind::WouldBlock | ErrorKind::TimedOut) && line.len() < LINE_MAX => continue,
            Err(_) => break,
        }
        let mut run = |mut cmd: Cmd| {
            let ptt = if let Cmd::Ptt { on, who, .. } = &mut cmd {
                *who = me;
                Some(*on)
            } else {
                None
            };
            keyed |= ptt == Some(true);
            let c = run_cmd(tx, cmd, WAIT);
            if ptt == Some(true) && c == ETIMEOUT {
                // ele recebeu erro e não vai mandar soltar, mas o laço pode ter começado a apertar bem agora
                let _ = tx.send(Cmd::Ptt { on: false, line: "cat".into(), who: me });
            }
            if ptt == Some(false) && c == 0 {
                keyed = false;
            }
            c
        };
        let reply = answer(line.trim(), sh, live.load(Ordering::Relaxed), &mut run);
        line.clear();
        match reply {
            Some(s) if w.write_all(s.as_bytes()).is_ok() => {}
            _ => break,
        }
    }
    if keyed {
        let _ = tx.send(Cmd::Ptt { on: false, line: "cat".into(), who: me });
    }
}

/// Atende até `stop`. `notify` recebe quantos programas estão ligados ou o erro ao abrir a porta.
pub(crate) fn run_server(port: u16, tx: Sender<Cmd>, sh: Arc<Shared>, live: Arc<AtomicBool>, stop: Arc<AtomicBool>, notify: Arc<dyn Fn(u32, Option<String>) + Send + Sync>) {
    // a porta pode ainda estar presa por um instante quando o rádio é religado
    let mut tries = 0;
    let l = loop {
        match TcpListener::bind(("127.0.0.1", port)) {
            Ok(l) => break l,
            Err(_) if tries < 10 && !stop.load(Ordering::Relaxed) => {
                tries += 1;
                std::thread::sleep(Duration::from_millis(200));
            }
            Err(e) => {
                if !stop.load(Ordering::Relaxed) {
                    notify(0, Some(msg!("porta {0}: {1}", port, e)));
                }
                return;
            }
        }
    };
    l.set_nonblocking(true).ok();
    notify(0, None);
    while !stop.load(Ordering::Relaxed) {
        match l.accept() {
            // cheio: fecha na hora, e quem ligou fica sabendo
            Ok((s, _)) if sh.clients.load(Ordering::Relaxed) >= MAX_CLIENTS => drop(s),
            Ok((s, _)) => {
                s.set_nonblocking(false).ok();
                let (tx, sh, live, stop, notify) = (tx.clone(), sh.clone(), live.clone(), stop.clone(), notify.clone());
                std::thread::spawn(move || {
                    let n = sh.clients.fetch_add(1, Ordering::Relaxed) + 1;
                    notify(n, None);
                    serve_client(s, &tx, &sh, &live, &stop);
                    let n = sh.clients.fetch_sub(1, Ordering::Relaxed) - 1;
                    if !stop.load(Ordering::Relaxed) {
                        notify(n, None);
                    }
                });
            }
            Err(_) => std::thread::sleep(Duration::from_millis(100)),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn shared(freq_hz: u64, tx_hz: u64, mode: &str) -> Shared {
        let sh = Shared::default();
        sh.set(&RigState { connected: true, freq_hz, tx_hz, mode: mode.into(), rx_vfo: "A".into(), tx_vfo: if tx_hz > 0 { "B" } else { "A" }.into(), ..Default::default() });
        sh
    }

    #[test]
    fn leituras() {
        let sh = shared(14_074_000, 0, "DATA-U");
        let mut no = |_: Cmd| -> i32 { panic!("leitura não manda comando") };
        let mut ask = |l: &str| answer(l, &sh, true, &mut no).unwrap();
        assert_eq!(ask("f"), "14074000\n");
        assert_eq!(ask("m"), "PKTUSB\n3000\n");
        assert_eq!(ask("s"), "0\nVFOA\n");
        assert_eq!(ask("i"), "14074000\n");
        assert_eq!(ask("t"), "0\n");
        assert_eq!(ask("\\chk_vfo"), "CHKVFO 0\n");
        assert_eq!(ask("S 0 VFOA"), "RPRT 0\n");
        assert_eq!(ask("S 1 VFOB"), "RPRT -11\n");
        assert_eq!(ask("L AF 0.5"), "RPRT -4\n");
        assert_eq!(ask("F abc"), "RPRT -1\n");
        assert_eq!(ask("M XYZ 0"), "RPRT -1\n");
        assert_eq!(ask("T 9"), "RPRT -1\n");
        // modo VFO, como o WSJT-X manda
        assert_eq!(ask("\\set_vfo_opt 1"), "RPRT 0\n");
        assert_eq!(ask("f currVFO"), "14074000\n");
        assert_eq!(ask("f VFOB"), "RPRT -11\n"); // o VFO B não foi lido
        assert_eq!(ask("F VFOB 7074000"), "RPRT -11\n");
        assert_eq!(ask("t VFOA"), "0\n");
        // em split o rádio transmite no outro VFO, e daqui não dá para desligar
        let sh = shared(14_195_000, 14_200_000, "USB");
        let mut ask = |l: &str| answer(l, &sh, true, &mut no).unwrap();
        assert_eq!(ask("s"), "1\nVFOB\n");
        assert_eq!(ask("i"), "14200000\n");
        assert_eq!(ask("S 0 VFOA"), "RPRT -11\n");
    }

    #[test]
    fn comandos() {
        let sh = shared(14_074_000, 0, "DATA-U");
        let mut got = Vec::new();
        let mut run = |c: Cmd| {
            got.push(match c {
                Cmd::SetFreq(hz) => format!("F{hz}"),
                Cmd::SetMode(m) => m,
                Cmd::Ptt { on, line, .. } => format!("{line}{on}"),
                _ => "?".into(),
            });
            0
        };
        for l in ["F 7074000.000000", "M PKTUSB -1", "T 1", "T 0", "F VFOA 14074055.000000", "M currVFO PKTUSB -1", "T VFOA 1", "T currVFO 0"] {
            assert_eq!(answer(l, &sh, true, &mut run).unwrap(), "RPRT 0\n");
        }
        // rádio fora do ar: nada sai, a não ser soltar o PTT
        assert_eq!(answer("T 1", &sh, false, &mut run).unwrap(), "RPRT -6\n");
        assert_eq!(answer("f", &sh, false, &mut run).unwrap(), "RPRT -6\n");
        assert_eq!(answer("T 0", &sh, false, &mut run).unwrap(), "RPRT 0\n");
        assert!(answer("q", &sh, true, &mut run).is_none());
        assert_eq!(got, ["F7074000", "DATA-U", "cattrue", "catfalse", "F14074055", "DATA-U", "cattrue", "catfalse", "catfalse"]);
    }

    #[test]
    fn comando_que_demorou_fica_cancelado() {
        let (tx, rx) = mpsc::channel();
        assert_eq!(run_cmd(&tx, Cmd::Ptt { on: true, line: "cat".into(), who: 1 }, Duration::from_millis(20)), ETIMEOUT);
        match rx.try_recv() {
            Ok(Cmd::Net(n)) => assert!(n.gone.load(Ordering::Relaxed)),
            _ => panic!("devia estar na fila"),
        }
        drop(rx);
        assert_eq!(run_cmd(&tx, Cmd::SetFreq(1), WAIT), EIO);
    }

    /// O WSJT-X fechou (ou travou) transmitindo: o PTT é solto.
    #[test]
    fn programa_que_some_solta_o_ptt() {
        let (tx, rx) = mpsc::channel();
        let (sh, live, stop) = (Arc::new(shared(14_074_000, 0, "USB")), Arc::new(AtomicBool::new(true)), Arc::new(AtomicBool::new(false)));
        let l = TcpListener::bind("127.0.0.1:0").unwrap();
        let mut c = TcpStream::connect(l.local_addr().unwrap()).unwrap();
        let (s, _) = l.accept().unwrap();
        let st = stop.clone();
        let h = std::thread::spawn(move || serve_client(s, &tx, &sh, &live, &st));
        c.write_all(b"T 1\n").unwrap();
        match rx.recv_timeout(Duration::from_secs(2)).unwrap() {
            Cmd::Net(n) => {
                assert!(matches!(*n.cmd, Cmd::Ptt { on: true, .. }));
                n.done.send(Ok(())).unwrap();
            }
            _ => panic!(),
        }
        drop(c);
        assert!(matches!(rx.recv_timeout(Duration::from_secs(2)).unwrap(), Cmd::Ptt { on: false, who: 1.., .. }));
        h.join().unwrap();
    }

    /// Linha que nunca termina: o programa é desligado, e o PTT que ele apertou é solto.
    #[test]
    fn linha_sem_fim_e_desligada() {
        let (tx, rx) = mpsc::channel::<Cmd>();
        let (sh, live, stop) = (Arc::new(shared(14_074_000, 0, "USB")), Arc::new(AtomicBool::new(true)), Arc::new(AtomicBool::new(false)));
        let l = TcpListener::bind("127.0.0.1:0").unwrap();
        let mut c = TcpStream::connect(l.local_addr().unwrap()).unwrap();
        let (s, _) = l.accept().unwrap();
        let h = std::thread::spawn(move || serve_client(s, &tx, &sh, &live, &stop));
        c.write_all(b"f\n").unwrap();
        let mut b = [0u8; 9];
        c.read_exact(&mut b).unwrap();
        assert_eq!(&b, b"14074000\n");
        let _ = c.write_all(&vec![b'x'; LINE_MAX * 4]);
        h.join().unwrap();
        assert!(rx.try_recv().is_err());
    }

    /// Mais programas do que cabem: o último é recusado, e os outros continuam.
    #[test]
    fn programas_demais_sao_recusados() {
        let port = TcpListener::bind("127.0.0.1:0").unwrap().local_addr().unwrap().port();
        let (tx, _rx) = mpsc::channel::<Cmd>();
        let (sh, live, stop) = (Arc::new(shared(14_074_000, 0, "USB")), Arc::new(AtomicBool::new(true)), Arc::new(AtomicBool::new(false)));
        let (s2, st2) = (sh.clone(), stop.clone());
        let h = std::thread::spawn(move || run_server(port, tx, s2, live, st2, Arc::new(|_, _| {})));
        let ask = |c: &mut TcpStream| {
            c.set_read_timeout(Some(Duration::from_secs(3))).unwrap();
            let _ = c.write_all(b"f\n");
            let mut b = [0u8; 9];
            c.read_exact(&mut b).is_ok()
        };
        let mut all = Vec::new();
        for _ in 0..MAX_CLIENTS {
            let mut c = (0..50).find_map(|_| TcpStream::connect(("127.0.0.1", port)).ok().or_else(|| { std::thread::sleep(Duration::from_millis(50)); None })).unwrap();
            assert!(ask(&mut c));
            all.push(c);
        }
        assert!(!ask(&mut TcpStream::connect(("127.0.0.1", port)).unwrap()));
        assert!(ask(&mut all[0]));
        stop.store(true, Ordering::Relaxed);
        h.join().unwrap();
    }
}
