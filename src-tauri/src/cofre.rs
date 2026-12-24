//! Senhas e chaves dos serviços (LoTW, eQSL, QRZ…) no Gerenciador de Credenciais do Windows, cifradas com a conta
//! do usuário. Até a 0.38.2 ficavam em texto comum junto das configurações. Quem decide o que é senha é o src/lib/vault.ts.

use std::collections::BTreeMap;

/// Só estes nomes: a tela não lê nem apaga credenciais de outros programas.
const NOMES: [&str; 8] = [
    "qsl.lotwPassword",
    "qsl.eqslPassword",
    "qsl.clublogToken",
    "qsl.qrzlogKey",
    "qsl.wavelogKey",
    "qsl.hrdlogCode",
    "lookup.password",
    "alertas.telegramToken",
];

/// Todas as guardadas, por nome. Uma que não dá para ler é erro: a tela não pode achar que está vazia.
#[tauri::command]
pub fn cofre_ler() -> Result<BTreeMap<&'static str, String>, String> {
    let mut out = BTreeMap::new();
    for n in NOMES {
        if let Some(v) = cred::ler(&format!("ZuluLog/{n}"))? {
            out.insert(n, v);
        }
    }
    Ok(out)
}

/// Guarda e lê de volta para conferir; vazio apaga.
#[tauri::command]
pub fn cofre_gravar(nome: String, valor: String) -> Result<(), String> {
    if !NOMES.contains(&nome.as_str()) {
        return Err(msg!("nome inválido"));
    }
    trocar(&format!("ZuluLog/{nome}"), &valor)
}

fn trocar(alvo: &str, valor: &str) -> Result<(), String> {
    if valor.is_empty() {
        return cred::apagar(alvo);
    }
    cred::gravar(alvo, valor)?;
    if cred::ler(alvo)?.as_deref() != Some(valor) {
        return Err(msg!("o Windows não guardou a senha"));
    }
    Ok(())
}

#[cfg(windows)]
mod cred {
    use windows::core::{HSTRING, PCWSTR, PWSTR};
    use windows::Win32::Foundation::ERROR_NOT_FOUND;
    use windows::Win32::Security::Credentials::{CredDeleteW, CredFree, CredReadW, CredWriteW, CREDENTIALW, CRED_PERSIST_LOCAL_MACHINE, CRED_TYPE_GENERIC};

    fn falta(e: &windows::core::Error) -> bool {
        e.code() == ERROR_NOT_FOUND.to_hresult()
    }

    pub fn ler(alvo: &str) -> Result<Option<String>, String> {
        let nome = HSTRING::from(alvo);
        let mut p: *mut CREDENTIALW = std::ptr::null_mut();
        // SAFETY: `nome` vive até o fim da chamada; `p` só é lido se ela deu certo, e é devolvido com CredFree
        unsafe {
            if let Err(e) = CredReadW(PCWSTR(nome.as_ptr()), CRED_TYPE_GENERIC, None, &mut p) {
                return if falta(&e) { Ok(None) } else { Err(e.message()) };
            }
            let c = &*p;
            let bytes = if c.CredentialBlob.is_null() { Vec::new() } else { std::slice::from_raw_parts(c.CredentialBlob, c.CredentialBlobSize as usize).to_vec() };
            CredFree(p as *const _);
            String::from_utf8(bytes).map(Some).map_err(|e| e.to_string())
        }
    }

    pub fn gravar(alvo: &str, valor: &str) -> Result<(), String> {
        let mut nome: Vec<u16> = alvo.encode_utf16().chain([0]).collect();
        let mut dono: Vec<u16> = "ZuluLog".encode_utf16().chain([0]).collect();
        let mut bytes = valor.as_bytes().to_vec();
        let c = CREDENTIALW {
            Type: CRED_TYPE_GENERIC,
            TargetName: PWSTR(nome.as_mut_ptr()),
            CredentialBlobSize: bytes.len() as u32,
            CredentialBlob: bytes.as_mut_ptr(),
            Persist: CRED_PERSIST_LOCAL_MACHINE,
            UserName: PWSTR(dono.as_mut_ptr()),
            ..Default::default()
        };
        // SAFETY: os três vetores vivem até o fim da chamada, e o Windows copia o conteúdo
        unsafe { CredWriteW(&c, 0) }.map_err(|e| e.message())
    }

    pub fn apagar(alvo: &str) -> Result<(), String> {
        let nome = HSTRING::from(alvo);
        // SAFETY: `nome` vive até o fim da chamada
        match unsafe { CredDeleteW(PCWSTR(nome.as_ptr()), CRED_TYPE_GENERIC, None) } {
            Err(e) if !falta(&e) => Err(e.message()),
            _ => Ok(()),
        }
    }
}

#[cfg(not(windows))]
mod cred {
    pub fn ler(_: &str) -> Result<Option<String>, String> {
        Err(msg!("o cofre de senhas só existe no Windows"))
    }
    pub fn gravar(_: &str, _: &str) -> Result<(), String> {
        Err(msg!("o cofre de senhas só existe no Windows"))
    }
    pub fn apagar(_: &str) -> Result<(), String> {
        Err(msg!("o cofre de senhas só existe no Windows"))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn so_os_nomes_do_zululog() {
        for n in ["", "outra", "../x", "qsl.lotwUser"] {
            assert!(cofre_gravar(n.into(), "x".into()).is_err(), "{n}");
        }
    }

    /// No Windows de verdade: grava, lê, troca e apaga uma credencial só do teste.
    #[cfg(windows)]
    #[test]
    fn vai_e_volta_no_windows() {
        let alvo = format!("ZuluLog-teste/{}", std::process::id());
        assert_eq!(cred::ler(&alvo).unwrap(), None);
        for v in ["cl_abc123", "ção €😀 \"a;b\" ", "x"] {
            trocar(&alvo, v).unwrap();
            assert_eq!(cred::ler(&alvo).unwrap().as_deref(), Some(v));
        }
        assert!(trocar(&alvo, &"x".repeat(3000)).is_err(), "passa do limite do Windows");
        trocar(&alvo, "").unwrap();
        assert_eq!(cred::ler(&alvo).unwrap(), None);
        trocar(&alvo, "").unwrap();
    }
}
