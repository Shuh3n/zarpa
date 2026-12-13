//! What the app remembers about other PCs: its own instance id, the token each peer gave
//! when pairing, and how a target the user picked turns into an address.

use std::collections::HashMap;
use std::io;
use std::net::IpAddr;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};
use zarpa_discovery::Peer;

use crate::json_file;

/// The PC the user wants to send to: a discovered peer or a typed address.
#[derive(Clone, Debug, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Target {
    #[serde(default)]
    pub peer_id: Option<String>,
    pub address: String,
    pub port: u16,
}

impl Target {
    /// `http://host:port`, with brackets around an IPv6 address.
    pub fn base_url(&self) -> String {
        let host = self.address.trim();
        let host = host.trim_start_matches('[').trim_end_matches(']');
        if host.contains(':') {
            format!("http://[{host}]:{}", self.port)
        } else {
            format!("http://{host}:{}", self.port)
        }
    }

    /// A host name, an IPv4 address or an IPv6 address (bracketed or not) and a non-zero port.
    /// Anything that could change the URL's authority or path, such as `@` or `/`, is refused.
    pub fn is_valid(&self) -> bool {
        let host = self.address.trim();
        let host = host
            .strip_prefix('[')
            .and_then(|h| h.strip_suffix(']'))
            .unwrap_or(host);
        self.port != 0
            && !host.is_empty()
            && host.len() <= 253
            && host
                .chars()
                .all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '-' | ':'))
    }

    /// What the stored token is filed under: the address it was issued by. The peer id is not
    /// used because any host on the network can announce it; a PC that moves to a new address
    /// is asked for its PIN again.
    fn key(&self) -> String {
        format!("url:{}", self.base_url())
    }
}

/// A discovered PC as the UI sees it.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PeerInfo {
    pub id: String,
    pub name: String,
    pub addresses: Vec<String>,
    pub port: u16,
}

impl From<&Peer> for PeerInfo {
    /// IPv4 first; IPv6 link-local addresses are left out because they need a scope to work.
    fn from(peer: &Peer) -> Self {
        let mut v4 = Vec::new();
        let mut v6 = Vec::new();
        for ip in &peer.addresses {
            match ip {
                IpAddr::V4(a) => v4.push(a.to_string()),
                IpAddr::V6(a) if (a.segments()[0] & 0xffc0) != 0xfe80 => v6.push(a.to_string()),
                IpAddr::V6(_) => {}
            }
        }
        v4.extend(v6);
        Self {
            id: peer.id.clone(),
            name: peer.name.clone(),
            addresses: v4,
            port: peer.port,
        }
    }
}

/// Tokens of the PCs this one is paired with. They never leave the backend.
pub struct TokenStore {
    file: PathBuf,
    tokens: HashMap<String, String>,
}

impl TokenStore {
    pub fn load(file: PathBuf) -> Self {
        let tokens = json_file::read(&file).unwrap_or_default();
        Self { file, tokens }
    }

    pub fn get(&self, target: &Target) -> Option<String> {
        self.tokens.get(&target.key()).cloned()
    }

    pub fn set(&mut self, target: &Target, token: String) -> io::Result<()> {
        self.tokens.insert(target.key(), token);
        json_file::write(&self.file, &self.tokens)
    }

    pub fn remove(&mut self, target: &Target) -> io::Result<()> {
        if self.tokens.remove(&target.key()).is_some() {
            json_file::write(&self.file, &self.tokens)?;
        }
        Ok(())
    }
}

#[derive(Serialize, Deserialize)]
struct Instance {
    id: String,
}

