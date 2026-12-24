//! LoTW pelo TQSL da ARRL: acha o programa, lista os "Station Locations" e envia um ADIF.

use serde::Serialize;
use std::path::PathBuf;
use std::time::{Duration, Instant};

const CANDIDATES: &[&str] = &[
    r"C:\Program Files (x86)\TrustedQSL\tqsl.exe",
    r"C:\Program Files\TrustedQSL\tqsl.exe",
];

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TqslInfo {
    pub path: Option<String>,
    pub locations: Vec<String>,
}

fn station_data() -> Option<PathBuf> {
    std::env::var_os("APPDATA").map(|a| PathBuf::from(a).join("TrustedQSL").join("station_data"))
}

/// Nomes dos Station Locations no arquivo station_data do TQSL.
pub fn parse_locations(xml: &str) -> Vec<String> {
    let mut out = Vec::new();
    let mut rest = xml;
    while let Some(i) = rest.find("<StationData") {
        rest = &rest[i + 12..];
        let end = rest.find('>').unwrap_or(rest.len());
        let tag = &rest[..end];
        if let Some(n) = tag.find("name=\"") {
            let v = &tag[n + 6..];
            if let Some(q) = v.find('"') {
                let name = v[..q].replace("&amp;", "&").replace("&quot;", "\"");
                if !name.is_empty() {
                    out.push(name);
                }
            }
        }
    }
    out
}

/// Troca letras acentuadas pelas sem acento; o que sobrar fora do ASCII vira "_".
pub fn ascii_name(s: &str) -> String {
    s.chars()
        .map(|c| match c {
            'á' | 'à' | 'â' | 'ã' | 'ä' => 'a',
            'Á' | 'À' | 'Â' | 'Ã' | 'Ä' => 'A',
            'é' | 'è' | 'ê' | 'ë' => 'e',
            'É' | 'È' | 'Ê' | 'Ë' => 'E',
            'í' | 'ì' | 'î' | 'ï' => 'i',
            'Í' | 'Ì' | 'Î' | 'Ï' => 'I',
            'ó' | 'ò' | 'ô' | 'õ' | 'ö' => 'o',
            'Ó' | 'Ò' | 'Ô' | 'Õ' | 'Ö' => 'O',
            'ú' | 'ù' | 'û' | 'ü' => 'u',
            'Ú' | 'Ù' | 'Û' | 'Ü' => 'U',
            'ç' => 'c',
            'Ç' => 'C',
            'ñ' => 'n',
            'Ñ' => 'N',
            c if c.is_ascii() => c,
            _ => '_',
        })
        .collect()
}

fn xml_attr(s: &str) -> String {
    s.replace('&', "&amp;").replace('"', "&quot;").replace('<', "&lt;").replace('>', "&gt;")
}

fn unescape(s: &str) -> String {
    s.replace("&quot;", "\"").replace("&lt;", "<").replace("&gt;", ">").replace("&amp;", "&")
}

/// Trechos (início, fim, nome) de cada <StationData ...>...</StationData> do arquivo.
fn station_blocks(xml: &str) -> Vec<(usize, usize, String)> {
    let mut out = Vec::new();
    let mut pos = 0;
    while let Some(i) = xml[pos..].find("<StationData") {
        let start = pos + i;
        let after = start + 12;
        // não confundir com <StationDataFile>
        if !xml[after..].starts_with(|c: char| c.is_whitespace() || c == '>' || c == '/') {
            pos = after;
            continue;
        }
        let tag_end = match xml[start..].find('>') {
            Some(t) => start + t,
            None => break,
        };
        let tag = &xml[start..tag_end];
        let name = tag
            .find("name=\"")
            .and_then(|n| tag[n + 6..].find('"').map(|q| unescape(&tag[n + 6..n + 6 + q])))
            .unwrap_or_default();
        let end = if tag.ends_with('/') {
            tag_end + 1
        } else {
            match xml[tag_end..].find("</StationData>") {
                Some(e) => tag_end + e + 14,
                None => break,
            }
        };
        out.push((start, end, name));
        pos = end;
    }
    out
}

