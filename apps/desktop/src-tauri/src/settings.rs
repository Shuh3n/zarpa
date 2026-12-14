//! User settings, saved as JSON in the app's config folder.

use std::io;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};

use crate::json_file;

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Settings {
    /// Where received files are saved.
    pub dest: PathBuf,
    /// Port the phone page and the upload API listen on.
    pub port: u16,
}

impl Settings {
    /// Error messages are shown to the user as they are.
    pub fn validate(&self) -> Result<(), String> {
        if self.port < 1024 {
            return Err("Port must be between 1024 and 65535.".into());
        }
        if !self.dest.is_absolute() {
            return Err("Choose a full folder path.".into());
        }
        Ok(())
    }
}

/// The saved settings, or `defaults` when there are none or they are unusable.
pub fn load(file: &Path, defaults: Settings) -> Settings {
    json_file::read::<Settings>(file)
        .filter(|saved| saved.validate().is_ok())
        .unwrap_or(defaults)
}

pub fn save(file: &Path, settings: &Settings) -> io::Result<()> {
    json_file::write(file, settings)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sample(dir: &Path) -> Settings {
        Settings {
            dest: dir.join("Zarpa"),
            port: 8000,
        }
    }

    #[test]
    fn missing_file_gives_the_defaults() {
        let dir = tempfile::tempdir().unwrap();
        let defaults = sample(dir.path());
        assert_eq!(
            load(&dir.path().join("settings.json"), defaults.clone()),
            defaults
        );
    }

    #[test]
    fn saved_settings_load_back() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("nested").join("settings.json");
        let saved = Settings {
            dest: dir.path().join("Elsewhere"),
            port: 9123,
        };
        save(&file, &saved).unwrap();
        assert_eq!(load(&file, sample(dir.path())), saved);
    }

    #[test]
    fn broken_file_gives_the_defaults() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("settings.json");
        std::fs::write(&file, "{ not json").unwrap();
        let defaults = sample(dir.path());
        assert_eq!(load(&file, defaults.clone()), defaults);
    }

    #[test]
    fn validation_rejects_bad_ports_and_relative_folders() {
        let dir = tempfile::tempdir().unwrap();
        assert_eq!(sample(dir.path()).validate(), Ok(()));
        let low = Settings {
            port: 80,
            ..sample(dir.path())
        };
        assert_eq!(
            low.validate(),
            Err("Port must be between 1024 and 65535.".to_string())
        );
        let relative = Settings {
            dest: PathBuf::from("Zarpa"),
            ..sample(dir.path())
        };
        assert_eq!(
            relative.validate(),
            Err("Choose a full folder path.".to_string())
        );
    }
}
