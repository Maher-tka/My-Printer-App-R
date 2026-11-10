//! Geometry and layout kernels used by the desktop worker and renderer.

pub mod booklet_creep;
pub mod booklet_imposition;
pub mod contour_offset;
pub mod contour_trace;
pub mod cutter_nesting;
pub mod cutter_overlap;
#[cfg(target_arch = "wasm32")]
mod id_perspective;
#[cfg(target_arch = "wasm32")]
mod layout_wasm;
pub mod page_ranges;
pub mod print_layout;

#[derive(Clone, Copy, Debug, PartialEq, serde::Deserialize)]
pub struct Rect {
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
}

impl Rect {
    fn valid(self) -> bool {
        self.x.is_finite()
            && self.y.is_finite()
            && self.width.is_finite()
            && self.height.is_finite()
            && self.width > 0.0
            && self.height > 0.0
            && (self.x + self.width).is_finite()
            && (self.y + self.height).is_finite()
    }
}

/// Returns None for invalid rectangles. Touching edges do not overlap.
/// Compare against the production TypeScript implementation before use.
pub fn rectangles_overlap(left: Rect, right: Rect) -> Option<bool> {
    if !left.valid() || !right.valid() {
        return None;
    }
    Some(
        left.x < right.x + right.width
            && left.x + left.width > right.x
            && left.y < right.y + right.height
            && left.y + left.height > right.y,
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn overlap_and_touching_edges() {
        let first = Rect {
            x: 0.0,
            y: 0.0,
            width: 4.0,
            height: 3.0,
        };
        assert_eq!(
            rectangles_overlap(first, Rect { x: 3.0, ..first }),
            Some(true)
        );
        assert_eq!(
            rectangles_overlap(first, Rect { x: 4.0, ..first }),
            Some(false)
        );
    }

    #[test]
    fn rejects_invalid_and_overflowing_geometry() {
        let valid = Rect {
            x: 0.0,
            y: 0.0,
            width: 1.0,
            height: 1.0,
        };
        assert_eq!(
            rectangles_overlap(
                valid,
                Rect {
                    width: f64::NAN,
                    ..valid
                }
            ),
            None
        );
        assert_eq!(
            rectangles_overlap(
                valid,
                Rect {
                    width: 0.0,
                    ..valid
                }
            ),
            None
        );
        assert_eq!(
            rectangles_overlap(
                valid,
                Rect {
                    x: f64::MAX,
                    width: f64::MAX,
                    ..valid
                }
            ),
            None
        );
    }

    #[test]
    fn shared_comparison_fixture() {
        let fixture = include_str!("../fixtures/rectangle-overlap.csv");
        let mut cases = 0;
        for line in fixture
            .lines()
            .skip(1)
            .filter(|line| !line.trim().is_empty())
        {
            let columns: Vec<&str> = line.split(',').collect();
            assert_eq!(columns.len(), 11, "invalid fixture: {line}");
            let number = |index: usize| columns[index].parse::<f64>().unwrap();
            let left = Rect {
                x: number(1),
                y: number(2),
                width: number(3),
                height: number(4),
            };
            let right = Rect {
                x: number(5),
                y: number(6),
                width: number(7),
                height: number(8),
            };
            let expected = match columns[10] {
                "true" => Some(true),
                "false" => Some(false),
                "none" => None,
                _ => panic!("invalid expected value for {}", columns[0]),
            };
            assert_eq!(rectangles_overlap(left, right), expected, "{}", columns[0]);
            cases += 1;
        }
        assert!(cases >= 12);
    }
}
