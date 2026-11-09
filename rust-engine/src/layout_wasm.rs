use crate::booklet_creep::{sheet_creep, total_creep, CreepMode, CreepSettings};
use crate::booklet_imposition::{position_rows, ReadingDirection};
use crate::contour_offset::{round_offsets, RoundOffsetRequest};
use crate::contour_trace::trace_mask;
use crate::cutter_nesting::{nest, relocate, NestRequest, RelocateRequest};
use crate::cutter_overlap::{overlap_pairs_bounded, CutterPiece};
use crate::page_ranges::page_groups;
use crate::print_layout::{
    card_grid, cover_geometry, grid_counts, number_slots, CoverRequest, GridRequest,
    NumberSlotsRequest,
};
use serde::Deserialize;

const CAPACITY: usize = 2 * 1024 * 1024;
static mut BUFFER: [u8; CAPACITY] = [0; CAPACITY];

#[derive(Deserialize)]
#[serde(tag = "operation", content = "input", rename_all = "camelCase")]
enum Request {
    CutterNest(NestRequest),
    CutterCapacity(NestRequest),
    CutterRelocate(RelocateRequest),
    CutterOverlaps { pieces: Vec<CutterPiece> },
    GridCounts(GridRequest),
    CardGrid(GridRequest),
    NumberSlots(NumberSlotsRequest),
    CoverGeometry(CoverRequest),
    BookletPositions { count: usize, rtl: bool },
    PdfPages { ranges: String, count: usize },
    RoundOffsets(RoundOffsetRequest),
}

#[no_mangle]
pub extern "C" fn layout_capacity() -> usize {
    CAPACITY
}

#[no_mangle]
pub extern "C" fn layout_buffer() -> *mut u8 {
    std::ptr::addr_of_mut!(BUFFER).cast()
}

#[no_mangle]
pub extern "C" fn layout_creep_total(
    mode: u32,
    sheet_count: f64,
    measured: f64,
    manual: f64,
    caliper: f64,
    multiplier: f64,
) -> f64 {
    let mode = match mode {
        0 => CreepMode::Measured,
        1 => CreepMode::Automatic,
        2 => CreepMode::Manual,
        _ => return f64::NAN,
    };
    total_creep(
        &CreepSettings {
            enabled: true,
            mode,
            measured_total_mm: measured,
            manual_total_mm: manual,
            paper_caliper_mm: caliper,
            calibration_multiplier: multiplier,
        },
        sheet_count,
    )
}

#[no_mangle]
pub extern "C" fn layout_sheet_creep(sheet_index: f64, sheet_count: f64, total_mm: f64) -> f64 {
    sheet_creep(sheet_index, sheet_count, total_mm)
}

#[no_mangle]
pub extern "C" fn layout_rotated_bounds(
    center_x: f64,
    center_y: f64,
    width: f64,
    height: f64,
    cosine: f64,
    sine: f64,
) -> usize {
    let half_width = ((width * cosine).abs() + (height * sine).abs()) / 2.0;
    let half_height = ((width * sine).abs() + (height * cosine).abs()) / 2.0;
    let bounds = [
        center_x - half_width,
        center_y - half_height,
        center_x + half_width,
        center_y + half_height,
    ];
    if !bounds.into_iter().all(f64::is_finite) {
        return 0;
    }
    let output = unsafe { std::slice::from_raw_parts_mut(layout_buffer(), 32) };
    for (bytes, value) in output.chunks_exact_mut(8).zip(bounds) {
        bytes.copy_from_slice(&value.to_le_bytes());
    }
    output.len()
}

#[no_mangle]
pub extern "C" fn layout_trace_mask(width: usize, height: usize, threshold: f64) -> usize {
    let Some(length) = width
        .checked_mul(height)
        .filter(|&length| length <= CAPACITY)
    else {
        return 0;
    };
    // Trace owns its result before the same buffer is reused for packed vertices.
    let input = unsafe { std::slice::from_raw_parts(layout_buffer(), length) };
    let Some(paths) = trace_mask(input, width, height, threshold) else {
        return 0;
    };
    let count = 1 + paths.iter().map(|path| path.len() + 1).sum::<usize>();
    if count > CAPACITY / 4 {
        return 0;
    }
    let output = unsafe { std::slice::from_raw_parts_mut(layout_buffer(), count * 4) };
    let words = std::iter::once(paths.len() as u32).chain(
        paths
            .into_iter()
            .flat_map(|path| std::iter::once(path.len() as u32).chain(path)),
    );
    for (bytes, word) in output.chunks_exact_mut(4).zip(words) {
        bytes.copy_from_slice(&word.to_le_bytes());
    }
    output.len()
}

#[no_mangle]
pub extern "C" fn layout_run(length: usize) -> usize {
    if length == 0 || length > CAPACITY {
        return 0;
    }
    // This module's memory is private to one renderer. Calls and buffer copies
    // are synchronous, and parsed requests own their input before we write back.
    let input = unsafe { std::slice::from_raw_parts(layout_buffer(), length) };
    let Ok(request) = serde_json::from_slice::<Request>(input) else {
        return 0;
    };
    let output = match request {
        Request::CutterNest(request) => {
            nest(request).and_then(|result| serde_json::to_vec(&result).ok())
        }
        Request::CutterCapacity(request) => {
            nest(request).and_then(|result| serde_json::to_vec(&result.placements.len()).ok())
        }
        Request::CutterRelocate(request) => {
            relocate(request).and_then(|result| serde_json::to_vec(&result).ok())
        }
        Request::CutterOverlaps { pieces } if pieces.len() <= 5_000 => {
            overlap_pairs_bounded(&pieces, 100_000)
                .and_then(|result| serde_json::to_vec(&result).ok())
        }
        Request::GridCounts(request) => {
            grid_counts(&request).and_then(|result| serde_json::to_vec(&result).ok())
        }
        Request::CardGrid(request) => {
            card_grid(request).and_then(|result| serde_json::to_vec(&result).ok())
        }
        Request::NumberSlots(request) => {
            number_slots(request).and_then(|result| serde_json::to_vec(&result).ok())
        }
        Request::CoverGeometry(request) => {
            cover_geometry(request).and_then(|result| serde_json::to_vec(&result).ok())
        }
        Request::BookletPositions { count, rtl } if count <= 100_000 => {
            let direction = if rtl {
                ReadingDirection::RightToLeft
            } else {
                ReadingDirection::LeftToRight
            };
            position_rows(count, direction).and_then(|result| serde_json::to_vec(&result).ok())
        }
        Request::PdfPages { ranges, count } => {
            page_groups(&ranges, count).and_then(|result| serde_json::to_vec(&result).ok())
        }
        Request::RoundOffsets(request) => {
            round_offsets(request).and_then(|result| serde_json::to_vec(&result).ok())
        }
        _ => None,
    };
    let Some(output) = output.filter(|output| output.len() <= CAPACITY) else {
        return 0;
    };
    unsafe {
        std::ptr::copy_nonoverlapping(output.as_ptr(), layout_buffer(), output.len());
    }
    output.len()
}
