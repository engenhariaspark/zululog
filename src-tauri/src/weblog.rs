//! Envio para logs na web que ficam no servidor do próprio radioamador (Wavelog/Cloudlog).
//! O endereço é escolhido pelo usuário, então não dá para liberar no escopo do `fetch`
//! da página: o pedido sai daqui, só para http/https.

use serde::Serialize;

#[derive(Serialize)]
pub struct WebReply {
    pub status: u16,
    pub text: String,
}

#[tauri::command]
pub async fn weblog_post(url: String, body: String) -> Result<WebReply, String> {
    let lower = url.to_ascii_lowercase();
    if !(lower.starts_with("https://") || lower.starts_with("http://")) {
        return Err(msg!("o endereço precisa começar com https:// ou http://"));
    }
    let client = tauri_plugin_http::reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(30))
        .user_agent(concat!("PapaYankeeLogger/", env!("CARGO_PKG_VERSION")))
        .build()
        .map_err(|e| e.to_string())?;
    let r = client
        .post(&url)
        .header("Content-Type", "application/json")
        .header("Accept", "application/json")
        .body(body)
        .send()
        .await
        .map_err(|e| msg!("não conectou: {0}", e))?;
    let status = r.status().as_u16();
    let text = r.text().await.unwrap_or_default();
    Ok(WebReply { status, text: text.chars().take(4000).collect() })
}

/// Envio ao HRDlog. O servidor (robot.hrdlog.net) só aceita cifras TLS antigas (CBC, sem
/// TLS 1.3), que o rustls recusa ("error sending request"); aqui vai pelo TLS do Windows.
#[tauri::command]
pub async fn hrdlog_post(body: String) -> Result<WebReply, String> {
    let client = tauri_plugin_http::reqwest::Client::builder()
        .use_native_tls()
        .timeout(std::time::Duration::from_secs(30))
        .user_agent(concat!("PapaYankeeLogger/", env!("CARGO_PKG_VERSION")))
        .build()
        .map_err(|e| e.to_string())?;
    let r = client
        .post("https://robot.hrdlog.net/NewEntry.aspx")
        .header("Content-Type", "application/x-www-form-urlencoded")
        .body(body)
        .send()
        .await
        .map_err(|e| msg!("não conectou no HRDlog: {0}", e))?;
    let status = r.status().as_u16();
    let text = r.text().await.unwrap_or_default();
    Ok(WebReply { status, text: text.chars().take(4000).collect() })
}

#[cfg(test)]
mod tests {
    /// Conecta de verdade no HRDlog (com código inválido): cargo test --lib hrdlog -- --ignored --nocapture
    #[test]
    #[ignore = "usa a internet"]
    fn hrdlog_conecta() {
        let r = tauri::async_runtime::block_on(super::hrdlog_post("Callsign=TEST&Code=x&App=Papa Yankee Logger-teste&ADIFData=".into())).expect("conectar");
        eprintln!("status {} resposta {}", r.status, r.text.replace(char::is_whitespace, " "));
        assert_eq!(r.status, 200);
        // o caminho antigo (rustls) não fecha a conexão com esse servidor
        let old = tauri::async_runtime::block_on(async {
            tauri_plugin_http::reqwest::Client::builder().use_rustls_tls().build().unwrap().post("https://robot.hrdlog.net/NewEntry.aspx").body("x").send().await
        });
        eprintln!("rustls: {:?}", old.as_ref().map(|r| r.status()).map_err(|e| e.to_string()));
        assert!(old.is_err());
    }
}
