/// Expand groups in their original order, retaining repeated ranges. The
/// renderer normalizes ECMAScript whitespace before sending this request.
pub fn page_groups(ranges: &str, count: usize) -> Option<Vec<Vec<usize>>> {
    const MAX_PAGES: usize = 200_000;
    if !(1..=MAX_PAGES).contains(&count) {
        return None;
    }
    if ranges.trim_matches(' ').is_empty() {
        return Some(vec![(0..count).collect()]);
    }
    let parse_page = |raw: &str| {
        let number = raw.trim_matches(' ');
        if number.is_empty() || !number.bytes().all(|byte| byte.is_ascii_digit()) {
            return None;
        }
        number
            .trim_start_matches('0')
            .parse::<usize>()
            .ok()
            .filter(|&page| page <= count)
    };
    let mut selected = 0;
    let mut groups = Vec::new();
    for range in ranges.split(',') {
        let (first, last) = range.split_once('-').unwrap_or((range, range));
        let (first, last) = (parse_page(first)?, parse_page(last)?);
        if last < first {
            return None;
        }
        selected += last - first + 1;
        if selected > MAX_PAGES {
            return None;
        }
        groups.push((first - 1..last).collect());
    }
    Some(groups)
}
