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
        return Err("o endereço precisa começar com https:// ou http://".into());
    }
    let client = tauri_plugin_http::reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(30))
        .user_agent(concat!("ZuluLog/", env!("CARGO_PKG_VERSION")))
        .build()
        .map_err(|e| e.to_string())?;
    let r = client
        .post(&url)
        .header("Content-Type", "application/json")
        .header("Accept", "application/json")
        .body(body)
        .send()
        .await
        .map_err(|e| format!("não conectou: {e}"))?;
    let status = r.status().as_u16();
    let text = r.text().await.unwrap_or_default();
    Ok(WebReply { status, text: text.chars().take(4000).collect() })
}
