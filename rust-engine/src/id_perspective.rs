use std::cell::RefCell;

const MAX_SOURCE_PIXELS: usize = 2_200 * 2_200;
const MAX_OUTPUT_PIXELS: usize = 4_000_000;

thread_local! {
    static PIXELS: RefCell<Vec<u8>> = const { RefCell::new(Vec::new()) };
}

fn image_bytes(width: usize, height: usize, max_pixels: usize) -> Option<usize> {
    width
        .checked_mul(height)
        .filter(|pixels| (1..=max_pixels).contains(pixels))
        .map(|pixels| pixels * 4)
}

#[no_mangle]
pub extern "C" fn id_pixel_buffer(length: usize) -> *mut u8 {
    if !(1..=(MAX_SOURCE_PIXELS + MAX_OUTPUT_PIXELS) * 4).contains(&length) {
        return std::ptr::null_mut();
    }
    PIXELS.with(|pixels| {
        let mut pixels = pixels.borrow_mut();
        if length > pixels.len() {
            let additional = length - pixels.len();
            if pixels.try_reserve_exact(additional).is_err() {
                return std::ptr::null_mut();
            }
            pixels.resize(length, 0);
        }
        pixels.as_mut_ptr()
    })
}

#[no_mangle]
pub extern "C" fn id_rectify_pixels(
    width: usize,
    height: usize,
    out_width: usize,
    out_height: usize,
    a: f64,
    b: f64,
    c: f64,
    d: f64,
    e: f64,
    f: f64,
    g: f64,
    h: f64,
) -> usize {
    let Some(input_len) = image_bytes(width, height, MAX_SOURCE_PIXELS) else {
        return 0;
    };
    let Some(output_len) = image_bytes(out_width, out_height, MAX_OUTPUT_PIXELS) else {
        return 0;
    };
    if ![a, b, c, d, e, f, g, h].into_iter().all(f64::is_finite) {
        return 0;
    }

    PIXELS.with(|pixels| {
        let mut pixels = pixels.borrow_mut();
        let Some(job) = pixels.get_mut(..input_len + output_len) else {
            return 0;
        };
        let (input, output) = job.split_at_mut(input_len);
        let last_x = width - 1;
        let last_y = height - 1;
        for (y, row) in output.chunks_exact_mut(out_width * 4).enumerate() {
            let v = (y as f64 + 0.5) / out_height as f64;
            for (x, pixel) in row.chunks_exact_mut(4).enumerate() {
                let u = (x as f64 + 0.5) / out_width as f64;
                let denominator = g * u + h * v + 1.0;
                if denominator == 0.0 || !denominator.is_finite() {
                    return 0;
                }
                let sx = (((a * u + b * v + c) / denominator) * width as f64 - 0.5)
                    .clamp(0.0, last_x as f64);
                let sy = (((d * u + e * v + f) / denominator) * height as f64 - 0.5)
                    .clamp(0.0, last_y as f64);
                let x0 = sx as usize;
                let y0 = sy as usize;
                let x1 = last_x.min(x0 + 1);
                let y1 = last_y.min(y0 + 1);
                let tx = sx - x0 as f64;
                let ty = sy - y0 as f64;
                let p00 = (y0 * width + x0) * 4;
                let p10 = (y0 * width + x1) * 4;
                let p01 = (y1 * width + x0) * 4;
                let p11 = (y1 * width + x1) * 4;
                let w00 = (1.0 - tx) * (1.0 - ty) * input[p00 + 3] as f64 / 255.0;
                let w10 = tx * (1.0 - ty) * input[p10 + 3] as f64 / 255.0;
                let w01 = (1.0 - tx) * ty * input[p01 + 3] as f64 / 255.0;
                let w11 = tx * ty * input[p11 + 3] as f64 / 255.0;
                let white = 255.0 * (1.0 - w00 - w10 - w01 - w11);
                for channel in 0..3 {
                    // Uint8ClampedArray rounds halfway values to the nearest even byte.
                    pixel[channel] = (input[p00 + channel] as f64 * w00
                        + input[p10 + channel] as f64 * w10
                        + input[p01 + channel] as f64 * w01
                        + input[p11 + channel] as f64 * w11
                        + white)
                        .round_ties_even() as u8;
                }
                pixel[3] = 255;
            }
        }
        output_len
    })
}
