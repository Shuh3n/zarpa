//! Upload storage on the local file system.

use std::collections::HashMap;
use std::io::{self, SeekFrom};
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};

use tokio::fs::{self, File, OpenOptions};
use tokio::io::AsyncSeekExt;
use zarpa_core::safe_path::SafeRelPath;
use zarpa_core::transfer::{self, Progress};

type UploadKey = (SafeRelPath, u64);

pub struct FsStore {
    root: PathBuf,
    /// One lock per upload, so two requests for the same file never interleave bytes.
    locks: Mutex<HashMap<UploadKey, Arc<tokio::sync::Mutex<()>>>>,
}

impl FsStore {
    pub fn new(root: PathBuf) -> Self {
        Self {
            root,
            locks: Mutex::default(),
        }
    }

    fn abs(&self, path: &SafeRelPath) -> PathBuf {
        self.root.join(path.to_path_buf())
    }

    pub fn lock(&self, path: &SafeRelPath, size: u64) -> Arc<tokio::sync::Mutex<()>> {
        let mut locks = self
            .locks
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        locks.entry((path.clone(), size)).or_default().clone()
    }

    /// Drops the lock of a finished upload. Callers must hold it.
    pub fn forget(&self, path: &SafeRelPath, size: u64) {
        let mut locks = self
            .locks
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        locks.remove(&(path.clone(), size));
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

    /// Moves the finished `.part` to its final name, never overwriting another file.
    pub async fn finalize(&self, path: &SafeRelPath, size: u64) -> io::Result<SafeRelPath> {
        let target = transfer::free_path(path, |candidate| self.abs(candidate).exists());
        fs::rename(
            self.abs(&transfer::part_path(path, size)),
            self.abs(&target),
        )
        .await?;
        Ok(target)
    }
}

async fn file_len(path: &Path) -> Option<u64> {
    fs::metadata(path)
        .await
        .ok()
        .filter(|meta| meta.is_file())
        .map(|meta| meta.len())
}
