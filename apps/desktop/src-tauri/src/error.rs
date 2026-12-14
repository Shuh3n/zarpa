//! Errors shown to the user. They cross to the UI as a `kind` plus data, so the UI can
//! word them in the user's language. `detail` is the operating system's own message.

use std::path::PathBuf;

use serde::Serialize;

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum AppError {
    /// The port is outside 1024..=65535.
    PortRange,
    /// The destination is not a full path.
    RelativeFolder,
    /// Another program uses the port.
    PortBusy { port: u16, detail: String },
    /// The destination folder cannot be created.
    Folder { path: PathBuf, detail: String },
    /// Anything else, such as a file the app could not write.
    Other { detail: String },
}
