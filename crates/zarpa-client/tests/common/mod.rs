#![allow(dead_code)]

use std::net::SocketAddr;
use std::path::{Path, PathBuf};
use std::time::Duration;

use tokio::net::TcpListener;
use tokio::sync::oneshot;
use tokio::task::JoinHandle;
use zarpa_client::RetryPolicy;
use zarpa_server::{Access, Events};

pub struct Server {
    pub addr: SocketAddr,
    stop: Option<oneshot::Sender<()>>,
    task: JoinHandle<()>,
}

impl Server {
    pub fn url(&self) -> String {
        format!("http://{}", self.addr)
    }

    /// Graceful shutdown; returns once the port is free again.
    pub async fn stop(mut self) {
        if let Some(stop) = self.stop.take() {
            let _ = stop.send(());
        }
        let _ = self.task.await;
    }
}

/// Serves `dest` with `access` on `addr` (use port 0 for an ephemeral one).
pub async fn start(addr: &str, dest: &Path, access: Access) -> Server {
    let listener = TcpListener::bind(addr).await.expect("bind");
    let addr = listener.local_addr().unwrap();
    let app = zarpa_server::router_with(dest.to_path_buf(), Events::new(), access);
    let (stop, rx) = oneshot::channel::<()>();
    let task = tokio::spawn(async move {
        let _ = zarpa_server::serve(listener, app, async {
            let _ = rx.await;
        })
        .await;
    });
    Server {
        addr,
        stop: Some(stop),
        task,
    }
}

pub fn fast_retry() -> RetryPolicy {
    RetryPolicy {
        initial_delay: Duration::from_millis(30),
        max_delay: Duration::from_millis(150),
        give_up_after: None,
    }
}

/// Deterministic, non-repeating-looking bytes.
pub fn write_file(path: &Path, len: usize) -> Vec<u8> {
    let mut x: u32 = 0x1234_5678;
    let data: Vec<u8> = (0..len)
        .map(|_| {
            x = x.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
            (x >> 24) as u8
        })
        .collect();
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent).unwrap();
    }
    std::fs::write(path, &data).unwrap();
    data
}

pub fn received(dest: &Path, name: &str) -> PathBuf {
    dest.join(name)
}
