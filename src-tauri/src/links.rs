//! Ligação com outros programas (além do WSJT-X):
//! - N1MM Logger+ (e o FLDigi, que manda no mesmo formato): XML `<contactinfo>` por UDP
//!   (porta 12060 por padrão) → evento `link-qso` com o QSO em ADIF.
//! - JS8Call: API UDP em JSON (porta 2242 por padrão); `LOG.QSO` traz o ADIF → `link-qso`.
//! - FLDigi por XML-RPC (porta 7362): indicativo, frequência e modo na tela dele.
//! - Repasse: cada QSO gravado vai para outro programa (GridTracker…) como "Logged ADIF" do WSJT-X.
//! - Abrir programas junto com o Papa Yankee Logger.

use serde::{Deserialize, Serialize};
use std::net::UdpSocket;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::thread::JoinHandle;
use std::time::Duration;
use tauri::{AppHandle, Emitter, State};

#[derive(Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct LinksConfig {
    #[serde(default)]
    pub n1mm: bool,
    #[serde(default = "default_n1mm")]
    pub n1mm_port: u16,
    #[serde(default)]
    pub js8: bool,
    #[serde(default = "default_js8")]
    pub js8_port: u16,
    /// Aceitar também de outros micros da rede (padrão: só deste PC).
    #[serde(default)]
    pub lan: bool,
}
fn default_n1mm() -> u16 {
    12060
}
fn default_js8() -> u16 {
    2242
}

#[derive(Serialize, Clone, Debug, PartialEq)]
pub struct LinkQso {
    /// "N1MM", "FLDigi" ou "JS8Call"
    pub source: String,
    pub adif: String,
}

fn field(k: &str, v: &str) -> String {
    let v = v.trim();
    if v.is_empty() {
        String::new()
    } else {
        format!("<{}:{}>{} ", k, v.chars().count(), v)
    }
}

/// Valor de uma tag XML simples (`<call>PY2X</call>`), sem diferença de maiúscula.
fn tag(xml: &str, name: &str) -> String {
    let low = xml.to_ascii_lowercase();
    let open = format!("<{}>", name.to_ascii_lowercase());
    let close = format!("</{}>", name.to_ascii_lowercase());
    match (low.find(&open), low.find(&close)) {
        (Some(i), Some(j)) if j > i => xml[i + open.len()..j].trim().replace("&amp;", "&").replace("&lt;", "<").replace("&gt;", ">"),
        _ => String::new(),
    }
}

/// N1MM manda a frequência em dezenas de Hz ("1407400" = 14,074 MHz).
fn n1mm_mhz(v: &str) -> Option<f64> {
    let n: f64 = v.trim().parse().ok()?;
    if n <= 0.0 {
        return None;
    }
    Some(n / 100_000.0)
}

