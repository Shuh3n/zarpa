//! Turns paths sent by clients into safe relative paths inside the destination folder.

use std::fmt;
use std::path::PathBuf;

const FALLBACK_NAME: &str = "file";

/// Characters Windows does not allow in file names (besides the separators).
const FORBIDDEN: [char; 7] = ['<', '>', ':', '"', '|', '?', '*'];

/// Device names Windows reserves, with or without an extension (`NUL.txt` is reserved too).
const RESERVED: [&str; 30] = [
    "CON",
    "PRN",
    "AUX",
    "NUL",
    "CONIN$",
    "CONOUT$",
    "COM1",
    "COM2",
    "COM3",
    "COM4",
    "COM5",
    "COM6",
    "COM7",
    "COM8",
    "COM9",
    "COM\u{b9}",
    "COM\u{b2}",
    "COM\u{b3}",
    "LPT1",
    "LPT2",
    "LPT3",
    "LPT4",
    "LPT5",
    "LPT6",
    "LPT7",
    "LPT8",
    "LPT9",
    "LPT\u{b9}",
    "LPT\u{b2}",
    "LPT\u{b3}",
];

/// Cleans one path component. `None` when nothing usable is left (empty, `.` or `..`).
fn sanitize_component(raw: &str) -> Option<String> {
    let cleaned: String = raw
        .chars()
        .filter(|c| !FORBIDDEN.contains(c) && !c.is_control())
        .collect();
    let trimmed = cleaned
        .trim_start()
        .trim_end_matches(|c: char| c == '.' || c.is_whitespace());
    if trimmed.is_empty() {
        return None;
    }
    let stem = trimmed.split('.').next().unwrap_or(trimmed).trim_end();
    if RESERVED.iter().any(|r| r.eq_ignore_ascii_case(stem)) {
        Some(format!("_{trimmed}"))
    } else {
        Some(trimmed.to_string())
    }
}

/// A relative path that can never escape the folder it is joined to.
#[derive(Debug, Clone, PartialEq, Eq, Hash)]
pub struct SafeRelPath(Vec<String>);

impl SafeRelPath {
    /// Parses a client path like `Trip/day 1/clip.mov`. Never fails: unusable input becomes `file`.
    pub fn parse(raw: &str) -> Self {
        let parts: Vec<String> = raw
            .split(['/', '\\'])
            .filter_map(sanitize_component)
            .collect();
        if parts.is_empty() {
            Self(vec![FALLBACK_NAME.to_string()])
        } else {
            Self(parts)
        }
    }

    pub fn components(&self) -> &[String] {
        &self.0
    }

    pub fn file_name(&self) -> &str {
        self.0.last().map(String::as_str).unwrap_or("file")
    }

    /// Same folder, different file name. The name is sanitized like any other component.
    pub fn with_file_name(&self, name: &str) -> Self {
        let mut parts = self.0[..self.0.len() - 1].to_vec();
        parts.push(SafeRelPath::parse(name).file_name().to_string());
        Self(parts)
    }

    pub fn to_path_buf(&self) -> PathBuf {
        self.0.iter().collect()
    }
}

impl fmt::Display for SafeRelPath {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(&self.0.join("/"))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn parse(raw: &str) -> String {
        SafeRelPath::parse(raw).to_string()
    }

    #[test]
    fn keeps_folders() {
        assert_eq!(parse("Trip/day 1/clip.mov"), "Trip/day 1/clip.mov");
    }

    #[test]
    fn splits_on_backslash_too() {
        assert_eq!(parse(r"Trip\day 1\clip.mov"), "Trip/day 1/clip.mov");
    }

    #[test]
    fn drops_parent_and_current_dir_parts() {
        assert_eq!(parse("../../etc/passwd"), "etc/passwd");
        assert_eq!(parse("a/./b/../c.txt"), "a/b/c.txt");
        assert_eq!(parse(r"..\..\Windows\win.ini"), "Windows/win.ini");
    }

    #[test]
    fn drops_absolute_roots_and_drive_letters() {
        assert_eq!(parse("/etc/passwd"), "etc/passwd");
        assert_eq!(parse(r"C:\Users\me\a.txt"), "C/Users/me/a.txt");
        assert_eq!(parse(r"\\server\share\a.txt"), "server/share/a.txt");
    }

    #[test]
    fn removes_forbidden_and_control_characters() {
        assert_eq!(parse("a<b>c:d\"e|f?g*h.txt"), "abcdefgh.txt");
        assert_eq!(parse("tab\there\u{0}.txt"), "tabhere.txt");
    }

    #[test]
    fn trims_spaces_and_trailing_dots() {
        assert_eq!(parse("  name.txt  "), "name.txt");
        assert_eq!(parse("folder. . /file..."), "folder/file");
    }

    #[test]
    fn empty_input_becomes_file() {
        assert_eq!(parse(""), "file");
        assert_eq!(parse("../.."), "file");
        assert_eq!(parse("???"), "file");
    }

    #[test]
    fn prefixes_windows_reserved_names() {
        assert_eq!(parse("CON"), "_CON");
        assert_eq!(parse("docs/nul.txt"), "docs/_nul.txt");
        assert_eq!(parse("com1.tar.gz"), "_com1.tar.gz");
        assert_eq!(parse("LPT9"), "_LPT9");
        assert_eq!(parse("console.txt"), "console.txt");
        assert_eq!(parse("COM10"), "COM10");
    }

    #[test]
    fn prefixes_console_and_superscript_device_names() {
        assert_eq!(parse("CONIN$"), "_CONIN$");
        assert_eq!(parse("conout$.txt"), "_conout$.txt");
        assert_eq!(parse("COM¹"), "_COM¹");
        assert_eq!(parse("LPT³.log"), "_LPT³.log");
        assert_eq!(parse("CON .txt"), "_CON .txt");
    }

    #[test]
    fn components_never_escape() {
        for raw in ["..", "../a", "a/../../b", r"..\\..", "/", "C:", r"C:\..\x"] {
            let path = SafeRelPath::parse(raw);
            assert!(!path.components().is_empty());
            for part in path.components() {
                assert!(
                    !part.is_empty() && part != "." && part != "..",
                    "{raw:?} -> {part:?}"
                );
                assert!(!part.contains(['/', '\\', ':']), "{raw:?} -> {part:?}");
            }
        }
    }

    #[test]
    fn with_file_name_keeps_folder() {
        let path = SafeRelPath::parse("Trip/clip.mov").with_file_name("clip (1).mov");
        assert_eq!(path.to_string(), "Trip/clip (1).mov");
        assert_eq!(
            SafeRelPath::parse("a/b").with_file_name("../x").to_string(),
            "a/x"
        );
    }
}
