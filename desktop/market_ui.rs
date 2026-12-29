//! Native currency terminal. Keep trend calculations outside the repaint loop.
use crate::market::*;
use crate::theme::{ACCENT, DOWN, MUTED, PANEL, RULE, TEXT, UP, heading};
use crate::types::PriceSnapshot;
use chrono::{Duration, Local, Timelike, Utc};
use egui::{
    Align2, Color32, FontId, Key, Rect, RichText, ScrollArea, Sense, Shape, Ui, pos2, vec2,
};
use std::collections::BTreeSet;

#[derive(Default)]
pub struct MarketUi {
    unit: MarketUnit,
    trends: Vec<CurrencyTrend>,
    cached: Option<(u64, MarketUnit, i64)>,
    selected: String,
    filter: String,
    watch_only: bool,
    order: Column,
    ascending: bool,
    all_history: bool,
    weekly_movers: bool,
    planner: bool,
    flip_sort: FlipSort,
    reveal: bool,
}

#[derive(Clone, Copy, PartialEq, Default)]
enum FlipSort {
    #[default]
    Return,
    Next,
    Cost,
}

#[derive(Clone, Copy, PartialEq, Default)]
enum Column {
    Name,
    #[default]
    Price,
    Last,
    Day,
    Week,
}

impl Column {
    fn value(self, t: &CurrencyTrend) -> Option<f64> {
        match self {
            Self::Name => None,
            Self::Price => t.current,
            Self::Last => t.change_last.map(|c| c.change),
            Self::Day => t.change_24h,
            Self::Week => t.change_7d,
        }
    }

    fn label(self) -> &'static str {
        match self {
            Self::Name => "CURRENCY",
            Self::Price => "PRICE",
            Self::Last => "LAST",
            Self::Day => "24H",
            Self::Week => "7D",
        }
    }
}

fn number(price: Option<f64>) -> String {
    let Some(n) = price else { return "–".into() };
    let digits = if n < 0.01 {
        4
    } else if n < 0.1 {
        3
    } else if n < 10. {
        2
    } else if n < 100. {
        1
    } else {
        0
    };
    format!("{n:.digits$}")
}

fn price(t: &CurrencyTrend) -> String {
    let quote = match (t.current, &t.flip.plan) {
        (Some(value), Some(_)) => amount(value),
        _ => number(t.current),
    };
    format!("{quote} {}", unit_label(t.unit))
}

fn unit_label(unit: MarketUnit) -> &'static str {
    if unit == MarketUnit::Divine {
        "div"
    } else {
        "ex"
    }
}

// Keep small divine amounts readable, including the profit on a single item.
fn amount(value: f64) -> String {
    let digits = (3. - value.log10().floor()).clamp(0., 10.) as usize;
    format!("{value:.digits$}")
}

fn next_hours(plan: &FlipPlan, now: &chrono::DateTime<Local>, stale: bool) -> (String, String) {
    let buy_day = i64::from(plan.buy_hour < now.hour() as usize);
    let sell_day = buy_day + i64::from(plan.sell_hour < plan.buy_hour);
    let label = |offset, hour| {
        let day = match offset {
            0 => "Today".into(),
            1 => "Tomorrow".into(),
            _ => (now.date_naive() + Duration::days(offset))
                .format("%a")
                .to_string(),
        };
        format!("{day} {}", hour_label(hour))
    };
    let buy = if !stale && plan.buy_hour == now.hour() as usize {
        format!("{} · now", hour_label(plan.buy_hour))
    } else {
        label(buy_day, plan.buy_hour)
    };
    (buy, label(sell_day, plan.sell_hour))
}

fn direction(v: Option<f64>) -> Color32 {
    match v {
        Some(x) if x > 0.0005 => UP,
        Some(x) if x < -0.0005 => DOWN,
        _ => MUTED,
    }
}

fn change(ui: &mut Ui, v: Option<f64>) {
    ui.label(RichText::new(format_pct(v)).monospace().color(direction(v)));
}

