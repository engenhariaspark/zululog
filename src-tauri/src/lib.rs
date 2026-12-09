//! Núcleo do ZuluLog: janela, SQLite, arquivos, rádio (CAT), rotor, WSJT-X/JTDX, DX Cluster e backup.

mod backup;
mod cluster;
mod rig;
mod rotor;
mod tqsl;
mod wsjtx;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_sql::Builder::default().build())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_http::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init())
        .manage(rig::RigManager::default())
        .manage(rotor::RotorManager::default())
        .manage(wsjtx::WsjtxManager::default())
        .manage(cluster::ClusterManager::default())
        .invoke_handler(tauri::generate_handler![
            rig::list_serial_ports,
            rig::rig_connect,
            rig::rig_disconnect,
            rig::rig_set_freq,
            rig::rig_test,
            rotor::rotor_test,
            rotor::rotor_connect,
            rotor::rotor_disconnect,
            rotor::rotor_goto,
            rotor::rotor_stop,
            wsjtx::wsjtx_start,
            wsjtx::wsjtx_stop,
            wsjtx::wsjtx_reply,
            wsjtx::wsjtx_highlight,
            cluster::cluster_connect,
            cluster::cluster_disconnect,
            cluster::cluster_send,
            backup::db_info,
            backup::backup_default_dir,
            backup::backup_prune,
            backup::backup_copy,
            backup::open_folder,
            backup::open_url,
            tqsl::tqsl_info,
            tqsl::tqsl_upload,
        ])
        .run(tauri::generate_context!())
        .expect("erro ao iniciar o ZuluLog");
}
