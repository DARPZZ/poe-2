//! Deterministic Monte Carlo estimates. Each sample follows a complete path
//! through the plan so later steps inherit the rolls of earlier steps.
use crate::advisor::analyze_item;
use crate::data::mods;
use crate::prices::{divine_rate, estimate_listing_price, format_exalts};
use crate::types::*;
use std::rc::Rc;

const SAMPLES: usize = 200;

#[derive(Debug, Clone, Default, PartialEq)]
pub struct StepValue {
    pub step_index: usize,
    pub cost_exalts: f64,
    pub cumulative_cost_exalts: f64,
    pub expected_sell_exalts: Option<f64>,
    pub best_case_exalts: Option<f64>,
    pub worst_case_exalts: Option<f64>,
    pub expected_profit_exalts: Option<f64>,
    pub worth_it: Option<bool>,
    pub note: String,
    pub kind: String,
}

#[derive(Debug, Clone, Default, PartialEq)]
pub struct CraftProjection {
    pub sell_now_exalts: f64,
    pub steps: Vec<StepValue>,
    pub best_stop_index: Option<usize>,
    pub potential_exalts: f64,
    pub summary: String,
    pub samples: usize,
    pub recommend_craft: bool,
    pub expected_profit_exalts: Option<f64>,
    pub upside_exalts: Option<f64>,
    pub recommend_stop_index: Option<usize>,
    pub first_step_index: Option<usize>,
}

// Keep the original FNV-1a hash over UTF-16 and Mulberry32 stream so the
// desktop and browser estimates for a given input use the same rolls.
struct Rng(u32);

impl Rng {
    fn for_step(text: &str, index: usize) -> Self {
        let seed = text.encode_utf16().fold(0x811c9dc5u32, |h, c| {
            (h ^ u32::from(c)).wrapping_mul(0x01000193)
        });
        Self(seed ^ (index as u32 + 1).wrapping_mul(0x9e3779b1))
    }

    fn next(&mut self) -> f64 {
        self.0 = self.0.wrapping_add(0x6d2b79f5);
        let mut t = self.0;
        t = (t ^ (t >> 15)).wrapping_mul(t | 1);
        t ^= t.wrapping_add((t ^ (t >> 7)).wrapping_mul(t | 61));
        f64::from(t ^ (t >> 14)) / 4294967296.0
    }

    fn choose<T: Copy>(&mut self, pool: &[T]) -> Option<T> {
        if pool.is_empty() {
            return None;
        }
        pool.get((self.next() * pool.len() as f64) as usize)
            .copied()
    }

    fn roll(&mut self, a: f64, b: f64) -> f64 {
        let scale = [1., 10., 100.]
            .into_iter()
            .find(|f| (a * f).fract() == 0. && (b * f).fract() == 0.)
            .unwrap_or(100.);
        let steps = ((b - a).abs() * scale).round();
        (a.min(b) * scale + (self.next() * (steps + 1.)).floor()).round() / scale
    }

    fn make_mod(&mut self, def: &ModDef, tier: &Tier) -> ParsedMod {
        let mut values = vec![self.roll(tier.min, tier.max)];
        if let (Some(a), Some(b)) = (tier.min2, tier.max2) {
            values.push(self.roll(a, b));
        }
        let mut parts = def.template.split('#');
        let mut text = parts.next().unwrap_or_default().to_owned();
        for (i, s) in parts.enumerate() {
            text.push_str(&values[i.min(values.len() - 1)].to_string());
            text.push_str(s);
        }
        ParsedMod {
            text,
            values,
            mod_id: Some(def.id.clone()),
            tier: Some(tier.tier),
            kind: def.kind.clone(),
            ..Default::default()
        }
    }
}

fn affix(m: &ParsedMod) -> bool {
    !matches!(m.kind.as_str(), "implicit" | "enchant" | "rune")
}

