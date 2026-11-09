//! Shared booklet page order for the renderer and PDF export worker.

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ReadingDirection {
    LeftToRight,
    RightToLeft,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Slot<T> {
    /// One-based position in the input sequence, including any padded blanks.
    pub page_number: usize,
    pub page: T,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Sheet<T> {
    pub sheet_number: usize,
    pub physical_sheet_index: usize,
    pub physical_sheet_count: usize,
    pub front: [Slot<T>; 2],
    pub back: [Slot<T>; 2],
}

/// Number of blanks needed to pad a nonnegative page count to a multiple of 4.
pub fn blanks_needed(page_count: usize) -> usize {
    (4 - page_count % 4) % 4
}

pub fn position_rows(page_count: usize, direction: ReadingDirection) -> Option<Vec<[usize; 4]>> {
    let pages: Vec<_> = (1..=page_count).collect();
    impose(&pages, direction).ok().map(|sheets| {
        sheets
            .into_iter()
            .map(|sheet| {
                [
                    sheet.front[0].page,
                    sheet.front[1].page,
                    sheet.back[0].page,
                    sheet.back[1].page,
                ]
            })
            .collect()
    })
}

/// Reorder an already padded list, matching the existing TypeScript contract.
/// This function does not insert pages, infer reading direction, or render output.
pub fn impose<T: Clone>(
    pages: &[T],
    direction: ReadingDirection,
) -> Result<Vec<Sheet<T>>, &'static str> {
    if pages.is_empty() {
        return Ok(Vec::new());
    }
    if pages.len() % 4 != 0 {
        return Err("Booklet page count must be divisible by 4.");
    }

    let sheet_count = pages.len() / 4;
    let mut sheets = Vec::with_capacity(sheet_count);
    let slot = |page_number: usize| Slot {
        page_number,
        page: pages[page_number - 1].clone(),
    };
    for index in 0..sheet_count {
        let outer_left = pages.len() - index * 2;
        let outer_right = 1 + index * 2;
        let inner_left = 2 + index * 2;
        let inner_right = pages.len() - 1 - index * 2;
        let (front, back) = match direction {
            ReadingDirection::LeftToRight => (
                [slot(outer_left), slot(outer_right)],
                [slot(inner_left), slot(inner_right)],
            ),
            ReadingDirection::RightToLeft => (
                [slot(outer_right), slot(outer_left)],
                [slot(inner_right), slot(inner_left)],
            ),
        };
        sheets.push(Sheet {
            sheet_number: index + 1,
            physical_sheet_index: index,
            physical_sheet_count: sheet_count,
            front,
            back,
        });
    }
    Ok(sheets)
}
