#![cfg_attr(
    all(windows, not(debug_assertions), not(test)),
    windows_subsystem = "windows"
)]
mod appraise;
mod arb_ui;
mod craft_ui;
mod feeds;
mod intake;
mod market_ui;
mod ocr;
mod results;
mod theme;
#[cfg(any(windows, test))]
mod vision;

use egui::{Context, Key, RichText};
use poe2_appraiser::{
    advisor, arb, craft, data, exchange, history, market, parser, prices, refresh, trade, types,
};
use theme::*;

struct Desk {
    page: usize,
    feeds: feeds::Feeds,
    appraise: appraise::Appraise,
    market: market_ui::MarketUi,
    arb: arb_ui::ArbUi,
}

impl Desk {
    fn new(ctx: &Context, storage: Option<&dyn eframe::Storage>) -> Self {
        theme::install(ctx);
        Self {
            page: 0,
            feeds: feeds::Feeds::new(storage),
            appraise: Default::default(),
            market: Default::default(),
            arb: Default::default(),
        }
    }

    fn draw(&mut self, ctx: &Context) {
        self.feeds.update(ctx);
        let editing = ctx.wants_keyboard_input();
        for (index, (f, num)) in [
            (Key::F1, Key::Num1),
            (Key::F2, Key::Num2),
            (Key::F3, Key::Num3),
        ]
        .into_iter()
        .enumerate()
        {
            if ctx.input(|i| {
                i.key_pressed(f) || (!editing && i.modifiers.is_none() && i.key_pressed(num))
            }) {
                self.page = index;
            }
        }
        let p = &self.feeds.data.prices;
        egui::TopBottomPanel::top("desk").show(ctx, |ui| {
            ui.add_space(6.);
            ui.horizontal_wrapped(|ui| {
                ui.label(
                    RichText::new("POE2·APPRAISER")
                        .monospace()
                        .strong()
                        .size(16.)
                        .color(ACCENT),
                );
                ui.separator();
                for (idx, name) in ["F1  APPRAISE", "F2  MARKET", "F3  ARBITRAGE"]
                    .iter()
                    .enumerate()
                {
                    let active = self.page == idx;
                    let response = ui.selectable_label(
                        active,
                        RichText::new(*name)
                            .monospace()
                            .color(if active { ACCENT } else { TEXT }),
                    );
                    if response.clicked() {
                        self.page = idx;
                    }
                    if active {
                        ui.painter().hline(
                            response.rect.x_range(),
                            response.rect.bottom() + 3.,
                            (2., ACCENT),
                        );
                    }
                }
                ui.separator();
                ui.label(p.league.as_deref().unwrap_or("League unknown"));
                ui.label(
                    RichText::new(format!("1 div = {} ex", prices::divine_rate(p)))
                        .monospace()
                        .color(ACCENT),
                );
                let age = prices::price_age_hours(p);
                let (color, label) = match age {
                    Some(h) if h < 6. => (UP, format!("UPDATED {:.0}m AGO", h * 60.)),
                    Some(h) if h < 48. => (ACCENT, format!("STALE  {h:.0}h")),
                    Some(h) => (DOWN, format!("STALE  {:.0}d", h / 24.)),
                    None => (MUTED, "ESTIMATES".into()),
                };
                ui.label(RichText::new(label).monospace().color(color))
                    .on_hover_text(p.updated_at.as_deref().unwrap_or("No recent prices"));
            });
            ui.add_space(6.);
        });
        egui::TopBottomPanel::bottom("prices").show(ctx, |ui| {
            ui.horizontal_wrapped(|ui| {
                ui.colored_label(MUTED, &self.feeds.data.prices.source);
                ui.separator();
                if ui
                    .add_enabled(!self.feeds.busy(), egui::Button::new("Refresh now"))
                    .clicked()
                {
                    self.feeds.start(ctx);
                }
                ui.checkbox(&mut self.feeds.auto, "Auto-refresh");
                if self.feeds.busy() {
                    ui.spinner();
                } else if self.feeds.auto {
                    ui.colored_label(MUTED, self.feeds.countdown());
                }
                if !self.feeds.status.is_empty() {
                    ui.add(
                        egui::Label::new(RichText::new(&self.feeds.status).color(ACCENT))
                            .truncate(),
                    )
                    .on_hover_text(&self.feeds.status);
                }
            });
        });
        let data = &self.feeds.data;
        let rev = self.feeds.revision;
        egui::CentralPanel::default()
            .frame(egui::Frame::new().fill(BG).inner_margin(10))
            .show(ctx, |ui| {
                ui.push_id(self.page, |ui| match self.page {
                    1 => self.market.show(ui, &data.history, &data.prices, rev),
                    2 => self.arb.show(ui, &data.exchange, &data.prices, rev),
                    _ => self.appraise.show(ui, &data.prices, rev),
                });
            });
    }
}
impl eframe::App for Desk {
    fn update(&mut self, ctx: &Context, _: &mut eframe::Frame) {
        self.draw(ctx);
    }
    fn save(&mut self, storage: &mut dyn eframe::Storage) {
        self.feeds.save(storage);
    }
}

fn main() -> eframe::Result<()> {
    let mut viewport = egui::ViewportBuilder::default()
        .with_inner_size([1400., 880.])
        .with_min_inner_size([850., 580.]);
    if let Ok(icon) =
        eframe::icon_data::from_png_bytes(include_bytes!("../public/icons/icon-192.png"))
    {
        viewport = viewport.with_icon(icon);
    }
    eframe::run_native(
        "PoE2 Appraiser",
        eframe::NativeOptions {
            viewport,
            ..Default::default()
        },
        Box::new(|cc| Ok(Box::new(Desk::new(&cc.egui_ctx, cc.storage)))),
    )
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn desktop_renders_all_pages_offline() {
        let ctx = Context::default();
        let mut desk = Desk::new(&ctx, None);
        desk.feeds.auto = false;
        for width in [1400., 860.] {
            for (step, page) in [0, 0, 1, 2].into_iter().enumerate() {
                desk.page = page;
                let mut input = egui::RawInput {
                    screen_rect: Some(egui::Rect::from_min_size(
                        egui::Pos2::ZERO,
                        egui::vec2(width, 800.),
                    )),
                    ..Default::default()
                };
                if step == 1 {
                    input.events.push(egui::Event::Paste("Item Class: Rings\nRarity: Rare\nDoom Coil\nSapphire Ring\n--------\nItem Level: 78\n--------\n+72 to maximum Life\n+31% to Cold Resistance".into()));
                }
                let out = ctx.run(input, |ctx| desk.draw(ctx));
                assert!(out.shapes.len() > 20);
            }
        }
    }
}
