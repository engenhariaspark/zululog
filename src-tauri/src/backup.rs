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

/// `path` = outro arquivo de log aberto (vazio = o principal).
#[tauri::command]
pub fn db_info(app: AppHandle, path: Option<String>) -> Result<DbInfo, String> {
    let p = match path.filter(|p| !p.trim().is_empty()) {
        Some(p) => PathBuf::from(p),
        None => db_path(&app)?,
    };
    let size = std::fs::metadata(&p).map(|m| m.len()).unwrap_or(0);
    Ok(DbInfo {
        dir: p.parent().map(|d| d.display().to_string()).unwrap_or_default(),
        path: p.display().to_string(),
        size,
    })
}

/// Cria a pasta (backup de um log que não é o principal vai numa subpasta).
#[tauri::command]
pub fn ensure_dir(path: String) -> Result<(), String> {
    std::fs::create_dir_all(&path).map_err(|e| format!("não criei {path}: {e}"))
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
    // o nome tem a data/hora: ordem alfabética dela = ordem cronológica; mais novo primeiro
    v.sort_by(|a, b| stamp(&b.name).cmp(stamp(&a.name)));
    v
}

/// Prefixo do backup feito antes de algo arriscado (apagar em lote, importar, atualizar).
const ANTES: &str = "zululog-antes-";

/// "antes" ou "dia" (o diário e o feito pelo botão).
fn kind(name: &str) -> &'static str {
    if name.starts_with(ANTES) {
        "antes"
    } else {
        "dia"
    }
}

/// A data/hora do nome, sem o prefixo.
fn stamp(name: &str) -> &str {
    name.strip_prefix(ANTES).or_else(|| name.strip_prefix("zululog-")).unwrap_or(name)
}

/// Apaga os backups mais antigos, deixando os `keep` mais novos DE CADA TIPO: os feitos antes
/// de apagar/importar não empurram para fora os diários (que são a volta para dias atrás).
/// Devolve a lista que ficou.
#[tauri::command]
pub fn backup_prune(dir: String, keep: usize) -> Result<Vec<BackupFile>, String> {
    let all = list_backups(&dir);
    for k in ["dia", "antes"] {
        for old in all.iter().filter(|b| kind(&b.name) == k).skip(keep.max(1)) {
            let _ = std::fs::remove_file(&old.path);
        }
    }
    Ok(list_backups(&dir))
}

/// Copia um backup já feito para outra pasta (nuvem, pendrive) e limpa os antigos de lá.
/// A cópia vai primeiro para um nome temporário: um pendrive arrancado no meio não deixa
/// um `zululog-….db` pela metade com cara de backup bom.
/// `sub`: subpasta de um log que não é o principal, para um não apagar os backups do outro.
#[tauri::command]
pub fn backup_copy(src: String, dir: String, sub: Option<String>, keep: usize) -> Result<Vec<BackupFile>, String> {
    let mut d = PathBuf::from(dir.trim());
    if d.as_os_str().is_empty() {
        return Err("pasta da cópia extra vazia".into());
    }
    if !d.is_dir() {
        return Err(format!("a pasta {} não existe (pendrive fora?)", d.display()));
    }
    if let Some(s) = sub.filter(|s| !s.trim().is_empty()) {
        d = d.join(s.trim());
        std::fs::create_dir_all(&d).map_err(|e| format!("não criei {}: {e}", d.display()))?;
    }
    let s = PathBuf::from(&src);
    let name = s.file_name().ok_or("backup sem nome")?;
    let fim = d.join(name);
    let tmp = d.join(format!("{}.parcial", name.to_string_lossy()));
    std::fs::copy(&s, &tmp).map_err(|e| format!("não copiei para {}: {e}", d.display()))?;
    let a = std::fs::metadata(&s).map(|m| m.len()).unwrap_or(0);
    let b = std::fs::metadata(&tmp).map(|m| m.len()).unwrap_or(u64::MAX);
    if a != b {
        let _ = std::fs::remove_file(&tmp);
        return Err(format!("cópia incompleta em {}", d.display()));
    }
    // o rename troca o arquivo de mesmo nome de uma vez: a cópia antiga só sai quando a nova entra
    if let Err(e) = std::fs::rename(&tmp, &fim) {
        let _ = std::fs::remove_file(&tmp);
        return Err(format!("não concluí a cópia extra: {e}"));
    }
    backup_prune(d.display().to_string(), keep)
}

