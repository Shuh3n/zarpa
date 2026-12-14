//! The local addresses a phone or another PC can open to reach this PC.

use std::net::{IpAddr, Ipv4Addr};

use serde::Serialize;
use zarpa_core::link::{self, LinkKind};

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct Address {
    pub ip: String,
    pub url: String,
    /// `iphoneUsb` or `network`.
    pub kind: &'static str,
}

/// Current IPv4 addresses, iPhone USB first. Read on every call: cables come and go.
pub fn current(port: u16) -> Vec<Address> {
    let ips = local_ip_address::list_afinet_netifas()
        .unwrap_or_default()
        .into_iter()
        .filter_map(|(_, ip)| match ip {
            IpAddr::V4(v4) => Some(v4),
            IpAddr::V6(_) => None,
        });
    reachable(ips, port)
}

fn reachable(ips: impl IntoIterator<Item = Ipv4Addr>, port: u16) -> Vec<Address> {
    let mut found: Vec<(LinkKind, Ipv4Addr)> = ips
        .into_iter()
        .filter(|ip| !ip.is_loopback() && !ip.is_link_local() && !ip.is_unspecified())
        .map(|ip| (link::classify(ip), ip))
        .collect();
    found.sort_by_key(|(kind, ip)| (*kind != LinkKind::IphoneUsb, *ip));
    found.dedup();
    found
        .into_iter()
        .map(|(kind, ip)| Address {
            ip: ip.to_string(),
            url: format!("http://{ip}:{port}"),
            kind: match kind {
                LinkKind::IphoneUsb => "iphoneUsb",
                LinkKind::Network => "network",
            },
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn skips_loopback_and_link_local_and_puts_iphone_first() {
        let ips = [
            Ipv4Addr::new(127, 0, 0, 1),
            Ipv4Addr::new(192, 168, 1, 20),
            Ipv4Addr::new(169, 254, 3, 4),
            Ipv4Addr::new(172, 20, 10, 2),
            Ipv4Addr::new(192, 168, 1, 20),
        ];
        let urls: Vec<_> = reachable(ips, 8000)
            .into_iter()
            .map(|a| (a.url, a.kind))
            .collect();
        assert_eq!(
            urls,
            [
                ("http://172.20.10.2:8000".to_string(), "iphoneUsb"),
                ("http://192.168.1.20:8000".to_string(), "network"),
            ]
        );
    }
}
