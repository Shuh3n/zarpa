//! Starts and stops the upload server.

use std::net::{Ipv4Addr, SocketAddr};
use std::path::PathBuf;
use std::time::Duration;

use qrcode::QrCode;
use qrcode::render::svg;
use tokio::net::TcpListener;
use tokio::sync::oneshot;
use tokio::task::JoinHandle;
use zarpa_server::{Access, Events, Outbox};

use crate::error::AppError;

/// How long a stop waits for requests in flight. Live event streams never end on their own,
/// so after this the server is dropped; interrupted uploads resume on their own.
const STOP_GRACE: Duration = Duration::from_secs(3);

pub struct Running {
    shutdown: oneshot::Sender<()>,
    task: JoinHandle<std::io::Result<()>>,
}

impl Running {
    /// Stops accepting connections and frees the port.
    pub async fn stop(self) {
        let _ = self.shutdown.send(());
        let mut task = self.task;
        if tokio::time::timeout(STOP_GRACE, &mut task).await.is_err() {
            task.abort();
            let _ = task.await;
        }
    }
}

/// Creates `dest` if needed, binds `port` on every interface and serves in the background.
pub async fn start(
    dest: PathBuf,
    port: u16,
    events: Events,
    access: Access,
    outbox: Outbox,
) -> Result<Running, AppError> {
    tokio::fs::create_dir_all(&dest)
        .await
        .map_err(|e| AppError::Folder {
            path: dest.clone(),
            detail: e.to_string(),
        })?;
    let listener = TcpListener::bind(SocketAddr::from((Ipv4Addr::UNSPECIFIED, port)))
        .await
        .map_err(|e| AppError::PortBusy {
            port,
            detail: e.to_string(),
        })?;
    let (shutdown, stopped) = oneshot::channel::<()>();
    let app = zarpa_server::router_full(dest, events, access, outbox);
    let task = tokio::spawn(zarpa_server::serve(listener, app, async {
        let _ = stopped.await;
    }));
    Ok(Running { shutdown, task })
}

/// A QR code for `text`, as SVG markup.
pub fn qr_svg(text: &str) -> Result<String, String> {
    let code = QrCode::new(text).map_err(|e| e.to_string())?;
    Ok(code
        .render::<svg::Color>()
        .dark_color(svg::Color("#0b0d12"))
        .light_color(svg::Color("#ffffff"))
        .min_dimensions(240, 240)
        .build())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn free_port() -> u16 {
        let probe = std::net::TcpListener::bind((Ipv4Addr::UNSPECIFIED, 0)).unwrap();
        probe.local_addr().unwrap().port()
    }

    #[tokio::test]
    async fn stop_frees_the_port() {
        let dir = tempfile::tempdir().unwrap();
        let port = free_port();
        let running = start(
            dir.path().join("in"),
            port,
            Events::new(),
            Access::open(),
            Outbox::new(),
        )
        .await
        .unwrap();
        assert!(dir.path().join("in").is_dir(), "creates the folder");
        running.stop().await;
        tokio::net::TcpListener::bind((Ipv4Addr::UNSPECIFIED, port))
            .await
            .expect("port is free again");
    }

    #[tokio::test]
    async fn busy_port_is_reported() {
        let dir = tempfile::tempdir().unwrap();
        let taken = std::net::TcpListener::bind((Ipv4Addr::UNSPECIFIED, 0)).unwrap();
        let port = taken.local_addr().unwrap().port();
        let err = start(
            dir.path().to_path_buf(),
            port,
            Events::new(),
            Access::open(),
            Outbox::new(),
        )
        .await
        .err()
        .unwrap();
        assert!(
            matches!(err, AppError::PortBusy { port: p, .. } if p == port),
            "{err:?}"
        );
    }

    #[tokio::test]
    async fn stop_with_a_live_event_stream_still_frees_the_port() {
        let dir = tempfile::tempdir().unwrap();
        let port = free_port();
        let running = start(
            dir.path().join("in"),
            port,
            Events::new(),
            Access::open(),
            Outbox::new(),
        )
        .await
        .unwrap();
        let mut sse = tokio::net::TcpStream::connect(("127.0.0.1", port))
            .await
            .unwrap();
        tokio::io::AsyncWriteExt::write_all(
            &mut sse,
            b"GET /api/events HTTP/1.1\r\nHost: x\r\n\r\n",
        )
        .await
        .unwrap();
        running.stop().await;
        tokio::net::TcpListener::bind((Ipv4Addr::UNSPECIFIED, port))
            .await
            .expect("port is free again");
    }

    #[tokio::test]
    async fn previous_settings_restart_after_a_failed_start() {
        let dir = tempfile::tempdir().unwrap();
        let port = free_port();
        let first = start(
            dir.path().join("a"),
            port,
            Events::new(),
            Access::open(),
            Outbox::new(),
        )
        .await
        .unwrap();
        let taken = std::net::TcpListener::bind((Ipv4Addr::UNSPECIFIED, 0)).unwrap();
        let busy = taken.local_addr().unwrap().port();
        first.stop().await;
        assert!(
            start(
                dir.path().join("b"),
                busy,
                Events::new(),
                Access::open(),
                Outbox::new()
            )
            .await
            .is_err()
        );
        start(
            dir.path().join("a"),
            port,
            Events::new(),
            Access::open(),
            Outbox::new(),
        )
        .await
        .expect("restarts with the previous settings")
        .stop()
        .await;
    }

    #[test]
    fn qr_is_an_svg() {
        let svg = qr_svg("http://192.168.1.20:8000").unwrap();
        assert!(svg.contains("<svg"), "{svg}");
    }
}
