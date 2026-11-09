use std::fs::OpenOptions;
use std::io::{self, Read};
use std::path::Path;

const MAX_STAGE_BYTES: u64 = 64 * 1024 * 1024;

/// Write and synchronize a private staging file. The desktop caller owns the
/// destination and commits the staged bytes only after this process exits.
pub fn stage_file(input: impl Read, path: &Path, expected: u64) -> io::Result<()> {
    let valid_name = path
        .file_name()
        .and_then(|name| name.to_str())
        .is_some_and(|name| {
            name.starts_with('.')
                && name
                    .strip_suffix(".tmp")
                    .and_then(|name| name.rsplit_once('.'))
                    .is_some_and(|(_, id)| {
                        id.len() == 36
                            && id
                                .bytes()
                                .all(|byte| byte.is_ascii_hexdigit() || byte == b'-')
                    })
        });
    if !path.is_absolute() || !valid_name || !(1..=MAX_STAGE_BYTES).contains(&expected) {
        return Err(io::Error::new(
            io::ErrorKind::InvalidInput,
            "invalid file staging request",
        ));
    }
    let mut file = OpenOptions::new().write(true).create_new(true).open(path)?;
    let written = io::copy(&mut input.take(expected + 1), &mut file)?;
    if written != expected {
        return Err(io::Error::new(
            io::ErrorKind::InvalidData,
            "file byte count differs",
        ));
    }
    file.sync_all()
}
