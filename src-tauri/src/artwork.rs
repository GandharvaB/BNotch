use std::collections::{HashMap, VecDeque};
use std::sync::Mutex;

use image::GenericImageView;

const SAMPLE_GRID: u32 = 24;
const MEDIAN_CUT_DEPTH: u8 = 3; // 2^3 = 8 buckets
const MAX_CACHE_ENTRIES: usize = 64;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ArtworkPalette {
    pub dominant: String,
    pub accent: String,
}

#[derive(Debug, Clone, Copy)]
struct RgbPixel {
    r: u8,
    g: u8,
    b: u8,
}

#[derive(Debug, Clone)]
struct ColorBucket {
    r: u8,
    g: u8,
    b: u8,
    count: usize,
    saturation: f32,
    luminance: f32,
}

/// Thread-safe bounded cache mapping `track_id` -> extracted dominant/accent hex colors.
pub struct ArtworkPaletteCache {
    inner: Mutex<CacheInner>,
}

struct CacheInner {
    map: HashMap<String, ArtworkPalette>,
    order: VecDeque<String>,
    capacity: usize,
}

impl ArtworkPaletteCache {
    pub fn new(capacity: usize) -> Self {
        Self {
            inner: Mutex::new(CacheInner {
                map: HashMap::new(),
                order: VecDeque::new(),
                capacity: capacity.max(1),
            }),
        }
    }

    pub fn get_or_extract(&self, track_id: &str, bytes: &[u8]) -> Result<ArtworkPalette, String> {
        if let Ok(guard) = self.inner.lock() {
            if let Some(cached) = guard.map.get(track_id) {
                return Ok(cached.clone());
            }
        }

        let palette = extract_palette_from_bytes(bytes)?;

        if let Ok(mut guard) = self.inner.lock() {
            if !guard.map.contains_key(track_id) {
                if guard.order.len() >= guard.capacity {
                    if let Some(oldest) = guard.order.pop_front() {
                        guard.map.remove(&oldest);
                    }
                }
                guard.order.push_back(track_id.to_string());
                guard.map.insert(track_id.to_string(), palette.clone());
            }
        }

        Ok(palette)
    }

    pub fn get_cached(&self, track_id: &str) -> Option<ArtworkPalette> {
        self.inner
            .lock()
            .ok()
            .and_then(|g| g.map.get(track_id).cloned())
    }
}

impl Default for ArtworkPaletteCache {
    fn default() -> Self {
        Self::new(MAX_CACHE_ENTRIES)
    }
}

/// Decodes PNG/JPEG artwork bytes, downsamples onto a `24x24` grid, and extracts
/// dominant and contrasting accent hex colors via median-cut quantization.
pub fn extract_palette_from_bytes(bytes: &[u8]) -> Result<ArtworkPalette, String> {
    if bytes.is_empty() {
        return Err("artwork payload is empty".into());
    }

    let img = image::load_from_memory(bytes)
        .map_err(|e| format!("failed to decode artwork image: {e}"))?;
    let (w, h) = img.dimensions();
    if w == 0 || h == 0 {
        return Err("artwork has zero dimensions".into());
    }

    let step_x = (w / SAMPLE_GRID).max(1);
    let step_y = (h / SAMPLE_GRID).max(1);

    let mut samples = Vec::with_capacity((SAMPLE_GRID * SAMPLE_GRID) as usize);
    let mut y = 0;
    while y < h {
        let mut x = 0;
        while x < w {
            let px = img.get_pixel(x, y);
            if px[3] >= 32 {
                samples.push(RgbPixel {
                    r: px[0],
                    g: px[1],
                    b: px[2],
                });
            }
            x += step_x;
        }
        y += step_y;
    }

    if samples.is_empty() {
        return Ok(ArtworkPalette {
            dominant: "#181c26".into(),
            accent: "#5eead4".into(),
        });
    }

    let mut buckets = Vec::new();
    median_cut(&mut samples, MEDIAN_CUT_DEPTH, &mut buckets);
    Ok(select_dominant_and_accent(&buckets))
}

fn median_cut(pixels: &mut [RgbPixel], depth: u8, out: &mut Vec<ColorBucket>) {
    if pixels.is_empty() {
        return;
    }
    if depth == 0 || pixels.len() < 4 {
        out.push(summarize_bucket(pixels));
        return;
    }

    let (mut min_r, mut max_r) = (255u8, 0u8);
    let (mut min_g, mut max_g) = (255u8, 0u8);
    let (mut min_b, mut max_b) = (255u8, 0u8);
    for p in pixels.iter() {
        min_r = min_r.min(p.r);
        max_r = max_r.max(p.r);
        min_g = min_g.min(p.g);
        max_g = max_g.max(p.g);
        min_b = min_b.min(p.b);
        max_b = max_b.max(p.b);
    }

    let range_r = max_r - min_r;
    let range_g = max_g - min_g;
    let range_b = max_b - min_b;

    if range_r >= range_g && range_r >= range_b {
        pixels.sort_unstable_by_key(|p| p.r);
    } else if range_g >= range_r && range_g >= range_b {
        pixels.sort_unstable_by_key(|p| p.g);
    } else {
        pixels.sort_unstable_by_key(|p| p.b);
    }

    let mid = pixels.len() / 2;
    let (left, right) = pixels.split_at_mut(mid);
    median_cut(left, depth - 1, out);
    median_cut(right, depth - 1, out);
}