fn definition(m: &ParsedMod, class: &str) -> Option<&'static ModDef> {
    m.mod_id
        .as_ref()
        .and_then(|id| mods().iter().find(|d| d.id == *id))
        .or_else(|| crate::parser::match_mod(&m.text, class).map(|h| h.def))
}

fn side<'a>(m: &'a ParsedMod, class: &str) -> &'a str {
    match m.kind.as_str() {
        "prefix" | "suffix" => &m.kind,
        _ => definition(m, class).map_or("unknown", |d| &d.kind),
    }
}

fn eligible(item: &ParsedItem, only: Option<&str>, min_level: u32) -> Vec<&'static ModDef> {
    let cap = match item.rarity.as_str() {
        "Magic" => 1,
        "Rare" if item.item_class == "Jewel" => 2,
        "Rare" => 3,
        _ => return vec![],
    };
    let (mut p, mut s, mut unknown) = (0, 0, 0);
    let mut groups = Vec::new();
    for m in item.explicits.iter().filter(|m| affix(m)) {
        match side(m, &item.item_class) {
            "prefix" => p += 1,
            "suffix" => s += 1,
            _ => unknown += 1,
        }
        if let Some(d) = definition(m, &item.item_class) {
            groups.push(&d.group);
        }
    }
    for _ in 0..unknown {
        if p <= s { p += 1 } else { s += 1 }
    }
    if p >= cap && s >= cap {
        return vec![];
    }
    let levels = min_level..=item.item_level.unwrap_or(80);
    mods()
        .iter()
        .filter(|d| {
            (if d.kind == "prefix" { p < cap } else { s < cap })
                && only.is_none_or(|k| k == d.kind)
                && d.item_classes.contains(&item.item_class)
                && !groups.contains(&&d.group)
                && d.tiers.iter().any(|t| levels.contains(&t.ilvl))
        })
        .collect()
}

fn add_random(rng: &mut Rng, item: &mut ParsedItem, n: u32, only: Option<&str>, min_level: u32) {
    let levels = min_level..=item.item_level.unwrap_or(80);
    for _ in 0..n {
        let Some(def) = rng.choose(&eligible(item, only, min_level)) else {
            break;
        };
        let tiers: Vec<_> = def
            .tiers
            .iter()
            .filter(|t| levels.contains(&t.ilvl))
            .collect();
        // Rank one has weight 1, each weaker tier adds 0.5.
        let n = tiers.len() as f64;
        let mut roll = rng.next() * n * (n + 3.) / 4.;
        let tier = tiers
            .iter()
            .enumerate()
            .find(|(i, _)| {
                roll -= 1. + *i as f64 * 0.5;
                roll < 0.
            })
            .map_or(tiers[tiers.len() - 1], |(_, t)| *t);
        item.explicits.push(rng.make_mod(def, tier));
    }
}

// Keep only the parts of each analysis needed by later steps.
struct Sample {
    item: ParsedItem,
    price: f64,
    scores: Vec<f64>,
}

impl Sample {
    fn new(a: &Analysis, prices: &PriceSnapshot) -> Self {
        let price = estimate_listing_price(a, prices).map_or(0., |e| positive(e.centre_exalts));
        let scores = a
            .item
            .explicits
            .iter()
            .map(|m| {
                let assessment = a.mods.iter().find(|x| x.parsed.text == m.text);
                let rank = match assessment.map(|v| v.rating.as_str()) {
                    Some("filler") => 0.,
                    Some("ok") => 1.,
                    Some("good") => 3.,
                    Some("great") => 4.,
                    _ => 2.,
                };
                let value = assessment
                    .and_then(|v| v.def.as_ref())
                    .or_else(|| definition(m, &a.item.item_class))
                    .map_or(5., |d| d.value);
                rank * 1000.
                    + value * 10.
                    + assessment.and_then(|v| v.roll_quality).unwrap_or(50.) / 100.
            })
            .collect();
        Self {
            item: a.item.clone(),
            price,
            scores,
        }
    }
}

