//! mDNS adapter for Zarpa: announce this device and find peers on the local network.
//!
//! Each PC registers `_zarpa._tcp.local.` with TXT `id` (stable random id),
//! `v=1` and `name` (the PC name shown to users), and browses the same type.
//! mDNS runs on the daemon's own thread; events are consumed on one `std`
//! thread, so no async runtime is needed. `on_change` is called (from that
//! thread) whenever the peer list changes.

use std::collections::HashMap;
use std::net::IpAddr;
use std::sync::{Arc, Mutex, MutexGuard};

use mdns_sd::{ResolvedService, ServiceDaemon, ServiceEvent, ServiceInfo};

/// mDNS service type announced and browsed by every Zarpa PC.
pub const SERVICE_TYPE: &str = "_zarpa._tcp.local.";
/// Protocol version published in TXT `v`; peers with another value are ignored.
pub const PROTOCOL_VERSION: &str = "1";

const MAX_NAME_CHARS: usize = 60;

#[derive(Debug, thiserror::Error)]
pub enum DiscoveryError {
    #[error("mDNS error: {0}")]
    Mdns(#[from] mdns_sd::Error),
    #[error("invalid announcement: {0}")]
    Invalid(&'static str),
}

/// What this PC announces.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Announcement {
    /// Stable random id the desktop persists.
    pub id: String,
    /// PC name shown to users.
    pub name: String,
    /// TCP port of the Zarpa server.
    pub port: u16,
}

/// Another Zarpa PC found on the network.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Peer {
    pub id: String,
    pub name: String,
    /// IPv4 first, then IPv6 (link-local IPv6 is dropped).
    pub addresses: Vec<IpAddr>,
    pub port: u16,
}

fn lock<T>(m: &Mutex<T>) -> MutexGuard<'_, T> {
    m.lock().unwrap_or_else(|e| e.into_inner())
}

/// Short alphanumeric prefix of the id, used to make names unique.
fn short_id(id: &str) -> String {
    id.chars()
        .filter(char::is_ascii_alphanumeric)
        .take(8)
        .collect()
}

fn clean_name(name: &str) -> String {
    let n: String = name
        .chars()
        .filter(|c| !c.is_control())
        .take(MAX_NAME_CHARS)
        .collect();
    let n = n.trim();
    if n.is_empty() {
        "Zarpa".to_string()
    } else {
        n.to_string()
    }
}

/// DNS-SD instance name: readable PC name plus short id for uniqueness.
fn instance_name(name: &str, id: &str) -> String {
    format!("{} ({})", clean_name(name), short_id(id))
}

/// Host name (`.local.`) made only of safe characters.
fn host_name(id: &str) -> String {
    format!("zarpa-{}.local.", short_id(id).to_ascii_lowercase())
}

fn is_link_local_v6(ip: &std::net::Ipv6Addr) -> bool {
    (ip.segments()[0] & 0xffc0) == 0xfe80
}

/// Pure mapping from resolved-service parts to a [`Peer`].
/// Returns `None` for missing id, missing/different version, own id or no usable address.
fn peer_from_parts(
    id: Option<&str>,
    version: Option<&str>,
    name: Option<&str>,
    addrs: impl IntoIterator<Item = IpAddr>,
    port: u16,
    own_id: &str,
) -> Option<Peer> {
    let id = id.filter(|s| !s.is_empty())?;
    if version != Some(PROTOCOL_VERSION) || id == own_id {
        return None;
    }
    let mut addresses: Vec<IpAddr> = addrs
        .into_iter()
        .filter(|ip| match ip {
            IpAddr::V6(v6) => !is_link_local_v6(v6),
            IpAddr::V4(_) => true,
        })
        .collect();
    if addresses.is_empty() {
        return None;
    }
    addresses.sort_by_key(|ip| (ip.is_ipv6(), *ip));
    Some(Peer {
        id: id.to_string(),
        name: clean_name(name.unwrap_or("")),
        addresses,
        port,
    })
}

