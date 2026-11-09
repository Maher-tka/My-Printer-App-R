//! Cutter preflight kernel. This module never accesses files or printers.
use crate::{rectangles_overlap, Rect};

/// The caller must validate the complete piece (including transforms) before passing
/// bounds. Use `None` for invalid geometry; it is treated as a collision.
/// An unknown sheet is a wildcard, matching the existing conservative behavior.
#[derive(Clone, Copy, Debug, serde::Deserialize)]
pub struct CutterPiece {
    pub sheet: Option<u32>,
    pub bounds: Option<Rect>,
}

/// Returns index pairs in input order. Invalid geometry never becomes a safe result.
pub fn overlap_pairs(pieces: &[CutterPiece]) -> Vec<[usize; 2]> {
    overlap_pairs_bounded(pieces, usize::MAX).expect("an allocated vector fits in usize")
}

pub fn overlap_pairs_bounded(pieces: &[CutterPiece], max_pairs: usize) -> Option<Vec<[usize; 2]>> {
    let mut result = Vec::new();
    for (i, left) in pieces.iter().enumerate() {
        for (j, right) in pieces.iter().enumerate().skip(i + 1) {
            if matches!((left.sheet, right.sheet), (Some(a), Some(b)) if a != b) {
                continue;
            }
            let collision = match (left.bounds, right.bounds) {
                (Some(a), Some(b)) => rectangles_overlap(a, b).unwrap_or(true),
                _ => true,
            };
            if collision {
                if result.len() == max_pairs {
                    return None;
                }
                result.push([i, j]);
            }
        }
    }
    Some(result)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sheet_isolation_invalid_geometry_and_touching_edges() {
        let rect = Rect {
            x: 0.0,
            y: 0.0,
            width: 2.0,
            height: 2.0,
        };
        let pieces = [
            CutterPiece {
                sheet: Some(0),
                bounds: Some(rect),
            },
            CutterPiece {
                sheet: Some(0),
                bounds: Some(Rect { x: 2.0, ..rect }),
            },
            CutterPiece {
                sheet: Some(1),
                bounds: Some(rect),
            },
            CutterPiece {
                sheet: None,
                bounds: None,
            },
            CutterPiece {
                sheet: Some(1),
                bounds: Some(Rect { x: 1.0, ..rect }),
            },
        ];
        assert_eq!(
            overlap_pairs(&pieces),
            vec![[0, 3], [1, 3], [2, 3], [2, 4], [3, 4]]
        );
    }
}
