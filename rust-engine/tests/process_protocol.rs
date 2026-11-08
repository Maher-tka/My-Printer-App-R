use serde_json::{json, Value};
use std::io::{BufRead, BufReader, Write};
use std::process::{Command, Stdio};

fn run_worker(input: &[u8]) -> Value {
    let mut child = Command::new(env!("CARGO_BIN_EXE_printer-app-r-geometry"))
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .unwrap();
    child.stdin.take().unwrap().write_all(input).unwrap();
    let output = child.wait_with_output().unwrap();
    assert!(output.status.success());
    assert!(output.stderr.is_empty());
    assert!(output.stdout.ends_with(b"\n"));
    serde_json::from_slice(&output.stdout).unwrap()
}

#[test]
fn accepts_a_single_request_over_standard_io() {
    let input = json!({ "version": 1, "request_id": 7, "operation": "rectangles_overlap",
        "left": {"x": 0, "y": 0, "width": 2, "height": 2},
        "right": {"x": 2, "y": 0, "width": 2, "height": 2} });
    assert_eq!(
        run_worker(input.to_string().as_bytes()),
        json!({"version": 1, "request_id": 7, "ok": true, "overlaps": false})
    );
}

#[test]
fn rejects_oversized_request() {
    assert_eq!(run_worker(&vec![b' '; 8193])["error"], "request_too_large");
}

#[test]
fn accepts_a_batch_and_preserves_invalid_item_errors() {
    let rect = json!({"x": 0, "y": 0, "width": 2, "height": 2});
    let input = json!({"version": 1, "request_id": 9,
    "operation": "rectangles_overlap_batch", "pairs": [
      {"left": rect, "right": {"x": 1, "y": 0, "width": 2, "height": 2}},
      {"left": rect, "right": {"x": 1, "y": 0, "width": -1, "height": 2}}
    ]});
    assert_eq!(
        run_worker(input.to_string().as_bytes()),
        json!({"version": 1, "request_id": 9, "ok": true, "results": [
          {"ok": true, "overlaps": true}, {"ok": false, "error": "invalid_geometry"}]})
    );
}

#[test]
fn stream_reuses_process_and_keeps_frames_separate() {
    let mut child = Command::new(env!("CARGO_BIN_EXE_printer-app-r-geometry"))
        .arg("--stream")
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .spawn()
        .unwrap();
    let mut input = child.stdin.take().unwrap();
    let mut output = BufReader::new(child.stdout.take().unwrap());
    for id in 1..=3 {
        let request = json!({"version":1,"request_id":id,"operation":"rectangles_overlap", "left":{"x":0,"y":0,"width":2,"height":2}, "right":{"x":1,"y":0,"width":2,"height":2}});
        writeln!(input, "{request}").unwrap();
        input.flush().unwrap();
        let mut response = String::new();
        output.read_line(&mut response).unwrap();
        let response: Value = serde_json::from_str(&response).unwrap();
        assert_eq!(response["request_id"], id);
        assert_eq!(response["overlaps"], true);
    }
    drop(input);
    assert!(child.wait().unwrap().success());
}

#[test]
fn stream_rejects_oversized_frame_and_stops() {
    let mut child = Command::new(env!("CARGO_BIN_EXE_printer-app-r-geometry"))
        .arg("--stream")
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .spawn()
        .unwrap();
    let mut input = child.stdin.take().unwrap();
    input.write_all(&vec![b' '; 8194]).unwrap();
    drop(input);
    let output = child.wait_with_output().unwrap();
    assert!(output.status.success());
    let response: Value = serde_json::from_slice(&output.stdout).unwrap();
    assert_eq!(response["error"], "request_too_large");
}

#[test]
fn stream_accepts_maximum_frame_and_recovers_after_malformed_request() {
    let mut child = Command::new(env!("CARGO_BIN_EXE_printer-app-r-geometry"))
        .arg("--stream")
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .spawn()
        .unwrap();
    let mut input = child.stdin.take().unwrap();
    let mut output = BufReader::new(child.stdout.take().unwrap());
    writeln!(input, "{{broken").unwrap();
    input.flush().unwrap();
    let mut response = String::new();
    output.read_line(&mut response).unwrap();
    assert_eq!(
        serde_json::from_str::<Value>(&response).unwrap()["error"],
        "invalid_request"
    );

    let request = json!({"version":1,"request_id":22,"operation":"rectangles_overlap", "left":{"x":0,"y":0,"width":2,"height":2}, "right":{"x":1,"y":0,"width":2,"height":2}}).to_string();
    let frame = format!("{}{}\n", request, " ".repeat(8192 - request.len()));
    input.write_all(frame.as_bytes()).unwrap();
    input.flush().unwrap();
    response.clear();
    output.read_line(&mut response).unwrap();
    let response: Value = serde_json::from_str(&response).unwrap();
    assert_eq!(response["request_id"], 22);
    assert_eq!(response["overlaps"], true);
    drop(input);
    assert!(child.wait().unwrap().success());
}