fn peer_from(info: &ResolvedService, own_id: &str) -> Option<Peer> {
    peer_from_parts(
        info.get_property_val_str("id"),
        info.get_property_val_str("v"),
        info.get_property_val_str("name"),
        info.get_addresses().iter().map(|a| a.to_ip_addr()),
        info.get_port(),
        own_id,
    )
}

fn service_info(me: &Announcement) -> Result<ServiceInfo, DiscoveryError> {
    let props = [
        ("id", me.id.as_str()),
        ("v", PROTOCOL_VERSION),
        ("name", &clean_name(&me.name)),
    ];
    Ok(ServiceInfo::new(
        SERVICE_TYPE,
        &instance_name(&me.name, &me.id),
        &host_name(&me.id),
        "",
        me.port,
        &props[..],
    )?
    .enable_addr_auto())
}

type OnChange = Arc<dyn Fn() + Send + Sync>;

/// Announces this PC and keeps the list of peers. Stops on drop.
pub struct Discovery {
    daemon: ServiceDaemon,
    me: Mutex<Announcement>,
    /// Peers keyed by service fullname (removal events only carry the fullname).
    peers: Arc<Mutex<HashMap<String, Peer>>>,
}

impl Discovery {
    /// Registers `me` and starts browsing. `on_change` runs on a background
    /// thread whenever the peer list changes; keep it quick and non-blocking.
    pub fn start(
        me: Announcement,
        on_change: impl Fn() + Send + Sync + 'static,
    ) -> Result<Self, DiscoveryError> {
        if me.id.is_empty() {
            return Err(DiscoveryError::Invalid("empty id"));
        }
        let daemon = ServiceDaemon::new()?;
        let setup = (|| {
            daemon.register(service_info(&me)?)?;
            Ok::<_, DiscoveryError>(daemon.browse(SERVICE_TYPE)?)
        })();
        let events = match setup {
            Ok(rx) => rx,
            Err(e) => {
                let _ = daemon.shutdown();
                return Err(e);
            }
        };

        let peers = Arc::new(Mutex::new(HashMap::new()));
        let on_change: OnChange = Arc::new(on_change);
        let (map, own_id) = (Arc::clone(&peers), me.id.clone());
        std::thread::Builder::new()
            .name("zarpa-discovery".into())
            .spawn(move || {
                // Ends when the daemon shuts down and the channel disconnects.
                while let Ok(event) = events.recv() {
                    let changed = match event {
                        ServiceEvent::ServiceResolved(info) => match peer_from(&info, &own_id) {
                            Some(p) => {
                                lock(&map).insert(info.fullname.clone(), p.clone()).as_ref()
                                    != Some(&p)
                            }
                            None => false,
                        },
                        ServiceEvent::ServiceRemoved(_, fullname) => {
                            lock(&map).remove(&fullname).is_some()
                        }
                        _ => false,
                    };
                    if changed {
                        on_change();
                    }
                }
            })
            .map_err(|_| DiscoveryError::Invalid("cannot spawn discovery thread"))?;

        Ok(Self {
            daemon,
            me: Mutex::new(me),
            peers,
        })
    }

    /// Peers currently on the network, sorted by name (then id).
    pub fn peers(&self) -> Vec<Peer> {
        let mut all: Vec<Peer> = lock(&self.peers).values().cloned().collect();
        all.sort_by(|a, b| (&a.name, &a.id).cmp(&(&b.name, &b.id)));
        all.dedup_by(|a, b| a.id == b.id);
        all
    }

    /// Re-announces this PC with a new port (unregister + register).
    pub fn update_port(&self, port: u16) -> Result<(), DiscoveryError> {
        let mut me = lock(&self.me);
        if me.port == port {
            return Ok(());
        }
        let old = instance_name(&me.name, &me.id);
        let _ = self.daemon.unregister(&format!("{old}.{SERVICE_TYPE}"));
        me.port = port;
        self.daemon.register(service_info(&me)?)?;
        Ok(())
    }

