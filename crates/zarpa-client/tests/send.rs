mod common;

use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use common::{fast_retry, received, start, write_file};
use tokio_util::sync::CancellationToken;
use zarpa_client::{Progress, SendError, Sender, pair, plan_folder};
use zarpa_server::Access;

const MIB: usize = 1024 * 1024;

async fn paired(access: &Access, url: &str) -> Sender {
    let token = pair(url, &access.pin(), "Test PC").await.unwrap();
    Sender::new(url, &token).with_retry(fast_retry())
}

fn recorder() -> (Arc<Mutex<Vec<Progress>>>, impl Fn(Progress) + Send + Sync) {
    let log = Arc::new(Mutex::new(Vec::new()));
    let sink = Arc::clone(&log);
    (log, move |p| sink.lock().unwrap().push(p))
}

#[tokio::test]
async fn pairing_with_the_right_pin_gives_a_token_that_uploads() {
    let (dest, src) = (tempfile::tempdir().unwrap(), tempfile::tempdir().unwrap());
    let access = Access::with_devices(Vec::new());
    let server = start("127.0.0.1:0", dest.path(), access.clone()).await;
    let sender = paired(&access, &server.url()).await;
    let data = write_file(&src.path().join("a.bin"), 1000);

    let sent = sender
        .send_file(
            &src.path().join("a.bin"),
            "a.bin",
            |_| {},
            &CancellationToken::new(),
        )
        .await
        .unwrap();

    assert!(!sent.skipped);
    assert_eq!(std::fs::read(received(dest.path(), "a.bin")).unwrap(), data);
    server.stop().await;
}

#[tokio::test]
async fn a_wrong_pin_is_bad_pin() {
    let dest = tempfile::tempdir().unwrap();
    let access = Access::with_devices(Vec::new());
    let server = start("127.0.0.1:0", dest.path(), access.clone()).await;

    let wrong = if access.pin() == "000000" {
        "111111"
    } else {
        "000000"
    };
    let err = pair(&server.url(), wrong, "Test PC").await.unwrap_err();

    assert!(matches!(err, SendError::BadPin), "{err:?}");
    server.stop().await;
}

#[tokio::test]
async fn too_many_wrong_pins_report_the_wait() {
    let dest = tempfile::tempdir().unwrap();
    let access = Access::with_devices(Vec::new());
    let server = start("127.0.0.1:0", dest.path(), access.clone()).await;
    let wrong = if access.pin() == "000000" {
        "111111"
    } else {
        "000000"
    };

    let mut last = None;
    for _ in 0..20 {
        last = Some(pair(&server.url(), wrong, "x").await.unwrap_err());
        if matches!(last, Some(SendError::TooManyAttempts { .. })) {
            break;
        }
    }

    match last.unwrap() {
        SendError::TooManyAttempts { retry_after } => assert!(retry_after > Duration::ZERO),
        other => panic!("expected TooManyAttempts, got {other:?}"),
    }
    server.stop().await;
}

#[tokio::test]
async fn a_multi_chunk_file_arrives_identical_with_increasing_progress() {
    let (dest, src) = (tempfile::tempdir().unwrap(), tempfile::tempdir().unwrap());
    let access = Access::with_devices(Vec::new());
    let server = start("127.0.0.1:0", dest.path(), access.clone()).await;
    let sender = paired(&access, &server.url()).await;
    let file = src.path().join("big.bin");
    let data = write_file(&file, 20 * MIB);
    let (log, progress) = recorder();

    let sent = sender
        .send_file(&file, "big.bin", progress, &CancellationToken::new())
        .await
        .unwrap();

    assert!(!sent.skipped);
    assert!(std::fs::read(received(dest.path(), "big.bin")).unwrap() == data);
    {
        let log = log.lock().unwrap();
        assert!(log.windows(2).all(|w| w[0].sent <= w[1].sent), "{log:?}");
        assert!(log.iter().any(|p| p.sent > 0 && p.sent < p.size), "{log:?}");
        assert_eq!(
            *log.last().unwrap(),
            Progress {
                sent: 20 * MIB as u64,
                size: 20 * MIB as u64
            }
        );
    }
    server.stop().await;
}

#[tokio::test]
async fn sending_the_same_file_again_is_skipped() {
    let (dest, src) = (tempfile::tempdir().unwrap(), tempfile::tempdir().unwrap());
    let access = Access::with_devices(Vec::new());
    let server = start("127.0.0.1:0", dest.path(), access.clone()).await;
    let sender = paired(&access, &server.url()).await;
    let file = src.path().join("a.bin");
    write_file(&file, 3 * MIB);
    let cancel = CancellationToken::new();

    let first = sender
        .send_file(&file, "a.bin", |_| {}, &cancel)
        .await
        .unwrap();
    let second = sender
        .send_file(&file, "a.bin", |_| {}, &cancel)
        .await
        .unwrap();

    assert!(!first.skipped);
    assert!(second.skipped);
    server.stop().await;
}