impl MarketUi {
    pub fn show(
        &mut self,
        ui: &mut Ui,
        history: &PriceHistory,
        prices: &PriceSnapshot,
        revision: u64,
    ) {
        ui.horizontal_wrapped(|ui| {
            heading(ui, "MARKET");
            ui.selectable_value(&mut self.unit, MarketUnit::Exalt, "Exalts");
            ui.selectable_value(&mut self.unit, MarketUnit::Divine, "Divines");
            let key = (revision, self.unit, Utc::now().timestamp() / 600);
            if self.cached != Some(key) {
                self.trends = analyze_market(history, self.unit);
                self.cached = Some(key);
                if !self.trends.iter().any(|t| t.id == self.selected) {
                    if let Some(t) = self
                        .trends
                        .iter()
                        .find(|t| t.id == "divine-orb" || t.id == "exalted-orb")
                        .or(self.trends.first())
                    {
                        self.selected = t.id.clone();
                    }
                }
                self.reveal = true;
            }
            ui.separator();
            if let Some(pt) = history.points.last() {
                ui.colored_label(ACCENT, format!("1 div = {} ex", number(Some(pt.d))));
                if let Some(t) = self.trends.iter().find(|t| t.id == "divine-orb") {
                    ui.weak("24H");
                    change(ui, t.change_24h);
                }
                if let Ok(date) = pt.t.parse::<chrono::DateTime<Utc>>() {
                    ui.weak(format!(
                        "{} updates · {}",
                        history.points.len(),
                        date.with_timezone(&Local).format("%d %b %H:%M")
                    ));
                }
            }
            ui.separator();
            if let Some(league) = history.league.as_ref().or(prices.league.as_ref()) {
                ui.weak(league);
            }
        });
        ui.horizontal_wrapped(|ui| {
            let count = self.trends.iter().filter(|t| t.flip.worth_it).count();
            if ui
                .selectable_value(&mut self.planner, false, "Prices")
                .changed()
            {
                if self.selected.is_empty() {
                    if let Some(first) = self.trends.first() {
                        self.selected = first.id.clone();
                    }
                }
                self.reveal = true;
            }
            if ui
                .selectable_value(&mut self.planner, true, format!("Flip planner ({count})"))
                .changed()
            {
                self.selected.clear();
                self.reveal = true;
            }
            if self.planner {
                ui.separator();
                ui.weak("Sort by");
                for (sort, label) in [
                    (FlipSort::Return, "Net %"),
                    (FlipSort::Next, "Next buy"),
                    (FlipSort::Cost, "Lowest cost"),
                ] {
                    if ui
                        .selectable_value(&mut self.flip_sort, sort, label)
                        .changed()
                    {
                        self.selected.clear();
                        self.reveal = true;
                    }
                }
                ui.weak(format!(
                    "Local time · {} per item · {:.0}% estimated spread",
                    unit_label(self.unit),
                    FLIP_FEE * 100.
                ));
            }
        });
        ui.separator();
        if self.trends.is_empty() {
            ui.label("No price history yet. Refresh prices to collect the first sample.");
            return;
        }
        if self.trends.iter().all(|t| t.data_days < 3.) {
            ui.colored_label(
                ACCENT,
                "Early data · Allow at least three days of samples for time-of-day patterns.",
            );
        }
        let w = ui.available_width();
        if w >= (if self.planner { 960. } else { 850. }) {
            egui::SidePanel::right("market-detail")
                .exact_width((w * 0.39).clamp(380., 520.))
                .resizable(false)
                .frame(egui::Frame::new().fill(PANEL).inner_margin(10))
                .show_inside(ui, |ui| {
                    ScrollArea::vertical()
                        .id_salt("detail-scroll")
                        .show(ui, |ui| self.details(ui));
                });
            self.table(ui);
        } else {
            ScrollArea::vertical()
                .id_salt("market-stack")
                .show(ui, |ui| {
                    ui.allocate_ui(vec2(ui.available_width(), 330.), |ui| self.table(ui));
                    ui.separator();
                    self.details(ui);
                });
        }
    }