fn positive(v: f64) -> f64 {
    if v.is_finite() && v > 0. { v } else { 0. }
}
fn rounded(v: f64) -> f64 {
    (v * 10. + 0.5).floor() / 10.
}

#[derive(Default, Copy, Clone)]
struct AddPlan {
    fill: bool,
    double: bool,
    min_level: u32,
}

#[derive(Default)]
struct Counts {
    uses: usize,
    hits: usize,
    lost: usize,
    improved: usize,
    sellable: usize,
    first: Option<String>,
}

fn upgrade(item: &mut ParsedItem, to: Option<&str>) {
    match (item.rarity.as_str(), to) {
        ("Normal", Some("Magic")) => item.rarity = "Magic".into(),
        ("Normal" | "Magic", Some("Rare")) => item.rarity = "Rare".into(),
        _ => (),
    }
}

fn apply(
    rng: &mut Rng,
    s: &Sample,
    effect: &StepEffect,
    plan: AddPlan,
    counts: &mut Counts,
) -> ParsedItem {
    let mut item = s.item.clone();
    let only = effect.side.as_deref();
    counts.uses += 1;
    match effect.kind.as_str() {
        "add-mod" => {
            upgrade(&mut item, effect.to_rarity.as_deref());
            let min = if effect.min_tier_bonus {
                plan.min_level
            } else {
                0
            };
            let n = effect.count.unwrap_or(1).max(1);
            add_random(
                rng,
                &mut item,
                n.max(if plan.double { 2 } else { 1 }),
                only,
                min,
            );
            if plan.fill {
                for _ in 1..6 {
                    let before = item.explicits.len();
                    add_random(rng, &mut item, n, only, min);
                    if item.explicits.len() == before {
                        break;
                    }
                    counts.uses += 1;
                }
            }
        }
        "guaranteed-mod" => {
            upgrade(&mut item, effect.to_rarity.as_deref());
            let pool = eligible(&item, None, 0);
            let def = match effect.mod_group.as_deref() {
                Some(group) => pool.into_iter().find(|d| d.group == group),
                None => pool
                    .into_iter()
                    .reduce(|a, b| if a.value >= b.value { a } else { b }),
            };
            if let Some(def) = def {
                let tiers: Vec<_> = def
                    .tiers
                    .iter()
                    .filter(|t| t.ilvl <= item.item_level.unwrap_or(80))
                    .collect();
                item.explicits
                    .push(rng.make_mod(def, tiers[tiers.len() / 3]));
            }
        }
        "remove-mod" | "replace-mod" => {
            let pool: Vec<_> = item
                .explicits
                .iter()
                .enumerate()
                .filter(|(_, m)| {
                    affix(m) && !m.fractured && only.is_none_or(|k| k == side(m, &item.item_class))
                })
                .map(|(i, _)| i)
                .collect();
            let victim = if effect.target.as_deref() == Some("worst") {
                pool.into_iter()
                    .min_by(|&a, &b| s.scores[a].total_cmp(&s.scores[b]))
            } else {
                rng.choose(&pool)
            };
            if let Some(i) = victim {
                if s.scores[i] >= 3000. {
                    counts.lost += 1;
                }
                item.explicits.remove(i);
            }
            if effect.kind == "replace-mod" {
                add_random(rng, &mut item, 1, None, 0);
            }
        }
        "reroll-values" => {
            for m in item
                .explicits
                .iter_mut()
                .filter(|m| affix(m) && !m.fractured)
            {
                let Some(d) = definition(m, &item.item_class) else {
                    continue;
                };
                let tier = d.tiers.iter().find(|t| Some(t.tier) == m.tier).or_else(|| {
                    d.tiers.iter().find(|t| {
                        m.values
                            .first()
                            .is_some_and(|x| (t.min.min(t.max)..=t.min.max(t.max)).contains(x))
                    })
                });
                if let Some(t) = tier {
                    *m = ParsedMod {
                        desecrated: m.desecrated,
                        ..rng.make_mod(d, t)
                    };
                }
            }
        }
        "reroll-all" => {
            upgrade(&mut item, Some("Rare"));
            item.explicits.retain(|m| !affix(m) || m.fractured);
            let have = item.explicits.iter().filter(|m| affix(m)).count() as u32;
            let want = 4 + (rng.next() * 3.) as u32;
            add_random(rng, &mut item, want.saturating_sub(have), None, 0);
        }
        "quality" => item.quality = Some(item.quality.unwrap_or(0).max(effect.to.unwrap_or(20))),
        "socket" => item.sockets = Some(item.sockets.unwrap_or(0).saturating_add(1)),
        "fracture" if !item.explicits.iter().any(|m| m.fractured) => {
            let pool: Vec<_> = item
                .explicits
                .iter()
                .enumerate()
                .filter(|(_, m)| affix(m))
                .map(|(i, _)| i)
                .collect();
            if let Some(i) = rng.choose(&pool) {
                item.explicits[i].fractured = true;
            }
        }
        _ => (),
    }
    item
}

