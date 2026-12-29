//! A compact plan for the right-hand pane. Keep branch costs distinct from
//! the cumulative cost used to simulate stopping at a particular step.
use crate::{
    craft::{CraftProjection, StepValue},
    data::currency,
    prices::format_exalts,
    theme::{ACCENT, DOWN, MUTED, TEXT, UP, heading},
    types::{Analysis, CraftStep, PriceSnapshot, ShoppingItem},
};
use egui::{Color32, RichText, Ui};

fn name(id: &str) -> &str {
    currency(id).map_or(id, |c| c.name.as_str())
}

fn amount(p: &PriceSnapshot, n: f64) -> String {
    format_exalts(n, p.divine_in_exalts)
}

fn detail(ui: &mut Ui, text: &str) {
    if !text.is_empty() {
        ui.label(RichText::new(text).size(12.5).color(MUTED));
    }
}

fn tag(ui: &mut Ui, text: &str, color: Color32) {
    ui.label(RichText::new(text).monospace().size(12.).color(color));
}

fn result(ui: &mut Ui, v: &StepValue, p: &PriceSnapshot, label: &str, best: bool) {
    let Some(sell) = v.expected_sell_exalts else {
        return;
    };
    ui.horizontal_wrapped(|ui| {
        tag(
            ui,
            &format!("{label} ~{}", amount(p, sell)),
            if best { ACCENT } else { TEXT },
        );
        if let Some(gain) = v.expected_profit_exalts {
            let (sign, color) = if gain > 0. {
                ("+", UP)
            } else if gain < 0. {
                ("-", DOWN)
            } else {
                ("", MUTED)
            };
            ui.label(
                RichText::new(format!("P/L {sign}{}", amount(p, gain.abs())))
                    .monospace()
                    .color(color),
            )
            .on_hover_text("Average sale price less crafting costs and the value of selling now.");
        }
    });
    if let (Some(low), Some(high)) = (v.worst_case_exalts, v.best_case_exalts) {
        detail(
            ui,
            &format!("Simulated range {} – {}", amount(p, low), amount(p, high)),
        );
    }
}

fn step(
    ui: &mut Ui,
    i: usize,
    s: &CraftStep,
    p: &PriceSnapshot,
    projection: Option<&CraftProjection>,
) {
    let avoid = s.branch == "avoid";
    let value = projection.and_then(|c| c.steps.get(i)).filter(|_| !avoid);
    let best_stop = projection.and_then(|c| c.best_stop_index);
    let best = best_stop == Some(i);
    let loses = best_stop.is_some_and(|b| i > b)
        && value.is_some_and(|v| v.kind != "finishing" && v.worth_it == Some(false));
    ui.separator();
    let title = RichText::new(format!("{:02}   {}", i + 1, s.title)).strong();
    ui.label(if avoid {
        title.strikethrough().color(DOWN)
    } else if best {
        title.color(ACCENT)
    } else if loses {
        title.color(MUTED)
    } else {
        title
    });
    ui.horizontal_wrapped(|ui| {
        if best {
            tag(ui, "BEST STOP", ACCENT);
        }
        match s.branch.as_str() {
            "avoid" => tag(ui, "AVOID", DOWN),
            "alternative" => tag(ui, "ALTERNATIVE", ACCENT),
            "optional" => tag(ui, "OPTIONAL", MUTED),
            _ => {}
        }
        match s.risk.as_str() {
            "high" => tag(ui, "HIGH RISK", DOWN),
            "medium" => tag(ui, "MEDIUM RISK", ACCENT),
            "low" => tag(ui, "LOW RISK", MUTED),
            _ => tag(ui, "NO RISK", MUTED),
        }
        if let Some(chance) = s.success_chance {
            tag(ui, &format!("{:.0}% CHANCE", chance * 100.), TEXT);
        }
        match value.map(|v| v.kind.as_str()) {
            Some("helper") => tag(ui, "PAIRED WITH NEXT", MUTED),
            Some("finishing") => tag(ui, "FINISHING", MUTED),
            _ => {}
        }
        if loses {
            tag(ui, "LOSES VALUE", DOWN);
        }
    });
    detail(ui, &s.why);
    if let Some(id) = s.currency.as_deref() {
        ui.horizontal_wrapped(|ui| {
            ui.label(name(id));
            if let Some(&price) = p.exalts.get(id) {
                tag(ui, &format!("{} each", amount(p, price)), MUTED);
            }
        });
    }
    if let Some(v) = value {
        if v.expected_sell_exalts.is_some() {
            tag(
                ui,
                &format!(
                    "Spent through this step  {}",
                    amount(p, v.cumulative_cost_exalts)
                ),
                MUTED,
            );
            result(ui, v, p, "Sell here", best);
        }
        detail(ui, &v.note);
    }
}

