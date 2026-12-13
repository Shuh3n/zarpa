use std::io;
use std::path::{Path, PathBuf};

/// Lists the files under `root` (recursively, sorted) with the name each one gets on the receiver:
/// `"<folder name>/<sub>/<file>"`, always with `/` separators. Symlinks are skipped.
pub fn plan_folder(root: &Path) -> io::Result<Vec<(PathBuf, String)>> {
    let top = match root.file_name() {
        Some(name) => name.to_owned(),
        None => root
            .canonicalize()?
            .file_name()
            .unwrap_or_default()
            .to_owned(),
    };
    let mut files = Vec::new();
    walk(root, &top.to_string_lossy(), &mut files)?;
    Ok(files)
}

fn walk(dir: &Path, prefix: &str, out: &mut Vec<(PathBuf, String)>) -> io::Result<()> {
    let mut entries = std::fs::read_dir(dir)?.collect::<io::Result<Vec<_>>>()?;
    entries.sort_by_key(|e| e.file_name());
    for entry in entries {
        let name = format!("{prefix}/{}", entry.file_name().to_string_lossy());
        let kind = entry.file_type()?;
        if kind.is_dir() {
            walk(&entry.path(), &name, out)?;
        } else if kind.is_file() {
            out.push((entry.path(), name));
        }
    }
    Ok(())
}