    fn table(&mut self, ui: &mut Ui) {
        let now = Local::now();
        let id = egui::Id::new("market-watchlist");
        let mut watch: BTreeSet<String> = ui.data_mut(|d| d.get_persisted(id)).unwrap_or_default();
        ui.horizontal_wrapped(|ui| {
            let search = ui.add(
                egui::TextEdit::singleline(&mut self.filter)
                    .desired_width((ui.available_width() * 0.43).min(320.))
                    .hint_text("/  Filter currency"),
            );
            if !ui.ctx().wants_keyboard_input() && ui.input(|i| i.key_pressed(Key::Slash)) {
                search.request_focus();
            }
            if ui.button("Clear").clicked() {
                self.filter.clear();
            }
            ui.toggle_value(&mut self.watch_only, format!("Watchlist ({})", watch.len()));
            if ui.available_width() > 135. {
                ui.weak("↑ ↓ move  ·  Enter open");
            }
        });
        let q = self.filter.trim().to_lowercase();
        let mut rows: Vec<_> = self
            .trends
            .iter()
            .filter(|t| {
                (!self.planner || t.flip.plan.is_some())
                    && (!self.watch_only || watch.contains(&t.id))
                    && (q.is_empty() || t.id.contains(&q) || t.name.to_lowercase().contains(&q))
            })
            .collect();
        rows.sort_by(|a, b| {
            if self.planner {
                let (a, b) = (a.flip.plan.as_ref().unwrap(), b.flip.plan.as_ref().unwrap());
                let wait = |p: &FlipPlan| (p.buy_hour + 24 - now.hour() as usize) % 24;
                let by_return = b.net_return.total_cmp(&a.net_return);
                return match self.flip_sort {
                    FlipSort::Return => by_return,
                    FlipSort::Next => wait(a).cmp(&wait(b)).then(by_return),
                    FlipSort::Cost => a.buy_limit.total_cmp(&b.buy_limit).then(by_return),
                };
            }
            let order = if self.order == Column::Name {
                a.name.cmp(&b.name)
            } else {
                match (self.order.value(a), self.order.value(b)) {
                    (Some(x), Some(y)) => x.total_cmp(&y),
                    (x, y) => return y.is_some().cmp(&x.is_some()),
                }
            };
            if self.ascending {
                order
            } else {
                order.reverse()
            }
        });
        if self.planner && !rows.iter().any(|t| t.id == self.selected) {
            if let Some(first) = rows.first() {
                self.selected = first.id.clone();
                self.reveal = true;
            } else {
                self.selected.clear();
            }
        }
        let delta = ui.input(|i| {
            [
                (Key::ArrowDown, 1),
                (Key::ArrowUp, -1),
                (Key::PageDown, 15),
                (Key::PageUp, -15),
                (Key::Enter, 0),
            ]
            .into_iter()
            .find(|(k, _)| i.key_pressed(*k))
            .map(|(_, n)| n)
        });
        if let Some(delta) = delta.filter(|_| !rows.is_empty()) {
            let next = rows
                .iter()
                .position(|t| t.id == self.selected)
                .map_or(0, |i| i.saturating_add_signed(delta).min(rows.len() - 1));
            self.selected = rows[next].id.clone();
            self.reveal = true;
        }
        // The header and body share the same column boundaries, even when scrolling.
        let width = (ui.available_width() - 15.).max(250.);
        let spark = !self.planner && width >= 540.;
        let trend = !self.planner && width >= 635.;
        let mut cols = vec![(Column::Price, 82.)];
        if width >= 435. {
            cols.push((Column::Last, 60.));
        }
        cols.push((Column::Day, 60.));
        if width >= 335. {
            cols.push((Column::Week, 60.));
        }
        let mut x = width - if spark { 78. } else { 0. } - if trend { 64. } else { 0. };
        for (_, w) in cols.iter_mut().rev() {
            let right = x;
            x -= *w;
            *w = right;
        }
        let name_end = x;
        let (head, _) = ui.allocate_exact_size(vec2(width, 25.), Sense::hover());
        if self.planner {
            let p = ui.painter();
            let font = FontId::monospace(11.);
            p.text(
                head.left_center() + vec2(4., 0.),
                Align2::LEFT_CENTER,
                format!("ITEM  {}", rows.len()),
                font.clone(),
                MUTED,
            );
            for (offset, title) in [
                (192., "BUY LIMIT"),
                (82., "SELL TARGET"),
                (0., "NET / ITEM"),
            ] {
                p.text(
                    head.right_center() - vec2(offset, 0.),
                    Align2::RIGHT_CENTER,
                    title,
                    font.clone(),
                    MUTED,
                );
            }
        }
        for (column, right) in std::iter::once((Column::Name, name_end))
            .chain(cols.iter().copied())
            .filter(|_| !self.planner)
        {
            let active = column == self.order;
            let symbol = if !active {
                ""
            } else if self.ascending {
                " ↑"
            } else {
                " ↓"
            };
            let is_name = column == Column::Name;
            let text = if is_name {
                format!("{}{}  {}", column.label(), symbol, rows.len())
            } else {
                format!("{}{symbol}", column.label())
            };
            let anchor = if is_name {
                Align2::LEFT_CENTER
            } else {
                Align2::RIGHT_CENTER
            };
            let rect = ui.painter().text(
                head.left_center() + vec2(if is_name { 4. } else { right }, 0.),
                anchor,
                text,
                FontId::monospace(11.),
                if active { ACCENT } else { MUTED },
            );
            if ui
                .interact(
                    rect.expand(3.),
                    ui.id().with(column.label()),
                    Sense::click(),
                )
                .on_hover_cursor(egui::CursorIcon::PointingHand)
                .clicked()
            {
                self.ascending = if active { !self.ascending } else { is_name };
                self.order = column;
                self.reveal = true;
            }
        }
        if spark {
            ui.painter().text(
                head.right_center() - vec2(4., 0.),
                Align2::RIGHT_CENTER,
                "7D CHART",
                FontId::monospace(11.),
                MUTED,
            );
        }
        if trend {
            ui.painter().text(
                head.right_center() - vec2(90., 0.),
                Align2::RIGHT_CENTER,
                "TREND",
                FontId::monospace(11.),
                MUTED,
            );
        }
        ui.separator();
        if rows.is_empty() {
            ui.weak(if self.planner && !self.trends.iter().any(|t| t.flip.worth_it) {
                "No qualifying flips. At least 3 paired days and a 70% win rate after costs are required."
            } else {
                "No matches. Try clearing the filter or switching off Watchlist."
            });
        }
        ui.scope(|ui| {
            ui.spacing_mut().item_spacing.y = 0.;
            ScrollArea::vertical()
                .id_salt(("currencies", self.planner))
                .auto_shrink([false, false])
                .show(ui, |ui| {
                    for t in rows {
                        let height = if self.planner { 48. } else { 26. };
                        let (r, _) = ui.allocate_exact_size(vec2(width, height), Sense::hover());
                        let selected = self.selected == t.id;
                        if selected && self.reveal {
                            ui.scroll_to_rect(r, None);
                        }
                        if !ui.is_rect_visible(r) {
                            continue;
                        }
                        let pin = Rect::from_min_size(r.min, vec2(24., height));
                        let pinned = watch.contains(&t.id);
                        let toggle = ui
                            .interact(pin, ui.id().with(("watch", &t.id)), Sense::click())
                            .on_hover_text(if pinned {
                                "Remove from watchlist"
                            } else {
                                "Add to watchlist"
                            });
                        if toggle.clicked() {
                            if !watch.remove(&t.id) {
                                watch.insert(t.id.clone());
                            }
                            ui.data_mut(|d| d.insert_persisted(id, watch.clone()));
                        }
                        let body = Rect::from_min_max(pos2(pin.right(), r.top()), r.max);
                        let resp = ui
                            .interact(body, ui.id().with(("currency", &t.id)), Sense::click())
                            .on_hover_cursor(egui::CursorIcon::PointingHand);
                        if resp.clicked() {
                            self.selected = t.id.clone();
                        }
                        let p = ui.painter();
                        if selected || resp.hovered() {
                            p.rect_filled(
                                r,
                                0.,
                                if selected {
                                    ACCENT.gamma_multiply(0.10)
                                } else {
                                    RULE
                                },
                            );
                        }
                        if selected {
                            p.vline(r.left() + 1., r.y_range(), (2., ACCENT));
                        }
                        p.text(
                            pin.center(),
                            Align2::CENTER_CENTER,
                            if pinned { "−" } else { "+" },
                            FontId::monospace(15.),
                            if pinned || toggle.hovered() {
                                ACCENT
                            } else {
                                MUTED
                            },
                        );
                        let tint = if t.tradeable { TEXT } else { MUTED };
                        if self.planner {
                            let plan = t.flip.plan.as_ref().unwrap();
                            flip_row(ui, body, t, plan, selected, &now);
                            resp.on_hover_text(format!("{} · {}\n{} of {} past pairs cleared the spread. Click for price history.", t.name, price(t), plan.wins, plan.pairs.len()));
                            continue;
                        }
                        let name_rect = Rect::from_min_max(
                            body.min,
                            pos2(r.left() + name_end - 4., r.bottom()),
                        );
                        p.with_clip_rect(name_rect).text(
                            body.left_center(),
                            Align2::LEFT_CENTER,
                            &t.name,
                            FontId::proportional(13.),
                            if selected { ACCENT } else { tint },
                        );
                        for &(col, right) in &cols {
                            let (s, color) = if col == Column::Price {
                                (number(t.current), tint)
                            } else {
                                let v = col.value(t);
                                (
                                    format_pct(v),
                                    if t.tradeable { direction(v) } else { MUTED },
                                )
                            };
                            p.text(
                                r.left_center() + vec2(right, 0.),
                                Align2::RIGHT_CENTER,
                                s,
                                FontId::monospace(12.),
                                color,
                            );
                        }
                        if trend {
                            p.text(
                                r.right_center() - vec2(90., 0.),
                                Align2::RIGHT_CENTER,
                                if t.tradeable { t.trend } else { "thin" },
                                FontId::monospace(11.),
                                MUTED,
                            );
                        }
                        if spark {
                            plot(
                                ui,
                                Rect::from_center_size(
                                    r.right_center() - vec2(37., 0.),
                                    vec2(70., 16.),
                                ),
                                week(t),
                                false,
                            );
                        }
                        resp.on_hover_text(format!(
                            "{} · {}\n{}",
                            t.name,
                            price(t),
                            t.untradeable_reason
                                .unwrap_or("Click for price history and trading windows.")
                        ));
                    }
                });
        });
        self.reveal = false;
    }

