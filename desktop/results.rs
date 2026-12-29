//! The item and verdict columns of the appraisal workspace.
use crate::{
    craft::CraftProjection,
    prices::{estimate_listing_price, format_exalts},
    theme::{ACCENT, DOWN, MUTED, RULE, TEXT, UP, heading},
    trade::{DEFAULT_LEAGUE, TradeBreadth, build_trade_url},
    types::{Analysis, ModAssessment, PriceSnapshot},
};
use egui::{Color32, RichText, Ui};

const MAGIC: Color32 = Color32::from_rgb(136, 136, 255);
const RARE: Color32 = Color32::from_rgb(217, 198, 80);

fn mono(s: impl Into<String>, color: Color32) -> RichText {
    RichText::new(s).monospace().color(color)
}

fn row(ui: &mut Ui, label: &str, value: impl Into<String>, color: Color32) {
    ui.horizontal_wrapped(|ui| {
        ui.colored_label(MUTED, label);
        ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
            ui.add(egui::Label::new(mono(value, color)).wrap());
        });
    });
}

fn gauge(ui: &mut Ui, width: f32, percent: f64, color: Color32) {
    let (mut rect, _) = ui.allocate_exact_size(egui::vec2(width, 4.), egui::Sense::hover());
    ui.painter().rect_filled(rect, 0., RULE);
    rect.set_width(rect.width() * (percent.clamp(0., 100.) as f32 / 100.));
    ui.painter().rect_filled(rect, 0., color);
}

pub fn item(ui: &mut Ui, a: &Analysis) {
    let it = &a.item;
    let color = match it.rarity.as_str() {
        "Magic" => MAGIC,
        "Rare" => RARE,
        "Unique" => Color32::from_rgb(192, 106, 43),
        _ => TEXT,
    };
    heading(ui, "Item");
    let name = it
        .name
        .as_deref()
        .or(it.base_type.as_deref())
        .unwrap_or("Unnamed item");
    ui.label(RichText::new(name).color(color).size(16.).strong());
    if let (Some(_), Some(base)) = (&it.name, &it.base_type) {
        ui.colored_label(color, base);
    }
    ui.separator();
    if it.item_class != "Unknown" {
        row(ui, "Class", &it.item_class, TEXT);
    }
    if it.rarity != "Unknown" {
        row(ui, "Rarity", &it.rarity, color);
    }
    if let Some(level) = it.item_level {
        row(ui, "Item level", level.to_string(), TEXT);
    }
    if let Some(q) = it.quality {
        row(ui, "Quality", format!("+{q}%"), TEXT);
    }
    if let Some(n) = it.sockets {
        row(ui, "Sockets", n.to_string(), TEXT);
    }
    if it.corrupted || it.mirrored || it.unidentified {
        ui.horizontal_wrapped(|ui| {
            for (active, label) in [
                (it.corrupted, "CORRUPTED"),
                (it.mirrored, "MIRRORED"),
                (it.unidentified, "UNIDENTIFIED"),
            ] {
                if active {
                    ui.label(mono(label, DOWN));
                }
            }
        });
    }
    if !it.implicits.is_empty() {
        ui.separator();
        for implicit in &it.implicits {
            ui.label(mono(format!("I   {}", implicit.text), MUTED));
        }
    }
    ui.separator();
    if a.mods.is_empty() {
        ui.colored_label(MUTED, "No explicit modifiers found.");
    } else {
        ui.label(mono("P prefix  ·  S suffix  ·  T1 best", MUTED).small());
        for m in &a.mods {
            ui.separator();
            modifier(ui, m);
        }
    }
    if !it.unparsed.is_empty() {
        ui.collapsing(
            format!("Unrecognized lines ({})", it.unparsed.len()),
            |ui| {
                for line in &it.unparsed {
                    ui.label(mono(line, MUTED));
                }
            },
        );
    }
}