#[tokio::test]
async fn an_empty_file_is_sent_and_not_called_skipped() {
    let (dest, src) = (tempfile::tempdir().unwrap(), tempfile::tempdir().unwrap());
    let access = Access::with_devices(Vec::new());
    let server = start("127.0.0.1:0", dest.path(), access.clone()).await;
    let sender = paired(&access, &server.url()).await;
    let file = src.path().join("empty.txt");
    std::fs::write(&file, b"").unwrap();

    let sent = sender
        .send_file(&file, "empty.txt", |_| {}, &CancellationToken::new())
        .await
        .unwrap();

    assert!(!sent.skipped);
    assert_eq!(
        std::fs::metadata(received(dest.path(), "empty.txt"))
            .unwrap()
            .len(),
        0
    );
    server.stop().await;
}

#[tokio::test(flavor = "multi_thread")]
async fn resumes_after_the_receiver_goes_away_and_comes_back() {
    let (dest, src) = (tempfile::tempdir().unwrap(), tempfile::tempdir().unwrap());
    let access = Access::with_devices(Vec::new());
    let server = start("127.0.0.1:0", dest.path(), access.clone()).await;
    let addr = server.addr;
    let sender = paired(&access, &server.url()).await;
    let file = src.path().join("big.bin");
    let data = write_file(&file, 20 * MIB);

    // After the first chunk is confirmed, the receiver is told to stop; the callback then waits
    // until it is really gone, so the next request meets a dead receiver.
    let (stop_tx, stop_rx) = tokio::sync::oneshot::channel::<()>();
    let (gone_tx, gone_rx) = std::sync::mpsc::channel::<()>();
    let gone_rx = Mutex::new(gone_rx);
    let stop_tx = Mutex::new(Some(stop_tx));
    let log = Arc::new(Mutex::new(Vec::<Progress>::new()));
    let sink = Arc::clone(&log);
    let progress = move |p: Progress| {
        sink.lock().unwrap().push(p);
        if p.sent >= 8 * MIB as u64
            && let Some(tx) = stop_tx.lock().unwrap().take()
        {
            let _ = tx.send(());
            gone_rx
                .lock()
                .unwrap()
                .recv_timeout(Duration::from_secs(10))
                .expect("the receiver stopped");
        }
    };
    let cancel = CancellationToken::new();
    let upload = sender.send_file(&file, "big.bin", progress, &cancel);

    // Its own task: the progress callback blocks the uploading thread while the receiver stops.
    let (dest_path, restart_access) = (dest.path().to_path_buf(), access.clone());
    let restart = tokio::spawn(async move {
        stop_rx.await.unwrap();
        server.stop().await;
        gone_tx.send(()).unwrap();
        let part_len = std::fs::read_dir(&dest_path)
            .unwrap()
            .map(|e| e.unwrap().metadata().unwrap().len())
            .max()
            .unwrap_or(0);
        assert!(
            part_len >= 8 * MIB as u64,
            "the first chunk must be on disk"
        );
        // Long enough for the sender's connection attempts to be refused (Windows retries a refused
        // loopback connect for about two seconds before giving up).
        tokio::time::sleep(Duration::from_millis(3500)).await;
        start(&addr.to_string(), &dest_path, restart_access).await
    });
    let sent = upload.await;
    let server = restart.await.unwrap();

    assert!(!sent.unwrap().skipped);
    assert!(std::fs::read(received(dest.path(), "big.bin")).unwrap() == data);
    {
        let log = log.lock().unwrap();
        // Finished chunks are never sent again: progress never goes back, not even to zero.
        assert!(log.windows(2).all(|w| w[0].sent <= w[1].sent), "{log:?}");
    }
    server.stop().await;
}

#[tokio::test]
async fn an_unknown_token_is_unpaired() {
    let (dest, src) = (tempfile::tempdir().unwrap(), tempfile::tempdir().unwrap());
    let access = Access::with_devices(Vec::new());
    let server = start("127.0.0.1:0", dest.path(), access).await;
    let sender = Sender::new(&server.url(), "not-a-token").with_retry(fast_retry());
    let file = src.path().join("a.bin");
    write_file(&file, 10);

    let err = sender
        .send_file(&file, "a.bin", |_| {}, &CancellationToken::new())
        .await
        .unwrap_err();

    assert!(matches!(err, SendError::Unpaired), "{err:?}");
    server.stop().await;
}