impl Counts {
    fn note(&self, e: &StepEffect, plan: AddPlan) -> String {
        let pct = |n: usize| (100. * n as f64 / SAMPLES as f64).round();
        let hits = pct(self.hits);
        let lost = pct(self.lost);
        let side = e.side.as_deref().unwrap_or("mod");
        let worst = e.target.as_deref() == Some("worst");
        match e.kind.as_str() {
            "add-mod" | "guaranteed-mod" if self.first.is_none() => {
                "No open slot for an eligible mod.".into()
            }
            "guaranteed-mod" => format!(
                "Adds {}. {hits}% chance of a good roll.",
                self.first.as_deref().unwrap_or_default()
            ),
            "add-mod" if plan.fill => {
                let n = rounded(self.uses as f64 / SAMPLES as f64);
                let slots = e
                    .side
                    .as_ref()
                    .map_or_else(|| "slots".to_string(), |s| format!("{s}es"));
                let plural = if n == 1. { "" } else { "s" };
                format!(
                    "Fills open {slots} (~{n} orb{plural}). {hits}% chance of at least one desirable mod."
                )
            }
            "add-mod" => {
                let count = e.count.unwrap_or(1).max(if plan.double { 2 } else { 1 });
                let plural = match (count, side) {
                    (1, _) => "",
                    (_, "mod") => "s",
                    _ => "es",
                };
                format!("Adds {count} random {side}{plural}. {hits}% chance of a desirable mod.")
            }
            "remove-mod" if worst => "Removes the weakest mod.".into(),
            "remove-mod" => {
                format!("Removes a random {side}. {lost}% chance of losing a good mod.")
            }
            "replace-mod" if worst => {
                format!("Replaces the weakest mod. {hits}% chance of a good replacement.")
            }
            "replace-mod" => format!(
                "Replaces a random mod. {hits}% chance of a good replacement, {lost}% chance of losing a good mod."
            ),
            "reroll-values" => format!(
                "Rerolls values. {}% chance of increasing the price.",
                pct(self.improved)
            ),
            "reroll-all" => format!(
                "Rerolls every mod. {}% chance of a sellable item.",
                pct(self.sellable)
            ),
            "quality" | "socket" => {
                "Useful if you plan to use the item yourself. Little effect on resale value.".into()
            }
            "fracture" => {
                "Protects a mod for later crafting. The estimate excludes this benefit.".into()
            }
            "identify" => "Recheck the item after identification.".into(),
            "corrupt" => "Corruption locks the item. Outcome unknown.".into(),
            "none" => "No change to the item.".into(),
            _ => "Cannot estimate this step.".into(),
        }
    }
}

#[derive(Clone)]
struct State {
    samples: Rc<Vec<Rc<Sample>>>,
    cost: f64,
}