fn modifier(ui: &mut Ui, m: &ModAssessment) {
    let parsed = &m.parsed;
    let kind = match parsed.kind.as_str() {
        "prefix" => "P",
        "suffix" => "S",
        "implicit" => "I",
        "rune" => "R",
        "enchant" => "E",
        _ => "?",
    };
    let color = match m.rating.as_str() {
        "great" => ACCENT,
        "good" => UP,
        "ok" => TEXT,
        _ => MUTED,
    };
    let tier = parsed.tier.map_or_else(|| "—".into(), |n| format!("T{n}"));
    ui.horizontal_top(|ui| {
        ui.label(mono(format!("{kind} {tier:<3}"), color))
            .on_hover_text(&parsed.kind);
        ui.add(egui::Label::new(mono(&parsed.text, MAGIC)).wrap());
    });
    ui.horizontal_wrapped(|ui| {
        ui.label(mono(m.rating.to_uppercase(), color).small());
        if let Some(roll) = m.roll_quality {
            let roll = roll.clamp(0., 100.);
            gauge(ui, 52., roll, color);
            ui.label(mono(format!("{roll:.0}%"), MUTED).small())
                .on_hover_text("Roll within this tier");
        }
        for (active, label, tone) in [
            (parsed.fractured, "Fractured", ACCENT),
            (parsed.desecrated, "Desecrated", DOWN),
            (parsed.corrupted, "Corrupted", DOWN),
        ] {
            if active {
                ui.colored_label(tone, label);
            }
        }
    });
    if !m.comment.is_empty() {
        ui.label(RichText::new(&m.comment).color(MUTED).size(12.));
    }
}

pub fn verdict(ui: &mut Ui, a: &Analysis, p: &PriceSnapshot, projection: Option<&CraftProjection>) {
    heading(ui, "Verdict");
    if let Some(archetype) = &a.archetype {
        ui.colored_label(MUTED, archetype);
    }
    let (call, color) = match a.verdict.as_str() {
        "sell-as-is" => ("SELL AS IS", UP),
        "craft" => ("CRAFT", ACCENT),
        "premium" => ("PREMIUM", RARE),
        _ => ("VENDOR", MUTED),
    };
    let score = a.score.round().clamp(0., 100.);
    ui.horizontal_wrapped(|ui| {
        ui.label(mono(call, color).size(18.).strong());
        ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
            ui.label(mono(format!("{score:.0}/100"), TEXT).size(17.));
        });
    });
    let width = ui.available_width();
    gauge(
        ui,
        width,
        score,
        if score >= 60. {
            ACCENT
        } else if score >= 35. {
            MUTED
        } else {
            DOWN
        },
    );
    ui.add_space(4.);
    ui.label(&a.summary);
    for (label, n) in [
        ("Open prefixes", a.open_prefixes),
        ("Open suffixes", a.open_suffixes),
    ] {
        row(ui, label, n.to_string(), if n > 0 { ACCENT } else { TEXT });
    }
    if let Some(proj) = projection.filter(|c| c.recommend_craft) {
        recommendation(ui, a, p, proj);
    }
    listing(ui, a, p);
    if !a.warnings.is_empty() {
        ui.separator();
        heading(ui, "Warnings");
        for warning in &a.warnings {
            ui.colored_label(ACCENT, warning);
        }
    }
    trade(ui, a, p);
}

fn recommendation(ui: &mut Ui, a: &Analysis, p: &PriceSnapshot, proj: &CraftProjection) {
    let Some(stop) = proj.recommend_stop_index else {
        return;
    };
    let Some(target) = proj.steps.get(stop) else {
        return;
    };
    let Some(expected) = target.expected_sell_exalts else {
        return;
    };
    let fmt = |n| format_exalts(n, p.divine_in_exalts);
    ui.separator();
    heading(ui, "Try crafting");
    row(ui, "Worth now", fmt(proj.sell_now_exalts), TEXT);
    row(
        ui,
        &format!("Expected after step {}", stop + 1),
        fmt(expected),
        ACCENT,
    );
    if let Some(best) = target.best_case_exalts.filter(|n| *n > expected) {
        row(ui, "Good roll", fmt(best), UP);
    }
    row(
        ui,
        "Currency spent",
        fmt(target.cumulative_cost_exalts),
        TEXT,
    );
    if let Some(profit) = proj.expected_profit_exalts {
        let (sign, color) = if profit < 0. { ("-", DOWN) } else { ("+", UP) };
        row(
            ui,
            "P/L vs selling now",
            format!("{sign}{}", fmt(profit.abs())),
            color,
        );
        if profit < 0. {
            ui.colored_label(ACCENT, "High upside, but an expected loss on average.");
        }
    }
    if let Some(first) = proj.first_step_index.and_then(|i| a.steps.get(i)) {
        ui.label(format!("Start with {}", first.title));
        ui.colored_label(MUTED, &first.why);
    }
}

