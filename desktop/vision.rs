//! Tooltip region detection, header colour classification and OCR contrast.
use image::{DynamicImage, GrayImage, Luma, Rgb, RgbImage, imageops};

/// Detect on a small preview, then crop the original to preserve the text.
pub fn prepare(image: &DynamicImage, binarize: bool) -> (GrayImage, Option<String>) {
    let (w, h) = (image.width(), image.height());
    if w == 0 || h == 0 {
        return (GrayImage::new(0, 0), None);
    }
    let preview = if w > 700 || h > 900 {
        image.thumbnail(700, 900).into_rgb8()
    } else {
        image.to_rgb8()
    };
    let cropped = if let Some(rect) = detect_panel(&preview) {
        let sx = w as f64 / preview.width() as f64;
        let sy = h as f64 / preview.height() as f64;
        let x = (rect.x as f64 * sx).floor() as u32;
        let y = (rect.y as f64 * sy).floor() as u32;
        let right = ((rect.x + rect.w) as f64 * sx).ceil() as u32;
        let bottom = ((rect.y + rect.h) as f64 * sy).ceil() as u32;
        Some(image.crop_imm(x, y, right.min(w) - x, bottom.min(h) - y))
    } else {
        None
    };
    let cropped = cropped.as_ref().unwrap_or(image);
    // Scale up small text by at most 3x, bounding both dimensions for tall photos.
    let width = cropped.width();
    let scale = (width.clamp(1800, 2700) as f64 / width as f64)
        .min(3.0)
        .min(4096.0 / cropped.height() as f64);
    let rgb = if scale == 1.0 {
        cropped.to_rgb8()
    } else {
        let size = |v: u32| ((v as f64 * scale).round() as u32).max(1);
        cropped
            .resize_exact(size(width), size(cropped.height()), imageops::Triangle)
            .into_rgb8()
    };
    let rarity = header_rarity(&rgb).map(String::from);
    (luminance(&rgb, binarize), rarity)
}

fn brightness(&Rgb([r, g, b]): &Rgb<u8>) -> u8 {
    r.max(g).max(b)
}

type Histogram = [usize; 256];

fn histogram(values: impl Iterator<Item = u8>) -> Histogram {
    let mut hist = [0; 256];
    for v in values {
        hist[v as usize] += 1;
    }
    hist
}

fn percentile(hist: &Histogram, q: f64) -> u8 {
    let target = hist.iter().sum::<usize>() as f64 * q;
    let mut total = 0;
    for (i, count) in hist.iter().enumerate() {
        total += count;
        if total as f64 >= target {
            return i as u8;
        }
    }
    255
}

/// The panel background is nearly neutral. Limit corrections for tinted photos.
fn white_balance(image: &RgbImage) -> [f64; 3] {
    let mut sums = [0.0_f64; 3];
    let mut n = 0;
    let step = (image.pixels().len() as f64 / 40000.0).sqrt().max(1.0) as usize;
    for y in (0..image.height()).step_by(step) {
        for x in (0..image.width()).step_by(step) {
            let pixel = image.get_pixel(x, y);
            if (12..=90).contains(&brightness(pixel)) {
                for (sum, v) in sums.iter_mut().zip(pixel.0) {
                    *sum += v as f64;
                }
                n += 1;
            }
        }
    }
    if n < 50 {
        return [1.0; 3];
    }
    let mean = sums.iter().sum::<f64>() / 3.0;
    sums.map(|v| (mean / v.max(1.0)).clamp(0.8, 1.25))
}

const RARITIES: [&str; 6] = ["Normal", "Magic", "Rare", "Unique", "Gem", "Currency"];

/// Hue in degrees, saturation and peak brightness form the colour vote.
fn vote([r, g, b]: [f64; 3]) -> Option<(usize, f64)> {
    let max = r.max(g).max(b);
    let d = max - r.min(g).min(b);
    let v = max / 255.0;
    if v < 0.25 {
        return None;
    }
    let s = d / max;
    if s < 0.13 {
        return Some((0, v));
    }
    let h = 60.0
        * if max == r {
            ((g - b) / d).rem_euclid(6.0)
        } else if max == g {
            (b - r) / d + 2.0
        } else {
            (r - g) / d + 4.0
        };
    let index = if (195.0..=290.0).contains(&h) && s >= 0.18 {
        1
    } else if (47.0..=80.0).contains(&h) && s >= 0.3 {
        2
    } else if (4.0..=36.0).contains(&h) && s >= 0.45 {
        3
    } else if (150.0..195.0).contains(&h) && s >= 0.3 {
        4
    } else if (20.0..=62.0).contains(&h) && s < 0.38 {
        5
    } else {
        return None;
    };
    Some((index, v))
}