/// `<contactinfo>` do N1MM/FLDigi → (programa, registro ADIF). None se não for um QSO novo.
pub fn parse_contactinfo(xml: &str) -> Option<(String, String)> {
    let low = xml.to_ascii_lowercase();
    if !low.contains("<contactinfo") {
        return None;
    }
    // em rede de vários micros do N1MM, cada um repete o QSO: só o original vale
    if tag(xml, "IsOriginal").eq_ignore_ascii_case("false") {
        return None;
    }
    let call = tag(xml, "call").to_uppercase();
    let ts = tag(xml, "timestamp"); // "2026-12-10 13:45:07"
    if call.is_empty() || ts.chars().count() < 16 {
        return None;
    }
    // por caracteres: um acento no meio não pode derrubar a escuta (fatiar bytes dá pânico)
    let date: String = ts.chars().take(10).filter(|c| c.is_ascii_digit()).collect();
    let time: String = ts.chars().skip(11).filter(|c| c.is_ascii_digit()).take(6).collect();
    if date.len() != 8 || time.len() < 4 {
        return None;
    }
    let app = tag(xml, "app");
    let source = if app.to_ascii_lowercase().contains("fldigi") { "FLDigi" } else { "N1MM" }.to_string();
    let mut mode = tag(xml, "mode").to_uppercase();
    let mut submode = String::new();
    match mode.as_str() {
        "USB" | "LSB" => {
            submode = mode.clone();
            mode = "SSB".into();
        }
        m if m.starts_with("BPSK") || m.starts_with("QPSK") || m.starts_with("PSK") => {
            submode = m.replace("BPSK", "PSK");
            mode = "PSK".into();
        }
        _ => {}
    }
    let tx = n1mm_mhz(&tag(xml, "txfreq"));
    let rx = n1mm_mhz(&tag(xml, "rxfreq"));
    let freq = tx.or(rx);
    let mut a = String::new();
    a += &field("CALL", &call);
    a += &field("QSO_DATE", &date);
    a += &field("TIME_ON", &format!("{:0<6}", time));
    if let Some(f) = freq {
        a += &field("FREQ", &format!("{f:.6}"));
    }
    if let (Some(t), Some(r)) = (tx, rx) {
        // qualquer diferença que o N1MM sabe dizer (10 Hz) é split: em CW são poucas centenas de Hz
        if (t - r).abs() > 0.000_005 {
            a += &field("FREQ_RX", &format!("{r:.6}"));
        }
    }
    a += &field("MODE", &mode);
    a += &field("SUBMODE", &submode);
    a += &field("RST_SENT", &tag(xml, "snt"));
    a += &field("RST_RCVD", &tag(xml, "rcv"));
    let nz = |s: String| if s == "0" { String::new() } else { s };
    a += &field("STX", &nz(tag(xml, "sntnr")));
    a += &field("SRX", &nz(tag(xml, "rcvnr")));
    a += &field("SRX_STRING", &tag(xml, "exchange1"));
    a += &field("GRIDSQUARE", &tag(xml, "gridsquare"));
    a += &field("NAME", &tag(xml, "name"));
    a += &field("QTH", &tag(xml, "qth"));
    a += &field("TX_PWR", &tag(xml, "power"));
    a += &field("COMMENT", &tag(xml, "comment"));
    a += &field("OPERATOR", &tag(xml, "operator"));
    a += &field("STATION_CALLSIGN", &tag(xml, "mycall"));
    let contest = tag(xml, "contestname");
    if !contest.eq_ignore_ascii_case("DXSTANDARD") && !contest.eq_ignore_ascii_case("DX") {
        a += &field("CONTEST_ID", &contest);
    }
    a += "<EOR>";
    Some((source, a))
}

/// Mensagem da API do JS8Call; só `LOG.QSO` interessa (traz o ADIF em `value`).
pub fn parse_js8(json: &str) -> Option<String> {
    let v: serde_json::Value = serde_json::from_str(json.trim()).ok()?;
    if v.get("type")?.as_str()? != "LOG.QSO" {
        return None;
    }
    let adif = v.get("value")?.as_str()?.trim().to_string();
    if adif.to_ascii_uppercase().contains("<CALL:") {
        Some(if adif.to_ascii_uppercase().contains("<EOR>") { adif } else { adif + " <EOR>" })
    } else {
        None
    }
}

// ---------------------------------------------------------------- escuta

struct Running {
    stop: Arc<AtomicBool>,
    joins: Vec<JoinHandle<()>>,
}

#[derive(Default)]
pub struct LinksManager(Mutex<Option<Running>>);

fn listen(app: AppHandle, port: u16, stop: Arc<AtomicBool>, what: &'static str, lan: bool) -> Result<JoinHandle<()>, String> {
    let sock = UdpSocket::bind(("0.0.0.0", port)).map_err(|e| msg!("porta UDP {0} ({1}): {2}", port, what, e))?;
    sock.set_read_timeout(Some(Duration::from_millis(400))).ok();
    std::thread::Builder::new()
        .name(format!("link-{what}"))
        .spawn(move || {
            let mut buf = vec![0u8; 65536];
            let mut origem = crate::origem::Origem::new(lan);
            while !stop.load(Ordering::Relaxed) {
                let n = match sock.recv_from(&mut buf) {
                    Ok((n, from)) if origem.aceita(from.ip()) => n,
                    Ok((_, from)) => {
                        let nome = if what == "js8" { "JS8Call" } else { "N1MM/FLDigi" };
                        if let Some(r) = origem.recusa(from.ip(), port, nome) {
                            let _ = app.emit("udp-recusado", &r);
                        }
                        continue;
                    }
                    Err(_) => continue,
                };
                let text = String::from_utf8_lossy(&buf[..n]).to_string();
                let q = if what == "js8" {
                    parse_js8(&text).map(|adif| LinkQso { source: "JS8Call".into(), adif })
                } else {
                    parse_contactinfo(&text).map(|(source, adif)| LinkQso { source, adif })
                };
                if let Some(q) = q {
                    let _ = app.emit("link-qso", &q);
                }
            }
        })
        .map_err(|e| e.to_string())
}

