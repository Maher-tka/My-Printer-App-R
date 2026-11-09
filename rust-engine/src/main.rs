//! Standalone experimental worker: one bounded JSON request on stdin, one response on stdout.
#[cfg(not(target_arch = "wasm32"))]
mod file_storage;
#[cfg(not(target_arch = "wasm32"))]
mod pdf_generated;
#[cfg(not(target_arch = "wasm32"))]
mod pdf_optimize;
#[cfg(not(target_arch = "wasm32"))]
mod pdf_pages;
mod protocol;

use std::io::{self, BufRead, BufReader, Read, Write};

fn main() -> io::Result<()> {
    let args: Vec<String> = std::env::args().skip(1).collect();
    if args == ["--stream"] {
        return run_stream();
    }
    #[cfg(not(target_arch = "wasm32"))]
    if let [operation, path, length] = args.as_slice() {
        if operation == "--stage-file" {
            let expected = length
                .parse()
                .map_err(|_| io::Error::new(io::ErrorKind::InvalidInput, "invalid file length"))?;
            return file_storage::stage_file(
                io::stdin().lock(),
                std::path::Path::new(path),
                expected,
            );
        }
    }
    #[cfg(not(target_arch = "wasm32"))]
    if args == ["--lossless-pdf"] {
        let mut input = Vec::new();
        io::stdin()
            .lock()
            .take((pdf_optimize::MAX_PDF_INPUT + 1) as u64)
            .read_to_end(&mut input)?;
        if let Some(output) = pdf_optimize::optimize_lossless(&input) {
            io::stdout().lock().write_all(&output)?;
        }
        return Ok(());
    }
    #[cfg(not(target_arch = "wasm32"))]
    if args == ["--rebuild-pdf"] {
        return pdf_pages::rebuild_from_stdin(io::stdin().lock(), io::stdout().lock());
    }
    #[cfg(not(target_arch = "wasm32"))]
    if args == ["--encode-generated-pdf"] {
        return pdf_generated::encode_from_stdin(io::stdin().lock(), io::stdout().lock());
    }
    if !args.is_empty() {
        return Err(io::Error::new(
            io::ErrorKind::InvalidInput,
            "unsupported arguments",
        ));
    }
    let mut input = Vec::new();
    io::stdin()
        .lock()
        .take(protocol::MAX_REQUEST_BYTES + 1)
        .read_to_end(&mut input)?;
    let response = protocol::process_request(&input);
    let mut output = io::stdout().lock();
    output.write_all(response.as_bytes())?;
    output.write_all(b"\n")?;
    output.flush()
}

// Opt-in newline-delimited requests reuse one process. Old EOF-framed mode
// stays unchanged. Oversize frames receive one error and close the stream.
fn run_stream() -> io::Result<()> {
    let stdin = io::stdin();
    let mut input = BufReader::new(stdin.lock());
    let stdout = io::stdout();
    let mut output = stdout.lock();
    loop {
        let mut frame = Vec::new();
        let count = (&mut input)
            .take(protocol::MAX_REQUEST_BYTES + 2)
            .read_until(b'\n', &mut frame)?;
        if count == 0 {
            return Ok(());
        }
        if frame.last() == Some(&b'\n') {
            frame.pop();
        }
        if frame.last() == Some(&b'\r') {
            frame.pop();
        }
        let oversized = frame.len() > protocol::MAX_REQUEST_BYTES as usize;
        let response = protocol::process_request(&frame);
        output.write_all(response.as_bytes())?;
        output.write_all(b"\n")?;
        output.flush()?;
        if oversized {
            return Ok(());
        }
    }
}