fn header_rarity(image: &RgbImage) -> Option<&'static str> {
    // Ignore ornate edges and sample only the title, above the blue modifiers.
    let margin = image.width() / 8;
    let rows = (image.width() / 5).min(image.height() / 4).max(1);
    let pixels = || {
        image.rows().take(rows as usize).flat_map(|row| {
            row.skip(margin as usize)
                .take((image.width() - 2 * margin) as usize)
        })
    };
    let hist = histogram(pixels().map(brightness));
    let median = percentile(&hist, 0.5) as f64;
    let threshold = (median + (percentile(&hist, 0.995) as f64 - median) * 0.45)
        .max(70.0)
        .max(percentile(&hist, 0.8) as f64);
    let gains = white_balance(image);
    let mut samples = 0;
    let mut votes = [0.0_f64; 6];
    for pixel in pixels() {
        if (brightness(pixel) as f64) < threshold {
            continue;
        }
        samples += 1;
        if pixel.0.iter().all(|&v| v > 248) {
            continue;
        }
        let rgb = std::array::from_fn(|i| (pixel[i] as f64 * gains[i]).min(255.0));
        if let Some((index, weight)) = vote(rgb) {
            votes[index] += weight;
        }
    }
    let all: f64 = votes.iter().sum();
    if samples < 12 || all < samples as f64 * 0.2 {
        return None;
    }
    let coloured = all - votes[0];
    let best = (1..votes.len()).max_by(|&a, &b| votes[a].total_cmp(&votes[b]))?;
    let minimum = if best == 5 { 0.5 } else { 0.3 };
    if coloured / all >= minimum && votes[best] >= 0.7 * coloured {
        Some(RARITIES[best])
    } else if votes[0] / all >= 0.65 {
        Some(RARITIES[0])
    } else {
        None
    }
}

#[derive(Clone, Copy, Default, PartialEq, Debug)]
struct Rect {
    x: usize,
    y: usize,
    w: usize,
    h: usize,
}

/// Largest rectangle of occupied cells using a monotonic stack of column heights.
fn largest_rectangle(grid: &[bool], width: usize) -> Rect {
    let mut heights = vec![0; width + 1];
    let mut best = Rect::default();
    let mut stack: Vec<usize> = Vec::new();
    for (y, row) in grid.chunks_exact(width).enumerate() {
        for (height, filled) in heights.iter_mut().zip(row) {
            *height = if *filled { *height + 1 } else { 0 };
        }
        stack.clear();
        for x in 0..=width {
            while let Some(&top) = stack.last() {
                let h = heights[top];
                if h < heights[x] {
                    break;
                }
                stack.pop();
                let left = stack.last().map_or(0, |i| i + 1);
                if h * (x - left) > best.w * best.h {
                    best = Rect {
                        x: left,
                        y: y + 1 - h,
                        w: x - left,
                        h,
                    };
                }
            }
            stack.push(x);
        }
    }
    best
}

/// Return None when the panel covers almost the entire image or detection is uncertain.
fn detect_panel(image: &RgbImage) -> Option<Rect> {
    let (w, h) = (image.width() as usize, image.height() as usize);
    if w.min(h) < 16 {
        return None;
    }
    let hist = histogram(image.pixels().map(brightness));
    let threshold = percentile(&hist, 0.15).saturating_add(28).clamp(42, 85);
    let cell = ((w.min(h) + 35) / 70).max(3);
    let (gw, gh) = (w / cell, h / cell);
    let mut panel = vec![false; gw * gh];
    let mut bright = vec![0; gw * gh];
    for cy in 0..gh {
        for cx in 0..gw {
            let i = cy * gw + cx;
            let mut dark = 0;
            for y in cy * cell..(cy + 1) * cell {
                for x in cx * cell..(cx + 1) * cell {
                    let p = image.get_pixel(x as u32, y as u32);
                    let max = brightness(p);
                    if max < threshold && max - p[0].min(p[1]).min(p[2]) < 28 {
                        dark += 1;
                    } else if max > threshold + 60 {
                        bright[i] += 1;
                    }
                }
            }
            panel[i] = dark * 100 >= 45 * cell * cell;
        }
    }
    // Reconnect cells interrupted by text runs.
    let mut closed = panel.clone();
    for y in 1..gh - 1 {
        for x in 1..gw - 1 {
            let i = y * gw + x;
            if !panel[i] {
                let neighbours = [i - gw, i, i + gw]
                    .iter()
                    .flat_map(|&j| &panel[j - 1..=j + 1])
                    .filter(|&&v| v)
                    .count();
                closed[i] = neighbours >= 5 || (panel[i - gw] && panel[i + gw] && neighbours >= 4);
            }
        }
    }
    let best = largest_rectangle(&closed, gw);
    let cells = best.w * best.h;
    if best.w.min(best.h) < 4 || cells * 5 >= gw * gh * 4 {
        return None;
    }
    let mut lit = 0;
    let mut dark = 0;
    for y in best.y..best.y + best.h {
        for x in best.x..best.x + best.w {
            lit += bright[y * gw + x];
            dark += usize::from(panel[y * gw + x]);
        }
    }
    let fraction = lit as f64 / (cells * cell * cell) as f64;
    let aspect = best.h as f64 / best.w as f64;
    let coverage = cells as f64 / (gw * gh) as f64;
    let mut confidence = 40;
    confidence += if (0.015..=0.4).contains(&fraction) {
        25
    } else {
        -30
    };
    confidence += if (0.35..=5.0).contains(&aspect) {
        15
    } else {
        -20
    };
    if coverage >= 0.04 {
        confidence += 15;
    } else if coverage < 0.015 {
        confidence -= 30;
    }
    if 5 * dark > 3 * cells {
        confidence += 5;
    }
    if confidence < 70 {
        return None;
    }
    // Grow upward to include the tinted header, then pad all sides by one cell.
    let left = best.x * cell;
    let right = left + best.w * cell;
    let mut top = best.y * cell;
    let bottom = top + best.h * cell;
    let maximum = top.min(((right - left) as f64 * 0.22).round() as usize);
    for _ in 0..maximum {
        let count = (left..right)
            .filter(|&x| brightness(image.get_pixel(x as u32, (top - 1) as u32)) < threshold + 50)
            .count();
        if count * 10 < (right - left) * 3 {
            break;
        }
        top -= 1;
    }
    let x = left.saturating_sub(cell);
    let y = top.saturating_sub(cell);
    let rect = Rect {
        x,
        y,
        w: w.min(right + cell) - x,
        h: h.min(bottom + cell) - y,
    };
    (rect.w * rect.h * 100 < w * h * 85).then_some(rect)
}