fn stop_running(mgr: &LinksManager) {
    if let Some(r) = mgr.0.lock().unwrap().take() {
        r.stop.store(true, Ordering::Relaxed);
        for j in r.joins {
            let _ = j.join();
        }
    }
}

/// Liga (ou religa) as escutas. Devolve os erros de porta, se houver.
#[tauri::command]
pub fn links_start(app: AppHandle, mgr: State<'_, LinksManager>, config: LinksConfig) -> Vec<String> {
    stop_running(&mgr);
    let stop = Arc::new(AtomicBool::new(false));
    let mut joins = Vec::new();
    let mut errs = Vec::new();
    if config.n1mm {
        match listen(app.clone(), config.n1mm_port, stop.clone(), "n1mm", config.lan) {
            Ok(j) => joins.push(j),
            Err(e) => errs.push(e),
        }
    }
    if config.js8 {
        match listen(app.clone(), config.js8_port, stop.clone(), "js8", config.lan) {
            Ok(j) => joins.push(j),
            Err(e) => errs.push(e),
        }
    }
    *mgr.0.lock().unwrap() = Some(Running { stop, joins });
    errs
}

#[tauri::command]
pub fn links_stop(mgr: State<'_, LinksManager>) {
    stop_running(&mgr);
}

// ---------------------------------------------------------------- repasse

/// Manda o QSO (ADIF) como "Logged ADIF" do WSJT-X para outro programa (GridTracker…).
#[tauri::command]
pub fn link_forward(host: String, port: u16, adif: String) -> Result<(), String> {
    let sock = UdpSocket::bind("0.0.0.0:0").map_err(|e| e.to_string())?;
    let msg = crate::wsjtx::encode_logged_adif("Papa Yankee Logger", &adif);
    let to = crate::rig::udp_v4(&format!("{}:{port}", host.trim()))?;
    sock.send_to(&msg, to).map(|_| ()).map_err(|e| msg!("não mandei para {0}:{1}: {2}", host, port, e))
}

// ---------------------------------------------------------------- FLDigi (XML-RPC)

/// Pedido XML-RPC sem parâmetros.
pub fn xmlrpc_body(method: &str) -> String {
    format!("<?xml version=\"1.0\"?><methodCall><methodName>{method}</methodName><params></params></methodCall>")
}

/// Primeiro valor da resposta (string, double ou int) como texto.
pub fn xmlrpc_value(xml: &str) -> Option<String> {
    let i = xml.find("<value>")? + 7;
    let rest = &xml[i..];
    let j = rest.find("</value>")?;
    let inner = rest[..j].trim();
    for t in ["string", "double", "int", "i4"] {
        let v = tag(inner, t);
        if !v.is_empty() || inner.to_ascii_lowercase().starts_with(&format!("<{t}>")) {
            return Some(v);
        }
    }
    Some(inner.to_string())
}

#[derive(Serialize, Default)]
pub struct FldigiState {
    pub call: String,
    pub freq_hz: f64,
    pub modem: String,
    pub name: String,
}

#[tauri::command]
pub async fn fldigi_poll(host: String, port: u16) -> Result<FldigiState, String> {
    let url = format!("http://{}:{}/RPC2", host.trim(), port);
    let client = tauri_plugin_http::reqwest::Client::builder().timeout(Duration::from_secs(2)).build().map_err(|e| e.to_string())?;
    let call = |m: &'static str| {
        let c = client.clone();
        let u = url.clone();
        async move {
            let r = c.post(&u).header("Content-Type", "text/xml").body(xmlrpc_body(m)).send().await.map_err(|_| msg!("o FLDigi não respondeu (está aberto?)"))?;
            let t = r.text().await.map_err(|e| e.to_string())?;
            Ok::<String, String>(xmlrpc_value(&t).unwrap_or_default())
        }
    };
    Ok(FldigiState {
        call: call("log.get_call").await?,
        freq_hz: call("main.get_frequency").await?.parse().unwrap_or(0.0),
        modem: call("modem.get_name").await.unwrap_or_default(),
        name: call("log.get_name").await.unwrap_or_default(),
    })
}

// ---------------------------------------------------------------- abrir programas

