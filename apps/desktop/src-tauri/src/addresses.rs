//! The local addresses a phone or another PC can open to reach this PC.

use std::collections::HashMap;
use std::net::{IpAddr, Ipv4Addr};
use std::sync::{Mutex, OnceLock};

use serde::Serialize;
use zarpa_core::link::{self, Adapter, LinkKind, Medium};

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct Address {
    pub ip: String,
    pub url: String,
    /// `iphoneUsb`, `androidUsb`, `iphoneWifi` or `network`.
    pub kind: &'static str,
}

/// Current IPv4 addresses, USB cables first. Read on every call: cables come and go.
pub fn current(port: u16) -> Vec<Address> {
    let interfaces: Vec<(String, Ipv4Addr)> = local_ip_address::list_afinet_netifas()
        .unwrap_or_default()
        .into_iter()
        .filter_map(|(name, ip)| match ip {
            IpAddr::V4(v4) => Some((name, v4)),
            IpAddr::V6(_) => None,
        })
        .collect();
    let names: Vec<String> = interfaces.iter().map(|(name, _)| name.clone()).collect();
    let adapters = adapters_for(&names);
    let found = interfaces.into_iter().map(|(name, ip)| {
        let adapter = adapters
            .get(&name)
            .cloned()
            .unwrap_or_else(|| adapter_from_name(&name));
        (ip, adapter)
    });
    reachable(found, port)
}

fn reachable(found: impl IntoIterator<Item = (Ipv4Addr, Adapter)>, port: u16) -> Vec<Address> {
    let mut found: Vec<(LinkKind, Ipv4Addr)> = found
        .into_iter()
        .filter(|(ip, _)| !ip.is_loopback() && !ip.is_link_local() && !ip.is_unspecified())
        .map(|(ip, adapter)| (link::classify(ip, &adapter), ip))
        .collect();
    found.sort();
    found.dedup();
    found
        .into_iter()
        .map(|(kind, ip)| Address {
            ip: ip.to_string(),
            url: format!("http://{ip}:{port}"),
            kind: match kind {
                LinkKind::IphoneUsb => "iphoneUsb",
                LinkKind::AndroidUsb => "androidUsb",
                LinkKind::IphoneWifi => "iphoneWifi",
                LinkKind::Network => "network",
            },
        })
        .collect()
}

/// Best guess from the interface name alone: Windows names Wi-Fi adapters "Wi-Fi" or "WLAN",
/// Linux names them `wl*`, and Linux names USB tethering `usb0` / `rndis0`.
fn adapter_from_name(name: &str) -> Adapter {
    let lower = name.to_ascii_lowercase();
    let medium = if lower.starts_with("wi-fi") || lower.starts_with("wl") {
        Medium::Wifi
    } else {
        Medium::Unknown
    };
    Adapter {
        medium,
        description: name.to_string(),
    }
}

/// Medium and driver description per interface name, as the OS reports them.
/// Asking the OS is slow (a process on Windows and macOS), so the answer is cached until the set of
/// interfaces changes, and refreshed on a background thread; meanwhile names are guessed.
fn adapters_for(names: &[String]) -> HashMap<String, Adapter> {
    struct Cache {
        names: Vec<String>,
        adapters: HashMap<String, Adapter>,
        refreshing: bool,
    }
    static CACHE: OnceLock<Mutex<Cache>> = OnceLock::new();
    let cache = CACHE.get_or_init(|| {
        Mutex::new(Cache {
            names: Vec::new(),
            adapters: HashMap::new(),
            refreshing: false,
        })
    });

    let mut sorted = names.to_vec();
    sorted.sort();
    sorted.dedup();

    let mut guard = cache
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner());
    if guard.names != sorted && !guard.refreshing {
        guard.refreshing = true;
        std::thread::spawn(move || {
            let adapters = os_adapters();
            let mut guard = cache
                .lock()
                .unwrap_or_else(|poisoned| poisoned.into_inner());
            guard.names = sorted;
            guard.adapters = adapters;
            guard.refreshing = false;
        });
    }
    guard.adapters.clone()
}