fn luminance(rgb: &RgbImage, binarize: bool) -> GrayImage {
    let mut gray = GrayImage::from_fn(rgb.width(), rgb.height(), |x, y| {
        Luma([brightness(rgb.get_pixel(x, y))])
    });
    let mut hist = histogram(gray.iter().copied());
    if percentile(&hist, 0.5) < 128 {
        imageops::invert(&mut gray);
        hist.reverse();
    }
    let lo = percentile(&hist, 0.01);
    let hi = percentile(&hist, 0.99);
    // Avoid losing sparse text on an almost uniform background.
    if hi > lo {
        for p in gray.iter_mut() {
            *p = ((p.saturating_sub(lo) as f64 * 255.0) / (hi - lo) as f64).round() as u8;
        }
    }
    if binarize {
        let threshold = otsu(&histogram(gray.iter().copied()));
        for p in gray.iter_mut() {
            *p = if *p > threshold { 255 } else { 0 };
        }
    }
    gray
}

/// Choose the threshold maximizing the between-class variance.
fn otsu(hist: &Histogram) -> u8 {
    let total = hist.iter().sum::<usize>() as f64;
    let sum: f64 = hist
        .iter()
        .enumerate()
        .map(|(i, &v)| i as f64 * v as f64)
        .sum();
    let (mut count, mut partial, mut best, mut threshold) = (0.0, 0.0, 0.0, 127);
    for (i, &n) in hist.iter().enumerate() {
        count += n as f64;
        if count == 0.0 || count == total {
            continue;
        }
        partial += i as f64 * n as f64;
        let other = total - count;
        let variance = count * other * (partial / count - (sum - partial) / other).powi(2);
        if variance > best {
            best = variance;
            threshold = i as u8;
        }
    }
    threshold
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn header_colours_and_glare() {
        let palette = [
            [200, 200, 200],
            [136, 136, 255],
            [255, 255, 119],
            [175, 96, 37],
            [27, 162, 155],
            [170, 158, 130],
        ];
        for (rgb, name) in palette.into_iter().zip(RARITIES) {
            let image = RgbImage::from_fn(100, 120, |x, y| {
                Rgb(if y == 8 && (30..70).contains(&x) {
                    rgb
                } else {
                    [20; 3]
                })
            });
            assert_eq!(header_rarity(&image), Some(name));
        }
        assert_eq!(
            header_rarity(&RgbImage::from_pixel(100, 100, Rgb([255; 3]))),
            None
        );
    }

    #[test]
    fn detect_panel_and_keep_margin() {
        let rgb = RgbImage::from_fn(420, 350, |x, y| {
            let inside = (100..250).contains(&x) && (30..300).contains(&y);
            let text = (130..220).contains(&x) && y % 10 == 5;
            Rgb(if !inside {
                [160, 90, 40]
            } else if text {
                [200; 3]
            } else {
                [20; 3]
            })
        });
        let rect = detect_panel(&rgb).unwrap();
        assert_eq!(
            rect,
            Rect {
                x: 95,
                y: 25,
                w: 160,
                h: 280
            }
        );
        assert!(detect_panel(&RgbImage::new(100, 200)).is_none());
    }

    #[test]
    fn dark_background_becomes_white_and_coloured_text_black() {
        let rgb = RgbImage::from_fn(80, 100, |_, y| {
            Rgb(if y == 8 || y == 9 {
                [80, 80, 230]
            } else {
                [25; 3]
            })
        });
        for binary in [true, false] {
            let gray = luminance(&rgb, binary);
            assert_eq!(gray.get_pixel(0, 0)[0], 255);
            assert_eq!(gray.get_pixel(0, 9)[0], 0);
        }
    }
}
