//! Compare experimental Rust creep calculations with shared TypeScript fixtures.
use printer_app_r_geometry::booklet_creep::{
    base_creep, estimated_total_creep, sheet_count, sheet_creep, slot_translation, total_creep,
    CreepMode, CreepSettings, SlotSide,
};
use serde::Deserialize;

#[derive(Deserialize)]
struct Baseline {
    schema: String,
    version: u32,
    cases: Vec<Case>,
}
#[derive(Deserialize)]
struct Case {
    name: String,
    creep: FixtureCreep,
    sheets: Vec<ExpectedSheet>,
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct FixtureCreep {
    enabled: bool,
    mode: String,
    measured_total_creep_mm: Option<f64>,
    paper_caliper_mm: Option<f64>,
    calibration_multiplier: Option<f64>,
    manual_total_creep_mm: Option<f64>,
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ExpectedSheet {
    left_shift_mm: f64,
    right_shift_mm: f64,
}

fn close(actual: f64, expected: f64) {
    assert!(
        (actual - expected).abs() < 1e-9,
        "expected {expected}, got {actual}"
    );
}

#[test]
fn matches_shared_type_script_booklet_fixtures() {
    let baseline: Baseline =
        serde_json::from_str(include_str!("../../scripts/fixtures/booklet-baseline.json")).unwrap();
    assert_eq!(baseline.schema, "app-r-booklet-baseline");
    assert_eq!(baseline.version, 1);
    assert!(baseline.cases.len() >= 5);
    for case in baseline.cases {
        let mode = match case.creep.mode.as_str() {
            "measured" => CreepMode::Measured,
            "automatic" => CreepMode::Automatic,
            "manual" => CreepMode::Manual,
            _ => panic!("unknown mode"),
        };
        let settings = CreepSettings {
            enabled: case.creep.enabled,
            mode,
            measured_total_mm: case.creep.measured_total_creep_mm.unwrap_or(0.0),
            paper_caliper_mm: case.creep.paper_caliper_mm.unwrap_or(0.0),
            calibration_multiplier: case.creep.calibration_multiplier.unwrap_or(1.0),
            manual_total_mm: case.creep.manual_total_creep_mm.unwrap_or(0.0),
        };
        let count = case.sheets.len() as f64;
        for (index, sheet) in case.sheets.iter().enumerate() {
            let left = slot_translation(&settings, SlotSide::Left, index as f64, count);
            let right = slot_translation(&settings, SlotSide::Right, index as f64, count);
            assert!(
                (left - sheet.left_shift_mm).abs() < 1e-9,
                "{} sheet {} left",
                case.name,
                index
            );
            assert!(
                (right - sheet.right_shift_mm).abs() < 1e-9,
                "{} sheet {} right",
                case.name,
                index
            );
        }
    }
}

#[test]
fn covers_existing_edge_and_normal_cases() {
    close(sheet_count(46.0), 12.0);
    close(sheet_count(f64::NAN), 0.0);
    close(base_creep(12.0, 0.105), 1.155);
    close(estimated_total_creep(12.0, 0.105, 1.0), 1.155);
    close(estimated_total_creep(12.0, 0.105, f64::NAN), 1.155);
    close(sheet_creep(5.0, 12.0, 1.1), 0.5);
    close(sheet_creep(f64::NAN, f64::NAN, f64::NAN), 0.0);
    close(sheet_creep(999.0, 12.0, 100.0), 25.0);
    let settings = CreepSettings {
        enabled: true,
        mode: CreepMode::Manual,
        measured_total_mm: 0.0,
        paper_caliper_mm: 0.0,
        calibration_multiplier: 1.0,
        manual_total_mm: 0.85,
    };
    close(total_creep(&settings, 12.0), 0.85);
    close(
        slot_translation(&settings, SlotSide::Left, 11.0, 12.0),
        0.85,
    );
    close(
        slot_translation(&settings, SlotSide::Right, 11.0, 12.0),
        -0.85,
    );
    close(
        total_creep(
            &CreepSettings {
                enabled: false,
                ..settings
            },
            12.0,
        ),
        0.0,
    );
}
