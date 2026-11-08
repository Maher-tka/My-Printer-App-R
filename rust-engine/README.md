# Geometry experiment

This crate is not integrated into the application and cannot print. It contains
an initial rectangle-overlap experiment only, not the cutter nesting algorithm.
Rust and Cargo are now installed. The dependency-free geometry library was
compiled with `rustc` and its three tests passed, including the shared synthetic
fixture. After the dependencies were cached, `cargo test --offline` passed all
eight geometry, protocol and process tests. The worker remains disconnected
from the app; there is no performance claim or production-readiness claim.

From the project root, after creating `tmp/rust-manual`, the geometry-only check
is:

```powershell
rustc --edition=2021 --test rust-engine\src\lib.rs -o tmp\rust-manual\geometry-tests.exe
& .\tmp\rust-manual\geometry-tests.exe
```

`fixtures/rectangle-overlap.csv` is a shared set of 12 synthetic cases, including
touching edges, containment, invalid geometry and overflowing endpoints. Run
`node node_modules/tsx/dist/cli.mjs --tsconfig tsconfig.web.json rust-engine/fixtures/check-typescript.ts`
from the project root to check the cases against the existing TypeScript cutter.
The TypeScript fixture check and the direct Rust unit test both passed on the
current machine. The fixture documents differing results for invalid geometry;
the two implementations have not been fully integrated or compared end to end.

The return values intentionally differ for invalid geometry: TypeScript's
same-sheet overlap detection conservatively reports a collision, whereas the
prototype returns `None`. The overflow-endpoint fixture also documents a
divergence: the TypeScript check reports no collision while the Rust prototype
rejects the rectangle. A future bridge must handle invalid geometry explicitly;
`None` must never be silently interpreted as a safe non-overlap. Review these
differences before integrating this experiment into production.

## Experimental process protocol

An experimental `--stream` mode accepts newline-delimited JSON requests on
stdin and flushes one newline-delimited response per request, reusing the worker
to avoid starting a new process for each batch. Each frame uses the same 8,192
byte limit and versioned request format as one-shot mode. An oversized frame
receives an error and closes the worker. The calling application must still cap
output, validate each response, handle EOF, timeouts and cancellation, and
fall back safely on errors. It is not integrated into the app.

An early debug-mode synthetic benchmark (`node scripts/benchmark-rust-stream.mjs`)
on the current PC measured about 0.55 ms per 64-pair persistent request after
startup, versus about 0.0017 ms for an in-process JavaScript reference. The Rust
path includes JSON and IPC; the reference does not. These numbers do not prove
that Rust improves real-world app performance and should not determine production
integration without representative workloads and release-mode measurements.

The disconnected binary reads a single UTF-8 JSON request from standard input,
requiring EOF after the request, then emits one JSON response and exits. Request
input is capped at 8192 bytes, and oversized, invalid, or unsupported input
returns an error. The protocol does not access the filesystem, printers or the
network. Its only operation currently tests whether two valid rectangles overlap.

Example request:

```json
{"version":1,"request_id":42,"operation":"rectangles_overlap","left":{"x":0,"y":0,"width":4,"height":3},"right":{"x":3,"y":0,"width":1,"height":1}}
```

Successful response: `{"version":1,"request_id":42,"ok":true,"overlaps":true}`.
Failures have `ok:false` and a stable `error` code, with no `overlaps` result.
Invalid and overflowing geometry is an error, not a valid no-overlap result.
Unknown fields are rejected, and IDs must fit JavaScript's safe integer range.
Malformed and oversized requests have a null request ID. The caller must provide
timeouts, cancellation, result validation and a fallback before integration.

The protocol uses `serde` and `serde_json` for strict JSON parsing instead of a
handwritten parser. The binary and its tests compiled and passed offline once
the dependencies were cached. Caller timeouts, cancellation, result validation
and fallback must still be implemented before integration.