    fn details(&mut self, ui: &mut Ui) {
        let Some(t) = self.trends.iter().find(|t| t.id == self.selected) else {
            ui.weak("Select an item to inspect its price history.");
            return;
        };
        let start = ui.cursor().min;
        ui.horizontal_wrapped(|ui| {
            ui.label(RichText::new(&t.name).strong().size(16.));
            ui.weak(t.trend.to_uppercase());
            if let (Some(age), Some(time)) = (t.age_hours, t.last_at) {
                ui.weak(format!("{age:.0}h ago"))
                    .on_hover_text(time.with_timezone(&Local).to_string());
            }
        });
        ui.horizontal_wrapped(|ui| {
            ui.label(RichText::new(price(t)).monospace().size(17.).color(ACCENT));
            ui.weak("24H");
            change(ui, t.change_24h);
            ui.weak("7D");
            change(ui, t.change_7d);
            if let Some(c) = t.change_last {
                ui.weak(format!("LAST {:.0}H", c.hours));
                change(ui, Some(c.change));
            }
        });
        if let Some(reason) = t.untradeable_reason {
            ui.colored_label(ACCENT, reason);
        }
        if let Some(plan) = &t.flip.plan {
            flip_details(ui, t, plan);
        }
        ui.separator();
        ui.horizontal_wrapped(|ui| {
            heading(ui, "PRICE");
            ui.selectable_value(&mut self.all_history, false, "7 days");
            ui.selectable_value(&mut self.all_history, true, "All");
            ui.weak("Shading · 18:00–06:00 local");
        });
        let series = if self.all_history {
            &t.series[..]
        } else {
            week(t)
        };
        if series.len() > 1 {
            let (r, _) = ui.allocate_exact_size(vec2(ui.available_width(), 175.), Sense::hover());
            let area = Rect::from_min_max(r.min + vec2(60., 27.), r.max - vec2(8., 22.));
            plot(ui, area, series, true);
        } else {
            ui.weak("A second sample will unlock the chart.");
        }
        ui.horizontal_wrapped(|ui| {
            ui.weak("7D range");
            ui.monospace(format!("{} – {}", number(t.min_7d), number(t.max_7d)));
            if let Some(v) = t.volatility {
                ui.weak(format!("Typical move ±{:.1}%", v * 100.));
            }
            ui.weak(format!("{} samples · {:.1}d", t.points, t.data_days));
        });
        ui.separator();
        heading(ui, "TIME OF DAY VS DAILY AVERAGE");
        let f = &t.flip;
        let hour = Local::now().hour() as usize;
        let max = t
            .time_blocks
            .iter()
            .map(|b| b.avg_deviation.abs())
            .fold(0.005, f64::max);
        for b in &t.time_blocks {
            let current = (b.start_hour..b.end_hour).contains(&hour);
            let buy = f.buy_block == Some(b.key);
            let sell = f.sell_block == Some(b.key);
            let (r, resp) = ui.allocate_exact_size(vec2(ui.available_width(), 19.), Sense::hover());
            let p = ui.painter();
            let font = FontId::monospace(11.);
            p.text(
                r.left_center(),
                Align2::LEFT_CENTER,
                b.label,
                font.clone(),
                if current { ACCENT } else { TEXT },
            );
            let v = (b.samples > 0).then_some(b.avg_deviation);
            p.text(
                r.left_center() + vec2(165., 0.),
                Align2::RIGHT_CENTER,
                format_pct(v),
                font.clone(),
                direction(v),
            );
            let middle = r.left_center() + vec2(175. + (r.width() - 270.) * 0.5, 0.);
            p.vline(middle.x, r.y_range(), (1., RULE));
            let length = ((r.width() - 270.) * 0.5).max(0.) * (b.avg_deviation / max) as f32;
            let (role, tint) = if buy && sell {
                ("", MUTED)
            } else if buy {
                (if f.worth_it { "BUY" } else { "LOW" }, UP)
            } else if sell {
                (if f.worth_it { "SELL" } else { "HIGH" }, DOWN)
            } else {
                ("", MUTED)
            };
            p.rect_filled(
                Rect::from_two_pos(middle - vec2(0., 3.), middle + vec2(length, 3.)),
                0.,
                tint,
            );
            p.text(
                r.right_center() - vec2(62., 0.),
                Align2::RIGHT_CENTER,
                b.samples,
                font.clone(),
                MUTED,
            );
            p.text(
                r.right_center() - vec2(31., 0.),
                Align2::RIGHT_CENTER,
                role,
                font.clone(),
                tint,
            );
            if current {
                p.text(r.right_center(), Align2::RIGHT_CENTER, "NOW", font, ACCENT);
            }
            resp.on_hover_text(format!(
                "{} samples in the local {} block",
                b.samples, b.key
            ));
        }
        if let Some((a, b)) = f.buy_hour.zip(f.sell_hour).filter(|(a, b)| a != b) {
            ui.label(format!(
                "Typically cheapest near {} and highest near {}. Hourly swing {:.1}%.",
                hour_label(a),
                hour_label(b),
                t.day_swing * 100.
            ));
            if !f.worth_it {
                ui.weak(if f.expected_margin_pct <= FLIP_FEE {
                    "The spread could absorb this margin."
                } else {
                    "The trading signal has low confidence."
                });
            }
        } else {
            ui.weak("More samples are needed to identify trading windows.");
        }

        ui.separator();
        let mut picked = None;
        ui.horizontal(|ui| {
            heading(ui, "BIGGEST MOVERS");
            ui.selectable_value(&mut self.weekly_movers, false, "24H");
            ui.selectable_value(&mut self.weekly_movers, true, "7D");
        });
        let movers = biggest_movers(
            &self.trends,
            10,
            if self.weekly_movers { "7d" } else { "24h" },
        );
        if movers.is_empty() {
            ui.weak("More history is needed for this comparison.");
        }
        for row in movers {
            ui.horizontal(|ui| {
                let v = if self.weekly_movers {
                    row.change_7d
                } else {
                    row.change_24h
                };
                let label = egui::Label::new(&row.name).truncate().sense(Sense::click());
                if ui
                    .add_sized(vec2((ui.available_width() - 152.).max(60.), 20.), label)
                    .on_hover_cursor(egui::CursorIcon::PointingHand)
                    .clicked()
                {
                    picked = Some(row.id.clone());
                }
                ui.with_layout(egui::Layout::right_to_left(egui::Align::Center), |ui| {
                    change(ui, v);
                    ui.weak(price(row));
                });
            });
        }
        if let Some(id) = picked {
            self.planner = false;
            self.selected = id;
            self.filter.clear();
            self.watch_only = false;
            self.reveal = true;
            ui.scroll_to_rect(
                Rect::from_min_size(start, vec2(1., 1.)),
                Some(egui::Align::TOP),
            );
        }
    }
}