/// O TQSL estraga nomes com acento recebidos pela linha de comando (converte o texto
/// duas vezes: "São" chega como "SÃ£o" e o local "não é encontrado"). Para contornar,
/// grava no station_data uma cópia do local com o nome sem acento e devolve esse nome.
/// A cópia é refeita a cada envio, para seguir o local original se ele for alterado.
pub fn alias_in_xml(xml: &str, location: &str) -> Option<(String, String)> {
    let mut alias = ascii_name(location);
    let blocks = station_blocks(xml);
    let (s, e, _) = blocks.iter().find(|b| b.2 == location)?.clone();
    let original = &xml[s..e];
    // já existe um local com o nome sem acento: igual, serve; diferente, pode ser um que o
    // operador criou no TQSL, então não mexemos nele e a cópia ganha outro nome
    let body = |b: &(usize, usize, String)| xml[b.0..b.1].split_once('>').map(|x| x.1.trim().to_string());
    if let Some(b) = blocks.iter().find(|b| b.2 == alias) {
        if body(b) == body(&(s, e, String::new())) {
            return Some((alias, xml.to_string()));
        }
        alias.push_str(" ZuluLog");
    }
    // troca só o atributo name da cópia
    let n = original.find("name=\"")? + 6;
    let q = original[n..].find('"')? + n;
    let copy = format!("{}{}{}", &original[..n], xml_attr(&alias), &original[q..]);
    let mut out = xml.to_string();
    if let Some(old) = blocks.iter().find(|b| b.2 == alias) {
        out.replace_range(old.0..old.1, &copy);
    } else {
        let at = out.rfind("</StationDataFile>")?;
        out.insert_str(at, &format!("{copy}\n"));
    }
    Some((alias, out))
}

fn ensure_ascii_location(location: &str) -> Result<String, String> {
    let path = station_data().ok_or_else(|| msg!("não achei a pasta do TQSL (APPDATA)"))?;
    let xml = std::fs::read_to_string(&path).map_err(|e| msg!("não consegui ler o station_data do TQSL: {0}", e))?;
    let (alias, new_xml) = alias_in_xml(&xml, location)
        .ok_or_else(|| msg!("o Station Location \"{0}\" não está no station_data do TQSL", location))?;
    if new_xml != xml {
        let bak = path.with_file_name("station_data.zululog.bak");
        if !bak.exists() {
            let _ = std::fs::copy(&path, &bak);
        }
        std::fs::write(&path, new_xml).map_err(|e| msg!("não consegui gravar o station_data do TQSL: {0}", e))?;
    }
    Ok(alias)
}

