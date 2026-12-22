//! Mensagens para a tela em outro idioma: o Rust manda o modelo em português (a chave de
//! tradução, igual ao t() da tela) e os valores; quem traduz é o src/lib/native.ts.

/// Começo e fim da mensagem. Não aparecem em texto comum, e o JSON escapa os dois: uma mensagem
/// dentro de outra, ou no meio de um texto, continua sendo achada.
pub const INICIO: char = '\u{1}';
pub const FIM: char = '\u{2}';

pub fn monta(modelo: &str, valores: &[String]) -> String {
    let partes: Vec<&str> = std::iter::once(modelo).chain(valores.iter().map(String::as_str)).collect();
    format!("{INICIO}{}{FIM}", serde_json::to_string(&partes).unwrap_or_default())
}

/// `msg!("não abriu a {0}: {1}", porta, erro)`. O modelo é um texto fixo e precisa de tradução em
/// en.json e es.json (o nativemsg.test.ts confere).
macro_rules! msg {
    ($m:literal) => { crate::msg::monta($m, &[]) };
    ($m:literal, $($v:expr),+ $(,)?) => { crate::msg::monta($m, &[$($v.to_string()),+]) };
}

#[cfg(test)]
mod tests {
    #[test]
    fn modelo_e_valores() {
        assert_eq!(msg!("rotor não conectado"), "\u{1}[\"rotor não conectado\"]\u{2}");
        assert_eq!(msg!("não abriu a {0}: {1}", "COM3", 5), "\u{1}[\"não abriu a {0}: {1}\",\"COM3\",\"5\"]\u{2}");
    }

    #[test]
    fn uma_dentro_da_outra() {
        let s = msg!("rotctld em {0}: {1}", "x:1", msg!("endereço inválido"));
        assert_eq!(s.matches('\u{2}').count(), 1, "a de dentro vai escapada: {s:?}");
    }
}