fn simulate(
    input: &State,
    effect: &StepEffect,
    plan: AddPlan,
    prices: &PriceSnapshot,
    rng: &mut Rng,
    counts: &mut Counts,
) -> Rc<Vec<Rc<Sample>>> {
    if effect.kind == "none" {
        return input.samples.clone();
    }
    let mut after: Vec<Rc<Sample>> = Vec::with_capacity(SAMPLES);
    for s in input.samples.iter() {
        let item = apply(rng, s, effect, plan, counts);
        // Finishing steps often produce 200 identical items.
        let result = if item == s.item {
            s.clone()
        } else if let Some(last) = after.last().filter(|v| item == v.item) {
            last.clone()
        } else {
            Rc::new(Sample::new(&analyze_item(&item), prices))
        };
        if matches!(
            effect.kind.as_str(),
            "add-mod" | "guaranteed-mod" | "replace-mod"
        ) {
            let start = if effect.kind == "replace-mod" {
                // A failed replacement can leave fewer mods, or the same item
                // when every existing mod is fractured and all slots are full.
                if item.explicits.len() < s.item.explicits.len()
                    || (item.explicits == s.item.explicits
                        && s.item.explicits.iter().all(|m| !affix(m) || m.fractured))
                {
                    after.push(result);
                    continue;
                }
                item.explicits.len().saturating_sub(1)
            } else {
                s.item.explicits.len()
            };
            if let Some(m) = item.explicits.get(start) {
                counts.first.get_or_insert_with(|| {
                    definition(m, &item.item_class)
                        .map_or_else(|| m.text.clone(), |d| d.template.clone())
                });
                counts.hits += usize::from(result.scores[start..].iter().any(|&v| v >= 3000.));
            }
        }
        counts.improved += usize::from(result.price > s.price);
        counts.sellable += usize::from(result.price > 0.);
        after.push(result);
    }
    Rc::new(after)
}

fn set_stats(row: &mut StepValue, samples: &[Rc<Sample>], now: f64, cumulative: f64) {
    let mut values: Vec<_> = samples.iter().map(|s| s.price).collect();
    values.sort_by(f64::total_cmp);
    let avg = values.iter().sum::<f64>() / values.len() as f64;
    let quantile = |q: f64| {
        let p = (values.len() - 1) as f64 * q;
        let lo = values[p.floor() as usize];
        lo + (values[p.ceil() as usize] - lo) * p.fract()
    };
    let profit = rounded(rounded(avg) - now - cumulative);
    row.expected_sell_exalts = Some(rounded(avg));
    row.best_case_exalts = Some(rounded(quantile(0.9).max(avg)));
    row.worst_case_exalts = Some(rounded(quantile(0.1).min(avg)));
    row.expected_profit_exalts = Some(profit);
    row.worth_it = Some(profit > 0.);
    row.kind = "value".into();
}

fn kind(s: &CraftStep) -> &str {
    s.effect.as_ref().map_or("", |e| &e.kind)
}
fn main_step(s: &CraftStep) -> bool {
    matches!(s.branch.as_str(), "" | "main")
}
fn folds(s: &CraftStep) -> bool {
    s.branch != "avoid" && !matches!(kind(s), "" | "modifier" | "none")
}
fn word(title: &str, word: &str) -> bool {
    title
        .split(|c: char| !c.is_alphanumeric())
        .any(|w| w.eq_ignore_ascii_case(word))
}

