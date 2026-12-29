//! Appraisal input. A new submission drops the previous scan's receiver so
//! a late OCR result cannot overwrite a newer item or undo Clear.
use crate::{
    ocr,
    theme::{ACCENT, DOWN, MUTED, PANEL, RULE, heading},
};
use arboard::Clipboard;
use egui::{ColorImage, Context, Event, Key, RichText, TextureHandle, Ui};
use image::{DynamicImage, RgbaImage};
use std::{
    path::PathBuf,
    sync::mpsc::{self, Receiver, TryRecvError},
};

const EXAMPLE: &str = "Item Class: Rings
Rarity: Rare
Doom Coil
Sapphire Ring
--------
Requires: Level 45
--------
Item Level: 79
--------
+20% to Cold Resistance (implicit)
--------
+72 to maximum Life
+32% to Fire Resistance
Adds 3 to 5 Physical Damage to Attacks
+14 to Dexterity";

fn looks_like_item(text: &str) -> bool {
    text.contains("--------")
        && text.lines().any(|line| {
            line.split_once(':').is_some_and(|(key, _)| {
                key.trim().eq_ignore_ascii_case("item class")
                    || key.trim().eq_ignore_ascii_case("rarity")
            })
        })
}

enum Scan {
    Preview(ColorImage),
    Done(Result<String, String>),
}

#[derive(Default)]
pub struct Intake {
    text: String,
    auto: bool,
    last_clip: String,
    preview: Option<TextureHandle>,
    scan: Option<Receiver<Scan>>,
    pending: Option<String>,
    error: Option<String>,
}

fn read_file(path: PathBuf) -> Result<DynamicImage, String> {
    let mut reader = image::ImageReader::open(path)
        .and_then(|r| r.with_guessed_format())
        .map_err(|e| format!("Could not open screenshot. {e}"))?;
    let mut limits = image::Limits::default();
    limits.max_image_width = Some(8192);
    limits.max_image_height = Some(8192);
    limits.max_alloc = Some(128 * 1024 * 1024);
    reader.limits(limits);
    reader
        .decode()
        .map_err(|e| format!("Try a cropped PNG or JPG screenshot. {e}"))
}

impl Intake {
    fn submit(&mut self, text: String) {
        self.scan = None;
        self.preview = None;
        self.error = None;
        self.text = text.replace("\r\n", "\n").replace('\r', "\n");
        self.pending = Some(self.text.clone());
    }

    fn screenshot(
        &mut self,
        ctx: &Context,
        load: impl FnOnce() -> Result<DynamicImage, String> + Send + 'static,
    ) {
        self.submit(String::new());
        let ctx = ctx.clone();
        let (tx, rx) = mpsc::channel();
        self.scan = Some(rx);
        std::thread::spawn(move || {
            let result = load().and_then(|image| {
                let thumb = image.thumbnail(900, 600).to_rgba8();
                let size = [thumb.width() as usize, thumb.height() as usize];
                let preview = ColorImage::from_rgba_unmultiplied(size, thumb.as_raw());
                tx.send(Scan::Preview(preview))
                    .map_err(|_| "Cancelled".to_owned())?;
                ctx.request_repaint();
                ocr::recognize(image)
            });
            let _ = tx.send(Scan::Done(result));
            ctx.request_repaint();
        });
    }

    fn poll(&mut self, ctx: &Context) {
        while let Some(rx) = &self.scan {
            match rx.try_recv() {
                Ok(Scan::Preview(image)) => {
                    self.preview =
                        Some(ctx.load_texture("item-preview", image, Default::default()));
                }
                Ok(Scan::Done(result)) => {
                    self.scan = None;
                    match result {
                        Ok(text) => {
                            self.text = text;
                            self.pending = Some(self.text.clone());
                        }
                        Err(msg) => self.error = Some(msg),
                    }
                }
                Err(TryRecvError::Empty) => break,
                Err(TryRecvError::Disconnected) => {
                    self.scan = None;
                    self.error = Some("Scan interrupted. Try pasting the item text.".into());
                }
            }
        }
    }

    fn auto_read(&mut self) {
        if let Ok(text) = Clipboard::new().and_then(|mut c| c.get_text()) {
            if text != self.last_clip && looks_like_item(&text) {
                self.last_clip = text.clone();
                self.submit(text);
            }
        }
    }

    fn paste(&mut self, ctx: &Context, image_only: bool) {
        let Ok(mut clipboard) = Clipboard::new() else {
            self.error = Some("Clipboard busy. Try pasting again.".into());
            return;
        };
        if let Ok(text) = clipboard.get_text() {
            // egui-winit has already sent Event::Paste for nonempty text.
            if !text.trim().is_empty() {
                if !image_only {
                    self.submit(text);
                }
                return;
            }
        }
        if let Ok(image) = clipboard.get_image() {
            let (w, h) = (image.width as u32, image.height as u32);
            let bytes = image.bytes.into_owned();
            self.screenshot(ctx, move || {
                RgbaImage::from_raw(w, h, bytes)
                    .map(DynamicImage::ImageRgba8)
                    .ok_or_else(|| "Could not read the clipboard image.".to_owned())
            });
        } else {
            self.error = Some("Copy an item or screenshot first.".into());
        }
    }

