//! What kind of link an address belongs to, so the UI can tell the user which one to open.

use std::net::Ipv4Addr;

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord)]
pub enum LinkKind {
    /// iPhone connected by USB cable with Personal Hotspot on (172.20.10.0/28).
    IphoneUsb,
    /// Android phone connected by USB cable with USB tethering on.
    AndroidUsb,
    /// This PC joined an iPhone's Personal Hotspot over Wi-Fi (no cable).
    IphoneWifi,
    /// Wi-Fi, Ethernet or any other local network.
    Network,
}

/// Physical medium of the adapter that holds an address.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Medium {
    Wifi,
    Wired,
    /// The platform did not say.
    Unknown,
}

/// What the operating system tells about the adapter that holds an address.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Adapter {
    pub medium: Medium,
    /// Driver description or interface name, e.g. "Remote NDIS based Internet Sharing Device" or "usb0".
    pub description: String,
}

impl Adapter {
    pub fn unknown() -> Self {
        Self {
            medium: Medium::Unknown,
            description: String::new(),
        }
    }
}

pub fn classify(ip: Ipv4Addr, adapter: &Adapter) -> LinkKind {
    let description = adapter.description.to_ascii_lowercase();
    if is_android_tethering(&description) {
        return LinkKind::AndroidUsb;
    }
    match ip.octets() {
        [172, 20, 10, host] if host < 16 => match adapter.medium {
            Medium::Wifi => LinkKind::IphoneWifi,
            Medium::Wired | Medium::Unknown => LinkKind::IphoneUsb,
        },
        _ => LinkKind::Network,
    }
}

/// Android USB tethering shows up as an RNDIS or NCM adapter (Windows: "Remote NDIS based
/// Internet Sharing Device"; Linux: `usb0`, `rndis0`). A bare "usb" prefix is not enough: macOS
/// calls an Ethernet dongle "USB 10/100/1000 LAN".
fn is_android_tethering(description: &str) -> bool {
    description.contains("remote ndis")
        || description.contains("rndis")
        || description.contains("android")
        || is_usb_interface(description)
}

/// A Linux USB network interface name: `usb` followed by digits only.
fn is_usb_interface(description: &str) -> bool {
    description
        .strip_prefix("usb")
        .is_some_and(|rest| !rest.is_empty() && rest.bytes().all(|b| b.is_ascii_digit()))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn adapter(medium: Medium, description: &str) -> Adapter {
        Adapter {
            medium,
            description: description.to_string(),
        }
    }

    #[test]
    fn iphone_hotspot_subnet() {
        let unknown = Adapter::unknown();
        assert_eq!(
            classify(Ipv4Addr::new(172, 20, 10, 2), &unknown),
            LinkKind::IphoneUsb
        );
        assert_eq!(
            classify(Ipv4Addr::new(172, 20, 10, 14), &unknown),
            LinkKind::IphoneUsb
        );
    }

    #[test]
    fn iphone_hotspot_over_usb_cable() {
        let usb = adapter(Medium::Wired, "Apple Mobile Device Ethernet");
        assert_eq!(
            classify(Ipv4Addr::new(172, 20, 10, 2), &usb),
            LinkKind::IphoneUsb
        );
    }

    #[test]
    fn iphone_hotspot_over_wifi_is_not_a_cable() {
        let wifi = adapter(Medium::Wifi, "Intel(R) Wi-Fi 6E AX211 160MHz");
        assert_eq!(
            classify(Ipv4Addr::new(172, 20, 10, 3), &wifi),
            LinkKind::IphoneWifi
        );
    }

    #[test]
    fn android_usb_tethering_by_driver_or_interface_name() {
        let ip = Ipv4Addr::new(192, 168, 42, 129);
        for description in [
            "Remote NDIS based Internet Sharing Device",
            "Remote NDIS based Internet Sharing Device #2",
            "usb0",
            "rndis0",
        ] {
            assert_eq!(
                classify(ip, &adapter(Medium::Wired, description)),
                LinkKind::AndroidUsb,
                "{description}"
            );
        }
    }

    #[test]
    fn a_usb_ethernet_dongle_is_not_an_android_phone() {
        let ip = Ipv4Addr::new(192, 168, 1, 20);
        for description in ["USB 10/100/1000 LAN", "usb", "usb0 dongle"] {
            assert_eq!(
                classify(ip, &adapter(Medium::Wired, description)),
                LinkKind::Network,
                "{description}"
            );
        }
        assert_eq!(
            classify(ip, &adapter(Medium::Unknown, "usb0")),
            LinkKind::AndroidUsb
        );
    }

    #[test]
    fn everything_else_is_network() {
        let unknown = Adapter::unknown();
        assert_eq!(
            classify(Ipv4Addr::new(192, 168, 1, 20), &unknown),
            LinkKind::Network
        );
        assert_eq!(
            classify(Ipv4Addr::new(172, 20, 10, 16), &unknown),
            LinkKind::Network
        );
        assert_eq!(
            classify(Ipv4Addr::new(10, 0, 0, 5), &unknown),
            LinkKind::Network
        );
        let wifi = adapter(Medium::Wifi, "Intel(R) Wi-Fi 6E AX211 160MHz");
        assert_eq!(
            classify(Ipv4Addr::new(192, 168, 1, 20), &wifi),
            LinkKind::Network
        );
    }
}
