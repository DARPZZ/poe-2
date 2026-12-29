//! Currency exchange workbench. Only rerun graph search when filters or quotes change.
use crate::{
    arb::{self, ArbLoop, CrossSourceGap, ExchangeSnapshot, FindLoopsOptions, currency_name},
    prices::format_exalts,
    theme::{ACCENT, DOWN, MUTED, PANEL, RULE, TEXT, UP, heading},
    types::PriceSnapshot,
};
use egui::{Align2, Color32, FontId, Frame, RichText, Sense, Ui, pos2, vec2};
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;

const VOLUMES: [usize; 7] = [0, 10, 50, 100, 500, 1000, 5000];

#[derive(Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(default)]
struct Filters {
    start: usize,
    length: usize,
    fee_pct: f64,
    volume: usize,
    outliers: bool,
}

impl Default for Filters {
    fn default() -> Self {
        Self {
            start: 0,
            length: 4,
            fee_pct: 2.,
            volume: 500,
            outliers: false,
        }
    }
}

impl Filters {
    fn controls(&mut self, ui: &mut Ui) {
        let label = |ui: &mut Ui, title: &str| {
            ui.label(RichText::new(title).monospace().size(12.).color(MUTED));
        };
        ui.horizontal_wrapped(|ui| {
            ui.vertical(|ui| {
                label(ui, "START WITH");
                ui.horizontal(|ui| {
                    for (i, label) in ["Divine","Exalted","Chaos","Any"].iter().enumerate() {
                        ui.selectable_value(&mut self.start,i,*label);
                    }
                });
            });
            ui.separator();
            ui.vertical(|ui| {
                label(ui, "MAX TRADES");
                ui.horizontal(|ui| {
                    ui.selectable_value(&mut self.length, 3, "3");
                    ui.selectable_value(&mut self.length, 4, "4");
                });
            });
            ui.separator();
            ui.vertical(|ui| {
                label(ui, "SPREAD + FEE PER TRADE");
                ui.add(egui::Slider::new(&mut self.fee_pct,0.0..=6.0).step_by(0.1).fixed_decimals(1).suffix("%"));
            });
            ui.separator();
            ui.vertical(|ui| {
                label(ui, "MIN VOLUME");
                egui::ComboBox::from_id_salt("arb-volume")
                    .selected_text(volume_label(self.volume))
                    .show_ui(ui,|ui|{
                        for v in VOLUMES {
                            ui.selectable_value(&mut self.volume,v,volume_label(v));
                        }
                    });
            });
            ui.separator();
            ui.vertical(|ui| {
                label(ui, "OUTLIERS");
                ui.checkbox(&mut self.outliers, "Show suspicious")
                    .on_hover_text("Include projected gains above 20%. These often reflect stale or illiquid rates.");
            });
            if ui.button("Reset").clicked() { *self = Self::default(); }
        });
    }

    fn search(self, snap: &ExchangeSnapshot) -> Vec<ArbLoop> {
        let starts = if let Some(&id) = arb::DEFAULT_START.get(self.start) {
            vec![id.to_owned()]
        } else {
            let mut volumes = BTreeMap::new();
            for p in &snap.pairs {
                *volumes.entry(&p.from).or_insert(0.0) += p.volume.unwrap_or_default();
            }
            let mut ids: Vec<_> = volumes.into_iter().collect();
            ids.sort_by(|a, b| b.1.total_cmp(&a.1));
            let mut starts = arb::DEFAULT_START.map(String::from).to_vec();
            for (id, _) in ids {
                if !starts.contains(id) {
                    starts.push(id.clone());
                }
                if starts.len() == 15 {
                    break;
                }
            }
            starts
        };
        let mut routes = arb::find_loops(
            snap,
            &FindLoopsOptions {
                start: Some(starts),
                max_length: self.length,
                min_volume: self.volume as f64,
                fee_per_trade: self.fee_pct / 100.,
                include_suspicious: self.outliers,
                limit: 24,
                ..Default::default()
            },
        );
        // The engine rotates equivalent cycles to a canonical key. Show the
        // user's requested start and measure the liquidity in that currency.
        if let Some(&id) = arb::DEFAULT_START.get(self.start) {
            for route in &mut routes {
                if let Some(i) = route
                    .legs
                    .iter()
                    .position(|leg| leg.from == id && route.path[0] != id)
                {
                    route.legs.rotate_left(i);
                    let mut held = 1.;
                    route.path.clear();
                    route.bottleneck_volume = None;
                    for leg in &route.legs {
                        route.path.push(leg.from.clone());
                        if let Some(v) = leg.volume {
                            let capacity = v / held;
                            route.bottleneck_volume =
                                Some(route.bottleneck_volume.unwrap_or(capacity).min(capacity));
                        }
                        held *= leg.rate * (1. - route.fee_per_trade);
                    }
                    route.path.push(id.into());
                    route.start_amount_hint = route.bottleneck_volume.map(|v| v * 0.1);
                }
            }
        }
        routes
    }
}