/// Argumentos separados por espaço; entre aspas vale o espaço ("C:\Meus logs\a.ini").
/// A barra invertida fica como está: aqui ela é de caminho do Windows.
pub fn split_args(s: &str) -> Vec<String> {
    let mut out = Vec::new();
    let mut cur = String::new();
    let mut quoted = false;
    let mut any = false;
    for c in s.chars() {
        match c {
            '"' => {
                quoted = !quoted;
                any = true;
            }
            c if c.is_whitespace() && !quoted => {
                if any {
                    out.push(std::mem::take(&mut cur));
                    any = false;
                }
            }
            c => {
                cur.push(c);
                any = true;
            }
        }
    }
    if any {
        out.push(cur);
    }
    out
}

/// O programa já está aberto? Em CSV, porque a tabela do tasklist corta o nome em 25 letras.
#[cfg(windows)]
fn is_running(exe: &str) -> bool {
    use std::os::windows::process::CommandExt;
    const NO_WINDOW: u32 = 0x0800_0000;
    std::process::Command::new("tasklist")
        .args(["/FI", &format!("IMAGENAME eq {exe}"), "/FO", "CSV", "/NH"])
        .creation_flags(NO_WINDOW)
        .output()
        .is_ok_and(|out| String::from_utf8_lossy(&out.stdout).to_lowercase().contains(&format!("\"{}\"", exe.to_lowercase())))
}

