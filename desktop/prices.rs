//! Currency snapshots and suggested in-game listing notes.
use crate::{data::currencies, types::*};
use serde_json::Value;
use std::collections::BTreeMap;

pub fn fallback_prices() -> PriceSnapshot {
    let exalts: BTreeMap<_, _> = currencies()
        .iter()
        .map(|c| (c.id.clone(), c.approx_exalts))
        .collect();
    PriceSnapshot {
        source: "built-in estimates".into(),
        divine_in_exalts: exalts.get("divine-orb").copied(),
        is_fallback: true,
        exalts,
        ..Default::default()
    }
}

pub fn bundled() -> PriceSnapshot {
    normalize(include_str!("../public/prices.json")).unwrap_or_else(|_| fallback_prices())
}

fn positive(n: &f64) -> bool {
    n.is_finite() && *n > 0.
}

fn prices_map(raw: &Value) -> BTreeMap<String, f64> {
    raw.as_object()
        .into_iter()
        .flatten()
        .filter(|(k, _)| !k.trim().is_empty())
        .filter_map(|(k, v)| Some((k.clone(), v.as_f64().filter(positive)?)))
        .collect()
}

/// Keep usable quotes when the upstream snapshot contains malformed rows.
pub fn normalize(raw: &str) -> Result<PriceSnapshot, String> {
    let v: Value = serde_json::from_str(raw).map_err(|e| e.to_string())?;
    let live = prices_map(&v["exalts"]);
    if live.len() < 5 {
        return Err("Snapshot contains fewer than five valid currency prices".into());
    }
    let mut snapshot = fallback_prices();
    snapshot.is_fallback = false;
    snapshot.estimated_ids = snapshot
        .exalts
        .keys()
        .filter(|id| !live.contains_key(*id))
        .cloned()
        .collect();
    snapshot.exalts.extend(live);
    snapshot.divine_in_exalts = v["divineInExalts"]
        .as_f64()
        .filter(positive)
        .or_else(|| snapshot.exalts.get("divine-orb").copied());
    snapshot.source = v["source"]
        .as_str()
        .filter(|s| !s.is_empty())
        .unwrap_or("unknown")
        .to_owned();
    snapshot.league = v["league"].as_str().map(str::to_owned);
    snapshot.updated_at = v["updatedAt"].as_str().map(str::to_owned);
    snapshot.uniques = prices_map(&v["uniques"]);
    for (name, points) in v["bases"].as_object().into_iter().flatten() {
        if name.trim().is_empty() {
            continue;
        }
        let mut levels = BTreeMap::new();
        for p in points.as_array().into_iter().flatten() {
            let Some(level) = p["ilvl"]
                .as_f64()
                .filter(|l| (1.0..=100.0).contains(l) && l.fract() == 0.)
            else {
                continue;
            };
            let Some(exalts) = p["exalts"].as_f64().filter(positive) else {
                continue;
            };
            let ilvl = level as u32;
            levels.entry(ilvl).or_insert(BasePoint { ilvl, exalts });
        }
        if !levels.is_empty() {
            snapshot
                .bases
                .insert(name.clone(), levels.into_values().collect());
        }
    }
    Ok(snapshot)
}

pub fn divine_rate(p: &PriceSnapshot) -> f64 {
    p.divine_in_exalts
        .filter(positive)
        .or_else(|| p.exalts.get("divine-orb").copied().filter(positive))
        .unwrap_or(200.)
}

pub fn format_exalts(n: f64, divine: Option<f64>) -> String {
    if !n.is_finite() {
        return "? ex".into();
    }
    let (value, digits, unit) = if let Some(rate) = divine.filter(positive).filter(|r| n >= r * 0.5)
    {
        let d = n / rate;
        (d, if d >= 10. { 0 } else { 1 }, "div")
    } else {
        let a = n.abs();
        (
            n,
            if a < 0.1 {
                3
            } else if a < 10. {
                2
            } else if a < 100. {
                1
            } else {
                0
            },
            "ex",
        )
    };
    let scale = 10_f64.powi(digits);
    let rounded = (value * scale).round() / scale;
    format!("{} {unit}", if rounded == 0. { 0. } else { rounded })
}