#[tauri::command]
pub fn tqsl_info(path: Option<String>) -> TqslInfo {
    let path = path
        .filter(|p| !p.trim().is_empty() && std::path::Path::new(p).exists())
        .or_else(|| CANDIDATES.iter().find(|p| std::path::Path::new(p).exists()).map(|p| p.to_string()));
    let locations = station_data()
        .and_then(|p| std::fs::read_to_string(p).ok())
        .map(|x| parse_locations(&x))
        .unwrap_or_default();
    TqslInfo { path, locations }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TqslResult {
    pub code: i32,
    /// Os QSOs foram aceitos (ou já estavam no LoTW).
    pub ok: bool,
    pub message: String,
    pub output: String,
}

/// Período de um certificado do LoTW.
#[derive(Serialize, Debug, PartialEq)]
pub struct LotwCert {
    pub call: String,
    pub from: String,
    pub to: String,
}

fn base64(s: &str) -> Vec<u8> {
    let mut out = Vec::new();
    let (mut acc, mut bits) = (0u32, 0);
    for c in s.bytes() {
        let v = match c {
            b'A'..=b'Z' => c - b'A',
            b'a'..=b'z' => c - b'a' + 26,
            b'0'..=b'9' => c - b'0' + 52,
            b'+' => 62,
            b'/' => 63,
            _ => continue,
        };
        acc = (acc << 6) | v as u32;
        bits += 6;
        if bits >= 8 {
            bits -= 8;
            out.push((acc >> bits) as u8);
            acc &= (1 << bits) - 1;
        }
    }
    out
}

/// Valor de um campo do certificado da ARRL (OID 1.3.6.1.4.1.12348.1.n): 1 = indicativo, 2 e 3 = primeiro e último dia.
fn arrl_field(der: &[u8], n: u8) -> Option<String> {
    let oid = [0x2B, 0x06, 0x01, 0x04, 0x01, 0xE0, 0x3C, 0x01, n];
    let mut at = der.windows(oid.len()).position(|w| w == oid)? + oid.len();
    if der.get(at..at + 2)? == [0x01, 0x01] {
        at += 3; // "critical"
    }
    let len = *der.get(at + 1)? as usize;
    if len >= 0x80 {
        return None;
    }
    Some(String::from_utf8_lossy(der.get(at + 2..at + 2 + len)?).to_string())
}

fn find_date(s: &str) -> Option<String> {
    let w = s.as_bytes().windows(10).find(|w| {
        w.iter().enumerate().all(|(k, c)| if k == 4 || k == 7 { *c == b'-' } else { c.is_ascii_digit() })
    })?;
    Some(String::from_utf8_lossy(w).to_string())
}

pub fn parse_certs(pem: &str) -> Vec<LotwCert> {
    pem.split("-----BEGIN CERTIFICATE-----")
        .skip(1)
        .filter_map(|b| {
            let der = base64(b.split("-----END").next()?);
            Some(LotwCert {
                call: arrl_field(&der, 1)?.trim().to_uppercase(),
                from: find_date(&arrl_field(&der, 2)?)?,
                to: find_date(&arrl_field(&der, 3)?)?,
            })
        })
        .collect()
}

/// Certificados do TQSL (só indicativo e datas; a chave particular não é lida).
#[tauri::command]
pub fn tqsl_certs() -> Vec<LotwCert> {
    std::env::var_os("APPDATA")
        .and_then(|a| std::fs::read(PathBuf::from(a).join("TrustedQSL").join("certs").join("user")).ok())
        .map(|b| parse_certs(&String::from_utf8_lossy(&b)))
        .unwrap_or_default()
}

fn explain(code: i32) -> String {
    match code {
        0 => msg!("QSOs assinados e enviados ao LoTW"),
        1 => msg!("cancelado no TQSL"),
        2 => msg!("o LoTW recusou o arquivo"),
        3 => msg!("resposta inesperada do LoTW"),
        4 => msg!("erro no TQSL (certificado ou Station Location)"),
        5 => msg!("erro na biblioteca do TQSL"),
        6 => msg!("o TQSL não abriu o arquivo"),
        7 => msg!("o TQSL não gravou o arquivo assinado"),
        8 => msg!("nenhum QSO novo para enviar"),
        9 => msg!("enviados; o TQSL deixou alguns de fora"),
        10 => msg!("comando inválido para o TQSL"),
        11 => msg!("sem conexão com o LoTW"),
        _ => msg!("o TQSL terminou com erro"),
    }
}

/// Quanto esperar o TQSL. Preso (uma pergunta aberta, a rede muda), ele parava todos os envios até reabrir o programa (0.42.2).
const LIMIT: Duration = Duration::from_secs(30 * 60);

fn run_limited(mut cmd: std::process::Command, limit: Duration) -> Result<std::process::Output, String> {
    use std::process::Stdio;
    let abrir = |e: std::io::Error| msg!("não consegui abrir o TQSL: {0}", e);
    let mut child = cmd.stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::piped()).spawn().map_err(abrir)?;
    // lidos à parte: com a saída cheia, ele ficaria esperando alguém ler
    fn drain<R: std::io::Read + Send + 'static>(r: Option<R>) -> std::thread::JoinHandle<Vec<u8>> {
        std::thread::spawn(move || {
            let mut v = Vec::new();
            if let Some(mut r) = r {
                let _ = r.read_to_end(&mut v);
            }
            v
        })
    }
    let (o, e) = (drain(child.stdout.take()), drain(child.stderr.take()));
    let end = Instant::now() + limit;
    let status = loop {
        if let Some(s) = child.try_wait().map_err(abrir)? {
            break s;
        }
        if Instant::now() >= end {
            let _ = child.kill();
            let _ = child.wait();
            return Err(msg!("o TQSL não terminou em {0} minutos e foi fechado; os QSOs continuam pendentes", limit.as_secs() / 60));
        }
        std::thread::sleep(Duration::from_millis(100));
    };
    Ok(std::process::Output { status, stdout: o.join().unwrap_or_default(), stderr: e.join().unwrap_or_default() })
}