/// Abre o programa, se ainda não estiver aberto. Devolve true se abriu agora.
#[tauri::command]
pub fn launch_program(path: String, args: String) -> Result<bool, String> {
    let p = std::path::Path::new(path.trim());
    if !p.is_file() {
        return Err(msg!("não achei {0}", p.display()));
    }
    let exe = p.file_name().map(|f| f.to_string_lossy().to_string()).unwrap_or_default();
    #[cfg(windows)]
    if is_running(&exe) {
        return Ok(false);
    }
    let mut cmd = std::process::Command::new(p);
    if let Some(dir) = p.parent() {
        cmd.current_dir(dir);
    }
    cmd.args(split_args(&args));
    cmd.spawn().map(|_| true).map_err(|e| msg!("não abri {0}: {1}", exe, e))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn repasse_para_localhost() {
        let l = UdpSocket::bind("127.0.0.1:0").unwrap();
        l.set_read_timeout(Some(Duration::from_secs(2))).unwrap();
        let mut b = [0u8; 999];
        for h in ["localhost", "127.0.0.1", " localhost "] {
            link_forward(h.into(), l.local_addr().unwrap().port(), "<call:5>PY2XX<eor>".into()).unwrap();
            assert!(l.recv_from(&mut b).unwrap().0 > 20, "{h}");
        }
    }

    #[test]
    fn argumentos_com_aspas() {
        assert_eq!(split_args(r#"-c "C:\Meus logs\a.ini"  --x=1 "" "#), [r"-c", r"C:\Meus logs\a.ini", "--x=1", ""]);
        assert_eq!(split_args(r#"--dir="C:\Meus logs" fim"#), [r"--dir=C:\Meus logs", "fim"]);
        assert!(split_args("   ").is_empty());
    }

    #[test]
    fn n1mm_split_pequeno() {
        let x = |rx: &str| format!("<contactinfo><app>N1MM</app><timestamp>2026-12-10 13:45:07</timestamp><call>W1AW</call><mode>CW</mode><txfreq>1402500</txfreq><rxfreq>{rx}</rxfreq></contactinfo>");
        assert!(parse_contactinfo(&x("1402530")).unwrap().1.contains("14.025300"));
        assert!(!parse_contactinfo(&x("1402500")).unwrap().1.contains("FREQ_RX"));
    }

    const N1MM: &str = r#"<?xml version="1.0" encoding="utf-8"?>
<contactinfo>
  <app>N1MM</app>
  <contestname>CQWWSSB</contestname>
  <timestamp>2026-11-28 13:45:07</timestamp>
  <mycall>PR8EP</mycall>
  <band>14</band>
  <rxfreq>1420050</rxfreq>
  <txfreq>1420050</txfreq>
  <operator></operator>
  <mode>USB</mode>
  <call>ea4xyz</call>
  <snt>59</snt>
  <sntnr>0</sntnr>
  <rcv>59</rcv>
  <rcvnr>0</rcvnr>
  <gridsquare></gridsquare>
  <exchange1>14</exchange1>
  <name></name>
  <power>100</power>
  <IsOriginal>True</IsOriginal>
</contactinfo>"#;

    #[test]
    fn n1mm_contactinfo() {
        let (src, a) = parse_contactinfo(N1MM).unwrap();
        assert_eq!(src, "N1MM");
        assert!(a.contains("<CALL:6>EA4XYZ"));
        assert!(a.contains("<QSO_DATE:8>20261128"));
        assert!(a.contains("<TIME_ON:6>134507"));
        assert!(a.contains("<FREQ:9>14.200500"));
        assert!(a.contains("<MODE:3>SSB"));
        assert!(a.contains("<SUBMODE:3>USB"));
        assert!(a.contains("<SRX_STRING:2>14"));
        assert!(a.contains("<CONTEST_ID:7>CQWWSSB"));
        assert!(!a.contains("<STX:"));
        assert!(a.ends_with("<EOR>"));
        // cópia de outro micro da rede do N1MM: ignora
        assert!(parse_contactinfo(&N1MM.replace("True", "False")).is_none());
        assert!(parse_contactinfo("<RadioInfo><Freq>1420000</Freq></RadioInfo>").is_none());
    }

    #[test]
    fn hora_com_acento_nao_derruba() {
        let x = "<contactinfo><call>PY8AA</call><timestamp>2026-12-1é 13:45:07</timestamp><band>14</band><mode>CW</mode></contactinfo>";
        // não pode dar pânico (antes fatiava bytes no meio do "é")
        let _ = parse_contactinfo(x);
    }

    #[test]
    fn fldigi_contactinfo() {
        let x = N1MM.replace("<app>N1MM</app>", "<app>fldigi</app>").replace("<mode>USB</mode>", "<mode>BPSK31</mode>").replace("CQWWSSB", "");
        let (src, a) = parse_contactinfo(&x).unwrap();
        assert_eq!(src, "FLDigi");
        assert!(a.contains("<MODE:3>PSK"));
        assert!(a.contains("<SUBMODE:5>PSK31"));
        assert!(!a.contains("CONTEST_ID"));
    }

    #[test]
    fn js8call() {
        let j = r#"{"type":"LOG.QSO","value":"<call:5>PY2XX <gridsquare:4>GG66 <mode:3>MFSK <submode:3>JS8 <qso_date:8>20261210 <time_on:6>120000 <freq:8>7.078000 <eor>","params":{}}"#;
        let a = parse_js8(j).unwrap();
        assert!(a.contains("PY2XX"));
        assert!(parse_js8(r#"{"type":"RIG.FREQ","value":"","params":{"DIAL":7078000}}"#).is_none());
        assert!(parse_js8("lixo").is_none());
    }

    #[test]
    fn xmlrpc() {
        assert!(xmlrpc_body("log.get_call").contains("<methodName>log.get_call</methodName>"));
        let r = "<?xml version=\"1.0\"?><methodResponse><params><param><value><double>14070150.5</double></value></param></params></methodResponse>";
        assert_eq!(xmlrpc_value(r).unwrap(), "14070150.5");
        let r2 = "<methodResponse><params><param><value>PY2XX</value></param></params></methodResponse>";
        assert_eq!(xmlrpc_value(r2).unwrap(), "PY2XX");
        let r3 = "<methodResponse><params><param><value><string></string></value></param></params></methodResponse>";
        assert_eq!(xmlrpc_value(r3).unwrap(), "");
    }

    #[test]
    fn repasse_logged_adif() {
        let m = crate::wsjtx::encode_logged_adif("Papa Yankee Logger", "<CALL:4>PY2X <EOR>");
        assert_eq!(&m[0..4], &[0xAD, 0xBC, 0xCB, 0xDA]);
        assert_eq!(u32::from_be_bytes([m[8], m[9], m[10], m[11]]), 12);
    }

    #[cfg(windows)]
    #[test]
    fn acha_programa_de_nome_comprido() {
        let dir = std::env::temp_dir().join(format!("zululog-links-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let name = "PYL-Programa-De-Nome-Bem-Comprido.exe";
        let exe = dir.join(name);
        std::fs::copy(r"C:\Windows\System32\PING.EXE", &exe).unwrap();
        assert!(!is_running(name));
        let mut p = std::process::Command::new(&exe).args(["-n", "30", "127.0.0.1"]).stdout(std::process::Stdio::null()).spawn().unwrap();
        let found = is_running(name);
        let _ = p.kill();
        let _ = p.wait();
        let _ = std::fs::remove_dir_all(&dir);
        assert!(found);
    }
}