fn summarize_bucket(pixels: &[RgbPixel]) -> ColorBucket {
    let mut sum_r: u64 = 0;
    let mut sum_g: u64 = 0;
    let mut sum_b: u64 = 0;
    for p in pixels {
        sum_r += u64::from(p.r);
        sum_g += u64::from(p.g);
        sum_b += u64::from(p.b);
    }
    let count = pixels.len().max(1);
    let r = (sum_r / count as u64) as u8;
    let g = (sum_g / count as u64) as u8;
    let b = (sum_b / count as u64) as u8;

    let rf = f32::from(r) / 255.0;
    let gf = f32::from(g) / 255.0;
    let bf = f32::from(b) / 255.0;
    let max = rf.max(gf).max(bf);
    let min = rf.min(gf).min(bf);
    let saturation = if max > 0.0 { (max - min) / max } else { 0.0 };
    let luminance = 0.2126 * rf + 0.7152 * gf + 0.0722 * bf;

    ColorBucket {
        r,
        g,
        b,
        count,
        saturation,
        luminance,
    }
}

fn select_dominant_and_accent(buckets: &[ColorBucket]) -> ArtworkPalette {
    let dominant = buckets
        .iter()
        .max_by(|a, b| {
            let score_a = (a.count as f32) * (0.65 + a.saturation * 0.7);
            let score_b = (b.count as f32) * (0.65 + b.saturation * 0.7);
            score_a.total_cmp(&score_b)
        })
        .cloned()
        .unwrap_or(ColorBucket {
            r: 24,
            g: 28,
            b: 38,
            count: 1,
            saturation: 0.2,
            luminance: 0.1,
        });

    let accent = buckets
        .iter()
        .filter(|b| color_distance(&dominant, b) >= 55.0)
        .max_by(|a, b| {
            let score_a =
                (a.saturation * 2.0 + (1.0 - (a.luminance - 0.55).abs())) * (a.count as f32).sqrt();
            let score_b =
                (b.saturation * 2.0 + (1.0 - (b.luminance - 0.55).abs())) * (b.count as f32).sqrt();
            score_a.total_cmp(&score_b)
        })
        .cloned()
        .unwrap_or_else(|| boost_accent(&dominant));

    ArtworkPalette {
        dominant: format!("#{:02x}{:02x}{:02x}", dominant.r, dominant.g, dominant.b),
        accent: format!("#{:02x}{:02x}{:02x}", accent.r, accent.g, accent.b),
    }
}

fn color_distance(a: &ColorBucket, b: &ColorBucket) -> f32 {
    let dr = f32::from(a.r) - f32::from(b.r);
    let dg = f32::from(a.g) - f32::from(b.g);
    let db = f32::from(a.b) - f32::from(b.b);
    (dr * dr + dg * dg + db * db).sqrt()
}

fn boost_accent(base: &ColorBucket) -> ColorBucket {
    ColorBucket {
        r: base.r.saturating_add(56).max(88),
        g: base.g.saturating_add(72).max(120),
        b: base.b.saturating_add(88).max(150),
        ..*base
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use image::{ImageBuffer, ImageFormat, Rgba};
    use std::io::Cursor;

    fn encode_test_image(format: ImageFormat, top: [u8; 4], bottom: [u8; 4]) -> Vec<u8> {
        let mut buf: ImageBuffer<Rgba<u8>, Vec<u8>> = ImageBuffer::new(32, 32);
        for y in 0..32 {
            let px = if y < 22 { top } else { bottom };
            for x in 0..32 {
                buf.put_pixel(x, y, Rgba(px));
            }
        }
        let mut cursor = Cursor::new(Vec::new());
        let dyn_img = image::DynamicImage::ImageRgba8(buf);
        if format == ImageFormat::Jpeg {
            dyn_img
                .to_rgb8()
                .write_to(&mut cursor, ImageFormat::Jpeg)
                .expect("encode jpeg");
        } else {
            dyn_img
                .write_to(&mut cursor, format)
                .expect("encode png");
        }
        cursor.into_inner()
    }

    #[test]
    fn extracts_dominant_and_accent_from_png_fixture() {
        let bytes = encode_test_image(ImageFormat::Png, [20, 40, 200, 255], [240, 160, 20, 255]);
        let palette = extract_palette_from_bytes(&bytes).expect("extract png palette");
        assert!(palette.dominant.starts_with('#'));
        assert!(palette.accent.starts_with('#'));
        assert_ne!(palette.dominant, palette.accent);
    }

    #[test]
    fn extracts_palette_from_jpeg_fixture() {
        let bytes = encode_test_image(ImageFormat::Jpeg, [180, 30, 50, 255], [30, 210, 180, 255]);
        let palette = extract_palette_from_bytes(&bytes).expect("extract jpeg palette");
        assert_eq!(palette.dominant.len(), 7);
        assert_eq!(palette.accent.len(), 7);
    }

    #[test]
    fn caches_by_track_id_and_evicts_oldest() {
        let cache = ArtworkPaletteCache::new(2);
        let img1 = encode_test_image(ImageFormat::Png, [220, 20, 20, 255], [220, 20, 20, 255]);
        let img2 = encode_test_image(ImageFormat::Png, [20, 220, 20, 255], [20, 220, 20, 255]);
        let img3 = encode_test_image(ImageFormat::Png, [20, 20, 220, 255], [20, 20, 220, 255]);

        let p1 = cache.get_or_extract("t1", &img1).unwrap();
        // Second lookup hits cache even if bad bytes passed
        let p1_cached = cache.get_or_extract("t1", b"invalid").unwrap();
        assert_eq!(p1, p1_cached);

        let _ = cache.get_or_extract("t2", &img2).unwrap();
        let _ = cache.get_or_extract("t3", &img3).unwrap();
        assert!(cache.get_cached("t1").is_none());
        assert!(cache.get_cached("t2").is_some());
        assert!(cache.get_cached("t3").is_some());
    }
}