fn flip_row(
    ui: &Ui,
    r: Rect,
    t: &CurrencyTrend,
    plan: &FlipPlan,
    selected: bool,
    now: &chrono::DateTime<Local>,
) {
    let p = ui.painter();
    let left = p.with_clip_rect(Rect::from_min_max(r.min, r.max - vec2(295., 0.)));
    let font = FontId::monospace(11.);
    let top = vec2(0., -9.);
    let bottom = vec2(0., 9.);
    left.text(
        r.left_center() + top,
        Align2::LEFT_CENTER,
        &t.name,
        FontId::proportional(14.),
        if selected { ACCENT } else { TEXT },
    );
    let age = t.age_hours.unwrap_or_default();
    let status = if age > 7. {
        "Stale"
    } else if t.current.is_some_and(|v| v <= plan.buy_limit) {
        "Within limit"
    } else {
        "Above limit"
    };
    left.text(
        r.left_center() + bottom,
        Align2::LEFT_CENTER,
        format!(
            "Last {} · {status} · {}/{} wins",
            amount(t.current.unwrap()),
            plan.wins,
            plan.pairs.len()
        ),
        FontId::proportional(12.),
        if age > 7. { ACCENT } else { MUTED },
    );
    let (buy, sell) = next_hours(plan, now, age > 7.);
    for (offset, number, label, tint) in [
        (192., amount(plan.buy_limit), buy, TEXT),
        (82., amount(plan.sell_target), sell, TEXT),
        (
            0.,
            format!("+{}", amount(plan.net_profit)),
            format!("{:+.1}%", plan.net_return * 100.),
            UP,
        ),
    ] {
        let anchor = r.right_center() - vec2(offset, 0.);
        p.text(
            anchor + top,
            Align2::RIGHT_CENTER,
            number,
            FontId::monospace(13.),
            tint,
        );
        p.text(
            anchor + bottom,
            Align2::RIGHT_CENTER,
            label,
            font.clone(),
            if tint == UP { UP } else { MUTED },
        );
    }
    p.hline(r.x_range(), r.bottom(), (1., RULE));
}

