//! Closed round polygon offsets adapted from Clipper 6.4.2.
//! Copyright Angus Johnson 2010–2017. Boost Software License 1.0.
//! See `../licenses/CLIPPER-BSL-1.0.txt`. The caller performs the same
//! Clipper positive-fill union on the resulting raw offset polygons.

use serde::{Deserialize, Serialize};

const POINT_LIMIT: usize = 120_000;

#[derive(Clone, Copy, Deserialize, Serialize, PartialEq)]
pub struct Point {
    #[serde(rename = "X")]
    x: i32,
    #[serde(rename = "Y")]
    y: i32,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RoundOffsetRequest {
    paths: Vec<Vec<Point>>,
    delta: f64,
    sine: f64,
    cosine: f64,
    steps_per_rad: f64,
}

pub fn round_offsets(input: RoundOffsetRequest) -> Option<Vec<Vec<Point>>> {
    let RoundOffsetRequest {
        mut paths,
        delta,
        sine,
        cosine,
        steps_per_rad,
    } = input;
    if !(1e-12..=1_000_000.0).contains(&delta)
        || !(-1.0..=1.0).contains(&sine)
        || !(-1.0..=1.0).contains(&cosine)
        || !(0.0..=20_000.0).contains(&steps_per_rad)
        || paths.iter().map(Vec::len).sum::<usize>() > POINT_LIMIT
        || paths
            .iter()
            .flatten()
            .any(|p| p.x.unsigned_abs() > 20_000_000 || p.y.unsigned_abs() > 20_000_000)
    {
        return None;
    }

    for path in &mut paths {
        while path.len() > 1 && path.first() == path.last() {
            path.pop();
        }
        path.dedup();
    }
    paths.retain(|path| path.len() >= 3);
    let lowest = paths
        .iter()
        .enumerate()
        .flat_map(|(index, path)| path.iter().map(move |p| (index, p)))
        .min_by_key(|(_, p)| (-p.y, p.x));
    if let Some((index, _)) = lowest {
        if signed_area_twice(&paths[index]) < 0 {
            for path in &mut paths {
                path.reverse();
            }
        }
    }

    let mut point_budget = POINT_LIMIT;
    paths
        .iter()
        .map(|path| {
            // The two image trace tools produce axis-aligned edges. Keep arbitrary
            // imported paths on Clipper's established path.
            let normals: Vec<_> = path
                .iter()
                .zip(path.iter().cycle().skip(1))
                .map(|(a, b)| {
                    let dx = f64::from(b.x - a.x);
                    let dy = f64::from(b.y - a.y);
                    if (dx == 0.0) == (dy == 0.0) {
                        return None;
                    }
                    let factor = 1.0 / (dx * dx + dy * dy).sqrt();
                    Some((dy * factor, -(dx * factor)))
                })
                .collect::<Option<_>>()?;
            let mut result = Vec::new();
            let mut previous = *normals.last()?;
            for (&point, &next) in path.iter().zip(&normals) {
                let cross = previous.0 * next.1 - next.0 * previous.1;
                let dot = previous.0 * next.0 + next.1 * previous.1;
                if (cross * delta).abs() < 1.0 && dot > 0.0 {
                    push_offset(&mut result, &mut point_budget, point, previous, delta)?;
                    continue;
                }
                if cross < 0.0 {
                    push_offset(&mut result, &mut point_budget, point, previous, delta)?;
                    point_budget = point_budget.checked_sub(1)?;
                    result.push(point);
                } else {
                    let angle = if dot < 0.0 {
                        std::f64::consts::PI
                    } else {
                        std::f64::consts::FRAC_PI_2
                    };
                    let steps = (steps_per_rad * angle).round().max(1.0) as usize;
                    let (mut x, mut y) = previous;
                    for _ in 0..steps {
                        push_offset(&mut result, &mut point_budget, point, (x, y), delta)?;
                        (x, y) = (x * cosine - sine * y, x * sine + y * cosine);
                    }
                }
                push_offset(&mut result, &mut point_budget, point, next, delta)?;
                previous = next;
            }
            Some(result)
        })
        .collect()
}

fn signed_area_twice(path: &[Point]) -> i128 {
    path.iter()
        .zip(path.iter().cycle().skip(1))
        .map(|(a, b)| i128::from(a.x) * i128::from(b.y) - i128::from(a.y) * i128::from(b.x))
        .sum()
}

fn push_offset(
    result: &mut Vec<Point>,
    budget: &mut usize,
    point: Point,
    normal: (f64, f64),
    delta: f64,
) -> Option<()> {
    let round = |n: f64| {
        let distance = (n.abs().fract() - 0.5).abs();
        // Close non-ties can round differently in the legacy JS runtime.
        (distance == 0.0 || distance >= 1e-9).then_some(n.round() as i32)
    };
    *budget = budget.checked_sub(1)?;
    result.push(Point {
        x: round(f64::from(point.x) + normal.0 * delta)?,
        y: round(f64::from(point.y) + normal.1 * delta)?,
    });
    Some(())
}
