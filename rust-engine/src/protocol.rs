//! One-request, one-response protocol. No filesystem or printer access.
use printer_app_r_geometry::booklet_creep::{self, CreepMode, CreepSettings, SlotSide};
use printer_app_r_geometry::booklet_imposition::{impose, ReadingDirection};
use printer_app_r_geometry::cutter_overlap::{self, CutterPiece};
use printer_app_r_geometry::{rectangles_overlap, Rect};
use serde::{Deserialize, Serialize};

pub const MAX_REQUEST_BYTES: u64 = 8192;
const VERSION: u32 = 1;
const MAX_SAFE_REQUEST_ID: u64 = 9_007_199_254_740_991;
const MAX_BATCH_ITEMS: usize = 64;

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct WireRect {
    x: f64,
    y: f64,
    width: f64,
    height: f64,
}

impl From<WireRect> for Rect {
    fn from(value: WireRect) -> Self {
        Self {
            x: value.x,
            y: value.y,
            width: value.width,
            height: value.height,
        }
    }
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Request {
    version: u32,
    request_id: u64,
    operation: String,
    left: WireRect,
    right: WireRect,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct WirePair {
    left: WireRect,
    right: WireRect,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct BatchRequest {
    version: u32,
    request_id: u64,
    operation: String,
    pairs: Vec<WirePair>,
}

#[derive(Deserialize)]
#[serde(untagged)]
enum WireRequest {
    Single(Request),
    Batch(BatchRequest),
}

#[derive(Serialize)]
struct BatchItem {
    ok: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    overlaps: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    error: Option<&'static str>,
}

#[derive(Serialize)]
struct Response {
    version: u32,
    request_id: Option<u64>,
    ok: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    overlaps: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none")]
    results: Option<Vec<BatchItem>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    error: Option<&'static str>,
}

fn failure(request_id: Option<u64>, error: &'static str) -> Response {
    Response {
        version: VERSION,
        request_id,
        ok: false,
        overlaps: None,
        results: None,
        error: Some(error),
    }
}

/// On any invalid geometry, report an error rather than a safe non-overlap.
pub fn process_request(bytes: &[u8]) -> String {
    if bytes.len() <= MAX_REQUEST_BYTES as usize {
        if let Ok(request) = serde_json::from_slice::<CutterRequest>(bytes) {
            return process_cutter(request);
        }
        if let Ok(request) = serde_json::from_slice::<CreepRequest>(bytes) {
            return process_creep(request);
        }
        if let Ok(request) = serde_json::from_slice::<BookletRequest>(bytes) {
            return process_booklet(request);
        }
    }
    let response = if bytes.len() > MAX_REQUEST_BYTES as usize {
        failure(None, "request_too_large")
    } else if let Ok(WireRequest::Single(request)) = serde_json::from_slice::<WireRequest>(bytes) {
        if request.request_id > MAX_SAFE_REQUEST_ID {
            failure(None, "invalid_request_id")
        } else if request.version != VERSION {
            failure(Some(request.request_id), "unsupported_version")
        } else if request.operation != "rectangles_overlap" {
            failure(Some(request.request_id), "unsupported_operation")
        } else {
            match rectangles_overlap(request.left.into(), request.right.into()) {
                Some(value) => Response {
                    version: VERSION,
                    request_id: Some(request.request_id),
                    ok: true,
                    overlaps: Some(value),
                    results: None,
                    error: None,
                },
                None => failure(Some(request.request_id), "invalid_geometry"),
            }
        }
    } else if let Ok(WireRequest::Batch(request)) = serde_json::from_slice::<WireRequest>(bytes) {
        if request.request_id > MAX_SAFE_REQUEST_ID {
            failure(None, "invalid_request_id")
        } else if request.version != VERSION {
            failure(Some(request.request_id), "unsupported_version")
        } else if request.operation != "rectangles_overlap_batch" {
            failure(Some(request.request_id), "unsupported_operation")
        } else if request.pairs.is_empty() || request.pairs.len() > MAX_BATCH_ITEMS {
            failure(Some(request.request_id), "invalid_batch_size")
        } else {
            let results = request
                .pairs
                .into_iter()
                .map(
                    |pair| match rectangles_overlap(pair.left.into(), pair.right.into()) {
                        Some(value) => BatchItem {
                            ok: true,
                            overlaps: Some(value),
                            error: None,
                        },
                        None => BatchItem {
                            ok: false,
                            overlaps: None,
                            error: Some("invalid_geometry"),
                        },
                    },
                )
                .collect();
            Response {
                version: VERSION,
                request_id: Some(request.request_id),
                ok: true,
                overlaps: None,
                results: Some(results),
                error: None,
            }
        }
    } else {
        failure(None, "invalid_request")
    };
    // The response only contains fixed literals, integers, booleans and null.
    serde_json::to_string(&response).expect("serializing fixed protocol response")
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct CutterWirePiece {
    #[serde(deserialize_with = "required_option")]
    sheet: Option<u32>,
    #[serde(deserialize_with = "required_option")]
    bounds: Option<WireRect>,
}

fn required_option<'de, D, T>(deserializer: D) -> Result<Option<T>, D::Error>
where
    D: serde::Deserializer<'de>,
    T: Deserialize<'de>,
{
    Option::<T>::deserialize(deserializer)
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct CutterRequest {
    version: u32,
    request_id: u64,
    operation: String,
    pieces: Vec<CutterWirePiece>,
}

fn process_cutter(request: CutterRequest) -> String {
    let error = if request.request_id > MAX_SAFE_REQUEST_ID {
        Some("invalid_request_id")
    } else if request.version != VERSION {
        Some("unsupported_version")
    } else if request.operation != "cutter_overlaps" {
        Some("unsupported_operation")
    } else if request.pieces.len() > MAX_BATCH_ITEMS {
        Some("invalid_batch_size")
    } else {
        None
    };
    if let Some(code) = error {
        return serde_json::to_string(&failure(
            if code == "invalid_request_id" {
                None
            } else {
                Some(request.request_id)
            },
            code,
        ))
        .unwrap();
    }
    let pieces: Vec<CutterPiece> = request
        .pieces
        .into_iter()
        .map(|piece| CutterPiece {
            sheet: piece.sheet,
            bounds: piece.bounds.map(Into::into),
        })
        .collect();
    serde_json::json!({"version": VERSION, "request_id": request.request_id, "ok": true,
        "pairs": cutter_overlap::overlap_pairs(&pieces)})
    .to_string()
}

/// Creep is an experimental calculation only. No file or printer operations.
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct CreepRequest {
    version: u32,
    request_id: u64,
    operation: String,
    sheet_count: usize,
    enabled: bool,
    mode: String,
    measured_total_mm: f64,
    paper_caliper_mm: f64,
    calibration_multiplier: f64,
    manual_total_mm: f64,
}

fn process_creep(request: CreepRequest) -> String {
    let error = if request.request_id > MAX_SAFE_REQUEST_ID {
        Some("invalid_request_id")
    } else if request.version != VERSION {
        Some("unsupported_version")
    } else if request.operation != "booklet_creep" {
        Some("unsupported_operation")
    } else if request.sheet_count > 128 {
        Some("invalid_sheet_count")
    } else if !matches!(request.mode.as_str(), "automatic" | "manual" | "measured") {
        Some("invalid_creep_mode")
    } else {
        None
    };
    if let Some(code) = error {
        return serde_json::to_string(&failure(
            if code == "invalid_request_id" {
                None
            } else {
                Some(request.request_id)
            },
            code,
        ))
        .unwrap();
    }
    let mode = match request.mode.as_str() {
        "automatic" => CreepMode::Automatic,
        "manual" => CreepMode::Manual,
        _ => CreepMode::Measured,
    };
    let settings = CreepSettings {
        enabled: request.enabled,
        mode,
        measured_total_mm: request.measured_total_mm,
        paper_caliper_mm: request.paper_caliper_mm,
        calibration_multiplier: request.calibration_multiplier,
        manual_total_mm: request.manual_total_mm,
    };
    let count = request.sheet_count as f64;
    let shifts: Vec<[f64; 2]> = (0..request.sheet_count)
        .map(|index| {
            [
                booklet_creep::slot_translation(&settings, SlotSide::Left, index as f64, count),
                booklet_creep::slot_translation(&settings, SlotSide::Right, index as f64, count),
            ]
        })
        .collect();
    serde_json::json!({"version": VERSION, "request_id": request.request_id, "ok": true,
        "total_mm": booklet_creep::total_creep(&settings, count), "shifts_mm": shifts})
    .to_string()
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct BookletRequest {
    version: u32,
    request_id: u64,
    operation: String,
    page_count: usize,
    direction: String,
}

fn process_booklet(request: BookletRequest) -> String {
    let error = if request.request_id > MAX_SAFE_REQUEST_ID {
        Some("invalid_request_id")
    } else if request.version != VERSION {
        Some("unsupported_version")
    } else if request.operation != "booklet_impose" {
        Some("unsupported_operation")
    } else if request.page_count > 512 || request.page_count % 4 != 0 {
        Some("invalid_page_count")
    } else if request.direction != "ltr" && request.direction != "rtl" {
        Some("invalid_direction")
    } else {
        None
    };
    if let Some(code) = error {
        return serde_json::to_string(&failure(
            if code == "invalid_request_id" {
                None
            } else {
                Some(request.request_id)
            },
            code,
        ))
        .unwrap();
    }
    let pages: Vec<usize> = (1..=request.page_count).collect();
    let direction = if request.direction == "rtl" {
        ReadingDirection::RightToLeft
    } else {
        ReadingDirection::LeftToRight
    };
    let sheets = impose(&pages, direction).unwrap();
    let positions: Vec<[usize; 4]> = sheets
        .iter()
        .map(|sheet| {
            [
                sheet.front[0].page,
                sheet.front[1].page,
                sheet.back[0].page,
                sheet.back[1].page,
            ]
        })
        .collect();
    serde_json::json!({"version": VERSION, "request_id":request.request_id, "ok":true, "sheets":positions}).to_string()
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::{json, Value};

    fn request() -> Value {
        json!({ "version": 1, "request_id": 42, "operation": "rectangles_overlap",
            "left": {"x": 0, "y": 0, "width": 4, "height": 3},
            "right": {"x": 3, "y": 0, "width": 1, "height": 1} })
    }
    fn process(value: &Value) -> Value {
        serde_json::from_str(&process_request(value.to_string().as_bytes())).unwrap()
    }

    #[test]
    fn creep_is_bounded_and_rejects_invalid_requests() {
        let mut request = json!({"version": 1, "request_id": 9, "operation": "booklet_creep",
            "sheet_count": 3, "enabled": true, "mode": "manual", "measured_total_mm": 0,
            "paper_caliper_mm": 0, "calibration_multiplier": 1, "manual_total_mm": 2});
        assert_eq!(
            process(&request),
            json!({"version": 1, "request_id": 9, "ok": true,
            "total_mm": 2.0, "shifts_mm": [[0.0,-0.0],[1.0,-1.0],[2.0,-2.0]]})
        );
        request["manual_total_mm"] = json!(100);
        assert_eq!(process(&request)["total_mm"], 25.0);
        request["enabled"] = json!(false);
        assert_eq!(process(&request)["total_mm"], 0.0);
        request["sheet_count"] = json!(129);
        assert_eq!(process(&request)["error"], "invalid_sheet_count");
        request["sheet_count"] = json!(1);
        request["mode"] = json!("unknown");
        assert_eq!(process(&request)["error"], "invalid_creep_mode");
        request["unexpected"] = json!(true);
        assert_eq!(process(&request)["error"], "invalid_request");
    }

    #[test]
    fn successful_overlap_and_touching_edges() {
        assert_eq!(
            process(&request()),
            json!({"version": 1, "request_id": 42, "ok": true, "overlaps": true})
        );
        let mut value = request();
        value["right"]["x"] = json!(4);
        assert_eq!(process(&value)["overlaps"], false);
    }

    #[test]
    fn invalid_input_is_never_a_successful_non_overlap() {
        let mut value = request();
        value["left"]["width"] = json!(0);
        assert_eq!(process(&value)["error"], "invalid_geometry");
        value["left"]["width"] = json!(1);
        value["version"] = json!(2);
        assert_eq!(process(&value)["error"], "unsupported_version");
        value["version"] = json!(1);
        value["operation"] = json!("print");
        assert_eq!(process(&value)["error"], "unsupported_operation");
        value["unexpected"] = json!(true);
        assert_eq!(process(&value)["error"], "invalid_request");
        assert_eq!(
            serde_json::from_str::<Value>(&process_request(&vec![b' '; 8193])).unwrap()["error"],
            "request_too_large"
        );
        assert_eq!(
            serde_json::from_str::<Value>(&process_request(b"{broken")).unwrap()["error"],
            "invalid_request"
        );
        let mut overflow = request();
        overflow["left"]["x"] = json!(f64::MAX);
        overflow["left"]["width"] = json!(f64::MAX);
        assert_eq!(process(&overflow)["error"], "invalid_geometry");
    }

    #[test]
    fn unsafe_javascript_ids_are_rejected() {
        let mut value = request();
        value["request_id"] = json!(MAX_SAFE_REQUEST_ID + 1);
        let response = process(&value);
        assert_eq!(response["error"], "invalid_request_id");
        assert!(response["request_id"].is_null());
    }

    #[test]
    fn batch_preserves_order_and_reports_invalid_items() {
        let rect = json!({"x": 0, "y": 0, "width": 4, "height": 3});
        let batch = json!({"version": 1, "request_id": 23,
        "operation": "rectangles_overlap_batch", "pairs": [
            {"left": rect, "right": {"x": 3, "y": 0, "width": 1, "height": 1}},
            {"left": rect, "right": {"x": 4, "y": 0, "width": 1, "height": 1}},
            {"left": rect, "right": {"x": 1, "y": 0, "width": 0, "height": 1}}
        ]});
        assert_eq!(
            process(&batch),
            json!({"version": 1, "request_id": 23, "ok": true,
            "results": [{"ok": true, "overlaps": true}, {"ok": true, "overlaps": false},
                        {"ok": false, "error": "invalid_geometry"}]})
        );
    }

    #[test]
    fn batch_rejects_empty_oversized_and_unknown_fields() {
        let rect = json!({"x": 0, "y": 0, "width": 1, "height": 1});
        let pair = json!({"left": rect, "right": rect});
        let mut batch = json!({"version": 1, "request_id": 1,
            "operation": "rectangles_overlap_batch", "pairs": []});
        assert_eq!(process(&batch)["error"], "invalid_batch_size");
        batch["pairs"] = json!(vec![pair.clone(); MAX_BATCH_ITEMS]);
        assert_eq!(
            process(&batch)["results"].as_array().unwrap().len(),
            MAX_BATCH_ITEMS
        );
        batch["pairs"] = json!(vec![pair; MAX_BATCH_ITEMS + 1]);
        assert_eq!(process(&batch)["error"], "invalid_batch_size");
        batch["pairs"] = json!([{"left": rect, "right": rect, "extra": true}]);
        assert_eq!(process(&batch)["error"], "invalid_request");
    }
}