fn with_suffix(p: &std::path::Path, s: &str) -> PathBuf {
    let mut o = p.as_os_str().to_os_string();
    o.push(s);
    PathBuf::from(o)
}

/// Copia o backup para `tmp` e confere a cópia: precisa ser um log do ZuluLog inteiro. Os auxiliares
/// do backup (ele pode ter sido aberto como log) vão junto, e o conteúdo deles entra na cópia aqui.
fn prepara(src: &std::path::Path, tmp: &std::path::Path) -> Result<(), String> {
    let mut head = [0u8; 16];
    std::fs::File::open(src)
        .and_then(|mut f| std::io::Read::read_exact(&mut f, &mut head))
        .map_err(|e| format!("não li {}: {e}", src.display()))?;
    if &head != b"SQLite format 3\0" {
        return Err(format!("{} não é um backup do ZuluLog", src.display()));
    }
    for s in ["", "-wal", "-journal"] {
        let (from, to) = (with_suffix(src, s), with_suffix(tmp, s));
        if !from.exists() {
            continue;
        }
        std::fs::copy(&from, &to).map_err(|e| format!("não copiei o backup: {e}"))?;
        if std::fs::metadata(&from).map(|m| m.len()).ok() != std::fs::metadata(&to).map(|m| m.len()).ok() {
            return Err("a cópia do backup ficou incompleta".into());
        }
    }
    tauri::async_runtime::block_on(confere(tmp)).map_err(|e| format!("{}: {e}", src.display()))?;
    if std::fs::metadata(with_suffix(tmp, "-wal")).is_ok_and(|m| m.len() > 0) {
        return Err("não consegui juntar o arquivo auxiliar do backup".into());
    }
    Ok(())
}

/// O arquivo é um log do ZuluLog e está inteiro? Só o cabeçalho não basta: um arquivo cortado ou
/// de outro programa também o tem.
async fn confere(p: &std::path::Path) -> Result<(), String> {
    use sqlx::{sqlite::SqliteConnectOptions, ConnectOptions, Connection, Row};
    let ruim = |e: sqlx::Error| format!("o backup está estragado ({e})");
    let mut c = SqliteConnectOptions::new().filename(p).create_if_missing(false).connect().await.map_err(ruim)?;
    let r = async {
        let linhas = sqlx::query("PRAGMA integrity_check").fetch_all(&mut c).await.map_err(ruim)?;
        let diz: String = linhas.first().and_then(|r| r.try_get(0).ok()).unwrap_or_default();
        if diz != "ok" {
            return Err(format!("o backup está estragado ({})", diz.lines().next().unwrap_or("sem resposta")));
        }
        let cols = sqlx::query("SELECT name FROM pragma_table_info('qso')").fetch_all(&mut c).await.map_err(ruim)?;
        let tem: Vec<String> = cols.iter().filter_map(|r| r.try_get(0).ok()).collect();
        if !["id", "call", "start", "band", "mode", "data"].iter().all(|n| tem.iter().any(|t| t == n)) {
            return Err("não é um log do ZuluLog (é de outro programa)".into());
        }
        sqlx::query("PRAGMA wal_checkpoint(TRUNCATE)").fetch_all(&mut c).await.map_err(ruim)?;
        Ok(())
    }
    .await;
    let fim = c.close().await.map_err(ruim);
    r.and(fim)
}

