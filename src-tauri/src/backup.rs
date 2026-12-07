//! Banco de dados: onde está, tamanho, pasta de backup, limpeza dos backups antigos.
//! A cópia em si é feita pelo SQLite ("VACUUM INTO"), pelo lado da interface.

use serde::Serialize;
use std::path::PathBuf;
use tauri::{AppHandle, Manager};

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DbInfo {
    pub path: String,
    pub dir: String,
    pub size: u64,
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct BackupFile {
    pub name: String,
    pub path: String,
    pub size: u64,
    /// segundos desde 1970
    pub modified: u64,
}

fn db_path(app: &AppHandle) -> Result<PathBuf, String> {
    // o plugin SQL grava "sqlite:zululog.db" na pasta de configuração do app
    Ok(app.path().app_config_dir().map_err(|e| e.to_string())?.join("zululog.db"))
}

#[tauri::command]
pub fn db_info(app: AppHandle) -> Result<DbInfo, String> {
    let p = db_path(&app)?;
    let size = std::fs::metadata(&p).map(|m| m.len()).unwrap_or(0);
    Ok(DbInfo {
        dir: p.parent().map(|d| d.display().to_string()).unwrap_or_default(),
        path: p.display().to_string(),
        size,
    })
}

/// Documentos\ZuluLog\backup (cria se não existir).
#[tauri::command]
pub fn backup_default_dir(app: AppHandle) -> Result<String, String> {
    let base = app
        .path()
        .document_dir()
        .or_else(|_| app.path().home_dir())
        .map_err(|e| e.to_string())?;
    let d = base.join("ZuluLog").join("backup");
    std::fs::create_dir_all(&d).map_err(|e| format!("não criei {}: {e}", d.display()))?;
    Ok(d.display().to_string())
}

pub fn list_backups(dir: &str) -> Vec<BackupFile> {
    let mut v: Vec<BackupFile> = std::fs::read_dir(dir)
        .into_iter()
        .flatten()
        .flatten()
        .filter_map(|e| {
            let name = e.file_name().to_string_lossy().to_string();
            if !(name.starts_with("zululog-") && name.ends_with(".db")) {
                return None;
            }
            let m = e.metadata().ok()?;
            let modified = m
                .modified()
                .ok()
                .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
                .map(|d| d.as_secs())
                .unwrap_or(0);
            Some(BackupFile { name, path: e.path().display().to_string(), size: m.len(), modified })
        })
        .collect();
    // nome tem a data/hora: ordem alfabética = ordem cronológica; mais novo primeiro
    v.sort_by(|a, b| b.name.cmp(&a.name));
    v
}

/// Apaga os backups mais antigos, deixando os `keep` mais novos. Devolve a lista que ficou.
#[tauri::command]
pub fn backup_prune(dir: String, keep: usize) -> Result<Vec<BackupFile>, String> {
    let all = list_backups(&dir);
    for old in all.iter().skip(keep.max(1)) {
        let _ = std::fs::remove_file(&old.path);
    }
    Ok(list_backups(&dir))
}

#[tauri::command]
pub fn open_folder(path: String) -> Result<(), String> {
    #[cfg(windows)]
    let r = std::process::Command::new("explorer").arg(&path).spawn();
    #[cfg(target_os = "macos")]
    let r = std::process::Command::new("open").arg(&path).spawn();
    #[cfg(all(unix, not(target_os = "macos")))]
    let r = std::process::Command::new("xdg-open").arg(&path).spawn();
    r.map(|_| ()).map_err(|e| e.to_string())
}

/// Abre um endereço da internet no navegador padrão.
#[tauri::command]
pub fn open_url(url: String) -> Result<(), String> {
    if !(url.starts_with("https://") || url.starts_with("http://")) {
        return Err("endereço inválido".into());
    }
    #[cfg(windows)]
    let r = std::process::Command::new("explorer").arg(&url).spawn();
    #[cfg(target_os = "macos")]
    let r = std::process::Command::new("open").arg(&url).spawn();
    #[cfg(all(unix, not(target_os = "macos")))]
    let r = std::process::Command::new("xdg-open").arg(&url).spawn();
    r.map(|_| ()).map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn limpa_os_mais_antigos() {
        let d = std::env::temp_dir().join(format!("zululog-teste-bkp-{}", std::process::id()));
        std::fs::create_dir_all(&d).unwrap();
        for i in 1..=5 {
            std::fs::write(d.join(format!("zululog-2026-12-0{i}_1200.db")), b"x").unwrap();
        }
        std::fs::write(d.join("outro.txt"), b"x").unwrap();
        let ficou = backup_prune(d.display().to_string(), 3).unwrap();
        let nomes: Vec<_> = ficou.iter().map(|b| b.name.as_str()).collect();
        assert_eq!(nomes, ["zululog-2026-12-05_1200.db", "zululog-2026-12-04_1200.db", "zululog-2026-12-03_1200.db"]);
        assert!(d.join("outro.txt").exists());
        std::fs::remove_dir_all(&d).unwrap();
    }
}
