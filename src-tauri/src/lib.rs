//! Núcleo do ZuluLog: janela, SQLite, arquivos, rádio (CAT) e WSJT-X/JTDX.

mod rig;
mod wsjtx;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_sql::Builder::default().build())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_http::init())
        .manage(rig::RigManager::default())
        .manage(wsjtx::WsjtxManager::default())
        .invoke_handler(tauri::generate_handler![
            rig::list_serial_ports,
            rig::rig_connect,
            rig::rig_disconnect,
            rig::rig_set_freq,
            wsjtx::wsjtx_start,
            wsjtx::wsjtx_stop,
        ])
        .run(tauri::generate_context!())
        .expect("erro ao iniciar o ZuluLog");
}