/// Põe o backup no lugar do log. O log de antes é guardado ao lado, com outro nome, junto com os
/// arquivos auxiliares do SQLite (`-wal`, `-shm`, `-journal`): um auxiliar velho ao lado do backup
/// faria o SQLite misturar os dois e estragar o log. Se algo falhar, tudo volta como estava.
/// O log precisa estar fechado. Devolve o nome com que o log de antes ficou guardado.
pub fn swap_backup(src: &std::path::Path, db: &std::path::Path, stamp: &str) -> Result<String, String> {
    const AUX: [&str; 3] = ["-wal", "-shm", "-journal"];
    if src == db {
        return Err("esse arquivo já é o log aberto".into());
    }
    let tmp = with_suffix(db, ".parcial");
    let limpa = || {
        for s in ["", "-wal", "-shm", "-journal"] {
            let _ = std::fs::remove_file(with_suffix(&tmp, s));
        }
    };
    limpa();
    if let Err(e) = prepara(src, &tmp) {
        limpa();
        return Err(e);
    }
    let stem = db.file_stem().unwrap_or_default().to_string_lossy().to_string();
    let old = db.with_file_name(format!("{stem}-antes-de-voltar-{stamp}.db"));
    if ["", "-wal", "-shm", "-journal"].iter().any(|s| with_suffix(&old, s).exists()) {
        let _ = std::fs::remove_file(&tmp);
        return Err("já existe uma salvaguarda com essa data; tente novamente em um segundo".into());
    }
    // primeiro os auxiliares: se um estiver em uso, o log ainda não saiu do lugar
    let mut moved: Vec<(PathBuf, PathBuf)> = Vec::new();
    let undo = |moved: &[(PathBuf, PathBuf)]| {
        for (from, to) in moved.iter().rev() {
            let _ = std::fs::rename(to, from);
        }
        let _ = std::fs::remove_file(&tmp);
    };
    for s in AUX.iter().copied().chain([""]) {
        let (from, to) = (with_suffix(db, s), with_suffix(&old, s));
        if !from.exists() {
            continue;
        }
        if let Err(e) = std::fs::rename(&from, &to) {
            undo(&moved);
            return Err(format!("não consegui guardar o log de agora ({}): {e}", from.display()));
        }
        moved.push((from, to));
    }
    if let Err(e) = std::fs::rename(&tmp, db) {
        undo(&moved);
        return Err(format!("não pus o backup no lugar do log: {e}"));
    }
    Ok(old.file_name().unwrap_or_default().to_string_lossy().to_string())
}

/// `path` = outro arquivo de log aberto (vazio = o principal).
#[tauri::command]
pub fn backup_restore(app: AppHandle, src: String, path: Option<String>, stamp: String) -> Result<String, String> {
    let db = match path.filter(|p| !p.trim().is_empty()) {
        Some(p) => PathBuf::from(p),
        None => db_path(&app)?,
    };
    if !stamp.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_') {
        return Err("nome inválido".into());
    }
    swap_backup(&PathBuf::from(src), &db, &stamp)
}

#[derive(Serialize, Clone, PartialEq, Debug)]
#[serde(rename_all = "camelCase")]
pub struct CloudFolder {
    /// "OneDrive", "Google Drive", "Dropbox", "iCloud Drive"
    pub name: String,
    pub path: String,
}

