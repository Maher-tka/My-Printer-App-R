use serde::{Deserialize, Serialize};

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GridRequest {
    sheet_width_mm: f64,
    sheet_height_mm: f64,
    width_mm: f64,
    height_mm: f64,
    margin_mm: f64,
    gap_x_mm: f64,
    gap_y_mm: f64,
    epsilon: f64,
}

#[derive(Serialize)]
pub struct GridCounts {
    columns: usize,
    rows: usize,
}

pub fn grid_counts(input: &GridRequest) -> Option<GridCounts> {
    let GridRequest {
        sheet_width_mm,
        sheet_height_mm,
        width_mm,
        height_mm,
        margin_mm,
        gap_x_mm,
        gap_y_mm,
        epsilon,
    } = *input;
    if ![
        sheet_width_mm,
        sheet_height_mm,
        width_mm,
        height_mm,
        margin_mm,
        gap_x_mm,
        gap_y_mm,
        epsilon,
    ]
    .into_iter()
    .all(|n| n.is_finite() && n >= 0.0)
        || width_mm == 0.0
        || height_mm == 0.0
    {
        return None;
    }
    let count = |sheet: f64, size: f64, gap: f64| {
        ((sheet - 2.0 * margin_mm + gap + epsilon) / (size + gap))
            .floor()
            .max(0.0)
    };
    let columns = count(sheet_width_mm, width_mm, gap_x_mm);
    let rows = count(sheet_height_mm, height_mm, gap_y_mm);
    if columns > 2000.0 || rows > 2000.0 {
        return None;
    }
    Some(GridCounts {
        columns: columns as usize,
        rows: rows as usize,
    })
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Point {
    x_mm: f64,
    y_mm: f64,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CardGrid {
    columns: usize,
    rows: usize,
    left_mm: f64,
    top_mm: f64,
    slots: Vec<Point>,
}

pub fn card_grid(input: GridRequest) -> Option<CardGrid> {
    let GridCounts { columns, rows } = grid_counts(&input)?;
    let capacity = columns * rows;
    if capacity > 3000 {
        return None;
    }
    let used_width =
        columns as f64 * input.width_mm + columns.saturating_sub(1) as f64 * input.gap_x_mm;
    let used_height =
        rows as f64 * input.height_mm + rows.saturating_sub(1) as f64 * input.gap_y_mm;
    let left_mm = (input.sheet_width_mm - used_width) / 2.0;
    let top_mm = (input.sheet_height_mm - used_height) / 2.0;
    let slots = (0..capacity)
        .map(|index| Point {
            x_mm: left_mm + (index % columns) as f64 * (input.width_mm + input.gap_x_mm),
            y_mm: top_mm + (index / columns) as f64 * (input.height_mm + input.gap_y_mm),
        })
        .collect();
    Some(CardGrid {
        columns,
        rows,
        left_mm,
        top_mm,
        slots,
    })
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NumberSlotsRequest {
    sheet_width_mm: f64,
    sheet_height_mm: f64,
    ticket_width_mm: f64,
    ticket_height_mm: f64,
    gap_mm: f64,
    columns: usize,
    rows: usize,
    sheet_count: usize,
    sheet_index: usize,
    quantity: usize,
    start_number: u64,
    increment: u64,
    digits: usize,
    prefix: String,
    suffix: String,
    stack: bool,
    back: bool,
    long_edge: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NumberSlot {
    slot_index: usize,
    row: usize,
    column: usize,
    x_mm: f64,
    y_mm: f64,
    sequence_index: Option<usize>,
    number: Option<u64>,
    label: Option<String>,
}

pub fn number_slots(s: NumberSlotsRequest) -> Option<Vec<NumberSlot>> {
    let capacity = s.columns.checked_mul(s.rows)?;
    if capacity == 0
        || capacity > 10_000
        || s.sheet_count > 5_000
        || s.sheet_index >= s.sheet_count
        || s.quantity == 0
        || s.quantity > 100_000
        || !(1..=12).contains(&s.digits)
        || s.prefix.len() > 128
        || s.suffix.len() > 128
        || s.increment == 0
        || ![
            s.sheet_width_mm,
            s.sheet_height_mm,
            s.ticket_width_mm,
            s.ticket_height_mm,
            s.gap_mm,
        ]
        .into_iter()
        .all(|n| n.is_finite() && (0.0..=2000.0).contains(&n))
        || s.start_number
            .checked_add((s.quantity as u64 - 1).checked_mul(s.increment)?)?
            > 9_007_199_254_740_991
    {
        return None;
    }
    let origin_x = (s.sheet_width_mm
        - s.columns as f64 * s.ticket_width_mm
        - (s.columns - 1) as f64 * s.gap_mm)
        / 2.0;
    let origin_y =
        (s.sheet_height_mm - s.rows as f64 * s.ticket_height_mm - (s.rows - 1) as f64 * s.gap_mm)
            / 2.0;
    let horizontal_mirror = (s.sheet_height_mm >= s.sheet_width_mm) == s.long_edge;
    Some(
        (0..capacity)
            .map(|slot_index| {
                let front_column = slot_index % s.columns;
                let front_row = slot_index / s.columns;
                let column = if s.back && horizontal_mirror {
                    s.columns - 1 - front_column
                } else {
                    front_column
                };
                let row = if s.back && !horizontal_mirror {
                    s.rows - 1 - front_row
                } else {
                    front_row
                };
                let index = if s.stack {
                    slot_index * s.sheet_count + s.sheet_index
                } else {
                    s.sheet_index * capacity + slot_index
                };
                let sequence_index = (index < s.quantity).then_some(index);
                let number =
                    sequence_index.map(|index| s.start_number + index as u64 * s.increment);
                let label = number.map(|number| {
                    format!("{}{number:0width$}{}", s.prefix, s.suffix, width = s.digits)
                });
                NumberSlot {
                    slot_index,
                    row,
                    column,
                    x_mm: origin_x + column as f64 * (s.ticket_width_mm + s.gap_mm),
                    y_mm: origin_y + row as f64 * (s.ticket_height_mm + s.gap_mm),
                    sequence_index,
                    number,
                    label,
                }
            })
            .collect(),
    )
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CoverRequest {
    board_width_mm: f64,
    board_height_mm: f64,
    spine_width_mm: f64,
    left_band_width_mm: f64,
    right_band_width_mm: f64,
    paper_width_mm: f64,
    paper_height_mm: f64,
    safe_inset: f64,
    centered: bool,
    rtl: bool,
}

#[derive(Clone, Copy, Serialize)]
#[serde(rename_all = "camelCase")]
struct Zone {
    x_mm: f64,
    y_mm: f64,
    width_mm: f64,
    height_mm: f64,
}

impl Zone {
    fn inset(self, by: f64) -> Self {
        Self {
            x_mm: self.x_mm + by,
            y_mm: self.y_mm + by,
            width_mm: (self.width_mm - by * 2.0).max(0.0),
            height_mm: (self.height_mm - by * 2.0).max(0.0),
        }
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CoverGeometry {
    structure_width_mm: f64,
    structure_height_mm: f64,
    horizontal_margin_mm: f64,
    vertical_margin_mm: f64,
    left_board: Zone,
    right_board: Zone,
    left_band: Zone,
    right_band: Zone,
    spine: Zone,
    front: Zone,
    back: Zone,
    safe_back: Zone,
    safe_spine: Zone,
    safe_front: Zone,
}

pub fn cover_geometry(s: CoverRequest) -> Option<CoverGeometry> {
    let CoverRequest {
        board_width_mm,
        board_height_mm,
        spine_width_mm,
        left_band_width_mm,
        right_band_width_mm,
        paper_width_mm,
        paper_height_mm,
        safe_inset,
        centered,
        rtl,
    } = s;
    if ![
        board_width_mm,
        board_height_mm,
        spine_width_mm,
        left_band_width_mm,
        right_band_width_mm,
        paper_width_mm,
        paper_height_mm,
        safe_inset,
    ]
    .into_iter()
    .all(|n| n.is_finite() && (0.0..=1e7).contains(&n))
    {
        return None;
    }
    let structure_width_mm =
        board_width_mm + left_band_width_mm + spine_width_mm + right_band_width_mm + board_width_mm;
    let horizontal_margin_mm = if centered {
        (paper_width_mm - structure_width_mm) / 2.0
    } else {
        0.0
    };
    let vertical_margin_mm = if centered {
        (paper_height_mm - board_height_mm) / 2.0
    } else {
        0.0
    };
    let zone = |x_mm, width_mm| Zone {
        x_mm,
        y_mm: vertical_margin_mm,
        width_mm,
        height_mm: board_height_mm,
    };
    let left_board = zone(horizontal_margin_mm, board_width_mm);
    let left_band = zone(left_board.x_mm + left_board.width_mm, left_band_width_mm);
    let spine = zone(left_band.x_mm + left_band.width_mm, spine_width_mm);
    let right_band = zone(spine.x_mm + spine.width_mm, right_band_width_mm);
    let right_board = zone(right_band.x_mm + right_band.width_mm, board_width_mm);
    let (front, back) = if rtl {
        (left_board, right_board)
    } else {
        (right_board, left_board)
    };
    Some(CoverGeometry {
        structure_width_mm,
        structure_height_mm: board_height_mm,
        horizontal_margin_mm,
        vertical_margin_mm,
        left_board,
        right_board,
        left_band,
        right_band,
        spine,
        front,
        back,
        safe_back: back.inset(safe_inset),
        safe_front: front.inset(safe_inset),
        safe_spine: spine.inset(safe_inset.min((spine_width_mm / 4.0).max(1.0))),
    })
}
