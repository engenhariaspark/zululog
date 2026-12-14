//! De quem aceitar mensagens UDP (WSJT-X, N1MM, JS8Call).
//!
//! As portas escutam em todos os endereços (o multicast precisa), mas por padrão só valem
//! mensagens do próprio PC: sem isso, qualquer aparelho da rede poderia gravar QSO no log
//! (e o envio automático mandaria para o LoTW assinado com o certificado do operador).

use std::collections::{HashMap, HashSet};
use std::net::{IpAddr, UdpSocket};

/// Lembra quais endereços são deste PC (testar custa uma tentativa de bind).
#[derive(Default)]
pub struct Origem {
    lan: bool,
    visto: HashMap<IpAddr, bool>,
    avisados: HashSet<IpAddr>,
}

/// Aviso para a tela: mensagem recusada de outro micro (uma vez por endereço).
#[derive(serde::Serialize, Clone)]
pub struct Recusa {
    pub ip: String,
    pub porta: u16,
    pub programa: String,
}

impl Origem {
    /// `lan`: aceitar também de outros micros da rede (WSJT-X em outro PC).
    pub fn new(lan: bool) -> Self {
        Origem { lan, visto: HashMap::new(), avisados: HashSet::new() }
    }

    /// Recusou `ip`: devolve o aviso só na primeira vez (para não encher a tela).
    pub fn recusa(&mut self, ip: IpAddr, porta: u16, programa: &str) -> Option<Recusa> {
        self.avisados.insert(ip).then(|| Recusa { ip: ip.to_string(), porta, programa: programa.into() })
    }

    /// A mensagem que veio de `ip` pode ser usada?
    pub fn aceita(&mut self, ip: IpAddr) -> bool {
        if self.lan || ip.is_loopback() {
            return true;
        }
        *self.visto.entry(ip).or_insert_with(|| deste_pc(ip))
    }
}

/// O endereço é de uma placa de rede deste PC? (multicast do WSJT-X sai com o IP da rede)
fn deste_pc(ip: IpAddr) -> bool {
    if ip.is_unspecified() || ip.is_multicast() {
        return false;
    }
    UdpSocket::bind((ip, 0)).is_ok()
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::net::Ipv4Addr;

    #[test]
    fn so_o_proprio_pc() {
        let mut o = Origem::new(false);
        assert!(o.aceita(IpAddr::V4(Ipv4Addr::LOCALHOST)));
        // endereço de documentação (TEST-NET-3): nunca é deste PC
        assert!(!o.aceita(IpAddr::V4(Ipv4Addr::new(203, 0, 113, 7))));
        assert!(!o.aceita(IpAddr::V4(Ipv4Addr::UNSPECIFIED)));
        let ip = IpAddr::V4(Ipv4Addr::new(203, 0, 113, 7));
        assert!(o.recusa(ip, 2237, "WSJT-X").is_some());
        assert!(o.recusa(ip, 2237, "WSJT-X").is_none(), "avisa uma vez só");
    }

    #[test]
    fn com_a_rede_liberada() {
        let mut o = Origem::new(true);
        assert!(o.aceita(IpAddr::V4(Ipv4Addr::new(203, 0, 113, 7))));
    }
}