pub fn project_craft_value(a: &Analysis, prices: &PriceSnapshot) -> Option<CraftProjection> {
    let item = &a.item;
    let plan = &a.steps;
    if plan.is_empty()
        || matches!(item.rarity.as_str(), "Currency" | "Gem" | "Unknown")
        || item.corrupted
        || item.mirrored
        || item.unidentified
    {
        return None;
    }
    let price = |s: &CraftStep| {
        s.currency
            .as_ref()
            .and_then(|id| prices.exalts.get(id))
            .copied()
            .map_or(0., positive)
    };
    let initial = Rc::new(Sample::new(a, prices));
    let now = initial.price;
    let mut main = State {
        samples: Rc::new(vec![initial; SAMPLES]),
        cost: 0.,
    };
    let mut previous = main.clone();
    let mut alternative: Option<(State, bool)> = None;
    let mut rows: Vec<StepValue> = Vec::new();
    for (i, s) in plan.iter().enumerate() {
        let alt = alternative.take();
        let input = if s.branch == "alternative" {
            alt.filter(|(_, modifier)| *modifier || word(&s.title, "then"))
                .map_or_else(|| previous.clone(), |(state, _)| state)
        } else {
            main.clone()
        };
        let mut row = StepValue {
            step_index: i,
            cost_exalts: rounded(price(s)),
            cumulative_cost_exalts: rounded(input.cost + price(s)),
            ..Default::default()
        };
        if s.branch == "avoid" {
            row.note = "Not recommended.".into();
            rows.push(row);
            continue;
        }
        if kind(s) == "modifier" {
            let folded = plan.get(i + 1).is_some_and(folds);
            row.kind = "helper".into();
            row.note = if folded {
                "Used with the next step. Its cost is counted there."
            } else {
                "Changes how the next step works."
            }
            .into();
            if s.branch == "alternative" {
                alternative = Some((input, true));
            } else if main_step(s) && !folded {
                main.cost += price(s);
            }
            rows.push(row);
            continue;
        }
        let omen = i
            .checked_sub(1)
            .map(|k| &plan[k])
            .filter(|p| kind(p) == "modifier" && p.branch != "avoid" && folds(s));
        let helper = omen.and_then(|p| p.currency.as_deref());
        let currency = s.currency.as_deref().unwrap_or("");
        let add = AddPlan {
            fill: kind(s) == "add-mod"
                && (currency == "exalted-orb" || currency.ends_with("-exalted-orb"))
                && !word(&s.title, "one"),
            double: helper == Some("omen-of-greater-exaltation"),
            min_level: if currency.contains("perfect") { 50 } else { 35 },
        };
        let mut counts = Counts::default();
        let after = s
            .effect
            .as_ref()
            .filter(|e| !matches!(e.kind.as_str(), "identify" | "corrupt"))
            .map(|e| {
                simulate(
                    &input,
                    e,
                    add,
                    prices,
                    &mut Rng::for_step(&item.raw_text, i),
                    &mut counts,
                )
            });
        let uses = (counts.uses as f64 / SAMPLES as f64).max(1.);
        let directional = add.fill
            && matches!(
                helper,
                Some("omen-of-sinistral-exaltation" | "omen-of-dextral-exaltation")
            );
        let cost = price(s) * uses + omen.map_or(0., price) * if directional { uses } else { 1. };
        let cumulative = input.cost + cost;
        row.cost_exalts = rounded(cost);
        row.cumulative_cost_exalts = rounded(cumulative);
        row.note = s.effect.as_ref().map_or_else(
            || "Cannot estimate this step.".to_string(),
            |e| counts.note(e, add),
        );
        if matches!(kind(s), "quality" | "socket" | "fracture") {
            row.kind = "finishing".into();
            if main_step(s)
                && let Some(samples) = after
            {
                main.samples = samples;
            }
        } else {
            if let Some(samples) = &after {
                set_stats(&mut row, samples, now, cumulative);
            }
            if main_step(s) {
                previous = main.clone();
                if let Some(samples) = after {
                    main.samples = samples;
                }
                main.cost = cumulative;
            } else if s.branch == "alternative"
                && let Some(samples) = after
            {
                alternative = Some((
                    State {
                        samples,
                        cost: cumulative,
                    },
                    false,
                ));
            }
        }
        if omen.is_some() {
            rows[i - 1].worth_it = row.worth_it;
        }
        rows.push(row);
    }
    Some(recommend(plan, rows, now, prices))
}