#[tokio::test]
async fn a_declined_transfer_is_not_accepted() {
    let (dest, src) = (tempfile::tempdir().unwrap(), tempfile::tempdir().unwrap());
    let access = Access::with_devices(Vec::new()).with_answer_timeout(Duration::from_millis(200));
    access.approvals().set_enabled(true);
    let server = start("127.0.0.1:0", dest.path(), access.clone()).await;
    let sender = paired(&access, &server.url()).await;
    let file = src.path().join("a.bin");
    write_file(&file, 10);

    let err = sender
        .send_file(&file, "a.bin", |_| {}, &CancellationToken::new())
        .await
        .unwrap_err();

    assert!(matches!(err, SendError::NotAccepted), "{err:?}");
    server.stop().await;
}

#[tokio::test]
async fn names_with_spaces_and_unicode_arrive_intact() {
    let (dest, src) = (tempfile::tempdir().unwrap(), tempfile::tempdir().unwrap());
    let access = Access::with_devices(Vec::new());
    let server = start("127.0.0.1:0", dest.path(), access.clone()).await;
    let sender = paired(&access, &server.url()).await;
    let file = src.path().join("a.bin");
    let data = write_file(&file, 100);

    sender
        .send_file(
            &file,
            "dir with space/é & ñ.bin",
            |_| {},
            &CancellationToken::new(),
        )
        .await
        .unwrap();

    assert_eq!(
        std::fs::read(received(dest.path(), "dir with space/é & ñ.bin")).unwrap(),
        data
    );
    server.stop().await;
}

#[tokio::test]
async fn cancelling_stops_promptly() {
    let (dest, src) = (tempfile::tempdir().unwrap(), tempfile::tempdir().unwrap());
    let access = Access::with_devices(Vec::new());
    let server = start("127.0.0.1:0", dest.path(), access.clone()).await;
    let sender = paired(&access, &server.url()).await;
    let file = src.path().join("big.bin");
    write_file(&file, 40 * MIB);
    let cancel = CancellationToken::new();
    let trigger = cancel.clone();
    let progress = move |p: Progress| {
        if p.sent > 0 {
            trigger.cancel();
        }
    };

    let started = Instant::now();
    let err = sender
        .send_file(&file, "big.bin", progress, &cancel)
        .await
        .unwrap_err();

    assert!(matches!(err, SendError::Cancelled), "{err:?}");
    assert!(started.elapsed() < Duration::from_secs(5));
    server.stop().await;
}

#[tokio::test]
async fn cancelling_while_the_receiver_is_unreachable_stops_promptly() {
    let src = tempfile::tempdir().unwrap();
    let file = src.path().join("a.bin");
    write_file(&file, 100);
    // A port nobody listens on: bind, note it, drop.
    let addr = std::net::TcpListener::bind("127.0.0.1:0")
        .unwrap()
        .local_addr()
        .unwrap();
    let sender = Sender::new(&format!("http://{addr}"), "t").with_retry(fast_retry());
    let cancel = CancellationToken::new();
    let trigger = cancel.clone();
    tokio::spawn(async move {
        tokio::time::sleep(Duration::from_millis(200)).await;
        trigger.cancel();
    });

    let started = Instant::now();
    let err = sender
        .send_file(&file, "a.bin", |_| {}, &cancel)
        .await
        .unwrap_err();

    assert!(matches!(err, SendError::Cancelled), "{err:?}");
    assert!(started.elapsed() < Duration::from_secs(3));
}

#[tokio::test]
async fn a_policy_with_a_limit_gives_up() {
    let src = tempfile::tempdir().unwrap();
    let file = src.path().join("a.bin");
    write_file(&file, 100);
    let addr = std::net::TcpListener::bind("127.0.0.1:0")
        .unwrap()
        .local_addr()
        .unwrap();
    let mut retry = fast_retry();
    retry.give_up_after = Some(Duration::from_millis(200));
    let sender = Sender::new(&format!("http://{addr}"), "t").with_retry(retry);

    let err = sender
        .send_file(&file, "a.bin", |_| {}, &CancellationToken::new())
        .await
        .unwrap_err();

    assert!(matches!(err, SendError::GaveUp(_)), "{err:?}");
}

#[tokio::test]
async fn send_files_sends_a_folder_with_its_structure() {
    let (dest, src) = (tempfile::tempdir().unwrap(), tempfile::tempdir().unwrap());
    let access = Access::with_devices(Vec::new());
    let server = start("127.0.0.1:0", dest.path(), access.clone()).await;
    let sender = paired(&access, &server.url()).await;
    let root = src.path().join("photos");
    let a = write_file(&root.join("a.jpg"), 50);
    let b = write_file(&root.join("trip/b.jpg"), 60);

    let plan = plan_folder(&root).unwrap();
    let results = sender
        .send_files(&plan, |_, _| {}, &CancellationToken::new())
        .await;

    assert_eq!(results.len(), 2);
    assert!(results.iter().all(Result::is_ok));
    assert_eq!(
        std::fs::read(received(dest.path(), "photos/a.jpg")).unwrap(),
        a
    );
    assert_eq!(
        std::fs::read(received(dest.path(), "photos/trip/b.jpg")).unwrap(),
        b
    );
    server.stop().await;
}

