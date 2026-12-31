//! Registro de falhas: um erro interno do Rust (panic) fecha o programa na hora (panic = "abort").
//! Antes de fechar, a falha vai para um arquivo de texto na pasta do banco, e a tela avisa na próxima vez.
//! Fica só no computador do operador: nada é enviado.

use serde::Serialize;
use std::io::Write;
use std::path::{Path, PathBuf};
use tauri::{AppHandle, Manager};

const REGISTRO: &str = "zululog-falhas.txt";
/// Existe só até a tela avisar.
const AVISO: &str = "zululog-falhas.novo";
/// Passou disso, o registro recomeça (o anterior fica como .1.txt).
const MAX: u64 = 256 * 1024;

#[derive(Serialize, Debug, PartialEq)]
pub struct Falha {
    /// hora em UTC, "2026-12-28 18:24:11Z"
    pub quando: String,
    /// caminho do registro
    pub arquivo: String,
}

/// Segundos desde 1970 → "2026-12-28 18:24:11Z".
fn hora_utc(s: u64) -> String {
    let (dias, r) = ((s / 86_400) as i64, s % 86_400);
    // calendário civil a partir dos dias (anos que começam em março)
    let z = dias + 719_468;
    let era = z / 146_097;
    let doe = z % 146_097;
    let yoe = (doe - doe / 1_460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    let y = yoe + era * 400 + i64::from(m <= 2);
    format!("{y:04}-{m:02}-{d:02} {:02}:{:02}:{:02}Z", r / 3600, r / 60 % 60, r % 60)
}

/// Grava a falha. Roda com o programa caindo: nada aqui pode dar panic nem esperar por uma trava.
fn anota(dir: &Path, quando: &str, onde: &str, linha: &str, texto: &str) -> std::io::Result<()> {
    std::fs::create_dir_all(dir)?;
    let arq = dir.join(REGISTRO);
    if std::fs::metadata(&arq).map(|m| m.len() > MAX).unwrap_or(false) {
        let _ = std::fs::rename(&arq, dir.join("zululog-falhas.1.txt"));
    }
    let mut f = std::fs::OpenOptions::new().create(true).append(true).open(&arq)?;
    let reg = format!(
        "{quando}\r\nPapa Yankee Logger {} ({} {})\r\nonde: {onde}\r\nlinha de execução: {linha}\r\nerro: {texto}\r\n\r\n",
        env!("CARGO_PKG_VERSION"),
        std::env::consts::OS,
        std::env::consts::ARCH,
    );
    f.write_all(reg.as_bytes())?;
    f.sync_all()?;
    std::fs::write(dir.join(AVISO), quando)
}

/// A falha que a tela ainda não mostrou. Só ler não conta como visto: a tela confirma depois de mostrar. (0.48.6)
fn pega(dir: &Path) -> Option<Falha> {
    let quando = std::fs::read_to_string(dir.join(AVISO)).ok()?;
    Some(Falha { quando: quando.trim().to_string(), arquivo: dir.join(REGISTRO).display().to_string() })
}

/// O operador viu o aviso: não volta na próxima abertura. O registro continua.
fn vista(dir: &Path) {
    let _ = std::fs::remove_file(dir.join(AVISO));
}

fn pasta(app: &AppHandle) -> Option<PathBuf> {
    app.path().app_config_dir().ok()
}

/// Liga o registro. Chamado uma vez, ao abrir.
pub fn liga(app: &AppHandle) {
    if let Some(dir) = pasta(app) {
        liga_em(dir);
    }
}

fn liga_em(dir: PathBuf) {
    let antes = std::panic::take_hook();
    std::panic::set_hook(Box::new(move |info| {
        let s = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0);
        let onde = info.location().map(|l| format!("{}:{}:{}", l.file(), l.line(), l.column())).unwrap_or_else(|| "?".into());
        let p = info.payload();
        let texto = p.downcast_ref::<&str>().copied().or_else(|| p.downcast_ref::<String>().map(String::as_str)).unwrap_or("?");
        let linha = std::thread::current().name().unwrap_or("sem nome").to_string();
        let _ = anota(&dir, &hora_utc(s), &onde, &linha, texto);
        antes(info);
    }));
}

