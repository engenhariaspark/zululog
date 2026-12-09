//! Janelas auxiliares (prévia de impressão, relógio UTC).
//!
//! Antes eram criadas pela interface com `index.html#imprimir`, mas o Tauri passou a perder o
//! "#…" do endereço e a janela abria o programa inteiro. Agora o Rust cria a janela e injeta,
//! antes de qualquer script da página, `window.__ZULU_JANELA__ = "<nome>"`: o main.ts lê isso
//! e monta só a página daquela janela.

use tauri::{AppHandle, Manager, WebviewUrl, WebviewWindowBuilder};

const PERMITIDAS: [&str; 2] = ["imprimir", "relogio"];

/// Script que marca a janela (o nome vem só da lista acima, não precisa escapar).
pub fn marca(label: &str) -> String {
    format!("window.__ZULU_JANELA__ = {label:?};")
}

/// Abre (ou traz para a frente) uma janela auxiliar. `recriar`: fecha a antiga e abre de novo
/// (a impressão precisa recarregar o conteúdo novo).
#[tauri::command]
pub async fn abrir_janela(
    app: AppHandle,
    label: String,
    title: String,
    width: f64,
    height: f64,
    always_on_top: Option<bool>,
    recriar: Option<bool>,
) -> Result<(), String> {
    if !PERMITIDAS.contains(&label.as_str()) {
        return Err(format!("janela desconhecida: {label}"));
    }
    if let Some(w) = app.get_webview_window(&label) {
        if recriar.unwrap_or(false) {
            w.destroy().map_err(|e| e.to_string())?;
        } else {
            let _ = w.unminimize();
            return w.set_focus().map_err(|e| e.to_string());
        }
    }
    WebviewWindowBuilder::new(&app, &label, WebviewUrl::App("index.html".into()))
        .initialization_script(&marca(&label))
        .title(title)
        .inner_size(width, height)
        .always_on_top(always_on_top.unwrap_or(false))
        .center()
        .build()
        .map(|_| ())
        .map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn marca_a_janela() {
        assert_eq!(marca("imprimir"), "window.__ZULU_JANELA__ = \"imprimir\";");
    }
}

/// Abre a janela de impressão do próprio Windows (escolher impressora, cópias, PDF…).
/// O window.print() do WebView2 manda direto para a impressora padrão, sem perguntar.
#[tauri::command]
pub async fn imprimir_dialogo(webview: tauri::Webview) -> Result<(), String> {
    #[cfg(windows)]
    {
        use webview2_com::Microsoft::Web::WebView2::Win32::{ICoreWebView2_16, COREWEBVIEW2_PRINT_DIALOG_KIND_SYSTEM};
        use windows::core::Interface;
        let (tx, rx) = std::sync::mpsc::channel();
        webview
            .with_webview(move |w| {
                let r = unsafe {
                    (|| -> windows::core::Result<()> {
                        let core = w.controller().CoreWebView2()?;
                        let c16: ICoreWebView2_16 = core.cast()?;
                        c16.ShowPrintUI(COREWEBVIEW2_PRINT_DIALOG_KIND_SYSTEM)
                    })()
                };
                let _ = tx.send(r.map_err(|e| e.to_string()));
            })
            .map_err(|e| e.to_string())?;
        rx.recv_timeout(std::time::Duration::from_secs(10)).map_err(|e| e.to_string())?
    }
    #[cfg(not(windows))]
    {
        let _ = webview;
        Err("a janela de impressão do sistema só existe no Windows".into())
    }
}
