//! Resumable chunked uploads: how far a file got and whether a chunk may be written.

use crate::safe_path::SafeRelPath;

/// Largest chunk the server accepts in one request. Clients send 8 MiB.
pub const MAX_CHUNK_BYTES: u64 = 16 * 1024 * 1024;

/// How much of a file is already on disk.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Progress {
    pub offset: u64,
    pub complete: bool,
}

impl Progress {
    /// `final_len`: length of the finished file, if it exists.
    /// `part_len`: length of the partial `.part` file, if it exists.
    pub fn from_disk(final_len: Option<u64>, part_len: Option<u64>, size: u64) -> Self {
        if final_len == Some(size) {
            Self {
                offset: size,
                complete: true,
            }
        } else {
            Self {
                offset: part_len.unwrap_or(0),
                complete: false,
            }
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ChunkRejection {
    /// The file is already complete: nothing to write.
    AlreadyComplete,
    /// The client is out of sync: it must resume from the current offset.
    OffsetMismatch,
    /// The chunk would go past the declared file size.
    ExceedsSize,
    /// The chunk is larger than [`MAX_CHUNK_BYTES`].
    TooLarge,
}

/// Decides whether a chunk of `len` bytes at `offset` may be appended.
pub fn check_chunk(
    progress: Progress,
    offset: u64,
    len: u64,
    size: u64,
) -> Result<(), ChunkRejection> {
    if progress.complete {
        return Err(ChunkRejection::AlreadyComplete);
    }
    if len > MAX_CHUNK_BYTES {
        return Err(ChunkRejection::TooLarge);
    }
    if offset != progress.offset {
        return Err(ChunkRejection::OffsetMismatch);
    }
    match offset.checked_add(len) {
        Some(end) if end <= size => Ok(()),
        _ => Err(ChunkRejection::ExceedsSize),
    }
}

/// Where the partial data of `path` lives: `<name>.<size>.part`, next to the final file.
/// Same naming as the original `drop.py`, so its partial uploads still resume.
pub fn part_path(path: &SafeRelPath, size: u64) -> SafeRelPath {
    path.with_file_name(&format!("{}.{size}.part", path.file_name()))
}

/// `path` if it is free, else `name (1).ext`, `name (2).ext`… The first one `taken` says is free.
pub fn free_path(path: &SafeRelPath, taken: impl Fn(&SafeRelPath) -> bool) -> SafeRelPath {
    if !taken(path) {
        return path.clone();
    }
    let name = path.file_name();
    let (stem, ext) = match name.rfind('.') {
        Some(dot) if dot > 0 => name.split_at(dot),
        _ => (name, ""),
    };
    (1..)
        .map(|n| path.with_file_name(&format!("{stem} ({n}){ext}")))
        .find(|candidate| !taken(candidate))
        .expect("an unbounded range always yields a free name")
}

#[cfg(test)]
mod tests {
    use super::*;

    const MB: u64 = 1024 * 1024;

    #[test]
    fn progress_nothing_on_disk() {
        assert_eq!(
            Progress::from_disk(None, None, 10),
            Progress {
                offset: 0,
                complete: false
            }
        );
    }

    #[test]
    fn progress_partial_upload() {
        assert_eq!(
            Progress::from_disk(None, Some(4), 10),
            Progress {
                offset: 4,
                complete: false
            }
        );
    }

    #[test]
    fn progress_finished_file_is_skipped() {
        assert_eq!(
            Progress::from_disk(Some(10), None, 10),
            Progress {
                offset: 10,
                complete: true
            }
        );
        assert_eq!(
            Progress::from_disk(Some(10), Some(3), 10),
            Progress {
                offset: 10,
                complete: true
            }
        );
    }

    #[test]
    fn progress_other_file_with_same_name_is_not_complete() {
        assert_eq!(
            Progress::from_disk(Some(7), Some(2), 10),
            Progress {
                offset: 2,
                complete: false
            }
        );
    }

    #[test]
    fn progress_empty_file() {
        assert_eq!(
            Progress::from_disk(None, None, 0),
            Progress {
                offset: 0,
                complete: false
            }
        );
        assert_eq!(
            Progress::from_disk(Some(0), None, 0),
            Progress {
                offset: 0,
                complete: true
            }
        );
    }

    #[test]
    fn chunk_accepted_at_current_offset() {
        let p = Progress {
            offset: 4,
            complete: false,
        };
        assert_eq!(check_chunk(p, 4, 6, 10), Ok(()));
        assert_eq!(check_chunk(p, 4, 2, 10), Ok(()));
    }

    #[test]
    fn empty_chunk_finishes_empty_file() {
        let p = Progress {
            offset: 0,
            complete: false,
        };
        assert_eq!(check_chunk(p, 0, 0, 0), Ok(()));
    }

    #[test]
    fn chunk_rejected_when_out_of_sync() {
        let p = Progress {
            offset: 4,
            complete: false,
        };
        assert_eq!(
            check_chunk(p, 0, 4, 10),
            Err(ChunkRejection::OffsetMismatch)
        );
        assert_eq!(
            check_chunk(p, 8, 2, 10),
            Err(ChunkRejection::OffsetMismatch)
        );
    }

    #[test]
    fn chunk_rejected_when_complete() {
        let p = Progress {
            offset: 10,
            complete: true,
        };
        assert_eq!(
            check_chunk(p, 10, 0, 10),
            Err(ChunkRejection::AlreadyComplete)
        );
    }

    #[test]
    fn chunk_rejected_past_size_or_too_big() {
        let p = Progress {
            offset: 4,
            complete: false,
        };
        assert_eq!(check_chunk(p, 4, 7, 10), Err(ChunkRejection::ExceedsSize));
        assert_eq!(
            check_chunk(p, 4, u64::MAX, u64::MAX),
            Err(ChunkRejection::TooLarge)
        );
        let p = Progress {
            offset: 0,
            complete: false,
        };
        assert_eq!(check_chunk(p, 0, 16 * MB, 100 * MB), Ok(()));
        assert_eq!(
            check_chunk(p, 0, 16 * MB + 1, 100 * MB),
            Err(ChunkRejection::TooLarge)
        );
    }

    #[test]
    fn part_path_keeps_folder() {
        let path = SafeRelPath::parse("Trip/clip.mov");
        assert_eq!(
            part_path(&path, 1234).to_string(),
            "Trip/clip.mov.1234.part"
        );
    }

    #[test]
    fn free_path_returns_original_when_free() {
        let path = SafeRelPath::parse("a/clip.mov");
        assert_eq!(free_path(&path, |_| false), path);
    }

    #[test]
    fn free_path_numbers_before_extension() {
        let path = SafeRelPath::parse("a/clip.mov");
        let taken = ["a/clip.mov", "a/clip (1).mov"];
        let free = free_path(&path, |p| taken.contains(&p.to_string().as_str()));
        assert_eq!(free.to_string(), "a/clip (2).mov");
    }

    #[test]
    fn free_path_without_extension_or_dotfile() {
        assert_eq!(
            free_path(&SafeRelPath::parse("README"), |p| p.to_string() == "README").to_string(),
            "README (1)"
        );
        assert_eq!(
            free_path(&SafeRelPath::parse(".env"), |p| p.to_string() == ".env").to_string(),
            ".env (1)"
        );
    }
}