fn flip_details(ui: &mut Ui, t: &CurrencyTrend, plan: &FlipPlan) {
    let unit = unit_label(t.unit);
    let age = t.age_hours.unwrap_or_default();
    let (buy, sell) = next_hours(plan, &Local::now(), age > 7.);
    ui.separator();
    ui.horizontal_wrapped(|ui| {
        heading(ui, "FLIP PLAN");
        ui.colored_label(
            UP,
            format!(
                "+{} {unit} per item  ({:+.1}%)",
                amount(plan.net_profit),
                plan.net_return * 100.
            ),
        );
    });
    egui::Grid::new("flip-plan").num_columns(3).show(ui, |ui| {
        for (role, time, value) in [
            ("Buy at most", buy, plan.buy_limit),
            ("Sell target", sell, plan.sell_target),
        ] {
            ui.label(role);
            ui.monospace(time);
            ui.colored_label(ACCENT, format!("{} {unit}", amount(value)));
            ui.end_row();
        }
    });
    if age > 7. {
        ui.colored_label(
            ACCENT,
            "Stale history. Refresh prices before using these targets.",
        );
    } else if t.current.is_some_and(|price| price > plan.buy_limit) {
        ui.weak("Last quote above the buy limit. Wait for a lower offer.");
    } else {
        ui.weak("Last quote at or below the buy limit. Check the in-game offers.");
    }
    ui.weak(format!(
        "Local time · {} of {} pairs beat the {:.0}% spread · {} confidence",
        plan.wins,
        plan.pairs.len(),
        FLIP_FEE * 100.,
        t.flip.confidence
    ));
    egui::CollapsingHeader::new("Recent outcomes and calculation")
        .default_open(true)
        .show(ui, |ui| {
            egui::Grid::new("flip-pairs").num_columns(4).show(ui, |ui| {
                ui.weak("Bought");
                ui.weak(hour_label(plan.buy_hour));
                ui.weak(format!("{}{}", hour_label(plan.sell_hour), if plan.buy_hour > plan.sell_hour { " +1d" } else { "" }));
                ui.weak("Net");
                ui.end_row();
                for pair in plan.pairs.iter().rev().take(5) {
                    ui.label(pair.day.format("%d %b").to_string());
                    ui.monospace(amount(pair.buy));
                    ui.monospace(amount(pair.sell));
                    change(ui, Some(pair.net_return));
                    ui.end_row();
                }
            });
            ui.weak("The buy limit adjusts the 24h median for the cheaper time block. The sell target uses the smaller of the typical block gain and the median move between those hours.");
        });
    ui.weak(
        "Estimates use past quotes and assume both trades fill. Check prices and volume in game.",
    );
}