fn recommend(
    plan: &[CraftStep],
    rows: Vec<StepValue>,
    now: f64,
    prices: &PriceSnapshot,
) -> CraftProjection {
    let mut best = None;
    let mut best_net = now;
    let mut potential = now;
    let mut expected = f64::NEG_INFINITY;
    let mut upside = f64::NEG_INFINITY;
    let mut high = None;
    let mut first = None;
    for (i, (s, v)) in plan.iter().zip(&rows).enumerate() {
        if !main_step(s) {
            continue;
        }
        if !matches!(kind(s), "" | "none") && v.kind != "finishing" {
            first.get_or_insert(i);
        }
        let Some(sell) = v.expected_sell_exalts else {
            continue;
        };
        let peak = v.best_case_exalts.unwrap_or(0.);
        potential = potential.max(peak);
        let net = sell - v.cumulative_cost_exalts;
        if net > best_net + 1e-9 {
            best = Some(i);
            best_net = net;
        }
        let gain = peak - v.cumulative_cost_exalts - now;
        if gain > upside + 1e-9 {
            high = Some(i);
            upside = gain;
        }
        expected = expected.max(v.expected_profit_exalts.unwrap_or(f64::NEG_INFINITY));
    }
    if let Some(i) = best {
        expected = rows[i].expected_profit_exalts.unwrap_or(expected);
    }
    let mut target = best.filter(|_| expected > (now * 0.03).max(0.5));
    // A speculative play needs enough upside to double the current value
    // and a small expected loss at that same stopping point.
    if target.is_none()
        && upside >= now.max(10.)
        && let Some(i) = high
        && let Some(gain) = rows[i].expected_profit_exalts
        && gain >= -(now * 0.2).max(2.)
    {
        target = Some(i);
        expected = gain;
    }
    let fmt = |v| format_exalts(v, Some(divine_rate(prices)));
    let summary = match (target, best, high) {
        (_, _, None) => "These steps cannot be estimated. Price the item as it is.".to_string(),
        (Some(i), _, _) if Some(i) != best || expected < 0. => format!(
            "Through step {}, the average change after costs is {}. A good roll could sell for {}.",
            i + 1,
            fmt(expected),
            fmt(rows[i].best_case_exalts.unwrap_or_default())
        ),
        (Some(i), _, _) => format!(
            "Following the main plan through step {} should add about {} after costs on average. A good roll could sell for {}.",
            i + 1,
            fmt(expected),
            fmt(rows[i].best_case_exalts.unwrap_or_default())
        ),
        (None, Some(_), _) => "The expected gain is too small to justify crafting.".into(),
        _ if now > 0. => "Selling now is best. Crafting is expected to lose value.".into(),
        _ => "The item is likely to stay near vendor value.".into(),
    };
    CraftProjection {
        steps: rows,
        samples: SAMPLES,
        summary,
        best_stop_index: best,
        first_step_index: first,
        recommend_craft: target.is_some(),
        recommend_stop_index: target,
        sell_now_exalts: rounded(now),
        potential_exalts: rounded(potential),
        expected_profit_exalts: expected.is_finite().then(|| rounded(expected)),
        upside_exalts: upside.is_finite().then(|| rounded(upside)),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::parser::parse_item_text;
    const BOOTS: &str = "Item Class: Boots\nRarity: Rare\nDoom Track\nExpert Bound Boots\n--------\nItem Level: 82\n--------\n+130 to maximum Life\n+40% to Fire Resistance";
    fn step(kind: &str, currency: &str) -> CraftStep {
        CraftStep {
            effect: Some(StepEffect {
                kind: kind.into(),
                ..Default::default()
            }),
            currency: Some(currency.into()),
            branch: "main".into(),
            ..Default::default()
        }
    }
    fn prices() -> PriceSnapshot {
        PriceSnapshot {
            exalts: [
                ("exalted-orb", 1.),
                ("omen-of-greater-exaltation", 20.),
                ("omen-of-sinistral-exaltation", 10.),
                ("fracturing-orb", 100.),
                ("divine-orb", 200.),
                ("regal-orb", 0.5),
            ]
            .into_iter()
            .map(|(s, v)| (s.to_owned(), v))
            .collect(),
            ..Default::default()
        }
    }
    #[test]
    fn repeatable_projection_with_omen_and_finishing_step() {
        let mut a = analyze_item(&parse_item_text(BOOTS));
        a.steps = vec![
            step("fracture", "fracturing-orb"),
            step("modifier", "omen-of-greater-exaltation"),
            step("add-mod", "exalted-orb"),
        ];
        let p = project_craft_value(&a, &prices()).unwrap();
        assert_eq!(p, project_craft_value(&a, &prices()).unwrap());
        assert_eq!(p.steps[0].kind, "finishing");
        assert_eq!(p.steps[0].worth_it, None);
        assert_eq!(p.steps[1].worth_it, p.steps[2].worth_it);
        let v = &p.steps[2];
        assert_eq!(v.cumulative_cost_exalts, 23.);
        assert!(
            v.worst_case_exalts <= v.expected_sell_exalts
                && v.expected_sell_exalts <= v.best_case_exalts
        );
        assert!(v.best_case_exalts.unwrap() <= p.potential_exalts);
    }
    #[test]
    fn directional_omens_recur_and_alternatives_do_not_stack() {
        let mut a = analyze_item(&parse_item_text(BOOTS));
        let mut exalt = step("add-mod", "exalted-orb");
        exalt.effect.as_mut().unwrap().side = Some("prefix".into());
        let mut alt = step("guaranteed-mod", "regal-orb");
        alt.branch = "alternative".into();
        a.steps = vec![step("modifier", "omen-of-sinistral-exaltation"), exalt, alt];
        let p = project_craft_value(&a, &prices()).unwrap();
        assert_eq!(p.steps[1].cost_exalts, 22.);
        assert_eq!(p.steps[2].cumulative_cost_exalts, 0.5);
        a.item.corrupted = true;
        assert!(project_craft_value(&a, &prices()).is_none());
    }
    #[test]
    fn fractured_mod_survives_removal_and_rerolls() {
        let mut item = parse_item_text(BOOTS);
        item.explicits[0].fractured = true;
        let sample = Sample::new(&analyze_item(&item), &prices());
        let mut rng = Rng(1);
        for kind in ["remove-mod", "replace-mod", "reroll-values", "reroll-all"] {
            let effect = StepEffect {
                kind: kind.into(),
                target: Some("random".into()),
                ..Default::default()
            };
            for _ in 0..10 {
                let result = apply(
                    &mut rng,
                    &sample,
                    &effect,
                    AddPlan::default(),
                    &mut Counts::default(),
                );
                assert_eq!(result.explicits[0], item.explicits[0]);
                match kind {
                    "remove-mod" => assert_eq!(result.explicits.len(), 1),
                    "reroll-all" => assert!((4..=6).contains(&result.explicits.len())),
                    _ => assert_eq!(result.explicits.len(), 2),
                }
            }
        }
    }

    #[test]
    fn tier_limits_group_exclusion_and_caps() {
        let mut rng = Rng(1);
        for _ in 0..40 {
            let mut item = ParsedItem {
                rarity: "Rare".into(),
                item_class: "Boots".into(),
                item_level: Some(82),
                ..Default::default()
            };
            add_random(&mut rng, &mut item, 7, None, 50);
            for k in ["prefix", "suffix"] {
                assert!(item.explicits.iter().filter(|m| m.kind == k).count() <= 3);
            }
            let mut groups = std::collections::BTreeSet::new();
            assert!(!item.explicits.is_empty());
            for m in &item.explicits {
                let d = definition(m, "Boots").unwrap();
                assert!(groups.insert(&d.group));
                assert!(
                    d.tiers
                        .iter()
                        .any(|t| Some(t.tier) == m.tier && (50..=82).contains(&t.ilvl))
                );
            }
        }
    }
}