#[derive(Debug, Clone)]
pub struct BasePrice {
    pub name: String,
    pub ilvl: u32,
    pub exalts: f64,
}

#[derive(Debug, Clone)]
pub struct UniquePrice {
    pub name: String,
    pub exalts: f64,
}

pub fn lookup_base_price(
    p: &PriceSnapshot,
    base_type: Option<&str>,
    level: Option<u32>,
) -> Option<BasePrice> {
    let key = |s: &str| {
        s.to_lowercase()
            .replace(['\'', '’', '`'], "")
            .split_whitespace()
            .collect::<Vec<_>>()
            .join(" ")
    };
    let base = base_type?;
    let (name, points) = p.bases.get_key_value(base).or_else(|| {
        let want = key(base);
        p.bases
            .iter()
            .find(|(k, _)| !want.is_empty() && key(k) == want)
    })?;
    let valid = points.iter().filter(|p| positive(&p.exalts));
    let point = match level {
        Some(l) => valid.filter(|p| p.ilvl <= l).max_by_key(|p| p.ilvl),
        None => valid.min_by_key(|p| p.ilvl),
    }?;
    Some(BasePrice {
        name: name.clone(),
        ilvl: point.ilvl,
        exalts: point.exalts,
    })
}

pub fn lookup_unique_price(name: Option<&str>, p: &PriceSnapshot) -> Option<UniquePrice> {
    let name = name.filter(|s| !s.is_empty())?;
    let key = |s: &str| {
        s.chars()
            .filter(char::is_ascii_alphanumeric)
            .collect::<String>()
            .to_ascii_lowercase()
    };
    let (stored, &exalts) = p
        .uniques
        .get_key_value(name)
        .filter(|(_, v)| positive(v))
        .or_else(|| {
            let want = key(name);
            p.uniques
                .iter()
                .find(|(k, v)| !want.is_empty() && positive(v) && key(k) == want)
        })?;
    Some(UniquePrice {
        name: stored.clone(),
        exalts,
    })
}

#[derive(Clone, Debug)]
pub struct ListingEstimate {
    pub low_exalts: f64,
    pub high_exalts: f64,
    pub suggest_exalts: f64,
    pub centre_exalts: f64,
    pub list_in: String,
    pub note: String,
    pub confidence: String,
    pub basis: String,
    pub notes: Vec<String>,
}

fn bounded_score(s: f64) -> f64 {
    if s.is_finite() { s.clamp(0., 100.) } else { 0. }
}

/// Log-linear interpolation between the advisor's price anchors.
pub fn score_to_exalts(score: f64, div: f64) -> f64 {
    let s = bounded_score(score);
    let anchors: [(f64, f64); 8] = [
        (0., 0.5),
        (25., 1.),
        (40., 2.),
        (55., 9.),
        (70., 50.),
        (80., div),
        (90., 4. * div),
        (100., 20. * div),
    ];
    for pair in anchors.windows(2) {
        let (s0, v0) = pair[0];
        let (s1, v1) = pair[1];
        if s <= s1 {
            return (v0.ln() + (s - s0) / (s1 - s0) * (v1.ln() - v0.ln())).exp();
        }
    }
    20. * div
}

pub fn round_exalts(n: f64) -> f64 {
    if !n.is_finite() || n <= 1. {
        return 1.;
    }
    let step = if n > 150. {
        10.
    } else if n > 50. {
        5.
    } else {
        1.
    };
    (n / step).round() * step
}

pub fn round_divines(d: f64) -> f64 {
    if !d.is_finite() || d <= 0.5 {
        0.5
    } else if d < 5. {
        (d * 2.).round() / 2.
    } else {
        d.round()
    }
}