/// Assina e envia o ADIF pelo TQSL em modo automático.
#[tauri::command]
pub async fn tqsl_upload(tqsl: String, location: String, adif: String) -> Result<TqslResult, String> {
    tauri::async_runtime::spawn_blocking(move || {
        static NEXT: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);
        struct TemporaryAdif(PathBuf);
        impl Drop for TemporaryAdif {
            fn drop(&mut self) { let _ = std::fs::remove_file(&self.0); }
        }
        let unique = NEXT.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
        let file = TemporaryAdif(std::env::temp_dir().join(format!("zululog-lotw-{}-{unique}.adi", std::process::id())));
        std::fs::write(&file.0, adif).map_err(|e| e.to_string())?;
        let mut cmd = std::process::Command::new(&tqsl);
        cmd.args(["-q", "-d", "-u", "-a", "compliant", "-x"]);
        let location = location.trim();
        if !location.is_empty() {
            let name = if location.is_ascii() { location.to_string() } else { ensure_ascii_location(location)? };
            cmd.arg("-l").arg(name);
        }
        cmd.arg(&file.0);
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            cmd.creation_flags(0x0800_0000); // sem janela de console
        }
        let out = run_limited(cmd, LIMIT)?;
        let code = out.status.code().unwrap_or(-1);
        let output = format!("{}{}", String::from_utf8_lossy(&out.stdout), String::from_utf8_lossy(&out.stderr));
        Ok(TqslResult { code, ok: matches!(code, 0 | 8 | 9), message: explain(code), output })
    })
    .await
    .map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn tqsl_preso_e_fechado() {
        let demora = || {
            let mut c = std::process::Command::new(if cfg!(windows) { "ping" } else { "sleep" });
            c.args(if cfg!(windows) { vec!["-n", "30", "127.0.0.1"] } else { vec!["30"] });
            c
        };
        let t = Instant::now();
        assert!(run_limited(demora(), Duration::from_millis(500)).unwrap_err().contains("não terminou"));
        assert!(t.elapsed() < Duration::from_secs(10));
        let mut c = std::process::Command::new(if cfg!(windows) { "cmd" } else { "sh" });
        c.args([if cfg!(windows) { "/C" } else { "-c" }, "echo oi"]);
        let out = run_limited(c, Duration::from_secs(20)).unwrap();
        assert!(out.status.success() && String::from_utf8_lossy(&out.stdout).starts_with("oi"));
    }

    #[test]
    fn datas_do_certificado() {
        fn field(n: u8, tag: u8, crit: bool, v: &[u8]) -> Vec<u8> {
            let mut o = vec![0x06, 0x09, 0x2B, 0x06, 0x01, 0x04, 0x01, 0xE0, 0x3C, 0x01, n];
            if crit {
                o.extend([0x01, 0x01, 0xFF]);
            }
            o.extend([tag, v.len() as u8]);
            o.extend(v);
            o
        }
        let mut der = vec![0x30, 0x82, 0x01, 0x00];
        der.extend(field(1, 0x13, false, b"PR8EP"));
        der.extend(field(2, 0x04, false, b"2020-01-15"));
        der.extend(field(3, 0x04, true, b"2026-12-01"));
        const A: &[u8] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
        let mut b = String::new();
        for c in der.chunks(3) {
            let v = (c[0] as u32) << 16 | (*c.get(1).unwrap_or(&0) as u32) << 8 | *c.get(2).unwrap_or(&0) as u32;
            for k in 0..4 {
                b.push(if k <= c.len() { A[(v >> (18 - 6 * k)) as usize & 63] as char } else { '=' });
            }
            b.push('\n');
        }
        let pem = format!("-----BEGIN CERTIFICATE-----\n{b}-----END CERTIFICATE-----\n");
        assert_eq!(parse_certs(&pem), [LotwCert { call: "PR8EP".into(), from: "2020-01-15".into(), to: "2026-12-01".into() }]);
        assert!(parse_certs("lixo -----BEGIN CERTIFICATE-----\nAAAA\n-----END").is_empty());
    }

    #[test]
    fn locais_do_tqsl() {
        let x = r#"<StationDataFile>
<StationData name="Bacabal">
  <CALL>PR8EP</CALL><DXCC>108</DXCC><GRIDSQUARE>GI75su</GRIDSQUARE>
</StationData>
<StationData name="Portatil &amp; QRP"><CALL>PR8EP</CALL></StationData>
</StationDataFile>"#;
        assert_eq!(parse_locations(x), ["Bacabal", "Portatil & QRP"]);
    }

    #[test]
    fn local_com_acento_ganha_copia_sem_acento() {
        let loc = "Rua São Sebastião 01 - Centro - Bacabal-MA CEP: 65700-000";
        let x = format!(
            "<StationDataFile>\n<StationData name=\"{loc}\">\n  <CALL>PR8EP</CALL><GRIDSQUARE>GI75su</GRIDSQUARE>\n</StationData>\n<StationData name=\"Outro\"><CALL>PR8EP</CALL></StationData>\n</StationDataFile>\n"
        );
        let (alias, novo) = alias_in_xml(&x, loc).unwrap();
        assert_eq!(alias, "Rua Sao Sebastiao 01 - Centro - Bacabal-MA CEP: 65700-000");
        assert_eq!(parse_locations(&novo), [loc, "Outro", alias.as_str()]);
        assert!(novo.contains(&format!("<StationData name=\"{alias}\">\n  <CALL>PR8EP</CALL><GRIDSQUARE>GI75su</GRIDSQUARE>\n</StationData>")));
        assert!(novo.trim_end().ends_with("</StationDataFile>"));
        // segunda vez: troca a cópia, não duplica
        let (_, de_novo) = alias_in_xml(&novo, loc).unwrap();
        assert_eq!(parse_locations(&de_novo).len(), 3);
        assert!(alias_in_xml(&x, "Não existe").is_none());
        // o local sem acento é outro, do operador: fica como está
        let y = "<StationDataFile>\n<StationData name=\"São Luís\"><CALL>PR8EP</CALL></StationData>\n<StationData name=\"Sao Luis\"><CALL>PR8XX</CALL></StationData>\n</StationDataFile>\n";
        let (a, n) = alias_in_xml(y, "São Luís").unwrap();
        assert_eq!(a, "Sao Luis ZuluLog");
        assert!(n.contains("<StationData name=\"Sao Luis\"><CALL>PR8XX</CALL>"));
        assert!(n.contains("<StationData name=\"Sao Luis ZuluLog\"><CALL>PR8EP</CALL>"));
        assert_eq!(alias_in_xml(&n, "São Luís").unwrap().1, n);
    }
}
