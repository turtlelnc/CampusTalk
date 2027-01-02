//! Top-k counterexamples in groups with identical observations.
//! Only process-local item numbers cross the Wasm boundary. See docs/rust.md.

const MAX_ROWS: usize = 400;
const MAX_ITEMS: usize = 128;
const MAX_LABELS: usize = 4096;
const MAX_RESULTS: usize = 12;
// One dictionary size, then at most two counts per pair of rows and one length per row.
const MAX_WORDS: usize = 1 + MAX_ROWS * (2 + MAX_ITEMS);

#[derive(Debug, PartialEq, Eq)]
#[repr(i32)]
pub enum RankError {
    Malformed = -1,
    TooLarge = -2,
    InvalidLimit = -3,
}

// Lexicographic order is the TS stable sort by distance, then original traversal order.
pub type RankedPair = [u32; 4]; // distance, group, abnormal, normal

fn read(words: &mut &[u32]) -> Result<usize, RankError> {
    let (value, rest) = words.split_first().ok_or(RankError::Malformed)?;
    *words = rest;
    Ok(*value as usize)
}

/// Input starts with the number of distinct labels. Each group contains two
/// counts, followed by length-prefixed rows (abnormal first, then normal).
/// The row cap bounds the sum of the Cartesian products by 40,000.
pub fn rank(mut words: &[u32], limit: usize) -> Result<Vec<RankedPair>, RankError> {
    if !(1..=MAX_RESULTS).contains(&limit) {
        return Err(RankError::InvalidLimit);
    }
    if words.len() > MAX_WORDS {
        return Err(RankError::TooLarge);
    }
    let labels = read(&mut words)?;
    if labels > MAX_LABELS {
        return Err(RankError::TooLarge);
    }
    let width = labels.div_ceil(64).max(1);
    let mut best = Vec::<RankedPair>::with_capacity(limit + 1);
    let mut remaining = MAX_ROWS;
    let mut group = 0;
    while !words.is_empty() {
        let fail = read(&mut words)?;
        let pass = read(&mut words)?;
        if fail == 0 || pass == 0 {
            return Err(RankError::Malformed);
        }
        if fail > remaining || pass > remaining - fail {
            return Err(RankError::TooLarge);
        }
        remaining -= fail + pass;

        // Equal items, including duplicates within a single row, map to the same bit.
        let mut sets = vec![0_u64; (fail + pass) * width];
        for set in sets.chunks_exact_mut(width) {
            let count = read(&mut words)?;
            if count > MAX_ITEMS {
                return Err(RankError::TooLarge);
            }
            for _ in 0..count {
                let id = read(&mut words)?;
                if id >= labels {
                    return Err(RankError::Malformed);
                }
                set[id / 64] |= 1_u64 << (id % 64);
            }
        }
        let (abnormal, normal) = sets.split_at(fail * width);
        for (i, a) in abnormal.chunks_exact(width).enumerate() {
            for (j, b) in normal.chunks_exact(width).enumerate() {
                let distance = a.iter().zip(b).map(|(x, y)| (x ^ y).count_ones()).sum();
                if best.len() == limit && distance >= best[limit - 1][0] {
                    continue;
                }
                let pair = [distance, group, i as u32, j as u32];
                best.insert(best.partition_point(|p| p < &pair), pair);
                best.truncate(limit);
            }
        }
        group += 1;
    }
    Ok(best)
}

#[cfg(target_arch = "wasm32")]
mod wasm {
    use super::{MAX_WORDS, RankError, rank};
    use std::cell::RefCell;

    // Fixed, non-moving storage in one isolated, single-threaded instance.
    // No allocator ABI, callbacks, host pointers or imports.
    thread_local! {
        static BUFFER: RefCell<[u32; MAX_WORDS]> = const { RefCell::new([0; MAX_WORDS]) };
    }

    #[unsafe(no_mangle)]
    pub extern "C" fn abi_version() -> u32 {
        1
    }

    #[unsafe(no_mangle)]
    pub extern "C" fn batch_ptr() -> *mut u32 {
        BUFFER.with_borrow_mut(|buffer| buffer.as_mut_ptr())
    }

    #[unsafe(no_mangle)]
    pub extern "C" fn batch_capacity() -> usize {
        MAX_WORDS
    }

    /// On success overwrite the input with up to twelve four-word results.
    /// Negative return values are RankError discriminants. A trap is caught in JS.
    #[unsafe(no_mangle)]
    pub extern "C" fn rank_pairs(len: usize, limit: usize) -> i32 {
        BUFFER.with_borrow_mut(|buffer| {
            let Some(input) = buffer.get(..len) else {
                return RankError::TooLarge as i32;
            };
            match rank(input, limit) {
                Err(error) => error as i32,
                Ok(pairs) => {
                    for (row, pair) in buffer.as_chunks_mut::<4>().0.iter_mut().zip(&pairs) {
                        row.copy_from_slice(pair);
                    }
                    pairs.len() as i32
                }
            }
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn duplicates_do_not_increase_distance_and_ties_are_stable() {
        // First group {0, 64}, {0} vs {0}, {1}, second group {} vs {0}.
        let input = [65, 2, 2, 3, 0, 64, 64, 1, 0, 1, 0, 1, 1, 1, 1, 0, 1, 0];
        let expected = [
            [0, 0, 1, 0],
            [1, 0, 0, 0],
            [1, 1, 0, 0],
            [2, 0, 1, 1],
            [3, 0, 0, 1],
        ];
        for k in 1..=expected.len() {
            assert_eq!(rank(&input, k).unwrap(), &expected[..k]);
        }
        assert_eq!(rank(&[0], 1), Ok(vec![]));
    }

    #[test]
    fn largest_shape_is_bounded_and_returns_the_earliest_ties() {
        let mut words = vec![MAX_LABELS as u32];
        for _ in 0..MAX_ROWS / 2 {
            words.extend([1, 1]);
            for id in [0, MAX_LABELS - 1] {
                words.push(MAX_ITEMS as u32);
                words.extend(std::iter::repeat_n(id as u32, MAX_ITEMS));
            }
        }
        assert_eq!(words.len(), MAX_WORDS);
        let pairs = rank(&words, MAX_RESULTS).unwrap();
        assert_eq!(pairs.len(), MAX_RESULTS);
        assert_eq!(pairs.last(), Some(&[2, 11, 0, 0]));

        let mut dense = vec![0, 200, 200];
        dense.extend([0; MAX_ROWS]);
        assert_eq!(rank(&dense, 12).unwrap().last(), Some(&[0, 0, 0, 11]));
    }

    #[test]
    fn rejects_malformed_streams_and_caps_counts_before_arithmetic() {
        use RankError::*;
        for k in [0, 13, usize::MAX] {
            assert_eq!(rank(&[0], k), Err(InvalidLimit));
        }
        for data in [
            &[][..],
            &[1, 1],
            &[0, 0, 1],
            &[1, 1, 1, 1, 1, 0],
            &[1, 1, 1, 0],
        ] {
            assert_eq!(rank(data, 1), Err(Malformed));
        }
        for data in [
            &[4097][..],
            &[1, u32::MAX, 1],
            &[0, 201, 200],
            &[0, 1, 1, 0, 0, 1, 398],
            &[1, 1, 1, 129],
            &vec![0; MAX_WORDS + 1],
        ] {
            assert_eq!(rank(data, 1), Err(TooLarge));
        }
    }
}