    /// Unregisters this PC and shuts the daemon down (same as dropping).
    pub fn stop(self) {}
}

impl Drop for Discovery {
    fn drop(&mut self) {
        let me = lock(&self.me);
        let full = format!("{}.{SERVICE_TYPE}", instance_name(&me.name, &me.id));
        if let Ok(rx) = self.daemon.unregister(&full) {
            let _ = rx.recv_timeout(std::time::Duration::from_millis(500));
        }
        let _ = self.daemon.shutdown();
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::net::{Ipv4Addr, Ipv6Addr};

    fn v4(a: u8) -> IpAddr {
        IpAddr::V4(Ipv4Addr::new(192, 168, 1, a))
    }

    fn peer(id: Option<&str>, v: Option<&str>, addrs: Vec<IpAddr>, own: &str) -> Option<Peer> {
        peer_from_parts(id, v, Some("Desk"), addrs, 4000, own)
    }

    #[test]
    fn maps_a_valid_peer() {
        let p = peer(Some("abc"), Some("1"), vec![v4(5)], "me").unwrap();
        assert_eq!(
            p,
            Peer {
                id: "abc".into(),
                name: "Desk".into(),
                addresses: vec![v4(5)],
                port: 4000
            }
        );
    }

    #[test]
    fn rejects_missing_id_wrong_version_and_self() {
        assert!(peer(None, Some("1"), vec![v4(5)], "me").is_none());
        assert!(peer(Some(""), Some("1"), vec![v4(5)], "me").is_none());
        assert!(peer(Some("abc"), None, vec![v4(5)], "me").is_none());
        assert!(peer(Some("abc"), Some("2"), vec![v4(5)], "me").is_none());
        assert!(peer(Some("me"), Some("1"), vec![v4(5)], "me").is_none());
    }

    #[test]
    fn rejects_when_no_usable_address() {
        let ll: IpAddr = "fe80::1".parse::<Ipv6Addr>().unwrap().into();
        assert!(peer(Some("abc"), Some("1"), vec![], "me").is_none());
        assert!(peer(Some("abc"), Some("1"), vec![ll], "me").is_none());
    }

    #[test]
    fn orders_ipv4_first_and_drops_link_local_v6() {
        let global: IpAddr = "2001:db8::1".parse::<Ipv6Addr>().unwrap().into();
        let ll: IpAddr = "fe80::1".parse::<Ipv6Addr>().unwrap().into();
        let p = peer(Some("abc"), Some("1"), vec![global, ll, v4(9), v4(2)], "me").unwrap();
        assert_eq!(p.addresses, vec![v4(2), v4(9), global]);
    }

    #[test]
    fn missing_name_falls_back() {
        let p = peer_from_parts(Some("a"), Some("1"), None, vec![v4(1)], 1, "me").unwrap();
        assert_eq!(p.name, "Zarpa");
    }

    #[test]
    fn instance_name_is_readable_and_unique() {
        assert_eq!(
            instance_name("Santi's PC", "a1b2-c3d4e5f6"),
            "Santi's PC (a1b2c3d4)"
        );
        assert_ne!(
            instance_name("PC", "aaaaaaaa1"),
            instance_name("PC", "bbbbbbbb1")
        );
        assert_eq!(instance_name("  \n ", "abcd"), "Zarpa (abcd)");
        assert!(clean_name(&"x".repeat(500)).chars().count() <= MAX_NAME_CHARS);
    }

    #[test]
    fn host_name_is_safe() {
        assert_eq!(host_name("A1-b2.C3 d4e5f6"), "zarpa-a1b2c3d4.local.");
    }

    #[test]
    fn empty_id_is_rejected() {
        let me = Announcement {
            id: String::new(),
            name: "x".into(),
            port: 1,
        };
        assert!(matches!(
            Discovery::start(me, || {}),
            Err(DiscoveryError::Invalid(_))
        ));
    }
}
