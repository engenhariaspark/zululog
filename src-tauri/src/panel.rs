//! Painel do rádio: os ajustes que o ZuluLog lê e muda pelo CAT, além da frequência e do modo.
//!
//! Só o FT-710 por enquanto (manual CAT da Yaesu, ID 0800): nos outros o mesmo comando pode ter outros valores.
//! A tela pede um ajuste pelo nome e um número dentro da faixa; ela nunca manda texto de CAT. Assim não existe pedido
//! que ponha o rádio em transmissão. No sintonizador só há desligar (0) e ligar (1): o 2 e o 3 começam a sintonia, que
//! transmite, e ficam de fora.

use serde::Serialize;
use std::collections::BTreeMap;
use std::time::{Duration, Instant};

/// O "ID;" do FT-710.
pub(crate) const FT710: &str = "ID0800;";

pub(crate) struct Knob {
    pub name: &'static str,
    /// Comando de leitura, sem o ";". A resposta começa por ele.
    pub read: &'static str,
    /// Começo do comando que muda.
    write: &'static str,
    digits: usize,
    min: i32,
    max: i32,
}

pub(crate) const KNOBS: [Knob; 10] = [
    Knob { name: "power", read: "PC", write: "PC", digits: 3, min: 5, max: 100 },
    Knob { name: "width", read: "SH0", write: "SH00", digits: 2, min: 0, max: 23 },
    Knob { name: "nb", read: "NB0", write: "NB0", digits: 1, min: 0, max: 1 },
    Knob { name: "nr", read: "NR0", write: "NR0", digits: 1, min: 0, max: 1 },
    Knob { name: "nrLevel", read: "RL0", write: "RL0", digits: 2, min: 1, max: 15 },
    Knob { name: "notch", read: "BC0", write: "BC0", digits: 1, min: 0, max: 1 },
    Knob { name: "att", read: "RA0", write: "RA0", digits: 1, min: 0, max: 3 },
    Knob { name: "preamp", read: "PA0", write: "PA0", digits: 1, min: 0, max: 2 },
    Knob { name: "agc", read: "GT0", write: "GT0", digits: 1, min: 0, max: 4 },
    Knob { name: "tuner", read: "AC", write: "AC00", digits: 1, min: 0, max: 1 },
];

pub(crate) fn knob(name: &str) -> Result<&'static Knob, String> {
    KNOBS.iter().find(|k| k.name == name).ok_or_else(|| msg!("ajuste {0} não existe neste rádio", name))
}

impl Knob {
    /// O comando que muda o ajuste. Fora da faixa = erro, sem mandar nada ao rádio.
    pub fn command(&self, v: i32) -> Result<String, String> {
        if !(self.min..=self.max).contains(&v) {
            return Err(msg!("valor {0} fora da faixa ({1} a {2})", v, self.min, self.max));
        }
        Ok(format!("{}{:0w$};", self.write, v, w = self.digits))
    }

    /// O valor na resposta do rádio.
    pub fn parse(&self, resp: &str) -> Result<i32, String> {
        let bad = || msg!("resposta {0} inesperada: {1}", self.read, resp);
        let body = resp.strip_prefix(self.read).and_then(|s| s.strip_suffix(';')).ok_or_else(bad)?;
        if body.is_empty() || !body.bytes().all(|b| b.is_ascii_digit()) {
            return Err(bad());
        }
        // "AC02x" é a antena ATAS, que não é o sintonizador
        if self.name == "tuner" && body.len() == 3 && body.as_bytes()[1] != b'0' {
            return Err(msg!("o sintonizador do rádio está no modo ATAS"));
        }
        let v: i32 = body[body.len().saturating_sub(self.digits)..].parse().map_err(|_| bad())?;
        Ok(match self.name {
            // o AGC automático responde 4, 5 ou 6 (rápido, médio, lento)
            "agc" => v.min(4),
            // sintonizando: está ligado
            "tuner" => v.min(1),
            _ => v,
        })
    }
}

/// O que vai para a tela.
#[derive(Serialize, Clone, Default, Debug, PartialEq)]
pub struct PanelView {
    /// `None` = ainda não perguntamos ao rádio quem ele é.
    pub supported: Option<bool>,
    pub values: BTreeMap<&'static str, i32>,
}

