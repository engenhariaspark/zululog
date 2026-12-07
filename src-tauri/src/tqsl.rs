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
        if !location.trim().is_empty() {
            cmd.arg("-l").arg(&location);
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
}
