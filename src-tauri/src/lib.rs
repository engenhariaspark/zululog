//! Núcleo do Papa Yankee Logger: janela, SQLite, arquivos, rádio (CAT), rotor, WSJT-X/JTDX, DX Cluster e backup.

#[macro_use]
mod msg;
mod backup;
mod cluster;
mod cofre;
mod falhas;
mod weblog;
mod links;
mod origem;
mod janelas;
mod keyer;
mod panel;
mod rig;
mod rigshare;
mod rotor;
mod tqsl;
mod wsjtx;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        // um Papa Yankee Logger só: abrir de novo traz o que já está aberto (um segundo ficava com a tela escura)
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            if let Some(w) = tauri::Manager::get_webview_window(app, "main") {
                let _ = w.unminimize();
                let _ = w.show();
                let _ = w.set_focus();
            }
        }))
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
        .manage(keyer::KeyerManager::default())
        .manage(links::LinksManager::default())
        .invoke_handler(tauri::generate_handler![
            janelas::abrir_janela,
            janelas::imprimir_dialogo,
            rig::list_serial_ports,
            rig::rig_connect,
            rig::rig_disconnect,
            rig::rig_set_freq,
            rig::rig_set_mode,
            rig::rig_test,
            rig::rig_send_cw,
            rig::rig_stop_cw,
            rig::rig_ptt,
            rig::rig_panel_set,
            rig::rig_panel_watch,
            keyer::keyer_connect,
            keyer::keyer_disconnect,
            keyer::keyer_send,
            keyer::keyer_stop,
            keyer::keyer_wpm,
            rotor::rotor_test,
            rotor::rotor_connect,
            rotor::rotor_disconnect,
            rotor::rotor_goto,
            rotor::rotor_stop,
            wsjtx::wsjtx_start,
            wsjtx::wsjtx_stop,
            wsjtx::wsjtx_reply,
            wsjtx::wsjtx_highlight,
            falhas::falha_anterior,
            falhas::falha_vista,
            cofre::cofre_ler,
            cofre::cofre_gravar,
            cluster::cluster_connect,
            cluster::cluster_disconnect,
            cluster::cluster_send,
            cluster::cluster_sources,
            weblog::weblog_post,
            weblog::hrdlog_post,
            links::links_start,
            links::links_stop,
            links::link_forward,
            links::fldigi_poll,
            links::launch_program,
            backup::db_info,
            backup::ensure_dir,
            backup::backup_default_dir,
            backup::backup_prune,
            backup::backup_copy,
            backup::backup_restore,
            backup::backup_put_back,
            backup::backup_resume,
            backup::cloud_folders,
            backup::open_folder,
            backup::open_url,
            tqsl::tqsl_info,
            tqsl::tqsl_certs,
            tqsl::tqsl_upload,
        ])
        .setup(|_app| {
            falhas::liga(_app.handle());
            // só no build de depuração: ZULULOG_ABRIR=imprimir abre essa janela sozinha (teste sem clicar)
            #[cfg(debug_assertions)]
            if std::env::var("ZULULOG_ABRIR").as_deref() == Ok("pela-tela") {
                // como o botão faz: a tela principal chama abrir_janela pelo invoke
                let h = _app.handle().clone();
                tauri::async_runtime::spawn(async move {
                    std::thread::sleep(std::time::Duration::from_secs(4));
                    if let Some(m) = tauri::Manager::get_webview_window(&h, "main") {
                        let _ = m.eval("window.__TAURI_INTERNALS__.invoke('abrir_janela',{label:'imprimir',title:'Papa Yankee Logger — Imprimir',width:600,height:400,recriar:true}).then(()=>location.hash='invoke-ok').catch(e=>location.hash='invoke-erro-'+encodeURIComponent(String(e)))");
                        std::thread::sleep(std::time::Duration::from_secs(5));
                        eprintln!("autoteste main url: {:?}", m.url().map(|u| u.to_string()));
                    }
                    if let Some(w) = tauri::Manager::get_webview_window(&h, "imprimir") {
                        let _ = w.eval("location.hash = document.getElementById('zl-print') ? 'pagina-de-impressao' : 'programa-inteiro'");
                        std::thread::sleep(std::time::Duration::from_secs(1));
                        eprintln!("autoteste imprimir url: {:?}", w.url().map(|u| u.to_string()));
                    }
                });
            } else if let Ok(label) = std::env::var("ZULULOG_ABRIR") {
                let h = _app.handle().clone();
                tauri::async_runtime::spawn(async move {
                    std::thread::sleep(std::time::Duration::from_secs(3));
                    let r = janelas::abrir_janela(h.clone(), label, "Papa Yankee Logger — Imprimir".into(), 600.0, 400.0, None, Some(true)).await;
                    eprintln!("autoteste abrir_janela: {r:?}");
                    std::thread::sleep(std::time::Duration::from_secs(4));
                    if let Some(w) = tauri::Manager::get_webview_window(&h, "imprimir") {
                        let _ = w.eval("location.hash = document.getElementById('zl-print') ? 'pagina-de-impressao' : 'programa-inteiro'");
                        std::thread::sleep(std::time::Duration::from_secs(1));
                        eprintln!("autoteste url: {:?}", w.url().map(|u| u.to_string()));
                    }
                });
            }
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("erro ao iniciar o Papa Yankee Logger")
        .run(|app, ev| {
            // fechar no meio de uma mensagem não pode deixar o rádio transmitindo
            if let tauri::RunEvent::Exit = ev {
                rig::stop_running(&tauri::Manager::state::<rig::RigManager>(app));
                keyer::stop_running(&tauri::Manager::state::<keyer::KeyerManager>(app));
                // nem a antena virando sozinha (0.43.1)
                rotor::stop_on_exit(&tauri::Manager::state::<rotor::RotorManager>(app));
            }
        });
}
