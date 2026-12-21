// Single-threaded module with one bounded input buffer shared with JS.
const CAPACITY: usize = 65536;
static mut INPUT: [f64; CAPACITY] = [0.0; CAPACITY];

#[no_mangle]
pub extern "C" fn input() -> *mut f64 {
    (&raw mut INPUT).cast()
}

fn upper_median(values: &mut [f64]) -> f64 {
    let middle = values.len() / 2;
    *values.select_nth_unstable_by(middle, f64::total_cmp).1
}

#[no_mangle]
pub extern "C" fn median(len: usize) -> f64 {
    if len == 0 || len > CAPACITY {
        return f64::NAN;
    }
    // SAFETY: only exported to a non-shared wasm instance. No imports,
    // callbacks or overlapping borrows while computing the median.
    upper_median(unsafe { std::slice::from_raw_parts_mut(input(), len) })
}

#[test]
fn matches_sorted_spacing_at_dispatch_boundaries() {
    for length in [512, 513, 4097, CAPACITY] {
        let mut values: Vec<f64> = (0..length)
            .map(|i| ((i * 37) % 119) as f64 / 8.0)
            .collect();
        let mut sorted = values.clone();
        sorted.sort_unstable_by(f64::total_cmp);
        assert_eq!(upper_median(&mut values), sorted[length / 2]);
    }
}

#[test]
fn selects_upper_middle() {
    assert_eq!(upper_median(&mut [4.5, 3.0, 1.0, 2.0]), 3.0);
    assert_eq!(upper_median(&mut [2.5, 1.0, 2.5]), 2.5);
    assert!(median(CAPACITY + 1).is_nan());
}