fn listing(ui: &mut Ui, a: &Analysis, p: &PriceSnapshot) {
    let Some(est) = estimate_listing_price(a, p) else {
        return;
    };
    let rate = if est.list_in == "divine-orb" {
        p.divine_in_exalts
    } else {
        None
    };
    let fmt = |n| format_exalts(n, rate);
    let (label, color) = match est.confidence.as_str() {
        "market" => ("Market price", UP),
        "estimate" => ("Estimate", ACCENT),
        _ => ("Rough guess", MUTED),
    };
    ui.separator();
    heading(
        ui,
        if a.verdict == "craft" {
            "If you sell now"
        } else {
            "List it for"
        },
    );
    ui.horizontal_wrapped(|ui| {
        ui.label(mono(fmt(est.suggest_exalts), ACCENT).size(18.).strong());
        ui.colored_label(color, label);
    });
    row(
        ui,
        "Range",
        format!("{} – {}", fmt(est.low_exalts), fmt(est.high_exalts)),
        TEXT,
    );
    ui.label(&est.basis);
    for note in &est.notes {
        ui.colored_label(MUTED, note);
    }
    ui.horizontal_wrapped(|ui| {
        ui.label(mono(&est.note, TEXT))
            .on_hover_text("Price note for your public stash tab");
        let id = ui.make_persistent_id(("copied-note", &est.note));
        let now = ui.input(|i| i.time);
        let copied = ui.data(|d| d.get_temp::<f64>(id)).is_some_and(|t| now < t);
        if ui
            .button(if copied { "Copied" } else { "Copy note" })
            .clicked()
        {
            ui.ctx().copy_text(est.note.clone());
            ui.data_mut(|d| d.insert_temp(id, now + 1.5));
            ui.ctx()
                .request_repaint_after(std::time::Duration::from_millis(1500));
        }
    });
    if est.confidence != "market" {
        ui.colored_label(
            MUTED,
            "Check comparable listings on trade before setting a price.",
        );
    }
}

fn trade(ui: &mut Ui, a: &Analysis, p: &PriceSnapshot) {
    ui.separator();
    heading(ui, "Trade check");
    let id = ui.make_persistent_id("trade-breadth");
    let mut breadth = ui
        .data(|d| d.get_temp::<TradeBreadth>(id))
        .unwrap_or_default();
    ui.horizontal_wrapped(|ui| {
        ui.selectable_value(&mut breadth, TradeBreadth::Exact, "Exact");
        ui.selectable_value(&mut breadth, TradeBreadth::Similar, "Similar");
        ui.selectable_value(&mut breadth, TradeBreadth::Broad, "Broad");
    });
    ui.data_mut(|d| d.insert_temp(id, breadth));
    ui.colored_label(
        MUTED,
        match breadth {
            TradeBreadth::Exact => "Same base and all modifiers at about 90% of your rolls.",
            TradeBreadth::Similar => {
                "Best modifiers at about 75% of your rolls. Filler modifiers are optional."
            }
            TradeBreadth::Broad => {
                "Top two or three modifiers at about 60% on any base of this kind."
            }
        },
    );
    ui.horizontal_wrapped(|ui| {
        if ui.button(mono("Price check on trade", ACCENT)).clicked() {
            let league = p
                .league
                .as_deref()
                .filter(|_| !p.is_fallback)
                .unwrap_or(DEFAULT_LEAGUE);
            ui.ctx()
                .open_url(egui::OpenUrl::new_tab(build_trade_url(a, league, breadth)));
        }
        ui.hyperlink_to(
            "Trade site",
            "https://www.pathofexile.com/trade2/search/poe2",
        );
    });
    for tip in &a.trade_tips {
        ui.label(tip);
    }
}