fn tier_rank(m: &ModAssessment) -> Option<u32> {
    if let Some(t) = m.parsed.tier {
        return Some(
            m.def
                .as_ref()
                .and_then(|d| d.tiers.iter().position(|x| x.tier == t))
                .map_or(t.max(1), |i| i as u32 + 1),
        );
    }
    let tiers = &m.def.as_ref()?.tiers;
    let v = *m.parsed.values.first()?;
    let best = tiers.first()?;
    tiers
        .iter()
        .position(|x| (x.min.min(x.max)..=x.max.max(x.min)).contains(&v))
        .map(|i| i as u32 + 1)
        .or_else(|| (v > best.min.max(best.max)).then_some(1))
}

fn great_strength(m: &ModAssessment) -> f64 {
    let tier = match tier_rank(m) {
        Some(1) => 1.,
        Some(2) | None => 0.85,
        _ => 0.7,
    };
    let roll = m
        .roll_quality
        .filter(|x| x.is_finite())
        .map_or(0.9, |r| 0.8 + 0.2 * (r / 100.).clamp(0., 1.));
    let demand = m
        .def
        .as_ref()
        .map_or(1., |d| (0.85 + 0.05 * (d.value - 6.)).clamp(0.85, 1.));
    tier * roll * demand
}

fn finish(
    raw: f64,
    div: f64,
    confidence: &str,
    basis: String,
    notes: Vec<String>,
) -> ListingEstimate {
    let centre = if positive(&raw) { raw } else { 1. };
    let (amount, unit, suggest) = if centre >= 0.75 * div {
        let amount = round_divines(centre / div);
        (amount, "divine", amount * div)
    } else {
        let amount = round_exalts(centre);
        (amount, "exalted", amount)
    };
    let (lo, hi) = match confidence {
        "market" => (0.8 / 0.95, 1.1 / 0.95),
        "rough" => (0.4, 2.5),
        _ => (0.6, 1.7),
    };
    let mut low = round_exalts(centre * lo);
    if low > suggest {
        low = suggest.floor().max(1.).min(suggest);
    }
    let mut high = round_exalts(centre * hi);
    if high < suggest {
        high = suggest.ceil();
    }
    if confidence != "market" && high <= low {
        high = round_exalts(suggest * 2.);
    }
    ListingEstimate {
        low_exalts: low,
        high_exalts: high,
        suggest_exalts: suggest,
        centre_exalts: centre,
        list_in: format!("{unit}-orb"),
        note: format!("~price {amount} {unit}"),
        confidence: confidence.into(),
        basis,
        notes,
    }
}

pub fn price_age_hours(p: &PriceSnapshot) -> Option<f64> {
    let then = chrono::DateTime::parse_from_rfc3339(p.updated_at.as_deref()?).ok()?;
    Some(
        (chrono::Utc::now() - then.to_utc())
            .num_milliseconds()
            .max(0) as f64
            / 3_600_000.,
    )
}

