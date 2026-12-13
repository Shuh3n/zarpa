//! What kind of link an address belongs to, so the UI can tell the user which one to open.

use std::net::Ipv4Addr;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum LinkKind {
    /// iPhone connected by USB cable with Personal Hotspot on (172.20.10.0/28).
    IphoneUsb,
    /// Wi-Fi, Ethernet or any other local network.
    Network,
}

pub fn classify(ip: Ipv4Addr) -> LinkKind {
    match ip.octets() {
        [172, 20, 10, host] if host < 16 => LinkKind::IphoneUsb,
        _ => LinkKind::Network,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn iphone_hotspot_subnet() {
        assert_eq!(classify(Ipv4Addr::new(172, 20, 10, 2)), LinkKind::IphoneUsb);
        assert_eq!(
            classify(Ipv4Addr::new(172, 20, 10, 14)),
            LinkKind::IphoneUsb
        );
    }

    #[test]
    fn everything_else_is_network() {
        assert_eq!(classify(Ipv4Addr::new(192, 168, 1, 20)), LinkKind::Network);
        assert_eq!(classify(Ipv4Addr::new(172, 20, 10, 16)), LinkKind::Network);
        assert_eq!(classify(Ipv4Addr::new(10, 0, 0, 5)), LinkKind::Network);
    }
}