fn week(t: &CurrencyTrend) -> &[SeriesPoint] {
    let Some(last) = t.series.last() else {
        return &[];
    };
    let i = t
        .series
        .partition_point(|p| last.t - p.t > Duration::days(7));
    if i + 1 < t.series.len() {
        &t.series[i..]
    } else {
        &t.series
    }
}

/// Use timestamps for horizontal distances so missing observations leave a gap.
fn plot(ui: &Ui, r: Rect, series: &[SeriesPoint], detail: bool) {
    if series.len() < 2 || !ui.is_rect_visible(r) {
        return;
    }
    let first = series[0];
    let last = series[series.len() - 1];
    let lo = series.iter().map(|p| p.price).fold(f64::INFINITY, f64::min);
    let hi = series
        .iter()
        .map(|p| p.price)
        .fold(f64::NEG_INFINITY, f64::max);
    let span = (last.t - first.t).num_seconds().max(1) as f32;
    let x =
        |t: chrono::DateTime<Utc>| r.left() + r.width() * (t - first.t).num_seconds() as f32 / span;
    let y = |v: f64| {
        if hi == lo {
            r.center().y
        } else {
            r.bottom() - r.height() * ((v - lo) / (hi - lo)) as f32
        }
    };
    let p = ui.painter();
    let font = FontId::monospace(11.);
    let color = direction(Some(last.price / first.price - 1.));
    let line: Vec<_> = series.iter().map(|v| pos2(x(v.t), y(v.price))).collect();
    if detail {
        let duration = last.t - first.t;
        // Bound the loop even if a cached sample has a wildly incorrect date.
        if duration <= Duration::days(32) {
            let mut cursor = first.t
                - Duration::minutes(first.t.minute() as i64)
                - Duration::seconds(first.t.second() as i64);
            while cursor < last.t {
                let next = cursor + Duration::hours(1);
                if !(6..18).contains(&cursor.with_timezone(&Local).hour()) {
                    let band = Rect::from_min_max(
                        pos2(x(cursor.max(first.t)), r.top()),
                        pos2(x(next.min(last.t)), r.bottom()),
                    );
                    p.rect_filled(band, 0., Color32::from_rgb(25, 25, 23));
                }
                cursor = next;
            }
        }
        let ticks = if hi == lo { 1 } else { 3 };
        for n in 0..ticks {
            let value = lo + (hi - lo) * (n as f64 / 2.);
            p.hline(r.x_range(), y(value), (1., RULE));
            p.text(
                pos2(r.left() - 6., y(value)),
                Align2::RIGHT_CENTER,
                number(Some(value)),
                font.clone(),
                MUTED,
            );
        }
        for n in 0..=4 {
            let date = first.t + duration * n / 4;
            let fmt = if span < 86400. { "%H:%M" } else { "%d %b" };
            let align = if n == 4 {
                Align2::RIGHT_TOP
            } else if n == 0 {
                Align2::LEFT_TOP
            } else {
                Align2::CENTER_TOP
            };
            p.text(
                pos2(x(date), r.bottom() + 4.),
                align,
                date.with_timezone(&Local).format(fmt),
                font.clone(),
                MUTED,
            );
        }
        let response = ui
            .interact(r, ui.id().with("price-plot"), Sense::click())
            .on_hover_cursor(egui::CursorIcon::Crosshair);
        if response.clicked() {
            response.request_focus();
        }
        let current = ui
            .rect_contains_pointer(r)
            .then(|| ui.input(|i| i.pointer.hover_pos()))
            .flatten();
        let hover = current.and_then(|m| {
            line.iter()
                .enumerate()
                .min_by(|(_, a), (_, b)| (a.x - m.x).abs().total_cmp(&(b.x - m.x).abs()))
                .map(|(i, _)| i)
        });
        let end = series.len() - 1;
        let index = if response.has_focus() {
            let id = response.id;
            let previous = ui.data(|d| d.get_temp::<usize>(id)).unwrap_or(end).min(end);
            let i = ui.input(|i| {
                if i.key_pressed(Key::Home) {
                    0
                } else if i.key_pressed(Key::End) {
                    end
                } else if i.key_pressed(Key::ArrowLeft) {
                    previous.saturating_sub(1)
                } else if i.key_pressed(Key::ArrowRight) {
                    (previous + 1).min(end)
                } else if response.clicked() || i.pointer.delta().length_sq() > 0. {
                    hover.unwrap_or(previous)
                } else {
                    previous
                }
            });
            ui.data_mut(|d| d.insert_temp(id, i));
            i
        } else {
            hover.unwrap_or(end)
        };
        let v = series[index];
        let marker = line[index];
        if current.is_some() || response.has_focus() {
            p.vline(marker.x, r.y_range(), (1., MUTED));
            p.hline(r.x_range(), marker.y, (1., MUTED));
        }
        p.circle_filled(marker, 3., ACCENT);
        p.text(
            r.left_top() - vec2(58., 13.),
            Align2::LEFT_BOTTOM,
            format!(
                "{}   {}    {} since start",
                v.t.with_timezone(&Local).format("%d %b %H:%M"),
                number(Some(v.price)),
                format_pct(Some(v.price / first.price - 1.))
            ),
            font,
            TEXT,
        );
    }
    p.add(Shape::line(line, (if detail { 1.5 } else { 1. }, color)));
}