fn volume_label(v: usize) -> String {
    if v == 0 {
        "Any".into()
    } else {
        format!("≥ {v}")
    }
}

#[derive(Default)]
pub struct ArbUi {
    filters: Filters,
    revision: Option<u64>,
    routes: Vec<ArbLoop>,
    gaps: Vec<CrossSourceGap>,
    selected: Option<usize>,
    amount: String,
    copied_until: f64,
}

impl ArbUi {
    pub fn show(
        &mut self,
        ui: &mut Ui,
        snapshot: &ExchangeSnapshot,
        prices: &PriceSnapshot,
        revision: u64,
    ) {
        let key = egui::Id::new("arb-filters-v1");
        if self.revision.is_none() {
            self.filters = ui.data_mut(|d| d.get_persisted(key)).unwrap_or_default();
        }
        egui::ScrollArea::both().id_salt("arb-scroll").auto_shrink([false,false]).show(ui,|ui|{
            ui.set_min_width(900.);
            ui.set_width(ui.available_width().max(900.));
            ui.horizontal_wrapped(|ui| {
                heading(ui,"ARBITRAGE");
                ui.label(&snapshot.source);
                if let Some(league)=&snapshot.league{ui.weak(league);}
                ui.separator();
                ui.monospace(format!("{} pairs",snapshot.pairs.len()));
                if let Ok(t)=chrono::DateTime::parse_from_rfc3339(&snapshot.updated_at){
                    let minutes=(chrono::Utc::now()-t.to_utc()).num_minutes().max(0);
                    let age=match minutes {
                        0..60=>format!("{minutes}m"),
                        60..2880=>format!("{}h", minutes/60),
                        _=>format!("{}d",minutes/1440),
                    };
                    ui.colored_label(if minutes>=360{ACCENT}else{MUTED},format!("Updated {age} ago")).on_hover_text(&snapshot.updated_at);
                }
            });
            let previous=self.filters;
            pane(ui,|ui| self.filters.controls(ui));
            let refresh=self.revision!=Some(revision);
            if self.filters!=previous || refresh {
                ui.data_mut(|d| d.insert_persisted(key,self.filters));
                self.routes=self.filters.search(snapshot);
                self.selected=(!self.routes.is_empty()).then_some(0);
                self.amount.clear();
                self.copied_until=0.;
            }
            if refresh {
                self.revision=Some(revision);
                self.gaps=if prices.is_fallback {Vec::new()} else {
                    arb::cross_source_gaps(prices, snapshot, &Default::default())
                };
            }
            ui.add_space(3.);
            ui.colored_label(MUTED, "Average rates hide the bid–ask spread. The default 2% cost per trade is an estimate. Verify every rate on the in-game exchange and start small.");
            ui.add_space(3.);
            pane(ui,|ui|{
                ui.horizontal(|ui| {
                    heading(ui,"TRADE LOOPS");
                    ui.weak(format!("{} results by net return",self.routes.len()));
                    let suspicious=self.routes.iter().filter(|r| r.suspicious).count();
                    if suspicious>0{ui.colored_label(ACCENT,format!("{suspicious} suspicious"));}
                });
                if snapshot.pairs.is_empty(){
                    ui.colored_label(ACCENT,"No exchange data available. Refresh to try again.");
                }else if self.routes.is_empty(){
                    ui.label("No profitable loops with these settings.");
                    ui.weak("Try another starting currency, reduce minimum volume or allow four trades.");
                }else{
                    self.table(ui);
                }
            });
            pane(ui,|ui| gaps(ui,&self.gaps,snapshot,prices));
        });
    }