    fn input(&mut self, ctx: &Context) {
        self.poll(ctx);
        if self.auto && ctx.input(|i| i.events.contains(&Event::WindowFocused(true))) {
            self.auto_read();
        }
        if let Some(path) = ctx.input(|i| i.raw.dropped_files.first()?.path.clone()) {
            self.screenshot(ctx, move || read_file(path));
            return;
        }
        let editing = ctx.wants_keyboard_input();
        ctx.input_mut(|i| {
            i.events.retain(|e| {
                if let Event::Paste(text) = e {
                    if !editing || looks_like_item(text) {
                        self.submit(text.clone());
                        return false;
                    }
                }
                true
            });
        });
        // egui-winit consumes Ctrl+V down even when the clipboard has only
        // an image. The release still arrives as a normal key event.
        if ctx.input(|i| {
            i.events.iter().any(|e| {
                matches!(e, Event::Key {
            key: Key::V, pressed: false, modifiers, ..
        } if modifiers.command || modifiers.ctrl)
            })
        }) {
            self.paste(ctx, true);
        }
    }

    pub fn toolbar(&mut self, ui: &mut Ui) -> Option<String> {
        self.input(ui.ctx());
        let hover = ui.input(|i| !i.raw.hovered_files.is_empty());
        egui::Frame::new().fill(PANEL).inner_margin(10)
            .stroke((1.0, if hover { ACCENT } else { RULE }))
            .show(ui, |ui| {
                ui.set_min_width(ui.available_width());
                ui.horizontal_wrapped(|ui| {
                    if ui.button(RichText::new("Paste  Ctrl+V").color(ACCENT)).clicked() {
                        self.paste(ui.ctx(), false);
                    }
                    if ui.button("Open image").clicked() {
                        if let Some(path) = rfd::FileDialog::new()
                            .add_filter("Screenshots", &["png","jpg","jpeg","webp","bmp"]).pick_file() {
                            self.screenshot(ui.ctx(), move || read_file(path));
                        }
                    }
                    if ui.button("Example").clicked() {
                        self.submit(EXAMPLE.into());
                    }
                    if ui.button("Clear").clicked() {
                        self.submit(String::new());
                    }
                    ui.separator();
                    if ui.checkbox(&mut self.auto, "Auto-read on focus")
                        .on_hover_text("Read copied item text when you switch back to Appraise.")
                        .changed() && self.auto {
                        self.auto_read();
                    }
                    if self.scan.is_some() {
                        ui.spinner();
                        ui.colored_label(ACCENT, "Reading screenshot…");
                    }
                });
                if hover {
                    ui.colored_label(ACCENT, "Release to scan");
                } else {
                    ui.colored_label(MUTED, "Hover an item in game and press Ctrl+C, then paste here. You can also drop a screenshot for local OCR.");
                }
                if let Some(error) = &self.error {
                    ui.colored_label(DOWN, error);
                }
            });
        self.pending.take()
    }

    pub fn source(&mut self, ui: &mut Ui) {
        heading(ui, "SOURCE");
        if let Some(texture) = &self.preview {
            ui.add(egui::Image::new(texture).max_size(egui::vec2(ui.available_width(), 240.0)));
            ui.colored_label(
                MUTED,
                "Check the scanned modifiers and correct any misread values.",
            );
        }
        if self.scan.is_some() {
            return;
        }
        egui::ScrollArea::vertical()
            .id_salt("source-scroll")
            .max_height(300.0)
            .show(ui, |ui| {
                ui.add(
                    egui::TextEdit::multiline(&mut self.text)
                        .id_salt("item-source")
                        .font(egui::TextStyle::Monospace)
                        .desired_rows(12)
                        .desired_width(f32::INFINITY)
                        .hint_text("Paste or type item text here"),
                );
            });
        if ui
            .add_enabled(
                !self.text.trim().is_empty(),
                egui::Button::new("Appraise text"),
            )
            .clicked()
        {
            self.pending = Some(self.text.clone());
            self.error = None;
            ui.ctx().request_repaint();
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn auto_read_filters_other_text() {
        assert!(looks_like_item(EXAMPLE));
        assert!(!looks_like_item("not an item\n--------"));
        assert!(!looks_like_item("Rarity: Rare"));
    }

    #[test]
    fn clearing_drops_old_pending_results() {
        let mut intake = Intake::default();
        intake.submit(EXAMPLE.into());
        intake.submit(String::new());
        assert_eq!(intake.pending.as_deref(), Some(""));
        assert!(intake.text.is_empty());
    }
}