/// A leitura do painel, um pouco a cada volta do laço do CAT: ler tudo de uma vez atrasaria o PTT dos outros programas.
#[derive(Default)]
pub(crate) struct Panel {
    pub view: PanelView,
    sent: Option<PanelView>,
    next: usize,
    fails: [u8; KNOBS.len()],
    /// quando perguntar de novo o ajuste que parou de responder
    again: [Option<Instant>; KNOBS.len()],
}

/// Ajustes lidos por volta, e depois de quantas falhas seguidas ele sai da tela e só é perguntado de vez em quando.
const PER_TURN: usize = 2;
const TRIES: u8 = 3;

/// Espera antes de perguntar de novo um ajuste que falhou: 30 s, dobrando até 4 min. Antes era para sempre, até religar o CAT (0.38.2).
fn wait_after(fails: u8) -> Duration {
    Duration::from_secs(30 << u32::from(fails.saturating_sub(TRIES)).min(3))
}

impl Panel {
    /// `ask(comando)` fala com o rádio. Devolve o painel se mudou desde a última vez.
    pub fn step(&mut self, on: bool, ask: &mut dyn FnMut(&Knob) -> Result<i32, String>, supported: &mut dyn FnMut() -> Option<bool>) -> Option<PanelView> {
        self.step_at(Instant::now(), on, ask, supported)
    }

    fn step_at(&mut self, now: Instant, on: bool, ask: &mut dyn FnMut(&Knob) -> Result<i32, String>, supported: &mut dyn FnMut() -> Option<bool>) -> Option<PanelView> {
        if !on {
            self.sent = None; // a tela que voltar a olhar recebe tudo de novo
            return None;
        }
        if self.view.supported.is_none() {
            self.view.supported = supported();
        }
        if self.view.supported == Some(true) {
            for _ in 0..PER_TURN {
                let i = self.next;
                self.next = (i + 1) % KNOBS.len();
                if self.again[i].is_some_and(|t| now < t) {
                    continue;
                }
                match ask(&KNOBS[i]) {
                    Ok(v) => {
                        self.fails[i] = 0;
                        self.again[i] = None;
                        self.view.values.insert(KNOBS[i].name, v);
                    }
                    Err(_) => {
                        self.fails[i] = self.fails[i].saturating_add(1);
                        if self.fails[i] >= TRIES {
                            self.again[i] = Some(now + wait_after(self.fails[i]));
                            self.view.values.remove(KNOBS[i].name);
                        }
                    }
                }
            }
        }
        if self.view.supported.is_none() || self.sent.as_ref() == Some(&self.view) {
            return None;
        }
        self.sent = Some(self.view.clone());
        self.sent.clone()
    }

    /// A próxima leitura vai para a tela mesmo que nada tenha mudado.
    pub fn resend(&mut self) {
        self.sent = None;
    }