pub fn estimate_listing_price(a: &Analysis, p: &PriceSnapshot) -> Option<ListingEstimate> {
    let item = &a.item;
    let rarity = item.rarity.as_str();
    if matches!(rarity, "Currency" | "Gem" | "Unknown") {
        return None;
    }
    let div = divine_rate(p);
    let mut notes = Vec::<String>::new();
    if p.is_fallback {
        notes.push("Currency values use built-in estimates.".into());
    }
    let base = lookup_base_price(p, item.base_type.as_deref(), item.item_level);
    if rarity == "Normal"
        && !item.corrupted
        && let Some(b) = &base
    {
        let mut extras = vec![];
        if let Some(q) = item.quality.filter(|q| *q >= 15) {
            extras.push(format!("{q}% quality"));
        }
        if let Some(n) = item.sockets.filter(|n| *n > 0) {
            extras.push(format!("{n} socket{}", if n > 1 { "s" } else { "" }));
        }
        if !extras.is_empty() {
            notes.push(format!(
                "With {}, this may sell above the plain base price.",
                extras.join(" and ")
            ));
        }
        if item.mirrored {
            notes.push(
                "Mirrored items cannot be modified. Most crafters will skip this one.".into(),
            );
        }
        return Some(finish(
            b.exalts * 0.95,
            div,
            "market",
            format!(
                "poe.ninja price for a normal {}, item level {}+",
                b.name, b.ilvl
            ),
            notes,
        ));
    }

    // A vendor verdict can still represent a valuable unfinished crafting base.
    let room = matches!(rarity, "Normal" | "Magic")
        || (rarity == "Rare" && (a.open_prefixes > 0 || a.open_suffixes > 0));
    let ilvl = item.item_level.unwrap_or_default();
    let floor = if room && !item.corrupted && !item.mirrored && !item.unidentified {
        base.as_ref().map(|b| b.exalts * 0.8).or(match ilvl {
            81.. => Some(5.),
            75.. => Some(2.),
            _ => None,
        })
    } else {
        None
    };
    if a.verdict == "vendor" && floor.is_none() {
        return None;
    }

    // Remove the advisor's quality bonus before interpolation to avoid amplifying it.
    let score = bounded_score(a.score);
    let q = item.quality.unwrap_or_default().min(20) as f64 / 20.;
    let mut centre = score_to_exalts(score - 3. * q, div);
    if !matches!(
        item.item_class.as_str(),
        "Amulet" | "Ring" | "Belt" | "Jewel"
    ) {
        centre *= 1. + 0.04 * q;
    }
    if rarity == "Unique" {
        if item.corrupted {
            notes.push(
                "Corrupted. Compare the implicit and corruption outcome with trade listings."
                    .into(),
            );
        }
        if item.mirrored {
            notes.push("Mirrored items cannot be modified further.".into());
        }
        if let Some(u) = lookup_unique_price(item.name.as_deref(), p) {
            return Some(finish(
                u.exalts * 0.95,
                div,
                "market",
                format!("poe.ninja price for {}", u.name),
                notes,
            ));
        }
        if item.corrupted {
            centre *= 0.6;
        }
        notes.push(format!(
            "No market price found for {}. Check trade before listing.",
            item.name.as_deref().unwrap_or("this unique")
        ));
        return Some(finish(
            centre,
            div,
            "rough",
            format!("Rough guess from roll quality (score {score})"),
            notes,
        ));
    }

    let (mut great, mut good, mut unknown, mut affixes) = (0, 0, 0, 0);
    let (mut strength, mut rolls, mut total_roll) = (0., 0, 0.);
    for m in &a.mods {
        if !matches!(m.parsed.kind.as_str(), "prefix" | "suffix" | "unknown") {
            continue;
        }
        affixes += 1;
        match m.rating.as_str() {
            "great" => {
                great += 1;
                strength += great_strength(m);
            }
            "good" => good += 1,
            "unknown" => {
                unknown += 1;
                continue;
            }
            _ => continue,
        }
        if let Some(r) = m.roll_quality.filter(|x| x.is_finite()) {
            rolls += 1;
            total_roll += r;
        }
    }
    centre *= 1. + 0.15 * great.min(4) as f64;
    let excess = (strength - 3.).clamp(0., 3.);
    centre *= (0.18 * excess * excess).exp();
    centre *= 1. + 0.08 * good.min(6) as f64;
    if rolls > 0 {
        centre *= 0.75 + 0.5 * (total_roll / rolls as f64 / 100.).clamp(0., 1.);
    }
    let valuable_base = matches!(rarity, "Normal" | "Magic") && ilvl >= 81 && !item.corrupted;
    if valuable_base {
        centre = (centre * 1.3).max(5.);
        notes.push(format!(
            "Item level {ilvl} makes this a valuable crafting base."
        ));
    }
    if item.corrupted {
        centre *= 0.6;
        notes.push("Corrupted. Buyers pay less because it cannot be crafted further.".into());
    }
    let floor_applied = floor.is_some_and(|f| f > centre);
    if let Some(f) = floor {
        if let Some(b) = &base
            && great + good == 0
        {
            notes.push(format!(
                "Base alone is worth about {} exalted (poe.ninja, item level {}+).",
                round_exalts(b.exalts),
                b.ilvl
            ));
        }
        centre = centre.max(f);
        if floor_applied && !valuable_base {
            notes.push("Priced as a crafting base with room for more mods.".into());
        }
    }
    if item.mirrored {
        notes.push("Mirrored items cannot be modified further.".into());
    }
    if item.unidentified {
        notes.push(
            "Unidentified. Identify this item first to see the mods that affect its price.".into(),
        );
    }
    let rough = item.unidentified || unknown * 2 > affixes;
    let basis = if floor_applied && let Some(b) = &base {
        format!(
            "Crafting base valued from the poe.ninja price for a normal {}, item level {}+",
            b.name, b.ilvl
        )
    } else if floor_applied {
        format!("Crafting base at item level {ilvl} with room for more mods (score {score})")
    } else if item.unidentified {
        format!(
            "Rough guess for an unidentified {} item (score {score})",
            rarity.to_lowercase()
        )
    } else if rough {
        format!("Rough guess from score {score}. Most mods could not be matched.")
    } else if valuable_base && great + good == 0 {
        format!("Estimated from base and item level {ilvl} (score {score})")
    } else {
        let mut parts = vec![];
        if great > 0 {
            parts.push(format!("{great} great"));
        }
        if good > 0 {
            parts.push(format!("{good} good"));
        }
        let mods = if parts.is_empty() {
            "its mods".into()
        } else {
            format!(
                "{} mod{}",
                parts.join(" and "),
                if good == 1 || good == 0 && great == 1 {
                    ""
                } else {
                    "s"
                }
            )
        };
        format!("Estimated from {mods} (score {score})")
    };
    notes.push("Check the trade site for similar items before listing.".into());
    let confidence = if rough && !(floor_applied && base.is_some()) {
        "rough"
    } else {
        "estimate"
    };
    Some(finish(centre, div, confidence, basis, notes))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn item(rarity: &str) -> Analysis {
        Analysis {
            item: ParsedItem {
                rarity: rarity.into(),
                ..Default::default()
            },
            verdict: "sell-as-is".into(),
            score: 45.,
            ..Default::default()
        }
    }

    #[test]
    fn embedded_and_fallback_prices_are_usable() {
        let fb = fallback_prices();
        assert_eq!(fb.exalts.len(), currencies().len());
        assert!(fb.exalts.values().all(positive));
        assert_eq!(fb.exalts["exalted-orb"], 1.);
        assert!(fb.is_fallback && price_age_hours(&fb).is_none());
        let p = bundled();
        assert!(!p.is_fallback);
        assert!(divine_rate(&p) > 1.);
        assert!(price_age_hours(&p).unwrap() >= 0.);
    }

    #[test]
    fn normalization_filters_invalid_rows() {
        assert!(normalize(r#"{"exalts":{"a":1,"b":2,"c":3,"d":4,"e":0}}"#).is_err());
        let p=normalize(r#"{
            "exalts":{"a":1,"divine-orb":250,"c":3,"d":4,"e":5,"f":false,"g":0},
            "uniques":{"X":100,"bad":-1},
            "bases":{"Hunter's Hood":[{"ilvl":82,"exalts":5},{"ilvl":82,"exalts":99},{"ilvl":41,"exalts":2},{"ilvl":101,"exalts":4},null]}
        }"#).unwrap();
        assert!(!p.exalts.contains_key("f") && !p.exalts.contains_key("g"));
        assert!(p.estimated_ids.iter().any(|k| k == "exalted-orb"));
        assert_eq!(divine_rate(&p), 250.);
        assert_eq!(p.uniques.len(), 1);
        assert_eq!(p.bases["Hunter's Hood"].len(), 2);
        let price =
            |level| lookup_base_price(&p, Some("  HUNTER’S   HOOD"), level).map(|b| b.exalts);
        assert_eq!(price(None), Some(2.));
        assert_eq!(price(Some(40)), None);
        assert_eq!(price(Some(80)), Some(2.));
        assert_eq!(price(Some(83)), Some(5.));
    }

    #[test]
    fn prices_format_and_round() {
        for (n, s) in [
            (0.0123, "0.012 ex"),
            (3.456, "3.46 ex"),
            (12.34, "12.3 ex"),
            (99., "99 ex"),
            (100., "0.5 div"),
            (2100., "11 div"),
            (f64::NAN, "? ex"),
        ] {
            assert_eq!(format_exalts(n, Some(200.)), s);
        }
        assert_eq!(round_exalts(53.), 55.);
        assert_eq!(round_exalts(154.), 150.);
        assert_eq!(round_divines(3.7), 3.5);
        assert_eq!(round_divines(6.7), 7.);
        assert_eq!(divine_rate(&PriceSnapshot::default()), 200.);
    }

    #[test]
    fn market_prices_undercut_by_five_percent() {
        let mut p = PriceSnapshot::default();
        p.uniques.insert("Atziri's Step".into(), 400.);
        let mut a = item("Unique");
        a.item.name = Some("ATZIRI’S STEP".into());
        let e = estimate_listing_price(&a, &p).unwrap();
        assert_eq!(e.confidence, "market");
        assert_eq!(e.centre_exalts, 380.);
        assert_eq!(e.note, "~price 2 divine");
        p.uniques.clear();
        assert_eq!(estimate_listing_price(&a, &p).unwrap().confidence, "rough");
    }

    #[test]
    fn crafting_floor_only_for_usable_bases() {
        let mut p = PriceSnapshot::default();
        p.bases.insert(
            "Heavy Belt".into(),
            vec![BasePoint {
                ilvl: 1,
                exalts: 20.,
            }],
        );
        let mut a = item("Normal");
        a.verdict = "vendor".into();
        a.item.base_type = Some("Heavy Belt".into());
        let value = |a: &Analysis| estimate_listing_price(a, &p).map(|e| e.centre_exalts);
        assert_eq!(value(&a), Some(19.));
        a.item.rarity = "Rare".into();
        assert_eq!(value(&a), None);
        a.open_suffixes = 1;
        assert_eq!(value(&a), Some(16.));
        a.item.corrupted = true;
        assert_eq!(value(&a), None);
    }

    #[test]
    fn score_curve_and_listing_range_are_consistent() {
        for rate in [80., 200., 500.] {
            let p = PriceSnapshot {
                divine_in_exalts: Some(rate),
                ..Default::default()
            };
            let mut a = item("Rare");
            let mut previous = 0.;
            for score in 0..=100 {
                a.score = score as f64;
                let e = estimate_listing_price(&a, &p).unwrap();
                assert!(e.low_exalts <= e.suggest_exalts && e.suggest_exalts <= e.high_exalts);
                assert!(e.centre_exalts > previous);
                previous = e.centre_exalts;
            }
            a.mods = vec![
                ModAssessment {
                    parsed: ParsedMod {
                        kind: "prefix".into(),
                        tier: Some(1),
                        ..Default::default()
                    },
                    rating: "great".into(),
                    roll_quality: Some(100.),
                    ..Default::default()
                };
                6
            ];
            assert!(estimate_listing_price(&a, &p).unwrap().centre_exalts > 50. * rate);
        }
    }
}
