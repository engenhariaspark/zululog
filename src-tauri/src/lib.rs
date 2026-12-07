//! Núcleo do ZuluLog. Por enquanto só abre a janela e liga o SQLite,
//! a caixa de diálogo e o acesso a arquivos. Rádio (CAT), cluster e
//! WSJT-X entram aqui nas próximas fases.

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_sql::Builder::default().build())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_http::init())
        .run(tauri::generate_context!())
        .expect("erro ao iniciar o ZuluLog");
}
