//! Compare isolated Rust imposition with the existing synthetic TypeScript baseline.
use printer_app_r_geometry::booklet_imposition::{blanks_needed, impose, ReadingDirection};
use serde::Deserialize;

#[derive(Deserialize)]
struct Baseline {
    schema: String,
    version: u32,
    cases: Vec<Case>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Case {
    name: String,
    page_count: usize,
    direction: String,
    sheets: Vec<ExpectedSheet>,
}

#[derive(Deserialize)]
struct ExpectedSheet {
    front: [Option<usize>; 2],
    back: [Option<usize>; 2],
}

#[test]
fn page_order_matches_shared_ltr_rtl_and_blank_fixtures() {
    let fixture: Baseline =
        serde_json::from_str(include_str!("../../scripts/fixtures/booklet-baseline.json")).unwrap();
    assert_eq!(fixture.schema, "app-r-booklet-baseline");
    assert_eq!(fixture.version, 1);
    assert!(fixture.cases.len() >= 5);
    for case in fixture.cases {
        let direction = match case.direction.as_str() {
            "ltr" => ReadingDirection::LeftToRight,
            "rtl" => ReadingDirection::RightToLeft,
            other => panic!("unknown fixture direction {other}"),
        };
        let mut pages: Vec<Option<usize>> = (1..=case.page_count).map(Some).collect();
        pages.extend(std::iter::repeat(None).take(blanks_needed(pages.len())));
        let actual = impose(&pages, direction).unwrap();
        assert_eq!(actual.len(), case.sheets.len(), "{} sheet count", case.name);
        for (index, (sheet, expected)) in actual.iter().zip(case.sheets.iter()).enumerate() {
            assert_eq!(
                [sheet.front[0].page, sheet.front[1].page],
                expected.front,
                "{} front {}",
                case.name,
                index
            );
            assert_eq!(
                [sheet.back[0].page, sheet.back[1].page],
                expected.back,
                "{} back {}",
                case.name,
                index
            );
            assert_eq!(sheet.sheet_number, index + 1);
            assert_eq!(sheet.physical_sheet_index, index);
            assert_eq!(sheet.physical_sheet_count, actual.len());
        }
    }
}

#[test]
fn input_positions_and_explicit_blanks_are_preserved() {
    let pages = [
        Some("back"),
        None,
        Some("front"),
        Some("duplicate"),
        Some("duplicate"),
        None,
        Some("x"),
        Some("y"),
    ];
    for direction in [ReadingDirection::LeftToRight, ReadingDirection::RightToLeft] {
        let sheets = impose(&pages, direction).unwrap();
        let mut positions = Vec::new();
        for sheet in sheets {
            for slot in sheet.front.into_iter().chain(sheet.back) {
                assert_eq!(slot.page, pages[slot.page_number - 1]);
                positions.push(slot.page_number);
            }
        }
        positions.sort_unstable();
        assert_eq!(positions, (1..=pages.len()).collect::<Vec<_>>());
    }
}

#[test]
fn handles_empty_invalid_and_a_range_of_padded_counts() {
    assert!(impose::<u8>(&[], ReadingDirection::LeftToRight)
        .unwrap()
        .is_empty());
    assert_eq!(
        impose(&[1, 2, 3], ReadingDirection::LeftToRight).unwrap_err(),
        "Booklet page count must be divisible by 4."
    );
    for count in 0..=256 {
        let mut pages: Vec<Option<usize>> = (0..count).map(Some).collect();
        pages.extend(std::iter::repeat(None).take(blanks_needed(count)));
        for direction in [ReadingDirection::LeftToRight, ReadingDirection::RightToLeft] {
            let sheets = impose(&pages, direction).unwrap();
            assert_eq!(sheets.len() * 4, pages.len());
            let mut positions: Vec<usize> = sheets
                .into_iter()
                .flat_map(|sheet| sheet.front.into_iter().chain(sheet.back))
                .map(|slot| slot.page_number)
                .collect();
            positions.sort_unstable();
            assert_eq!(
                positions,
                (1..=pages.len()).collect::<Vec<_>>(),
                "count {count}"
            );
        }
    }
}
