//! Received files, newest first, saved as JSON in the app's data folder.

use std::io;
use std::path::PathBuf;

use serde::{Deserialize, Serialize};

use crate::json_file;

/// Older entries are dropped past this many.
pub const LIMIT: usize = 500;

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Entry {
    /// Relative path the sender used, folders included.
    pub name: String,
    /// Where the file was saved.
    pub path: PathBuf,
    pub size: u64,
    /// Unix time in milliseconds.
    pub received_at: u64,
}

pub struct History {
    file: PathBuf,
    entries: Vec<Entry>,
}

impl History {
    /// Starts empty when the file is missing or unreadable.
    pub fn load(file: PathBuf) -> Self {
        let entries = json_file::read(&file).unwrap_or_default();
        Self { file, entries }
    }

    pub fn entries(&self) -> &[Entry] {
        &self.entries
    }

    pub fn add(&mut self, entry: Entry) -> io::Result<()> {
        self.entries.insert(0, entry);
        self.entries.truncate(LIMIT);
        json_file::write(&self.file, &self.entries)
    }

    pub fn clear(&mut self) -> io::Result<()> {
        self.entries.clear();
        json_file::write(&self.file, &self.entries)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn entry(name: &str, at: u64) -> Entry {
        Entry {
            name: name.into(),
            path: PathBuf::from(format!("C:/Zarpa/{name}")),
            size: 10,
            received_at: at,
        }
    }

    #[test]
    fn newest_first_and_kept_across_restarts() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("history.json");
        let mut history = History::load(file.clone());
        history.add(entry("a.jpg", 1)).unwrap();
        history.add(entry("b.jpg", 2)).unwrap();
        assert_eq!(history.entries(), [entry("b.jpg", 2), entry("a.jpg", 1)]);

        let reloaded = History::load(file);
        assert_eq!(reloaded.entries(), history.entries());
    }

    #[test]
    fn keeps_only_the_latest_entries() {
        let dir = tempfile::tempdir().unwrap();
        let mut history = History::load(dir.path().join("history.json"));
        for i in 0..(LIMIT as u64 + 5) {
            history.add(entry("f", i)).unwrap();
        }
        assert_eq!(history.entries().len(), LIMIT);
        assert_eq!(history.entries()[0].received_at, LIMIT as u64 + 4);
    }

    #[test]
    fn clear_empties_it_for_good() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("history.json");
        let mut history = History::load(file.clone());
        history.add(entry("a.jpg", 1)).unwrap();
        history.clear().unwrap();
        assert!(history.entries().is_empty());
        assert!(History::load(file).entries().is_empty());
    }

    #[test]
    fn broken_file_starts_empty() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("history.json");
        std::fs::write(&file, "garbage").unwrap();
        assert!(History::load(file).entries().is_empty());
    }
}