    fn table(&mut self, ui: &mut Ui) {
        let widths = [40., -1., 52., 87., 87., 81., 125., 94.];
        header(
            ui,
            &widths,
            &[
                "#",
                "ROUTE",
                "LEGS",
                "GROSS",
                "NET",
                "P/L",
                "BOTTLENECK",
                "FLAG",
            ],
        );
        for (i, route) in self.routes.iter().enumerate() {
            let open = self.selected == Some(i);
            let path = route
                .path
                .iter()
                .map(|id| code(id))
                .collect::<Vec<_>>()
                .join(" → ");
            let names = route
                .path
                .iter()
                .map(|id| currency_name(id))
                .collect::<Vec<_>>()
                .join(" → ");
            let cells = [
                (format!("{:02}", i + 1), MUTED),
                (
                    format!("{}  {path}", if open { "−" } else { "+" }),
                    if open { ACCENT } else { TEXT },
                ),
                (route.legs.len().to_string(), MUTED),
                (format!("×{:.4}", route.gross), MUTED),
                (format!("×{:.4}", route.net), TEXT),
                (format!("{:+.2}%", route.profit_pct * 100.), UP),
                (
                    route
                        .bottleneck_volume
                        .map(|v| format!("{} {}", number(v), code(&route.path[0])))
                        .unwrap_or_else(|| "—".into()),
                    MUTED,
                ),
                (
                    if route.suspicious { "Suspicious" } else { "" }.into(),
                    ACCENT,
                ),
            ];
            let response = row(ui, &widths, &cells, true, open);
            if response.on_hover_text(&names).clicked() {
                self.selected = (!open).then_some(i);
                self.amount.clear();
                self.copied_until = 0.;
            }
            if self.selected == Some(i) {
                ui.push_id(i, |ui| {
                    detail(ui, route, &names, &mut self.amount, &mut self.copied_until);
                });
            }
        }
    }
}

fn pane(ui: &mut Ui, contents: impl FnOnce(&mut Ui)) {
    Frame::new()
        .fill(PANEL)
        .stroke((1., RULE))
        .inner_margin(10)
        .show(ui, |ui| {
            ui.set_min_width(ui.available_width());
            contents(ui);
        });
}

fn header(ui: &mut Ui, widths: &[f32], labels: &[&str]) {
    let cells: Vec<_> = labels.iter().map(|s| (s.to_string(), MUTED)).collect();
    row(ui, widths, &cells, false, false);
}

// Negative widths align left, and -1 takes all remaining space.
fn row(
    ui: &mut Ui,
    widths: &[f32],
    cells: &[(String, Color32)],
    click: bool,
    selected: bool,
) -> egui::Response {
    let (rect, response) = ui.allocate_exact_size(
        vec2(ui.available_width(), 22.),
        if click {
            Sense::click()
        } else {
            Sense::hover()
        },
    );
    if !ui.is_rect_visible(rect) {
        return response;
    }
    let painter = ui.painter();
    if selected || (click && (response.hovered() || response.has_focus())) {
        painter.rect_filled(rect, 0., RULE);
        if selected {
            painter.vline(rect.left(), rect.y_range(), (2., ACCENT));
        }
    }
    let flexible = rect.width() - widths.iter().map(|v| v.abs()).sum::<f32>() + 1.;
    let mut x = rect.left();
    for (&width, (label, color)) in widths.iter().zip(cells) {
        let w = if width == -1. { flexible } else { width.abs() };
        let (anchor, pos) = if width < 0. {
            (Align2::LEFT_CENTER, x + 6.)
        } else {
            (Align2::RIGHT_CENTER, x + w - 6.)
        };
        let clip = egui::Rect::from_min_size(pos2(x, rect.top()), vec2(w, rect.height()));
        painter.with_clip_rect(clip).text(
            pos2(pos, rect.center().y),
            anchor,
            label,
            FontId::monospace(12.),
            *color,
        );
        x += w;
    }
    if click {
        response.on_hover_cursor(egui::CursorIcon::PointingHand)
    } else {
        response
    }
}

