//! LoTW pelo TQSL da ARRL: acha o programa, lista os "Station Locations" e envia um ADIF.

use serde::Serialize;
use std::path::PathBuf;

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
    let path = station_data().ok_or("não achei a pasta do TQSL (APPDATA)")?;
    let xml = std::fs::read_to_string(&path).map_err(|e| format!("não consegui ler o station_data do TQSL: {e}"))?;
    let (alias, new_xml) = alias_in_xml(&xml, location)
        .ok_or_else(|| format!("o Station Location \"{location}\" não está no station_data do TQSL"))?;
    if new_xml != xml {
        let bak = path.with_file_name("station_data.zululog.bak");
        if !bak.exists() {
            let _ = std::fs::copy(&path, &bak);
        }
        std::fs::write(&path, new_xml).map_err(|e| format!("não consegui gravar o station_data do TQSL: {e}"))?;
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

fn explain(code: i32) -> &'static str {
    match code {
        0 => "QSOs assinados e enviados ao LoTW",
        1 => "cancelado no TQSL",
        2 => "o LoTW recusou o arquivo",
        3 => "resposta inesperada do LoTW",
        4 => "erro no TQSL (certificado ou Station Location)",
        5 => "erro na biblioteca do TQSL",
        6 => "o TQSL não abriu o arquivo",
        7 => "o TQSL não gravou o arquivo assinado",
        8 => "nenhum QSO novo: todos já estavam enviados ou fora das datas do certificado",
        9 => "enviados; alguns já estavam no LoTW ou fora das datas do certificado",
        10 => "comando inválido para o TQSL",
        11 => "sem conexão com o LoTW",
        _ => "o TQSL terminou com erro",
    }
}

/// Assina e envia o ADIF pelo TQSL em modo automático.
#[tauri::command]
pub async fn tqsl_upload(tqsl: String, location: String, adif: String) -> Result<TqslResult, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let file = std::env::temp_dir().join(format!("zululog-lotw-{}.adi", std::process::id()));
        std::fs::write(&file, adif).map_err(|e| e.to_string())?;
        let mut cmd = std::process::Command::new(&tqsl);
        cmd.args(["-q", "-d", "-u", "-a", "compliant", "-x"]);
        let location = location.trim();
        if !location.is_empty() {
            let name = if location.is_ascii() { location.to_string() } else { ensure_ascii_location(location)? };
            cmd.arg("-l").arg(name);
        }
        cmd.arg(&file);
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            cmd.creation_flags(0x0800_0000); // sem janela de console
        }
        let out = cmd.output().map_err(|e| format!("não consegui abrir o TQSL: {e}"))?;
        let _ = std::fs::remove_file(&file);
        let code = out.status.code().unwrap_or(-1);
        let output = format!("{}{}", String::from_utf8_lossy(&out.stdout), String::from_utf8_lossy(&out.stderr));
        Ok(TqslResult { code, ok: matches!(code, 0 | 8 | 9), message: explain(code).to_string(), output })
    })
    .await
    .map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;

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