fn shopping(ui: &mut Ui, items: &[ShoppingItem], p: &PriceSnapshot) {
    if items.is_empty() {
        return;
    }
    ui.add_space(10.);
    heading(ui, "Shopping list");
    let mut required = 0.;
    let mut optional = 0.;
    let mut incomplete = false;
    for it in items {
        ui.horizontal_wrapped(|ui| {
            ui.strong(format!("{} × {}", it.count, name(&it.currency)));
            if it.optional {
                tag(ui, "OPTIONAL", MUTED);
            }
            if let Some(&price) = p.exalts.get(&it.currency) {
                let cost = price * f64::from(it.count);
                if it.optional {
                    optional += cost;
                } else {
                    required += cost;
                }
                tag(ui, &format!("{} each", amount(p, price)), MUTED);
                tag(ui, &amount(p, cost), TEXT);
            } else {
                incomplete = true;
                tag(ui, "UNPRICED", MUTED);
            }
        });
        detail(ui, &it.why);
        ui.separator();
    }
    ui.horizontal_wrapped(|ui| {
        tag(ui, &format!("Required  {}", amount(p, required)), ACCENT);
        if optional > 0. {
            tag(ui, &format!("Optional  +{}", amount(p, optional)), MUTED);
        }
    });
    if incomplete {
        detail(ui, "Totals exclude unpriced items.");
    }
}

pub fn show(ui: &mut Ui, a: &Analysis, p: &PriceSnapshot, projection: Option<&CraftProjection>) {
    ui.scope(|ui| {
        ui.spacing_mut().item_spacing.y = 4.;
        heading(ui, "Crafting plan");
        if a.steps.is_empty() {
            detail(ui, "No further crafting suggested.");
        } else {
            if let Some(c) = projection {
                tag(
                    ui,
                    &format!("Sell now  {}", amount(p, c.sell_now_exalts)),
                    TEXT,
                );
                if let Some(i) = c.best_stop_index
                    && let (Some(v), Some(s)) = (c.steps.get(i), a.steps.get(i))
                {
                    result(ui, v, p, &format!("Best stop · step {}", i + 1), true);
                    ui.label(&s.title);
                }
                ui.label(&c.summary);
                detail(
                    ui,
                    &format!(
                        "Estimates use {} simulated outcomes per step. Actual results vary.",
                        c.samples
                    ),
                );
            }
            for (i, s) in a.steps.iter().enumerate() {
                step(ui, i, s, p, projection);
            }
            let total = a
                .steps
                .iter()
                .filter(|s| matches!(s.branch.as_str(), "" | "main"))
                .filter_map(|s| p.exalts.get(s.currency.as_deref()?))
                .sum::<f64>();
            if total > 0. {
                ui.separator();
                tag(
                    ui,
                    &format!("Main steps · one use each  {}", amount(p, total)),
                    ACCENT,
                );
            }
            if p.is_fallback
                || a.steps.iter().any(|s| {
                    s.currency
                        .as_ref()
                        .is_some_and(|id| p.estimated_ids.contains(id))
                })
            {
                detail(ui, "Some costs use built-in price estimates.");
            }
        }
        shopping(ui, &a.shopping_list, p);
        if !a.target_mods.is_empty() {
            ui.add_space(10.);
            heading(ui, "Mods to aim for");
            for target in &a.target_mods {
                ui.horizontal_wrapped(|ui| {
                    tag(ui, &target.def.kind.to_uppercase(), MUTED);
                    tag(ui, &target.def.template, Color32::from_rgb(150, 150, 255));
                });
                detail(ui, &target.reason);
            }
        }
    });
}
