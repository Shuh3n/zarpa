//! Upload storage on the local file system.

use std::collections::HashMap;
use std::io::{self, SeekFrom};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};

use tokio::fs::{self, File, OpenOptions};
use tokio::io::AsyncSeekExt;
use tokio::sync::OwnedMutexGuard;
use zarpa_core::safe_path::SafeRelPath;
use zarpa_core::transfer::{self, Progress};

type UploadKey = (SafeRelPath, u64);
type KeyLock = Arc<tokio::sync::Mutex<()>>;

pub struct FsStore {
    root: PathBuf,
    /// One lock per upload, so two requests for the same file never interleave bytes.
    locks: Mutex<HashMap<UploadKey, KeyLock>>,
    /// Picking a free final name and renaming must happen as one step for all uploads,
    /// or two files with the same name could both pick it.
    finalize: tokio::sync::Mutex<()>,
}

/// Holds the lock of one upload. Dropping it releases the lock and, when nobody else is
/// waiting, removes it from the map so the map does not grow forever.
pub struct UploadLock {
    store: Arc<FsStore>,
    key: UploadKey,
    guard: Option<OwnedMutexGuard<()>>,
}

impl Drop for UploadLock {
    fn drop(&mut self) {
        let mut locks = self.store.locks();
        if let Some(lock) = locks.get(&self.key) {
            // References: the map, plus this guard. More means someone is waiting.
            if Arc::strong_count(lock) == 2 {
                locks.remove(&self.key);
            }
        }
        drop(self.guard.take());
    }
}

impl FsStore {
    pub fn new(root: PathBuf) -> Self {
        Self {
            root,
            locks: Mutex::default(),
            finalize: tokio::sync::Mutex::default(),
        }
    }

    fn abs(&self, path: &SafeRelPath) -> PathBuf {
        self.root.join(path.to_path_buf())
    }

    /// Whether `bytes` more fit on the destination's disk. If free space cannot be read,
    /// the upload goes ahead and a real write error stops it instead.
    pub fn has_room_for(&self, bytes: u64) -> bool {
        let existing = self.root.ancestors().find(|dir| dir.exists());
        match existing.map(fs4::available_space) {
            Some(Ok(free)) => bytes <= free,
            _ => true,
        }
    }

    /// Where `path` lives on disk.
    pub fn absolute(&self, path: &SafeRelPath) -> PathBuf {
        self.abs(path)
    }

    fn locks(&self) -> std::sync::MutexGuard<'_, HashMap<UploadKey, KeyLock>> {
        self.locks
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
    }

    pub async fn lock(self: &Arc<Self>, path: &SafeRelPath, size: u64) -> UploadLock {
        let key = (path.clone(), size);
        let lock = self.locks().entry(key.clone()).or_default().clone();
        let guard = lock.lock_owned().await;
        UploadLock {
            store: Arc::clone(self),
            key,
            guard: Some(guard),
        }
    }

    pub async fn progress(&self, path: &SafeRelPath, size: u64) -> Progress {
        let final_len = file_len(&self.abs(path)).await;
        let part_len = file_len(&self.abs(&transfer::part_path(path, size))).await;
        Progress::from_disk(final_len, part_len, size)
    }

    /// Opens the `.part` file positioned at `offset`, creating it and its folders if needed.
    /// Write mode (not append) so a bad chunk can be cut off with `set_len` on Windows too.
    pub async fn open_part(&self, path: &SafeRelPath, size: u64, offset: u64) -> io::Result<File> {
        let part = self.abs(&transfer::part_path(path, size));
        if let Some(parent) = part.parent() {
            fs::create_dir_all(parent).await?;
        }
        let mut file = OpenOptions::new()
            .create(true)
            .truncate(false)
            .write(true)
            .open(part)
            .await?;
        file.seek(SeekFrom::Start(offset)).await?;
        Ok(file)
    }

    /// Deletes what arrived of an upload. Nothing there is fine.
    pub async fn discard(&self, path: &SafeRelPath, size: u64) -> io::Result<()> {
        match fs::remove_file(self.abs(&transfer::part_path(path, size))).await {
            Err(err) if err.kind() != io::ErrorKind::NotFound => Err(err),
            _ => Ok(()),
        }
    }

    /// Moves the finished `.part` to its final name, never overwriting another file.
    pub async fn finalize(&self, path: &SafeRelPath, size: u64) -> io::Result<SafeRelPath> {
        let _one_at_a_time = self.finalize.lock().await;
        let root = self.root.clone();
        let part = self.abs(&transfer::part_path(path, size));
        let path = path.clone();
        tokio::task::spawn_blocking(move || {
            let abs = |p: &SafeRelPath| root.join(p.to_path_buf());
            let target = transfer::free_path(&path, |candidate| abs(candidate).exists());
            std::fs::rename(part, abs(&target))?;
            Ok(target)
        })
        .await
        .map_err(io::Error::other)?
    }
}

async fn file_len(path: &Path) -> Option<u64> {
    fs::metadata(path)
        .await
        .ok()
        .filter(|meta| meta.is_file())
        .map(|meta| meta.len())
}
