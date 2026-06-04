//! Screen capture + QR decode.
//!
//! `capture_all()` grabs every monitor as an RGBA image tagged with its
//! physical origin. `decode_region()` then crops the selection (in physical
//! virtual-screen coordinates) out of whichever monitor contains it and decodes
//! the QR. Live capture grabs fresh frames at submit time; frozen mode reuses
//! frames captured when the overlay opened. Decoding uses rqrr's greyscale
//! callback so it stays decoupled from the `image` crate version.

use image::RgbaImage;
use xcap::Monitor;

use crate::error::{AppError, Result};

#[derive(Clone, Copy, Debug, serde::Deserialize)]
pub struct Region {
    pub x: i32,
    pub y: i32,
    pub width: u32,
    pub height: u32,
}

/// One monitor's pixels plus its physical origin in the virtual screen.
pub struct MonitorShot {
    pub origin_x: i32,
    pub origin_y: i32,
    pub width: u32,
    pub height: u32,
    pub image: RgbaImage,
}

/// Capture every monitor.
pub fn capture_all() -> Result<Vec<MonitorShot>> {
    let monitors = Monitor::all().map_err(|e| AppError::Capture(e.to_string()))?;
    let mut shots = Vec::new();
    for m in monitors {
        let origin_x = m.x().map_err(|e| AppError::Capture(e.to_string()))?;
        let origin_y = m.y().map_err(|e| AppError::Capture(e.to_string()))?;
        let image = m
            .capture_image()
            .map_err(|e| AppError::Capture(e.to_string()))?;
        shots.push(MonitorShot {
            origin_x,
            origin_y,
            width: image.width(),
            height: image.height(),
            image,
        });
    }
    if shots.is_empty() {
        return Err(AppError::Capture("no monitors found".into()));
    }
    Ok(shots)
}

fn contains(shot: &MonitorShot, x: i32, y: i32) -> bool {
    x >= shot.origin_x
        && y >= shot.origin_y
        && x < shot.origin_x + shot.width as i32
        && y < shot.origin_y + shot.height as i32
}

/// Find the shot whose bounds contain the point (for frozen-frame lookups).
pub fn shot_at<'a>(shots: &'a [MonitorShot], x: i32, y: i32) -> Option<&'a MonitorShot> {
    shots.iter().find(|s| contains(s, x, y))
}

/// Crop the region out of the containing monitor and decode the first
/// `otpauth://` QR inside it.
pub fn decode_region(shots: &[MonitorShot], region: Region) -> Result<String> {
    let shot = shot_at(shots, region.x, region.y)
        .or_else(|| shots.first())
        .ok_or_else(|| AppError::Capture("selection is not on any monitor".into()))?;
    let rel_x = (region.x - shot.origin_x).max(0) as u32;
    let rel_y = (region.y - shot.origin_y).max(0) as u32;
    let crop_w = region.width.min(shot.width.saturating_sub(rel_x)).max(1);
    let crop_h = region.height.min(shot.height.saturating_sub(rel_y)).max(1);
    let cropped = image::imageops::crop_imm(&shot.image, rel_x, rel_y, crop_w, crop_h).to_image();
    decode_qr(&cropped)
}

/// Decode the first `otpauth://` QR code found in an RGBA image.
pub fn decode_qr(img: &RgbaImage) -> Result<String> {
    let (w, h) = (img.width() as usize, img.height() as usize);
    let mut prepared = rqrr::PreparedImage::prepare_from_greyscale(w, h, |x, y| {
        let p = img.get_pixel(x as u32, y as u32).0;
        // Rec. 601 luma.
        ((u32::from(p[0]) * 299 + u32::from(p[1]) * 587 + u32::from(p[2]) * 114) / 1000) as u8
    });

    for grid in prepared.detect_grids() {
        if let Ok((_meta, content)) = grid.decode() {
            if content.starts_with("otpauth://") {
                return Ok(content);
            }
        }
    }
    Err(AppError::NoQr)
}
