//! S7: a large PC → PC send survives the cable being pulled mid-transfer.
//!
//! The sender talks to the receiver through a local TCP relay that stands in for the cable. Part
//! way through, the relay drops every open connection and refuses new ones for a few seconds, then
//! comes back on the same port. The send must finish on its own, byte-identical, without starting
//! over.
//!
//! It writes the file twice to disk (source and received copy), so it is ignored by default:
//!
//! ```text
//! ZARPA_LARGE_MB=5120 cargo test -p zarpa-client --test large -- --ignored --nocapture
//! ```

mod common;

use std::io::{Read, Write};
use std::path::Path;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use tokio::net::{TcpListener, TcpStream};
use tokio_util::sync::CancellationToken;
use zarpa_client::{Progress, Sender};
use zarpa_server::Access;

use common::{fast_retry, start};

const MIB: u64 = 1024 * 1024;

/// Stands in for the cable: forwards `listen` to `target` until `cut` is cancelled.
async fn relay(listener: TcpListener, target: std::net::SocketAddr, cut: CancellationToken) {
    loop {
        let accepted = tokio::select! {
            accepted = listener.accept() => accepted,
            () = cut.cancelled() => return,
        };
        let Ok((mut inbound, _)) = accepted else {
            continue;
        };
        let cut = cut.clone();
        tokio::spawn(async move {
            let Ok(mut outbound) = TcpStream::connect(target).await else {
                return;
            };
            tokio::select! {
                _ = tokio::io::copy_bidirectional(&mut inbound, &mut outbound) => {}
                () = cut.cancelled() => {}
            }
        });
    }
}

/// Block `i` of the test file: distinct per block so a misplaced chunk cannot go unnoticed.
fn block(i: u64, buf: &mut [u8]) {
    let mut x = (i as u32).wrapping_mul(2_654_435_761) ^ 0x9e37_79b9;
    for b in buf.iter_mut() {
        x = x.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
        *b = (x >> 24) as u8;
    }
}

fn write_source(path: &Path, mib: u64) {
    let mut file = std::io::BufWriter::new(std::fs::File::create(path).unwrap());
    let mut buf = vec![0u8; MIB as usize];
    for i in 0..mib {
        block(i, &mut buf);
        file.write_all(&buf).unwrap();
    }
    file.flush().unwrap();
}

fn same_bytes(a: &Path, b: &Path) -> bool {
    let (mut a, mut b) = (
        std::fs::File::open(a).unwrap(),
        std::fs::File::open(b).unwrap(),
    );
    if a.metadata().unwrap().len() != b.metadata().unwrap().len() {
        return false;
    }
    let (mut x, mut y) = (vec![0u8; 8 * MIB as usize], vec![0u8; 8 * MIB as usize]);
    loop {
        let n = a.read(&mut x).unwrap();
        if n == 0 {
            return true;
        }
        b.read_exact(&mut y[..n]).unwrap();
        if x[..n] != y[..n] {
            return false;
        }
    }
}

#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
#[ignore = "writes the test file twice; set ZARPA_LARGE_MB (default 5120)"]
async fn large_send_resumes_after_the_cable_is_pulled() {
    let mib: u64 = std::env::var("ZARPA_LARGE_MB")
        .ok()
        .and_then(|v| v.parse().ok())
        .unwrap_or(5120);
    let (dest, src) = (tempfile::tempdir().unwrap(), tempfile::tempdir().unwrap());
    let file = src.path().join("large.bin");
    let started = Instant::now();
    write_source(&file, mib);
    println!("wrote {mib} MiB source in {:?}", started.elapsed());

    let access = Access::with_devices(Vec::new());
    let receiver = start("127.0.0.1:0", dest.path(), access.clone()).await;
    let pin = access.pin();
    let cable = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let cable_addr = cable.local_addr().unwrap();
    let mut cut = CancellationToken::new();
    tokio::spawn(relay(cable, receiver.addr, cut.clone()));
    let url = format!("http://{cable_addr}");
    let token = zarpa_client::pair(&url, &pin, "Test PC").await.unwrap();
    let sender = Sender::new(&url, &token).with_retry(fast_retry());

    // Pull the cable once the transfer is about 40 % through.
    let (pull_tx, pull_rx) = tokio::sync::oneshot::channel::<u64>();
    let pull_tx = Mutex::new(Some(pull_tx));
    let log = Arc::new(Mutex::new(Vec::<u64>::new()));
    let sink = Arc::clone(&log);
    let size = mib * MIB;
    let progress = move |p: Progress| {
        sink.lock().unwrap().push(p.sent);
        if p.sent * 10 >= size * 4
            && let Some(tx) = pull_tx.lock().unwrap().take()
        {
            let _ = tx.send(p.sent);
        }
    };
    let pulled = Arc::new(Mutex::new(None::<u64>));
    let pulled_at = Arc::clone(&pulled);
    let unplug = tokio::spawn(async move {
        let at = pull_rx.await.expect("the transfer reached 40 %");
        cut.cancel();
        *pulled_at.lock().unwrap() = Some(at);
        println!("cable pulled after {} MiB", at / MIB);
        tokio::time::sleep(Duration::from_secs(5)).await;
        let cable = TcpListener::bind(cable_addr)
            .await
            .expect("rebind the cable port");
        cut = CancellationToken::new();
        tokio::spawn(relay(cable, receiver.addr, cut.clone()));
        println!("cable plugged back in");
        (receiver, cut)
    });

    let started = Instant::now();
    let sent = sender
        .send_file(&file, "large.bin", progress, &CancellationToken::new())
        .await;
    let elapsed = started.elapsed();
    let (receiver, _cut) = unplug.await.unwrap();

    assert!(!sent.unwrap().skipped);
    assert!(
        pulled.lock().unwrap().is_some(),
        "the cable was pulled mid-transfer"
    );
    let log = log.lock().unwrap().clone();
    assert!(
        log.windows(2).all(|w| w[0] <= w[1]),
        "progress never goes back"
    );
    assert_eq!(*log.last().unwrap(), size);
    assert!(
        same_bytes(&file, &dest.path().join("large.bin")),
        "byte-identical"
    );
    println!(
        "sent {mib} MiB in {elapsed:?} ({:.0} MiB/s)",
        mib as f64 / elapsed.as_secs_f64()
    );
    receiver.stop().await;
}