/// 128 random bits as 32 hex digits.
fn random_id() -> String {
    let mut bytes = [0u8; 16];
    getrandom::fill(&mut bytes).expect("the OS random source is available");
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

/// This PC's stable id: read from `file`, or created and saved there the first time.
pub fn instance_id(file: &Path) -> String {
    instance_id_with(file, random_id)
}

fn instance_id_with(file: &Path, generate: impl FnOnce() -> String) -> String {
    if let Some(Instance { id }) = json_file::read(file)
        && !id.is_empty()
    {
        return id;
    }
    let id = generate();
    if let Err(err) = json_file::write(file, &Instance { id: id.clone() }) {
        eprintln!("Zarpa could not save the instance id: {err}");
    }
    id
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::net::{Ipv4Addr, Ipv6Addr};

    fn target(address: &str, port: u16, peer_id: Option<&str>) -> Target {
        Target {
            peer_id: peer_id.map(str::to_string),
            address: address.to_string(),
            port,
        }
    }

    #[test]
    fn base_url_wraps_ipv6_in_brackets() {
        assert_eq!(
            target("192.168.1.5", 8000, None).base_url(),
            "http://192.168.1.5:8000"
        );
        assert_eq!(
            target("pc-sala", 9000, None).base_url(),
            "http://pc-sala:9000"
        );
        assert_eq!(
            target("fd00::1", 8000, None).base_url(),
            "http://[fd00::1]:8000"
        );
        assert_eq!(
            target("[fd00::1]", 8000, None).base_url(),
            "http://[fd00::1]:8000"
        );
    }

    #[test]
    fn tokens_are_saved_and_loaded_back() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("peers.json");
        let known = target("10.0.0.2", 8000, Some("abc"));
        let typed = target("10.0.0.3", 8000, None);
        let mut store = TokenStore::load(file.clone());
        assert_eq!(store.get(&known), None);
        store.set(&known, "t1".into()).unwrap();
        store.set(&typed, "t2".into()).unwrap();
        let again = TokenStore::load(file);
        assert_eq!(again.get(&known).as_deref(), Some("t1"));
        assert_eq!(again.get(&typed).as_deref(), Some("t2"));
        // The peer id comes from the network, so it never unlocks a token for another address:
        // a host that announces a paired PC's id must not receive that PC's token.
        assert_eq!(again.get(&target("10.0.0.9", 8000, Some("abc"))), None);
        assert_eq!(again.get(&target("10.0.0.2", 9000, Some("abc"))), None);
        assert_eq!(
            again
                .get(&target("10.0.0.2", 8000, Some("other")))
                .as_deref(),
            Some("t1")
        );
    }

    #[test]
    fn only_plain_hosts_are_valid_targets() {
        for ok in ["192.168.1.5", "pc-sala", "fd00::1", "[fd00::1]", "pc.local"] {
            assert!(target(ok, 8000, None).is_valid(), "{ok}");
        }
        for bad in [
            "",
            " ",
            "evil@host",
            "host/path",
            "host?x",
            "host#x",
            "a b",
            "h:80/x",
        ] {
            assert!(!target(bad, 8000, None).is_valid(), "{bad:?}");
        }
        assert!(!target("pc", 0, None).is_valid());
    }

    #[test]
    fn removed_tokens_stay_removed() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("peers.json");
        let t = target("10.0.0.2", 8000, None);
        let mut store = TokenStore::load(file.clone());
        store.set(&t, "t1".into()).unwrap();
        store.remove(&t).unwrap();
        assert_eq!(TokenStore::load(file).get(&t), None);
    }

    #[test]
    fn broken_token_file_is_an_empty_store() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("peers.json");
        std::fs::write(&file, "{ nope").unwrap();
        let mut store = TokenStore::load(file.clone());
        let t = target("10.0.0.2", 8000, None);
        assert_eq!(store.get(&t), None);
        store.set(&t, "t".into()).unwrap();
        assert_eq!(TokenStore::load(file).get(&t).as_deref(), Some("t"));
    }

    #[test]
    fn instance_id_is_created_once_and_kept() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("sub").join("instance.json");
        let first = instance_id(&file);
        assert_eq!(first.len(), 32);
        assert_eq!(instance_id(&file), first);
        assert_ne!(random_id(), random_id());
    }

    #[test]
    fn broken_or_empty_instance_file_gets_a_new_id() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("instance.json");
        std::fs::write(&file, "garbage").unwrap();
        assert_eq!(instance_id_with(&file, || "fresh".into()), "fresh");
        assert_eq!(instance_id_with(&file, || "other".into()), "fresh");
        std::fs::write(&file, r#"{"id":""}"#).unwrap();
        assert_eq!(instance_id_with(&file, || "again".into()), "again");
    }

    #[test]
    fn peer_info_puts_ipv4_first_and_drops_link_local_ipv6() {
        let peer = Peer {
            id: "p".into(),
            name: "Sala".into(),
            addresses: vec![
                IpAddr::V6("fe80::1".parse::<Ipv6Addr>().unwrap()),
                IpAddr::V6("fd00::2".parse::<Ipv6Addr>().unwrap()),
                IpAddr::V4(Ipv4Addr::new(192, 168, 1, 7)),
            ],
            port: 8000,
        };
        let info = PeerInfo::from(&peer);
        assert_eq!(info.addresses, vec!["192.168.1.7", "fd00::2"]);
        assert_eq!(info.port, 8000);
    }
}