/// O programa fechou por uma falha da última vez? (a tela pergunta ao abrir)
#[tauri::command]
pub fn falha_anterior(app: AppHandle) -> Option<Falha> {
    pega(&pasta(&app)?)
}

/// A tela mostrou o aviso.
#[tauri::command]
pub fn falha_vista(app: AppHandle) {
    if let Some(d) = pasta(&app) {
        vista(&d);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn tmp(n: &str) -> PathBuf {
        let d = std::env::temp_dir().join(format!("zululog-falhas-{}-{n}", std::process::id()));
        let _ = std::fs::remove_dir_all(&d);
        d
    }

    #[test]
    fn hora() {
        assert_eq!(hora_utc(0), "1970-01-01 00:00:00Z");
        assert_eq!(hora_utc(951_782_400), "2000-02-29 00:00:00Z");
        assert_eq!(hora_utc(1_798_482_251), "2026-12-28 18:24:11Z");
        assert_eq!(hora_utc(1_798_761_599), "2026-12-31 23:59:59Z");
    }

    #[test]
    fn anota_e_avisa_uma_vez() {
        let d = tmp("uma");
        assert_eq!(pega(&d), None);
        anota(&d, "2026-12-28 18:24:11Z", "src/rig.rs:10:5", "cat", "quebrou").unwrap();
        anota(&d, "2026-12-28 18:30:00Z", "src/rig.rs:11:5", "cat", "de novo").unwrap();
        let f = pega(&d).unwrap();
        assert_eq!(f.quando, "2026-12-28 18:30:00Z");
        let t = std::fs::read_to_string(&f.arquivo).unwrap();
        assert!(t.contains("quebrou") && t.contains("de novo") && t.contains("src/rig.rs:10:5") && t.contains(env!("CARGO_PKG_VERSION")));
        // fechou antes de o aviso aparecer: ele volta
        assert!(pega(&d).is_some());
        vista(&d);
        assert_eq!(pega(&d), None);
        let _ = std::fs::remove_dir_all(&d);
    }

    #[test]
    fn registro_grande_recomeca() {
        let d = tmp("grande");
        std::fs::create_dir_all(&d).unwrap();
        std::fs::write(d.join(REGISTRO), vec![b'x'; MAX as usize + 1]).unwrap();
        anota(&d, "q", "o", "l", "novo").unwrap();
        assert!(std::fs::metadata(d.join(REGISTRO)).unwrap().len() < 1000);
        assert!(d.join("zululog-falhas.1.txt").exists());
        let _ = std::fs::remove_dir_all(&d);
    }

    /// Um panic de verdade, em outro processo (o gancho vale para o programa inteiro).
    #[test]
    fn panic_de_verdade_fica_gravado() {
        const VAR: &str = "ZULULOG_TESTE_FALHA";
        if let Some(d) = std::env::var_os(VAR) {
            liga_em(PathBuf::from(d));
            let v: Vec<u8> = Vec::new();
            let i = std::env::args().count() + 5;
            std::hint::black_box(v[i]);
            return;
        }
        let d = tmp("real");
        let s = std::process::Command::new(std::env::current_exe().unwrap())
            .args(["--exact", "falhas::tests::panic_de_verdade_fica_gravado"])
            .env(VAR, &d)
            .output()
            .unwrap();
        assert!(!s.status.success());
        let f = pega(&d).expect("aviso gravado");
        let t = std::fs::read_to_string(&f.arquivo).unwrap();
        assert!(t.contains("index out of bounds") && t.contains("falhas.rs:"), "{t}");
        let _ = std::fs::remove_dir_all(&d);
    }
}