#[test]
fn plan_folder_names_files_under_the_folder_with_slashes() {
    let src = tempfile::tempdir().unwrap();
    let root = src.path().join("My Folder");
    write_file(&root.join("z.txt"), 1);
    write_file(&root.join("sub/deep/a.txt"), 1);
    write_file(&root.join("sub/b.txt"), 1);

    let plan = plan_folder(&root).unwrap();

    let names: Vec<&str> = plan.iter().map(|(_, n)| n.as_str()).collect();
    assert_eq!(
        names,
        [
            "My Folder/sub/b.txt",
            "My Folder/sub/deep/a.txt",
            "My Folder/z.txt"
        ]
    );
    assert!(plan.iter().all(|(path, _)| path.is_file()));
}

#[test]
fn plan_folder_of_a_file_is_an_error() {
    let src = tempfile::tempdir().unwrap();
    let file = src.path().join("a.txt");
    write_file(&file, 1);
    assert!(plan_folder(&file).is_err());
}

/// Sends `file` until the first chunk is confirmed, then stops as a pause or cancel would.
async fn stop_after_first_chunk(sender: &Sender, file: &std::path::Path, name: &str) {
    let cancel = CancellationToken::new();
    let trigger = cancel.clone();
    let progress = move |p: Progress| {
        if p.sent > 0 {
            trigger.cancel();
        }
    };
    let err = sender
        .send_file(file, name, progress, &cancel)
        .await
        .unwrap_err();
    assert!(matches!(err, SendError::Cancelled), "{err:?}");
}

fn entries(dir: &std::path::Path) -> usize {
    std::fs::read_dir(dir).unwrap().count()
}

#[tokio::test]
async fn withdrawing_deletes_what_arrived_and_the_file_can_be_sent_again() {
    let (dest, src) = (tempfile::tempdir().unwrap(), tempfile::tempdir().unwrap());
    let access = Access::with_devices(Vec::new());
    let server = start("127.0.0.1:0", dest.path(), access.clone()).await;
    let sender = paired(&access, &server.url()).await;
    let file = src.path().join("big.bin");
    write_file(&file, 20 * MIB);
    stop_after_first_chunk(&sender, &file, "big.bin").await;
    assert_eq!(entries(dest.path()), 1);

    sender.withdraw("big.bin", 20 * MIB as u64).await.unwrap();
    assert_eq!(entries(dest.path()), 0);

    let sent = sender
        .send_file(&file, "big.bin", |_| {}, &CancellationToken::new())
        .await
        .unwrap();
    assert!(!sent.skipped);
    assert_eq!(
        std::fs::read(received(dest.path(), "big.bin")).unwrap(),
        std::fs::read(&file).unwrap()
    );
    server.stop().await;
}

#[tokio::test]
async fn a_paused_send_keeps_what_arrived_and_resumes_from_it() {
    let (dest, src) = (tempfile::tempdir().unwrap(), tempfile::tempdir().unwrap());
    let access = Access::with_devices(Vec::new());
    let server = start("127.0.0.1:0", dest.path(), access.clone()).await;
    let sender = paired(&access, &server.url()).await;
    let file = src.path().join("big.bin");
    write_file(&file, 20 * MIB);
    stop_after_first_chunk(&sender, &file, "big.bin").await;

    sender
        .notify_paused("big.bin", 20 * MIB as u64)
        .await
        .unwrap();
    assert_eq!(entries(dest.path()), 1);

    let (log, progress) = recorder();
    sender
        .send_file(&file, "big.bin", progress, &CancellationToken::new())
        .await
        .unwrap();
    assert!(
        log.lock().unwrap()[0].sent > 0,
        "resumed from what had arrived"
    );
    assert_eq!(
        std::fs::read(received(dest.path(), "big.bin")).unwrap(),
        std::fs::read(&file).unwrap()
    );
    server.stop().await;
}

#[tokio::test]
async fn withdrawing_a_finished_or_unknown_upload_is_not_an_error() {
    let (dest, src) = (tempfile::tempdir().unwrap(), tempfile::tempdir().unwrap());
    let access = Access::with_devices(Vec::new());
    let server = start("127.0.0.1:0", dest.path(), access.clone()).await;
    let sender = paired(&access, &server.url()).await;
    let file = src.path().join("a.bin");
    write_file(&file, 1000);
    sender
        .send_file(&file, "a.bin", |_| {}, &CancellationToken::new())
        .await
        .unwrap();
    sender.withdraw("a.bin", 1000).await.unwrap();
    sender.withdraw("never.bin", 5).await.unwrap();
    assert!(received(dest.path(), "a.bin").is_file());
    server.stop().await;
}