fn detail(ui: &mut Ui, route: &ArbLoop, names: &str, input: &mut String, copied_until: &mut f64) {
    let start = currency_name(&route.path[0]);
    let input_id = ui.make_persistent_id("amount");
    if input.is_empty() && !ui.memory(|m| m.has_focus(input_id)) {
        *input = number(route.start_amount_hint.filter(|&h| h > 0.).unwrap_or(10.));
    }
    Frame::new().fill(ui.visuals().extreme_bg_color).inner_margin(9).show(ui,|ui|{
        ui.set_min_width(ui.available_width());
        ui.horizontal_wrapped(|ui|{
            heading(ui,"CALCULATOR");
            ui.add(egui::TextEdit::singleline(input).id(input_id).desired_width(96.).font(egui::TextStyle::Monospace));
            ui.label(&start);
            ui.separator();
            ui.weak(format!("{:.1}% cost per trade",route.fee_per_trade*100.));
        });
        let Ok(amount)=input.trim().replace(',',".").parse::<f64>() else{
            ui.colored_label(DOWN,"Enter a positive amount.");
            return;
        };
        let end=amount*route.net;
        if !end.is_finite() || amount<=0.{
            ui.colored_label(DOWN,"Enter a positive, finite amount.");
            return;
        }
        ui.horizontal_wrapped(|ui|{
            ui.label(RichText::new(format!("End with {} {start}",number(end))).monospace().color(ACCENT));
            ui.colored_label(UP,format!("+{} {start}",number(end-amount)));
            if let Some(cap)=route.bottleneck_volume{
                ui.weak(format!("Thinnest step traded about {} {start} equivalent.",number(cap)));
                if amount>0.1*cap {ui.colored_label(ACCENT,"Large order. Expect worse rates.");}
            }else{
                ui.weak("Unknown liquidity. Start small.");
            }
        });
        if route.suspicious{
            ui.colored_label(ACCENT,"Suspicious rates may reflect stale listings or price manipulation. Check each trade in game.");
        }
        ui.columns(2,|cols|{
            let widths=[-1.,83.,85.,109.];
            header(&mut cols[0],&widths,&["GIVE → GET","RATE","VOLUME","YOU HOLD"]);
            let mut held=amount;
            for leg in &route.legs {
                let give=held;
                held*=leg.rate*(1.-route.fee_per_trade);
                let to=code(&leg.to);
                let cells=[
                    (format!("{} {} → {to}",number(give),code(&leg.from)),TEXT),
                    (number(leg.rate),TEXT),
                    (leg.volume.map(number).unwrap_or_else(||"—".into()),MUTED),
                    (format!("{} {to}",number(held)),ACCENT),
                ];
                row(&mut cols[0],&widths,&cells,false,false).on_hover_text(format!("{} {} → {} {}",give,currency_name(&leg.from),held,currency_name(&leg.to)));
            }
            let steps=arb::describe_loop(route,amount).into_iter().enumerate().map(|(i,line)|format!("{}. {line}",i+1)).collect::<Vec<_>>().join("\n");
            cols[1].horizontal(|ui|{
                heading(ui,"STEPS");
                let now=ui.input(|s|s.time);
                if ui.button(if now<*copied_until{"Copied"}else{"Copy steps"}).clicked(){
                    ui.ctx().copy_text(format!("{names} ({:+.2}% after fees)\n{steps}",route.profit_pct*100.));
                    *copied_until=now+1.6;
                    ui.ctx().request_repaint_after(std::time::Duration::from_millis(1600));
                }
            });
            cols[1].label(steps);
        });
    });
}

