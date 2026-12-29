use crate::{
    advisor,
    craft::{self, CraftProjection},
    craft_ui, data,
    intake::Intake,
    parser, prices, results,
    theme::*,
    types::*,
};
use egui::{RichText, Ui};

#[derive(Default)]
pub struct Appraise {
    intake: Intake,
    current: Option<(Analysis, Option<CraftProjection>)>,
    revision: u64,
    search: String,
}

fn evaluate(text: &str, p: &PriceSnapshot) -> (Analysis, Option<CraftProjection>) {
    let item = parser::parse_item_text(text);
    let mut a = advisor::analyze_item(&item);
    advisor::apply_price_awareness(&mut a, p);
    let projection = craft::project_craft_value(&a, p);
    if let Some(plan) = &projection
        && !item.corrupted
        && !item.mirrored
        && item.rarity != "Unique"
    {
        let fmt = |x| prices::format_exalts(x, p.divine_in_exalts);
        if plan.recommend_craft
            && matches!(a.verdict.as_str(), "sell-as-is" | "premium")
            && let Some(sale) = plan
                .recommend_stop_index
                .and_then(|i| plan.steps.get(i))
                .and_then(|s| s.expected_sell_exalts)
        {
            a.verdict = "craft".into();
            a.summary.push_str(&format!(
                " Crafting could bring the sale price to about {}. {}",
                fmt(sale),
                plan.summary
            ));
        } else if a.verdict == "craft"
            && !plan.recommend_craft
            && plan.sell_now_exalts > 0.
            && let Some(profit) = plan.expected_profit_exalts.filter(|n| *n < 0.)
        {
            a.summary.push_str(&format!(
                " Simulated crafts lose about {} on average at these prices.",
                fmt(-profit)
            ));
        }
    }
    (a, projection)
}

fn panel(ui: &mut Ui, content: impl FnOnce(&mut Ui)) {
    egui::Frame::new()
        .inner_margin(12)
        .fill(PANEL)
        .stroke((1., RULE))
        .show(ui, |ui| {
            ui.set_min_width(ui.available_width());
            content(ui)
        });
}

impl Appraise {
    fn reference(&mut self, ui: &mut Ui, p: &PriceSnapshot) {
        heading(ui, "Currency reference");
        ui.add(
            egui::TextEdit::singleline(&mut self.search)
                .hint_text("Filter by currency or effect")
                .desired_width(f32::INFINITY),
        );
        let query = self.search.trim().to_lowercase();
        ui.collapsing("Patch notes", |ui| {
            for note in data::currency_notes() {
                ui.label(note);
            }
        });
        for c in data::currencies() {
            if !query.is_empty()
                && !format!("{} {}", c.name, c.effect)
                    .to_lowercase()
                    .contains(&query)
            {
                continue;
            }
            let n = p.exalts.get(&c.id).copied().unwrap_or(c.approx_exalts);
            let approx = if p.is_fallback || p.estimated_ids.contains(&c.id) {
                "~"
            } else {
                ""
            };
            ui.horizontal(|ui| {
                ui.strong(&c.name);
                ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                    ui.label(
                        RichText::new(format!(
                            "{approx}{}",
                            prices::format_exalts(n, p.divine_in_exalts)
                        ))
                        .monospace()
                        .color(ACCENT),
                    );
                });
            });
            ui.colored_label(MUTED, &c.effect)
                .on_hover_text(c.notes.as_deref().unwrap_or(&c.role));
            ui.separator();
        }
    }
    pub fn show(&mut self, ui: &mut Ui, p: &PriceSnapshot, revision: u64) {
        if let Some(text) = self.intake.toolbar(ui) {
            self.current = (!text.trim().is_empty()).then(|| evaluate(&text, p));
        } else if self.revision != revision
            && let Some((a, _)) = &self.current
        {
            self.current = Some(evaluate(&a.item.raw_text, p));
        }
        self.revision = revision;
        let populated = self.current.is_some();
        egui::ScrollArea::vertical().id_salt(("appraise",populated)).show(ui,|ui|{
            if let Some((a,plan))=&self.current {
                if ui.available_width()>=1040. {
                    ui.columns(3,|cols|{
                        panel(&mut cols[0],|ui|{results::item(ui,a);ui.add_space(12.);self.intake.source(ui);});
                        panel(&mut cols[1],|ui|results::verdict(ui,a,p,plan.as_ref()));
                        panel(&mut cols[2],|ui|craft_ui::show(ui,a,p,plan.as_ref()));
                    });
                }else{
                    ui.columns(2,|cols|{
                        panel(&mut cols[0],|ui|{results::item(ui,a);self.intake.source(ui);});
                        panel(&mut cols[1],|ui|{results::verdict(ui,a,p,plan.as_ref());craft_ui::show(ui,a,p,plan.as_ref());});
                    });
                }
            }else{
                ui.columns(2,|cols|{
                    panel(&mut cols[0],|ui|{
                        self.intake.source(ui);
                        ui.add_space(14.);
                        heading(ui,"Appraisal guide");
                        ui.label("Use Example to inspect a rare ring, its modifier tiers and an estimated listing price.");
                        ui.label("After an appraisal, review crafting costs and compare similar listings on the official trade site.");
                        ui.colored_label(MUTED,"Prices and simulations are estimates. Check the league and data age before trading.");
                    });
                    panel(&mut cols[1],|ui|self.reference(ui,p));
                });
            }
        });
    }
}
