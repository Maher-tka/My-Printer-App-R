use serde::{Deserialize, Serialize};

const EPS: f64 = 1e-9;
const MAX_COPIES: usize = 5000;
const MAX_FREE_REGIONS: usize = 1024;
const PRUNING_BUDGET: usize = 20_000_000;

#[derive(Clone, Copy, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Bounds {
    x_cm: f64,
    y_cm: f64,
    width_cm: f64,
    height_cm: f64,
}

impl Bounds {
    fn valid(self) -> bool {
        self.width_cm >= 0.0
            && self.height_cm >= 0.0
            && [
                self.x_cm,
                self.y_cm,
                self.width_cm,
                self.height_cm,
                self.right(),
                self.bottom(),
            ]
            .into_iter()
            .all(f64::is_finite)
    }

    fn right(self) -> f64 {
        self.x_cm + self.width_cm
    }

    fn bottom(self) -> f64 {
        self.y_cm + self.height_cm
    }

    fn contains(self, other: Self) -> bool {
        other.x_cm >= self.x_cm - EPS
            && other.y_cm >= self.y_cm - EPS
            && other.right() <= self.right() + EPS
            && other.bottom() <= self.bottom() + EPS
    }
}

#[derive(Clone, Copy, Deserialize)]
pub struct OptionAtRotation {
    footprint: Bounds,
    rotation: u16,
}