fn gaps(ui: &mut Ui, gaps: &[CrossSourceGap], snap: &ExchangeSnapshot, prices: &PriceSnapshot) {
    let primary = snap.source.as_str();
    let alt = snap.alt_source.as_deref().unwrap_or("Second source");
    heading(ui, "CROSS-SOURCE PRICE GAPS");
    if snap.alt_exalts.is_empty() || prices.is_fallback {
        ui.weak("Two price sources are needed for comparison.");
        return;
    }
    if gaps.is_empty() {
        ui.weak(format!(
            "No meaningful gaps in liquid currencies between {primary} and {alt}."
        ));
        return;
    }
    ui.weak("A gap may indicate stale data. Check the cheaper quote in game.");
    let source_width = (ui.available_width() * 0.22).min(260.);
    let widths = [-1., source_width, source_width, 72., -source_width];
    header(ui, &widths, &["CURRENCY", primary, alt, "GAP", "BUY AT"]);
    for g in gaps {
        let cheaper = g.buy_at == "primary";
        let cells = [
            (format!("{}  {}", code(&g.id), g.name), TEXT),
            (
                format_exalts(g.primary_exalts, prices.divine_in_exalts),
                if cheaper { UP } else { MUTED },
            ),
            (
                format_exalts(g.alt_exalts, prices.divine_in_exalts),
                if cheaper { MUTED } else { UP },
            ),
            (
                format!("{:.1}%", g.gap_pct * 100.),
                if g.gap_pct >= 0.15 { ACCENT } else { TEXT },
            ),
            (if cheaper { primary } else { alt }.into(), TEXT),
        ];
        row(ui, &widths, &cells, false, false).on_hover_text(format!(
            "{}\n{primary}  {} ex\n{alt}  {} ex",
            g.name,
            number(g.primary_exalts),
            number(g.alt_exalts)
        ));
    }
}

fn number(v: f64) -> String {
    if v != 0. && (v.abs() < 0.0001 || v.abs() >= 1e8) {
        return format!("{v:.3e}");
    }
    let precision = if v.abs() >= 1000. {
        2
    } else if v.abs() >= 1. {
        4
    } else {
        6
    };
    format!("{v:.precision$}")
        .trim_end_matches('0')
        .trim_end_matches('.')
        .into()
}

fn code(id: &str) -> String {
    match id {
        "divine-orb" => "DIV",
        "exalted-orb" => "EXALT",
        "orb-of-annulment" => "ANNUL",
        "orb-of-alchemy" => "ALCH",
        "orb-of-augmentation" => "AUG",
        "orb-of-transmutation" => "TRANS",
        "mirror-of-kalandra" => "MIRROR",
        "gemcutters-prism" => "GCP",
        "glassblowers-bauble" => "BAUBLE",
        "artificers-orb" => "ARTIF",
        "armourers-scrap" => "SCRAP",
        "blacksmiths-whetstone" => "WHET",
        "fracturing-orb" => "FRACT",
        "jewellers-orb" => "JEWEL",
        "chance-shard" => "CHSHARD",
        _ => {
            if let Some((prefix, rest)) = id.split_once('-') {
                if matches!(
                    prefix,
                    "greater" | "perfect" | "lesser" | "ancient" | "diluted" | "concentrated"
                ) {
                    return format!("{}.{}", prefix[..1].to_uppercase(), code(rest));
                }
            }
            let mut words = id
                .split(['-', '_'])
                .filter(|s| !matches!(*s, "" | "orb" | "of" | "the"));
            let first = words.next().unwrap_or(id);
            return if let Some(last) = words.next_back() {
                first
                    .chars()
                    .take(3)
                    .chain(last.chars().take(3))
                    .collect::<String>()
            } else {
                first.chars().take(6).collect::<String>()
            }
            .to_uppercase();
        }
    }
    .into()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn calculator_uses_selected_currency_and_liquidity() {
        let mut snapshot = ExchangeSnapshot::default();
        let div = "divine-orb";
        let ex = "exalted-orb";
        snapshot.pairs = vec![
            arb::ExchangePair {
                from: div.into(),
                to: ex.into(),
                rate: 11.,
                volume: Some(1000.),
            },
            arb::ExchangePair {
                from: ex.into(),
                to: div.into(),
                rate: 0.1,
                volume: Some(600.),
            },
        ];
        let filters = Filters {
            start: 1,
            ..Default::default()
        };
        let routes = filters.search(&snapshot);
        assert_eq!(routes[0].path, [ex, div, ex]);
        assert_eq!(routes[0].start_amount_hint, Some(60.));
        assert_eq!(code("greater-exalted-orb"), "G.EXALT");
        assert_eq!(number(6000.), "6000");
    }
}
