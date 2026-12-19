//! User settings, saved as JSON in the app's config folder.

use std::io;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};

use crate::error::AppError;
use crate::json_file;

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Settings {
    /// Where received files are saved.
    pub dest: PathBuf,
    /// Port the phone page and the upload API listen on.
    pub port: u16,
    /// Only devices paired with the PIN may upload. Settings saved before pairing existed
    /// get the safe choice.
    #[serde(default = "require_pin_default")]
    pub require_pin: bool,
    /// Each device needs the user's OK before it may send. On unless turned off; settings
    /// saved before this option existed get it on too.
    #[serde(default = "ask_before_receiving_default")]
    pub ask_before_receiving: bool,
}

fn require_pin_default() -> bool {
    true
}

fn ask_before_receiving_default() -> bool {
    true
}

impl Settings {
    pub fn validate(&self) -> Result<(), AppError> {
        if self.port < 1024 {
            return Err(AppError::PortRange);
        }
        if !self.dest.is_absolute() {
            return Err(AppError::RelativeFolder);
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
            require_pin: true,
            ask_before_receiving: true,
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
            require_pin: false,
            ask_before_receiving: false,
        };
        save(&file, &saved).unwrap();
        assert_eq!(load(&file, sample(dir.path())), saved);
    }

    #[test]
    fn settings_saved_before_pins_existed_require_a_pin_and_ask() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("settings.json");
        let dest = dir.path().join("Old");
        let json = serde_json::json!({ "dest": dest, "port": 8123 });
        std::fs::write(&file, json.to_string()).unwrap();
        let loaded = load(&file, sample(dir.path()));
        assert_eq!(loaded.port, 8123);
        assert!(loaded.require_pin);
        assert!(loaded.ask_before_receiving);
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
        assert_eq!(low.validate(), Err(AppError::PortRange));
        let relative = Settings {
            dest: PathBuf::from("Zarpa"),
            ..sample(dir.path())
        };
        assert_eq!(relative.validate(), Err(AppError::RelativeFolder));
    }
}