#[cfg(test)]
mod tests {
    use super::*;
    use chrono::TimeZone;

    #[test]
    fn planner_renders_both_layouts_and_schedules_the_next_sale() {
        let ctx = egui::Context::default();
        let mut screen = MarketUi {
            planner: true,
            ..Default::default()
        };
        let start = Local.with_ymd_and_hms(2026, 12, 1, 3, 0, 0).unwrap();
        let history = PriceHistory {
            version: 1,
            ids: vec!["chaos-orb".into()],
            points: (0..40)
                .map(|i| PricePoint {
                    t: (start + Duration::hours(i * 6)).to_rfc3339(),
                    d: 400.,
                    v: vec![Some([105., 100., 100., 95.][(i % 4) as usize])],
                })
                .collect(),
            ..Default::default()
        };
        for width in [1280., 900., 780.] {
            let input = egui::RawInput {
                screen_rect: Some(Rect::from_min_size(egui::Pos2::ZERO, vec2(width, 800.))),
                ..Default::default()
            };
            let output = ctx.run(input, |ctx| {
                egui::CentralPanel::default()
                    .show(ctx, |ui| screen.show(ui, &history, &Default::default(), 1));
            });
            assert!(!output.shapes.is_empty());
            assert_eq!(screen.selected, "chaos-orb");
        }
        let plan = screen.trends[0].flip.plan.as_ref().unwrap();
        let buy_time = start + Duration::hours(18) + Duration::minutes(55);
        assert_eq!(
            next_hours(plan, &buy_time, false),
            ("21:00 · now".into(), "Tomorrow 03:00".into())
        );
        assert_eq!(next_hours(plan, &buy_time, true).0, "Today 21:00");
        assert_eq!(
            next_hours(plan, &(buy_time + Duration::minutes(5)), false),
            ("Tomorrow 21:00".into(), "Thu 03:00".into())
        );
    }

    #[test]
    fn market_renders_both_layouts_and_recalculates_on_unit_change() {
        let ctx = egui::Context::default();
        let mut screen = MarketUi::default();
        let history = bundled();
        let prices = PriceSnapshot::default();
        for (width, unit) in [(1280., MarketUnit::Exalt), (780., MarketUnit::Divine)] {
            screen.unit = unit;
            let input = egui::RawInput {
                screen_rect: Some(Rect::from_min_size(egui::Pos2::ZERO, vec2(width, 800.))),
                ..Default::default()
            };
            let output = ctx.run(input, |ctx| {
                egui::CentralPanel::default().show(ctx, |ui| screen.show(ui, &history, &prices, 1));
            });
            assert!(!output.shapes.is_empty());
            assert!(
                screen
                    .trends
                    .iter()
                    .any(|t| t.unit == unit && t.id == screen.selected)
            );
        }
    }
}