#[cfg(windows)]
fn os_adapters() -> HashMap<String, Adapter> {
    use std::os::windows::process::CommandExt;
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;
    const SCRIPT: &str = "[Console]::OutputEncoding = [Text.Encoding]::UTF8; \
        Get-NetAdapter | ForEach-Object { \
        [string]::Join([char]9, @($_.Name, $_.InterfaceDescription, $_.PhysicalMediaType)) }";
    std::process::Command::new("powershell")
        .args(["-NoProfile", "-NonInteractive", "-Command", SCRIPT])
        .creation_flags(CREATE_NO_WINDOW)
        .output()
        .ok()
        .filter(|out| out.status.success())
        .map(|out| parse_net_adapters(&String::from_utf8_lossy(&out.stdout)))
        .unwrap_or_default()
}

#[cfg(target_os = "macos")]
fn os_adapters() -> HashMap<String, Adapter> {
    std::process::Command::new("/usr/sbin/networksetup")
        .arg("-listallhardwareports")
        .output()
        .ok()
        .filter(|out| out.status.success())
        .map(|out| parse_hardware_ports(&String::from_utf8_lossy(&out.stdout)))
        .unwrap_or_default()
}

#[cfg(not(any(windows, target_os = "macos")))]
fn os_adapters() -> HashMap<String, Adapter> {
    HashMap::new()
}

/// Parses `Name<TAB>InterfaceDescription<TAB>PhysicalMediaType` lines from `Get-NetAdapter`.
#[cfg_attr(not(windows), allow(dead_code))]
fn parse_net_adapters(text: &str) -> HashMap<String, Adapter> {
    text.lines()
        .filter_map(|line| {
            let mut fields = line.trim_end_matches('\r').split('\t');
            let name = fields.next()?.trim();
            let description = fields.next()?.trim();
            let media = fields.next().unwrap_or("").trim();
            if name.is_empty() {
                return None;
            }
            let medium = if media.contains("802.11") {
                Medium::Wifi
            } else if media.contains("802.3") {
                Medium::Wired
            } else {
                adapter_from_name(name).medium
            };
            Some((
                name.to_string(),
                Adapter {
                    medium,
                    description: description.to_string(),
                },
            ))
        })
        .collect()
}

/// Parses the blocks of `networksetup -listallhardwareports`, keyed by device name (`en0`).
/// Lines that are not a port, such as the VLAN section at the end, are ignored.
#[cfg_attr(not(target_os = "macos"), allow(dead_code))]
fn parse_hardware_ports(text: &str) -> HashMap<String, Adapter> {
    let mut adapters = HashMap::new();
    let mut port = None;
    for line in text.lines() {
        if let Some(value) = line.strip_prefix("Hardware Port:") {
            port = Some(value.trim());
        } else if let Some(device) = line.strip_prefix("Device:") {
            let device = device.trim();
            let Some(port) = port.take() else { continue };
            if device.is_empty() {
                continue;
            }
            let medium = if port == "Wi-Fi" || port == "AirPort" {
                Medium::Wifi
            } else {
                Medium::Wired
            };
            adapters.insert(
                device.to_string(),
                Adapter {
                    medium,
                    description: port.to_string(),
                },
            );
        }
    }
    adapters
}

#[cfg(test)]
mod tests {
    use super::*;

    fn unknown(ip: Ipv4Addr) -> (Ipv4Addr, Adapter) {
        (ip, Adapter::unknown())
    }