#[derive(Deserialize)]
pub struct Run {
    options: Vec<OptionAtRotation>,
    copies: usize,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Retained {
    sheet_index: usize,
    bounds: Bounds,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NestRequest {
    safe_area: Bounds,
    spacing_cm: f64,
    grid_step: f64,
    runs: Vec<Run>,
    retained: Vec<Retained>,
    single_sheet: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Placement {
    run_index: usize,
    sheet_index: usize,
    x_cm: f64,
    y_cm: f64,
    rotation: u16,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NestResult {
    pub placements: Vec<Placement>,
    first_unplaced_run: Option<usize>,
}

pub fn nest(request: NestRequest) -> Option<NestResult> {
    let NestRequest {
        safe_area,
        spacing_cm,
        grid_step,
        runs,
        retained,
        single_sheet,
    } = request;
    if !safe_area.valid()
        || !spacing_cm.is_finite()
        || spacing_cm < 0.0
        || !grid_step.is_finite()
        || runs.len() > MAX_COPIES
        || retained.len() > MAX_COPIES
        || runs.iter().any(|run| {
            run.copies > MAX_COPIES + 1
                || run.options.is_empty()
                || run.options.len() > 2
                || run
                    .options
                    .iter()
                    .any(|option| !option.footprint.valid() || !matches!(option.rotation, 0 | 90))
        })
        || runs.iter().map(|run| run.copies).sum::<usize>() > MAX_COPIES + 1
        || retained
            .iter()
            .any(|entry| entry.sheet_index >= MAX_COPIES || !entry.bounds.valid())
    {
        return None;
    }
    let retained_sheets = retained
        .iter()
        .map(|entry| entry.sheet_index + 1)
        .max()
        .unwrap_or(1);
    let mut free_sheets = vec![vec![safe_area]; retained_sheets];
    let mut budget = PRUNING_BUDGET;
    for entry in retained {
        subtract(
            &mut free_sheets[entry.sheet_index],
            entry.bounds,
            spacing_cm,
            &mut budget,
        )?;
    }
    let mut result = NestResult {
        placements: Vec::new(),
        first_unplaced_run: None,
    };
    for (run_index, run) in runs.iter().enumerate() {
        for _ in 0..run.copies {
            let found = free_sheets.iter().enumerate().find_map(|(index, free)| {
                find(&run.options, free, safe_area, grid_step).map(|candidate| (index, candidate))
            });
            let (sheet_index, candidate) = if let Some(found) = found {
                found
            } else if let Some(candidate) = (!single_sheet)
                .then(|| find(&run.options, &[safe_area], safe_area, grid_step))
                .flatten()
            {
                free_sheets.push(vec![safe_area]);
                (free_sheets.len() - 1, candidate)
            } else {
                result.first_unplaced_run = Some(run_index);
                return Some(result);
            };
            let (bounds, rotation) = candidate;
            subtract(
                &mut free_sheets[sheet_index],
                bounds,
                spacing_cm,
                &mut budget,
            )?;
            result.placements.push(Placement {
                run_index,
                sheet_index,
                x_cm: bounds.x_cm,
                y_cm: bounds.y_cm,
                rotation,
            });
        }
    }
    Some(result)
}

fn find(
    options: &[OptionAtRotation],
    free: &[Bounds],
    safe: Bounds,
    step: f64,
) -> Option<(Bounds, u16)> {
    let snap = |position: f64, edge: f64| {
        if position <= edge + EPS {
            edge
        } else if step <= 0.0 {
            position
        } else {
            ((position - EPS) / step).ceil() * step
        }
    };
    let mut best: Option<(Bounds, u16)> = None;
    for region in free {
        let x_cm = snap(region.x_cm, safe.x_cm);
        let y_cm = snap(region.y_cm, safe.y_cm);
        for option in options {
            let candidate = Bounds {
                x_cm,
                y_cm,
                ..option.footprint
            };
            if candidate.right() > region.right() + EPS
                || candidate.bottom() > region.bottom() + EPS
            {
                continue;
            }
            if best.is_none_or(|(old, rotation)| {
                y_cm < old.y_cm - EPS
                    || ((y_cm - old.y_cm).abs() <= EPS
                        && (x_cm < old.x_cm - EPS
                            || ((x_cm - old.x_cm).abs() <= EPS && option.rotation < rotation)))
            }) {
                best = Some((candidate, option.rotation));
            }
        }
    }
    best
}

fn subtract(
    free: &mut Vec<Bounds>,
    bounds: Bounds,
    spacing: f64,
    budget: &mut usize,
) -> Option<()> {
    let left = bounds.x_cm - spacing;
    let right = bounds.right() + spacing;
    let top = bounds.y_cm - spacing;
    let bottom = bounds.bottom() + spacing;
    let mut next = Vec::new();
    for &region in free.iter() {
        let region_right = region.right();
        let region_bottom = region.bottom();
        if right <= region.x_cm + EPS
            || left >= region_right - EPS
            || bottom <= region.y_cm + EPS
            || top >= region_bottom - EPS
        {
            next.push(region);
            continue;
        }
        if left > region.x_cm + EPS {
            next.push(Bounds {
                width_cm: left - region.x_cm,
                ..region
            });
        }
        if right < region_right - EPS {
            next.push(Bounds {
                x_cm: right,
                width_cm: region_right - right,
                ..region
            });
        }
        if top > region.y_cm + EPS {
            next.push(Bounds {
                height_cm: top - region.y_cm,
                ..region
            });
        }
        if bottom < region_bottom - EPS {
            next.push(Bounds {
                y_cm: bottom,
                height_cm: region_bottom - bottom,
                ..region
            });
        }
    }
    if next.len() > MAX_FREE_REGIONS {
        return None;
    }
    *budget = budget.checked_sub(next.len() * next.len())?;
    free.clear();
    for (index, &region) in next.iter().enumerate() {
        if !next.iter().enumerate().any(|(other_index, &other)| {
            index != other_index
                && other.contains(region)
                && (other_index < index || !region.contains(other))
        }) {
            free.push(region);
        }
    }
    Some(())
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RelocateRequest {
    safe_area: Bounds,
    spacing_cm: f64,
    grid_step: Option<f64>,
    fixed: Vec<Bounds>,
    displaced: Vec<Bounds>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Origin {
    x_cm: f64,
    y_cm: f64,
}

pub fn relocate(request: RelocateRequest) -> Option<Vec<Origin>> {
    let RelocateRequest {
        safe_area,
        spacing_cm,
        grid_step,
        fixed,
        displaced,
    } = request;
    if !safe_area.valid()
        || !spacing_cm.is_finite()
        || spacing_cm < 0.0
        || grid_step.is_some_and(|step| !step.is_finite())
        || fixed.len() > MAX_COPIES
        || displaced.len() > MAX_COPIES
        || fixed.iter().chain(&displaced).any(|bounds| !bounds.valid())
    {
        return None;
    }
    let mut budget = PRUNING_BUDGET;
    let mut free = vec![safe_area];
    for bounds in fixed {
        subtract(&mut free, bounds, spacing_cm, &mut budget)?;
    }
    let mut relocated = Vec::new();
    for bounds in displaced {
        let mut best: Option<(f64, Bounds)> = None;
        for region in &free {
            let max_x = region.right() - bounds.width_cm;
            let max_y = region.bottom() - bounds.height_cm;
            if max_x < region.x_cm - EPS || max_y < region.y_cm - EPS {
                continue;
            }
            let (Some(x_cm), Some(y_cm)) = (
                nearest(bounds.x_cm, region.x_cm, max_x, safe_area.x_cm, grid_step),
                nearest(bounds.y_cm, region.y_cm, max_y, safe_area.y_cm, grid_step),
            ) else {
                continue;
            };
            let dx = x_cm - bounds.x_cm;
            let dy = y_cm - bounds.y_cm;
            let distance = dx * dx + dy * dy;
            if best.is_none_or(|(old_distance, _)| distance < old_distance - EPS) {
                best = Some((
                    distance,
                    Bounds {
                        x_cm,
                        y_cm,
                        ..bounds
                    },
                ));
            }
        }
        let (_, bounds) = best?;
        relocated.push(Origin {
            x_cm: bounds.x_cm,
            y_cm: bounds.y_cm,
        });
        subtract(&mut free, bounds, spacing_cm, &mut budget)?;
    }
    Some(relocated)
}

fn nearest(preferred: f64, min: f64, max: f64, edge: f64, grid_step: Option<f64>) -> Option<f64> {
    let clamped = preferred.max(min).min(max);
    let Some(step) = grid_step.map(|step| step.max(0.01)) else {
        return Some(clamped);
    };
    let units = clamped / step;
    let lower = units.floor();
    let nearest = if units - lower >= 0.5 {
        lower + 1.0
    } else {
        lower
    };
    [
        Some(nearest * step),
        Some(((min - EPS) / step).ceil() * step),
        Some(((max + EPS) / step).floor() * step),
        ((min - edge).abs() < EPS).then_some(edge),
    ]
    .into_iter()
    .flatten()
    .filter(|&n| n >= min - EPS && n <= max + EPS)
    .min_by(|a, b| (a - preferred).abs().total_cmp(&(b - preferred).abs()))
}