/// Pastas de nuvem sincronizadas que existem neste PC (OneDrive, Google Drive para computador,
/// Dropbox, iCloud). O backup copiado nelas sobe sozinho pelo programa da nuvem.
#[tauri::command]
pub fn cloud_folders() -> Vec<CloudFolder> {
    let env = |k: &str| std::env::var(k).ok().filter(|v| !v.trim().is_empty());
    let mut out: Vec<CloudFolder> = Vec::new();
    let mut add = |name: &str, p: PathBuf| {
        if !p.is_dir() {
            return;
        }
        let path = p.display().to_string();
        if out.iter().any(|c| c.path.eq_ignore_ascii_case(&path)) {
            return;
        }
        out.push(CloudFolder { name: name.into(), path });
    };
    for k in ["OneDriveConsumer", "OneDriveCommercial", "OneDrive"] {
        if let Some(v) = env(k) {
            add("OneDrive", PathBuf::from(v));
        }
    }
    let home = env("USERPROFILE").or_else(|| env("HOME")).map(PathBuf::from);
    // Google Drive para computador: unidade virtual (G:\My Drive) ou pasta espelhada no perfil
    #[cfg(windows)]
    for letter in b'C'..=b'Z' {
        for sub in ["My Drive", "Meu Drive", "Mi unidad"] {
            add("Google Drive", PathBuf::from(format!("{}:\\{}", letter as char, sub)));
        }
    }
    if let Some(h) = &home {
        for sub in ["My Drive", "Meu Drive", "Google Drive"] {
            add("Google Drive", h.join(sub));
        }
    }
    // Dropbox: o caminho certo está no info.json do próprio Dropbox
    let mut dropbox: Vec<PathBuf> = Vec::new();
    for base in [env("LOCALAPPDATA"), env("APPDATA")].into_iter().flatten() {
        if let Ok(t) = std::fs::read_to_string(PathBuf::from(base).join("Dropbox").join("info.json")) {
            if let Ok(v) = serde_json::from_str::<serde_json::Value>(&t) {
                for kind in ["personal", "business"] {
                    if let Some(p) = v.get(kind).and_then(|x| x.get("path")).and_then(|x| x.as_str()) {
                        dropbox.push(PathBuf::from(p));
                    }
                }
            }
        }
    }
    if let Some(h) = &home {
        dropbox.push(h.join("Dropbox"));
    }
    for p in dropbox {
        add("Dropbox", p);
    }
    if let Some(h) = &home {
        add("iCloud Drive", h.join("iCloudDrive"));
    }
    out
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

    /// Banco de verdade, com `n` QSOs na tabela `tabela`. `wal`: deixa os QSOs no auxiliar, sem juntar.
    fn banco(p: &std::path::Path, tabela: &str, call: &str, n: usize) {
        use sqlx::{sqlite::SqliteConnectOptions, ConnectOptions, Connection};
        tauri::async_runtime::block_on(async {
            let mut c = SqliteConnectOptions::new().filename(p).create_if_missing(true).connect().await.unwrap();
            for q in [
                format!("CREATE TABLE {tabela} (id INTEGER PRIMARY KEY, call TEXT, start TEXT, band TEXT, mode TEXT, data TEXT)"),
                format!("WITH RECURSIVE k(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM k WHERE i < {n}) INSERT INTO {tabela} SELECT i, '{call}', '2026-12-01', '20m', 'CW', '{{}}' FROM k"),
            ] {
                sqlx::raw_sql(sqlx::AssertSqlSafe(q)).execute(&mut c).await.unwrap();
            }
            c.close().await.unwrap();
        });
    }
    /// (quantos QSOs, indicativo do primeiro)
    fn conta(p: &std::path::Path) -> (i64, String) {
        use sqlx::{sqlite::SqliteConnectOptions, ConnectOptions, Connection, Row};
        tauri::async_runtime::block_on(async {
            let mut c = SqliteConnectOptions::new().filename(p).connect().await.unwrap();
            let r = sqlx::query("SELECT count(*), min(call) FROM qso").fetch_one(&mut c).await.unwrap();
            c.close().await.unwrap();
            (r.get(0), r.get(1))
        })
    }

    #[test]
    fn voltar_backup_leva_embora_o_auxiliar_velho() {
        let d = std::env::temp_dir().join(format!("zululog-teste-volta-{}", std::process::id()));
        std::fs::create_dir_all(&d).unwrap();
        let (db, src) = (d.join("zululog.db"), d.join("zululog-2026-12-01.db"));
        std::fs::write(&db, b"SQLite format 3\0velho").unwrap();
        std::fs::write(d.join("zululog.db-wal"), b"wal velho").unwrap();
        banco(&src, "qso", "PY2NOVO", 300);
        let old = swap_backup(&src, &db, "2026-12-16").unwrap();
        assert_eq!(old, "zululog-antes-de-voltar-2026-12-16.db");
        assert!(!d.join("zululog.db-wal").exists() && !d.join("zululog.db.parcial").exists());
        assert_eq!(conta(&db), (300, "PY2NOVO".into()));
        // o log de antes continua inteiro, com o auxiliar dele
        assert!(std::fs::read(d.join(&old)).unwrap().ends_with(b"velho"));
        assert_eq!(std::fs::read(d.join(format!("{old}-wal"))).unwrap(), b"wal velho");
        // Uma segunda volta no mesmo segundo não pode sobrescrever a salvaguarda.
        assert!(swap_backup(&src, &db, "2026-12-16").is_err());
        assert!(std::fs::read(d.join(&old)).unwrap().ends_with(b"velho"));
        assert_eq!(conta(&db), (300, "PY2NOVO".into()));
        assert_eq!(conta(&src), (300, "PY2NOVO".into()));
        std::fs::remove_dir_all(&d).unwrap();
    }

    #[test]
    fn backup_ruim_nao_toca_no_log() {
        let d = std::env::temp_dir().join(format!("zululog-teste-ruim-{}", std::process::id()));
        std::fs::create_dir_all(&d).unwrap();
        let (db, bom) = (d.join("zululog.db"), d.join("bom.db"));
        banco(&db, "qso", "PR8EP", 2000);
        banco(&bom, "qso", "PY2NOVO", 2000);
        let antes = std::fs::read(&db).unwrap();
        let inteiro = std::fs::read(&bom).unwrap();
        let src = d.join("src.db");
        let mut meio = inteiro.clone();
        for b in &mut meio[8192..12288] {
            *b = 0xAA;
        }
        let outro = d.join("outro.db");
        banco(&outro, "contatos", "X", 3);
        for (nome, conteudo) in [
            ("sem cabecalho", b"lixo que nao e um banco".to_vec()),
            ("so o cabecalho", b"SQLite format 3\0backup".to_vec()),
            ("cortado", inteiro[..inteiro.len() / 2].to_vec()),
            ("estragado no meio", meio),
            ("de outro programa", std::fs::read(&outro).unwrap()),
        ] {
            std::fs::write(&src, conteudo).unwrap();
            let e = swap_backup(&src, &db, "x").expect_err(nome);
            eprintln!("{nome}: {e}");
            assert_eq!(std::fs::read(&db).unwrap(), antes, "{nome}");
            assert!(!d.join("zululog-antes-de-voltar-x.db").exists() && !d.join("zululog.db.parcial").exists(), "{nome}");
        }
        std::fs::remove_dir_all(&d).unwrap();
    }

    #[test]
    fn backup_com_auxiliar_traz_os_qsos_dele() {
        use sqlx::{sqlite::SqliteConnectOptions, ConnectOptions};
        let d = std::env::temp_dir().join(format!("zululog-teste-wal-{}", std::process::id()));
        std::fs::create_dir_all(&d).unwrap();
        let (db, vivo, src) = (d.join("zululog.db"), d.join("vivo.db"), d.join("src.db"));
        banco(&db, "qso", "PR8EP", 1);
        banco(&vivo, "qso", "PY2NOVO", 10);
        tauri::async_runtime::block_on(async {
            let mut c = SqliteConnectOptions::new().filename(&vivo).connect().await.unwrap();
            sqlx::raw_sql("PRAGMA journal_mode=WAL; PRAGMA wal_autocheckpoint=0; INSERT INTO qso VALUES (11, 'PY2NOVO', '', '', '', '')").execute(&mut c).await.unwrap();
            // copia com o banco aberto: o QSO 11 só está no auxiliar
            std::fs::copy(&vivo, &src).unwrap();
            std::fs::copy(d.join("vivo.db-wal"), d.join("src.db-wal")).unwrap();
        });
        assert!(std::fs::metadata(d.join("src.db-wal")).unwrap().len() > 0);
        swap_backup(&src, &db, "x").unwrap();
        assert_eq!(conta(&db).0, 11);
        let _ = std::fs::remove_dir_all(&d);
    }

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

    #[test]
    fn antes_de_apagar_nao_empurra_os_diarios() {
        let d = std::env::temp_dir().join(format!("zululog-teste-bkp-antes-{}", std::process::id()));
        std::fs::create_dir_all(&d).unwrap();
        for i in 1..=3 {
            std::fs::write(d.join(format!("zululog-2026-12-0{i}_1200.db")), b"x").unwrap();
        }
        for i in 1..=5 {
            std::fs::write(d.join(format!("zululog-antes-2026-12-09_12000{i}.db")), b"x").unwrap();
        }
        let ficou = backup_prune(d.display().to_string(), 3).unwrap();
        let nomes: Vec<_> = ficou.iter().map(|b| b.name.as_str()).collect();
        assert_eq!(
            nomes,
            [
                "zululog-antes-2026-12-09_120005.db",
                "zululog-antes-2026-12-09_120004.db",
                "zululog-antes-2026-12-09_120003.db",
                "zululog-2026-12-03_1200.db",
                "zululog-2026-12-02_1200.db",
                "zululog-2026-12-01_1200.db",
            ]
        );
        std::fs::remove_dir_all(&d).unwrap();
    }

    #[test]
    fn acha_a_pasta_do_onedrive() {
        let d = std::env::temp_dir().join(format!("zululog-teste-onedrive-{}", std::process::id()));
        std::fs::create_dir_all(&d).unwrap();
        std::env::set_var("OneDriveConsumer", &d);
        let achadas = cloud_folders();
        std::fs::remove_dir_all(&d).unwrap();
        assert!(achadas.iter().any(|c| c.name == "OneDrive" && c.path == d.display().to_string()));
        let mut vistos = std::collections::HashSet::new();
        assert!(achadas.iter().all(|c| vistos.insert(c.path.to_lowercase())), "sem repetir: {achadas:?}");
    }

    #[test]
    fn copia_extra() {
        let base = std::env::temp_dir().join(format!("zululog-teste-espelho-{}", std::process::id()));
        let (a, b) = (base.join("a"), base.join("b"));
        std::fs::create_dir_all(&a).unwrap();
        std::fs::create_dir_all(&b).unwrap();
        for i in 1..=3 {
            std::fs::write(b.join(format!("zululog-2026-12-0{i}_1200.db")), b"velho").unwrap();
        }
        let src = a.join("zululog-2026-12-09_1200.db");
        std::fs::write(&src, b"novo-backup").unwrap();
        let ficou = backup_copy(src.display().to_string(), b.display().to_string(), None, 2).unwrap();
        let nomes: Vec<_> = ficou.iter().map(|f| f.name.as_str()).collect();
        assert_eq!(nomes, ["zululog-2026-12-09_1200.db", "zululog-2026-12-03_1200.db"]);
        assert_eq!(std::fs::read(b.join("zululog-2026-12-09_1200.db")).unwrap(), b"novo-backup");
        assert!(!b.join("zululog-2026-12-09_1200.db.parcial").exists());
        // mesmo nome outra vez: a nova substitui a antiga
        std::fs::write(&src, b"mais-novo").unwrap();
        backup_copy(src.display().to_string(), b.display().to_string(), None, 2).unwrap();
        assert_eq!(std::fs::read(b.join("zululog-2026-12-09_1200.db")).unwrap(), b"mais-novo");
        // destino que não dá para trocar (uma pasta com o nome): erro, sem deixar o temporário
        let preso = a.join("zululog-2026-12-10_1200.db");
        std::fs::write(&preso, b"x").unwrap();
        std::fs::create_dir_all(b.join("zululog-2026-12-10_1200.db")).unwrap();
        assert!(backup_copy(preso.display().to_string(), b.display().to_string(), None, 2).is_err());
        assert!(!b.join("zululog-2026-12-10_1200.db.parcial").exists());
        std::fs::remove_dir(b.join("zululog-2026-12-10_1200.db")).unwrap();
        // pasta que não existe (pendrive fora): erro claro, nada criado
        let e = backup_copy(src.display().to_string(), base.join("x").display().to_string(), Some("radio-1".into()), 2).err().expect("devia dar erro");
        assert!(e.contains("não existe"));
        assert!(!base.join("x").exists());
        // outro log vai na subpasta dele e não tira os backups do principal
        let outro = backup_copy(src.display().to_string(), b.display().to_string(), Some("radio-1".into()), 1).unwrap();
        assert_eq!(outro.len(), 1);
        assert!(b.join("radio-1").join("zululog-2026-12-09_1200.db").exists());
        assert_eq!(list_backups(&b.display().to_string()).len(), 2);
        std::fs::remove_dir_all(&base).unwrap();
    }
}
