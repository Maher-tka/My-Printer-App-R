//! Experimental millimetre-based creep calculations; not connected to output or printing.

pub const MAX_CREEP_MM: f64 = 25.0;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum CreepMode {
    Measured,
    Automatic,
    Manual,
}

#[derive(Clone, Copy, Debug)]
pub struct CreepSettings {
    pub enabled: bool,
    pub mode: CreepMode,
    pub measured_total_mm: f64,
    pub paper_caliper_mm: f64,
    pub calibration_multiplier: f64,
    pub manual_total_mm: f64,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum SlotSide {
    Left,
    Right,
}

fn non_negative(value: f64) -> f64 {
    if value.is_finite() {
        value.max(0.0)
    } else {
        0.0
    }
}

fn clamp_creep(value: f64) -> f64 {
    non_negative(value).min(MAX_CREEP_MM)
}

/// Matches the existing TypeScript calculation, including unpadded page counts.
pub fn sheet_count(page_count: f64) -> f64 {
    (non_negative(page_count) / 4.0).ceil()
}

pub fn base_creep(sheet_count: f64, paper_caliper_mm: f64) -> f64 {
    let count = non_negative(sheet_count).floor();
    let caliper = non_negative(paper_caliper_mm);
    if count <= 1.0 || caliper == 0.0 {
        return 0.0;
    }
    non_negative((count - 1.0) * caliper)
}

pub fn estimated_total_creep(sheet_count: f64, paper_caliper_mm: f64, multiplier: f64) -> f64 {
    let multiplier = if multiplier.is_finite() && multiplier > 0.0 {
        multiplier
    } else {
        1.0
    };
    clamp_creep(base_creep(sheet_count, paper_caliper_mm) * multiplier)
}

pub fn total_creep(settings: &CreepSettings, sheet_count: f64) -> f64 {
    if !settings.enabled {
        return 0.0;
    }
    match settings.mode {
        CreepMode::Measured => clamp_creep(settings.measured_total_mm),
        CreepMode::Manual => clamp_creep(settings.manual_total_mm),
        CreepMode::Automatic => estimated_total_creep(
            sheet_count,
            settings.paper_caliper_mm,
            settings.calibration_multiplier,
        ),
    }
}

pub fn sheet_creep(sheet_index: f64, sheet_count: f64, total_mm: f64) -> f64 {
    let count = non_negative(sheet_count).floor();
    if count <= 1.0 {
        return 0.0;
    }
    let index = non_negative(sheet_index).floor().min(count - 1.0);
    clamp_creep(clamp_creep(total_mm) * (index / (count - 1.0)))
}

/// Left artwork moves right and right artwork moves left, toward the fold.
pub fn slot_translation(
    settings: &CreepSettings,
    side: SlotSide,
    sheet_index: f64,
    sheet_count: f64,
) -> f64 {
    if !settings.enabled {
        return 0.0;
    }
    let magnitude = sheet_creep(sheet_index, sheet_count, total_creep(settings, sheet_count));
    match side {
        SlotSide::Left => magnitude,
        SlotSide::Right => -magnitude,
    }
}
