use std::collections::HashMap;

/// Vertices are packed as row-major indices on the (width + 1) lattice.
/// Preserve insertion order and the last outgoing edge at diagonal junctions.
pub fn trace_mask(
    mask: &[u8],
    width: usize,
    height: usize,
    threshold: f64,
) -> Option<Vec<Vec<u32>>> {
    const EDGE_LIMIT: usize = 350_000;
    if width == 0
        || height == 0
        || width.checked_mul(height)? != mask.len()
        || mask.len() > 2 * 1024 * 1024
        || !threshold.is_finite()
    {
        return None;
    }
    let stride = width + 1;
    let vertex = |x: usize, y: usize| (y * stride + x) as u32;
    let opaque = |x: usize, y: usize| f64::from(mask[y * width + x]) >= threshold;
    let mut edges: HashMap<u32, Vec<u32>> = HashMap::new();
    let mut starts = Vec::new();
    let mut edge_count = 0;
    let mut add = |from, to| {
        edges
            .entry(from)
            .or_insert_with(|| {
                starts.push(from);
                Vec::new()
            })
            .push(to);
        edge_count += 1;
        (edge_count <= EDGE_LIMIT).then_some(())
    };

    for y in 0..height {
        for x in 0..width {
            if !opaque(x, y) {
                continue;
            }
            let top_left = vertex(x, y);
            let top_right = vertex(x + 1, y);
            let bottom_right = vertex(x + 1, y + 1);
            let bottom_left = vertex(x, y + 1);
            if y == 0 || !opaque(x, y - 1) {
                add(top_left, top_right)?;
            }
            if x + 1 == width || !opaque(x + 1, y) {
                add(top_right, bottom_right)?;
            }
            if y + 1 == height || !opaque(x, y + 1) {
                add(bottom_right, bottom_left)?;
            }
            if x == 0 || !opaque(x - 1, y) {
                add(bottom_left, top_left)?;
            }
        }
    }

    let mut paths = Vec::new();
    for first in starts {
        while edges.contains_key(&first) {
            let mut path = vec![first];
            let mut current = first;
            while let Some(outgoing) = edges.get_mut(&current) {
                let next = outgoing.pop()?;
                if outgoing.is_empty() {
                    edges.remove(&current);
                }
                if next == first {
                    break;
                }
                path.push(next);
                current = next;
            }
            if path.len() >= 4 {
                paths.push(path);
            }
        }
    }
    Some(paths)
}