    /// Valor que o rádio confirmou depois de uma mudança.
    pub fn confirm(&mut self, name: &'static str, v: i32) -> PanelView {
        self.view.supported = Some(true);
        self.view.values.insert(name, v);
        if let Some(i) = KNOBS.iter().position(|k| k.name == name) {
            self.fails[i] = 0;
            self.again[i] = None;
        }
        self.sent = Some(self.view.clone());
        self.view.clone()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// O mais importante: nenhum pedido possível vira um comando que transmite ou começa a sintonia.
    #[test]
    fn nada_aqui_transmite() {
        for k in &KNOBS {
            for v in -300..=300 {
                let Ok(c) = k.command(v) else { continue };
                assert!((k.min..=k.max).contains(&v));
                assert_eq!(c.matches(';').count(), 1, "{c}");
                for bad in ["TX", "MX", "PB", "KY", "KR", "VX", "ZI", "AC002", "AC003", "AC01", "AC02", "EX", "PS"] {
                    assert!(!c.starts_with(bad), "{c}");
                }
            }
            assert!(k.command(i32::MIN).is_err() && k.command(i32::MAX).is_err());
        }
        assert!(knob("AC002").is_err() && knob("TX1;").is_err());
        assert!(knob("tuner").unwrap().command(2).is_err() && knob("tuner").unwrap().command(3).is_err());
    }

    #[test]
    fn comandos_do_manual_do_ft710() {
        let c = |n: &str, v| knob(n).unwrap().command(v).unwrap();
        assert_eq!([c("power", 5), c("power", 100), c("width", 13), c("nb", 1), c("nr", 0)], ["PC005;", "PC100;", "SH0013;", "NB01;", "NR00;"]);
        assert_eq!([c("nrLevel", 7), c("notch", 1), c("att", 3), c("preamp", 2), c("agc", 4), c("tuner", 1)], ["RL007;", "BC01;", "RA03;", "PA02;", "GT04;", "AC001;"]);
    }

    #[test]
    fn respostas() {
        let p = |n: &str, r: &str| knob(n).unwrap().parse(r);
        assert_eq!([p("power", "PC050;"), p("width", "SH0013;"), p("nrLevel", "RL015;"), p("att", "RA02;")], [Ok(50), Ok(13), Ok(15), Ok(2)]);
        assert_eq!([p("agc", "GT06;"), p("agc", "GT03;"), p("tuner", "AC001;"), p("tuner", "AC003;"), p("tuner", "AC000;")], [Ok(4), Ok(3), Ok(1), Ok(1), Ok(0)]);
        for (n, r) in [("tuner", "AC020;"), ("power", "PC;"), ("power", "PCabc;"), ("nb", "NR01;"), ("nb", "NB01")] {
            assert!(p(n, r).is_err(), "{r}");
        }
    }

    #[test]
    fn ajuste_que_falhou_volta_a_ser_lido() {
        let (mut p, t0) = (Panel::default(), Instant::now());
        let mut asked = 0;
        let mut turns = |p: &mut Panel, at: u64, n: usize, ok: bool| {
            asked = 0;
            for _ in 0..n {
                p.step_at(t0 + Duration::from_secs(at), true, &mut |_| { asked += 1; if ok { Ok(1) } else { Err("sem resposta".into()) } }, &mut || Some(true));
            }
            asked
        };
        assert_eq!(turns(&mut p, 0, 100, false), KNOBS.len() * TRIES as usize);
        assert!(p.view.values.is_empty());
        assert_eq!(turns(&mut p, 29, 100, true), 0, "ainda esperando");
        // continua mudo: pergunta uma vez cada e espera o dobro
        assert_eq!(turns(&mut p, 31, 100, false), KNOBS.len());
        assert_eq!(turns(&mut p, 80, 100, true), 0);
        // voltou a responder, com o mesmo CAT
        assert!(turns(&mut p, 92, 100, true) > 0);
        assert_eq!(p.view.values.len(), KNOBS.len());
        assert_eq!([wait_after(3), wait_after(6), wait_after(255)].map(|d| d.as_secs()), [30, 240, 240]);
    }

    #[test]
    fn le_aos_poucos_e_so_avisa_quando_muda() {
        let mut p = Panel::default();
        let mut asked = 0;
        let mut turn = |p: &mut Panel, on: bool, pwr: i32| p.step(on, &mut |k| { asked += 1; if k.name == "agc" { Err("?".into()) } else { Ok(if k.name == "power" { pwr } else { 1 }) } }, &mut || Some(true));
        assert!(turn(&mut p, false, 50).is_none());
        for _ in 0..20 {
            turn(&mut p, true, 50);
        }
        assert_eq!(p.view.values.len(), 9);
        assert!(turn(&mut p, true, 50).is_none());
        assert_eq!((0..5).filter_map(|_| turn(&mut p, true, 20)).count(), 1);
        turn(&mut p, false, 20);
        assert!(turn(&mut p, true, 20).is_some(), "quem volta a olhar recebe tudo");
        assert!(asked <= 28 * PER_TURN);
        // outro rádio: não pergunta nada
        let mut o = Panel::default();
        let r = o.step(true, &mut |_| panic!("perguntou"), &mut || Some(false)).unwrap();
        assert_eq!(r.supported, Some(false));
        assert!(o.step(true, &mut |_| panic!("perguntou"), &mut || None).is_none());
    }
}