    #[test]
    fn skips_loopback_and_link_local_and_puts_iphone_first() {
        let ips = [
            unknown(Ipv4Addr::new(127, 0, 0, 1)),
            unknown(Ipv4Addr::new(192, 168, 1, 20)),
            unknown(Ipv4Addr::new(169, 254, 3, 4)),
            unknown(Ipv4Addr::new(172, 20, 10, 2)),
            unknown(Ipv4Addr::new(192, 168, 1, 20)),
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

    #[test]
    fn labels_android_cable_and_iphone_wifi_and_puts_cables_first() {
        let found = [
            (
                Ipv4Addr::new(172, 20, 10, 3),
                Adapter {
                    medium: Medium::Wifi,
                    description: "Intel(R) Wi-Fi 6E AX211".into(),
                },
            ),
            unknown(Ipv4Addr::new(192, 168, 1, 20)),
            (
                Ipv4Addr::new(192, 168, 42, 129),
                Adapter {
                    medium: Medium::Wired,
                    description: "Remote NDIS based Internet Sharing Device".into(),
                },
            ),
        ];
        let kinds: Vec<_> = reachable(found, 8000)
            .into_iter()
            .map(|a| (a.ip, a.kind))
            .collect();
        assert_eq!(
            kinds,
            [
                ("192.168.42.129".to_string(), "androidUsb"),
                ("172.20.10.3".to_string(), "iphoneWifi"),
                ("192.168.1.20".to_string(), "network"),
            ]
        );
    }

    #[test]
    fn parses_get_net_adapter_output() {
        let text = "Wi-Fi\tIntel(R) Wi-Fi 6E AX211 160MHz\tNative 802.11\r\n\
                    Ethernet 3\tRemote NDIS based Internet Sharing Device\t802.3\r\n\
                    Ethernet 4\tApple Mobile Device Ethernet\tUnspecified\r\n\
                    \r\n";
        let adapters = parse_net_adapters(text);
        assert_eq!(adapters.len(), 3);
        assert_eq!(adapters["Wi-Fi"].medium, Medium::Wifi);
        assert_eq!(adapters["Ethernet 3"].medium, Medium::Wired);
        assert_eq!(
            adapters["Ethernet 3"].description,
            "Remote NDIS based Internet Sharing Device"
        );
        assert_eq!(adapters["Ethernet 4"].medium, Medium::Unknown);
    }

    const HARDWARE_PORTS: &str = "\n\
Hardware Port: Wi-Fi
Device: en0
Ethernet Address: aa:bb:cc:dd:ee:00

Hardware Port: iPhone USB
Device: en5
Ethernet Address: aa:bb:cc:dd:ee:05

Hardware Port: USB 10/100/1000 LAN
Device: en7
Ethernet Address: aa:bb:cc:dd:ee:07

VLAN Configurations
===================
";

    #[test]
    fn parses_networksetup_hardware_ports() {
        let adapters = parse_hardware_ports(HARDWARE_PORTS);
        assert_eq!(adapters.len(), 3);
        assert_eq!(adapters["en0"].medium, Medium::Wifi);
        assert_eq!(adapters["en0"].description, "Wi-Fi");
        assert_eq!(adapters["en5"].medium, Medium::Wired);
        assert_eq!(adapters["en5"].description, "iPhone USB");
        assert_eq!(adapters["en7"].medium, Medium::Wired);
        assert_eq!(adapters["en7"].description, "USB 10/100/1000 LAN");

        let old = parse_hardware_ports("Hardware Port: AirPort\nDevice: en1\n");
        assert_eq!(old["en1"].medium, Medium::Wifi);
    }

    #[test]
    fn labels_an_iphone_hotspot_on_a_mac_by_hardware_port() {
        let adapters = parse_hardware_ports(HARDWARE_PORTS);
        let found = [
            (Ipv4Addr::new(172, 20, 10, 3), adapters["en0"].clone()),
            (Ipv4Addr::new(172, 20, 10, 2), adapters["en5"].clone()),
            (Ipv4Addr::new(192, 168, 1, 20), adapters["en7"].clone()),
        ];
        let kinds: Vec<_> = reachable(found, 8000)
            .into_iter()
            .map(|a| (a.ip, a.kind))
            .collect();
        assert_eq!(
            kinds,
            [
                ("172.20.10.2".to_string(), "iphoneUsb"),
                ("172.20.10.3".to_string(), "iphoneWifi"),
                ("192.168.1.20".to_string(), "network"),
            ]
        );
    }

    #[test]
    fn guesses_wifi_from_the_interface_name() {
        assert_eq!(adapter_from_name("Wi-Fi 2").medium, Medium::Wifi);
        assert_eq!(adapter_from_name("wlan0").medium, Medium::Wifi);
        assert_eq!(adapter_from_name("Ethernet").medium, Medium::Unknown);
    }
}
