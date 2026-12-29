//! Build official trade searches locally using the bundled stat catalogue.
use crate::types::{Analysis, ModAssessment, ParsedItem, ParsedMod};
use base64::{Engine, engine::general_purpose::URL_SAFE_NO_PAD};
use flate2::{Compression, write::GzEncoder};
use regex::Regex;
use serde::Deserialize;
use serde_json::{Value, json};
use std::{
    collections::{HashMap, HashSet},
    io::Write,
    sync::LazyLock,
};

pub const DEFAULT_LEAGUE: &str = "Conquerors of Wraeclast";
const BASE: &str = "https://www.pathofexile.com/trade2/search/poe2/";

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum TradeBreadth {
    Exact,
    #[default]
    Similar,
    Broad,
}

pub struct TradeLinkOptions<'a> {
    pub breadth: TradeBreadth,
    pub strictness: Option<f64>,
    pub max_mods: usize,
    pub assessments: &'a [ModAssessment],
}

impl Default for TradeLinkOptions<'_> {
    fn default() -> Self {
        Self {
            breadth: TradeBreadth::Similar,
            strictness: None,
            max_mods: 6,
            assessments: &[],
        }
    }
}

fn normalize(text: &str) -> String {
    text.replace(['‐', '‑', '‒', '–', '—', '―', '−'], "-")
        .replace(['‘', '’'], "'")
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
        .to_lowercase()
}

struct Entry {
    id: String,
    local: bool,
    multiline: bool,
}

static INDEX: LazyLock<HashMap<String, Vec<Entry>>> = LazyLock::new(|| {
    #[derive(Deserialize)]
    struct Stat {
        id: String,
        text: String,
        r#type: String,
    }
    let stats: Vec<Stat> = serde_json::from_str(include_str!("../src/data/trade-stats.json"))
        .expect("bundled trade statistics must be valid JSON");
    let mut index = HashMap::<_, Vec<_>>::new();
    for stat in stats {
        let text = stat.text.trim_end().to_lowercase();
        let plain = text.strip_suffix("(local)");
        let mut lines = plain.unwrap_or(&text).trim_end().split('\n');
        let key = format!(
            "{}|{}",
            stat.r#type,
            normalize(lines.next().unwrap_or_default())
        );
        index.entry(key).or_default().push(Entry {
            id: stat.id,
            local: plain.is_some(),
            multiline: lines.next().is_some(),
        });
    }
    index
});

fn category(class: &str) -> Option<&'static str> {
    Some(match class {
        "Body Armour" => "armour.chest",
        "Helmet" => "armour.helmet",
        "Gloves" => "armour.gloves",
        "Boots" => "armour.boots",
        "Shield" => "armour.shield",
        "Focus" => "armour.focus",
        "Quiver" => "armour.quiver",
        "Amulet" => "accessory.amulet",
        "Ring" => "accessory.ring",
        "Belt" => "accessory.belt",
        "One Hand Mace" => "weapon.onemace",
        "Two Hand Mace" => "weapon.twomace",
        "Spear" => "weapon.spear",
        "Quarterstaff" => "weapon.warstaff",
        "Bow" => "weapon.bow",
        "Crossbow" => "weapon.crossbow",
        "Wand" => "weapon.wand",
        "Staff" => "weapon.staff",
        "Sceptre" => "weapon.sceptre",
        "Claw" => "weapon.claw",
        "Dagger" => "weapon.dagger",
        "One Hand Sword" => "weapon.onesword",
        "Two Hand Sword" => "weapon.twosword",
        "One Hand Axe" => "weapon.oneaxe",
        "Two Hand Axe" => "weapon.twoaxe",
        "Flail" => "weapon.flail",
        _ => return None,
    })
}

fn lookup(kind: &str, template: &str, class: &str) -> Option<Vec<&'static str>> {
    let entries = INDEX.get(&format!("{kind}|{template}")).or_else(|| {
        INDEX.get(&format!(
            "{kind}|{}",
            template.strip_prefix(['+', '-'])?.trim_start()
        ))
    })?;
    let cat = category(class).unwrap_or_default();
    let local = cat.starts_with("weapon.")
        || (cat.starts_with("armour.")
            && class != "Quiver"
            && ["armour", "evasion", "energy shield", "block"]
                .iter()
                .any(|term| template.contains(term)));
    // A single-line stat always beats a multi-line one sharing its first line.
    let rank = |e: &Entry| (e.multiline, e.local != local);
    let best = entries.iter().map(rank).min()?;
    Some(
        entries
            .iter()
            .filter(|e| rank(e) == best)
            .map(|e| e.id.as_str())
            .collect(),
    )
}

struct StatMatch {
    ids: Vec<&'static str>,
    value: Option<f64>,
}

fn match_stat(m: &ParsedMod, class: &str) -> Option<StatMatch> {
    static TAGS: LazyLock<Regex> = LazyLock::new(|| {
        Regex::new(
        r"(?i)\((?:implicit|rune|augment(?:ed)?|enchant(?:ed)?|fractured|desecrated|crafted|unmet|veiled|corrupted|\s*-?\d+(?:\.\d+)?\s*-\s*-?\d+(?:\.\d+)?\s*)\)"
    ).unwrap()
    });
    static NUMBER: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"[+-]?\d+(?:\.\d+)?").unwrap());
    static REDUCED: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"\breduced\b").unwrap());
    static LESS: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"\bless\b").unwrap());

    let clean = normalize(&TAGS.replace_all(&m.text, ""));
    let template = NUMBER.replace_all(&clean, "#");
    let mut numbers = NUMBER
        .find_iter(&clean)
        .filter_map(|v| v.as_str().parse::<f64>().ok());
    let mut value = numbers.next();
    if template.contains("# to #") {
        value = value.zip(numbers.next()).map(|(a, b)| (a + b) / 2.0);
    }
    let special = if m.fractured {
        Some("fractured")
    } else if m.desecrated {
        Some("desecrated")
    } else if matches!(m.kind.as_str(), "implicit" | "rune" | "enchant") {
        Some(m.kind.as_str())
    } else {
        None
    };
    for kind in special.into_iter().chain(["explicit"]) {
        if let Some(ids) = lookup(kind, &template, class) {
            return Some(StatMatch { ids, value });
        }
        let flipped = REDUCED.replace(&template, "increased");
        let flipped = LESS.replace(&flipped, "more");
        if flipped != template {
            if let Some(ids) = lookup(kind, &flipped, class) {
                return Some(StatMatch {
                    ids,
                    value: value.map(|v| -v),
                });
            }
        }
    }
    None
}

struct Candidate {
    stat: StatMatch,
    order: usize,
    weight: f64,
    rating: u8,
    quality: f64,
    active: bool,
}

fn candidates(item: &ParsedItem, opts: &TradeLinkOptions<'_>) -> Vec<Candidate> {
    let unique = item.rarity == "Unique";
    let implicits = item
        .implicits
        .iter()
        .filter(|m| unique || m.kind != "enchant");
    let mut seen = HashSet::new();
    let mut found = Vec::new();
    for (order, m) in item.explicits.iter().chain(implicits).enumerate() {
        let Some(stat) = match_stat(m, &item.item_class) else {
            continue;
        };
        if !seen.insert(stat.ids[0]) {
            continue;
        }
        let assessment = opts.assessments.iter().find(|a| a.parsed.text == m.text);
        let weight = assessment
            .and_then(|a| a.def.as_ref())
            .map_or(-1., |d| d.value);
        let rating = match assessment.map(|a| a.rating.as_str()) {
            Some("great") => 4,
            Some("good") => 3,
            Some("ok") => 2,
            Some("filler") => 1,
            _ => 0,
        };
        let quality = assessment.and_then(|a| a.roll_quality).unwrap_or(-1.);
        found.push(Candidate {
            stat,
            order,
            weight,
            rating,
            quality,
            active: false,
        });
    }
    found.sort_by(|a, b| {
        b.weight
            .total_cmp(&a.weight)
            .then(b.rating.cmp(&a.rating))
            .then(b.quality.total_cmp(&a.quality))
    });
    found.truncate(opts.max_mods);
    match opts.breadth {
        TradeBreadth::Exact => found.iter_mut().for_each(|c| c.active = true),
        TradeBreadth::Similar => {
            for c in &mut found {
                c.active = c.rating >= 3 || c.weight >= 6.;
            }
            if !unique && !found.iter().any(|c| c.active) {
                for c in found.iter_mut().take(2) {
                    c.active = true;
                }
            }
        }
        TradeBreadth::Broad => {
            for c in found
                .iter_mut()
                .filter(|c| !unique || c.weight >= 0.)
                .take(3)
            {
                c.active = true;
            }
        }
    }
    found.sort_by_key(|c| c.order);
    found
}

fn stat_filter(id: &str, value: Option<f64>, factor: f64) -> Value {
    let mut filter = json!({"id": id});
    if let Some(v) = value.filter(|v| v.is_finite() && *v > 0.) {
        let raw = v * factor + 1e-9;
        if v >= 1. {
            filter["value"] = json!({"min": raw.floor().max(1.).min(v) as u64});
        } else {
            let min = (raw * 10.).floor() / 10.;
            if min > 0. && min <= v {
                filter["value"] = json!({"min": min});
            }
        }
    }
    filter
}

fn stat_groups(item: &ParsedItem, opts: &TradeLinkOptions<'_>) -> Vec<Value> {
    let factor = opts
        .strictness
        .unwrap_or(match opts.breadth {
            TradeBreadth::Exact => 0.9,
            TradeBreadth::Similar => 0.75,
            TradeBreadth::Broad => 0.6,
        })
        .clamp(0., 1.);
    let candidates = candidates(item, opts);
    let count = candidates.iter().filter(|c| c.active).count();
    let minimum = match opts.breadth {
        TradeBreadth::Similar if count > 3 => Some(count - 1),
        TradeBreadth::Broad if count == 3 => Some(2),
        _ => None,
    };
    let mut groups = Vec::new();
    let mut required = Vec::new();
    let mut counted = Vec::new();
    for c in candidates.iter().filter(|c| c.active) {
        let filters = c
            .stat
            .ids
            .iter()
            .map(|id| stat_filter(id, c.stat.value, factor));
        if minimum.is_some() {
            counted.extend(filters);
        } else if c.stat.ids.len() > 1 {
            // Ambiguous IDs represent alternatives for a single modifier.
            groups.push(
                json!({"type":"count", "value":{"min":1}, "filters":filters.collect::<Vec<_>>()}),
            );
        } else {
            required.extend(filters);
        }
    }
    if let Some(min) = minimum {
        groups.push(json!({"type":"count","value":{"min":min},"filters":counted}));
    }
    for c in candidates.iter().filter(|c| !c.active) {
        let mut filter = stat_filter(c.stat.ids[0], c.stat.value, factor);
        filter["disabled"] = json!(true);
        required.push(filter);
    }
    groups.insert(0, json!({"type":"and","filters":required}));
    groups
}

pub fn build_trade_query(item: &ParsedItem, opts: TradeLinkOptions<'_>) -> Value {
    let rarity = match item.rarity.as_str() {
        "Unique" | "Rare" | "Magic" | "Normal" => item.rarity.to_lowercase(),
        _ => "nonunique".into(),
    };
    let unique = rarity == "unique";
    let base = matches!(rarity.as_str(), "normal" | "magic");
    let exact = opts.breadth == TradeBreadth::Exact;
    let mut query = json!({"status":{"option":"online"}, "stats": stat_groups(item,&opts)});
    let mut types = json!({"rarity":{"option":rarity}});
    if let Some(cat) = category(&item.item_class).filter(|_| !exact && !base && !unique) {
        types["category"] = json!({"option":cat});
    } else if let Some(t) = &item.base_type {
        query["type"] = json!(t);
    }
    if let Some(level) = item
        .item_level
        .filter(|&n| base || (!unique && exact && n >= 75))
    {
        types["ilvl"] = json!({"min":level});
    }
    query["filters"] = json!({"type_filters":{"filters":types}});
    if unique {
        if let Some(name) = &item.name {
            query["name"] = json!(name);
        }
        query["filters"]["misc_filters"] =
            json!({"filters":{"corrupted":{"option":item.corrupted.to_string()}}});
    }
    json!({"query":query,"sort":{"price":"asc"}})
}

pub fn build_trade_url(analysis: &Analysis, league: &str, breadth: TradeBreadth) -> String {
    let opts = TradeLinkOptions {
        breadth,
        assessments: &analysis.mods,
        ..Default::default()
    };
    let body = build_trade_query(&analysis.item, opts);
    let league = if league.trim().is_empty() {
        DEFAULT_LEAGUE
    } else {
        league.trim()
    };
    let base = format!("{BASE}{}", urlencoding::encode(league));
    // The compressed form contains only the inner query. The legacy URL uses the entire body.
    let mut encoder = GzEncoder::new(Vec::new(), Compression::default());
    match encoder
        .write_all(body["query"].to_string().as_bytes())
        .and_then(|_| encoder.finish())
    {
        Ok(bytes) => format!("{base}/{}", URL_SAFE_NO_PAD.encode(bytes)),
        Err(_) => format!("{base}?q={}", urlencoding::encode(&body.to_string())),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use flate2::read::GzDecoder;

    fn line(text: &str) -> ParsedMod {
        ParsedMod {
            text: text.into(),
            kind: "prefix".into(),
            ..Default::default()
        }
    }

    fn helmet() -> ParsedItem {
        ParsedItem {
            item_class: "Helmet".into(),
            base_type: Some("Gladiatorial Helm".into()),
            rarity: "Rare".into(),
            item_level: Some(81),
            explicits: [
                "+92(90-99)   to MAXIMUM Life (crafted)",
                "+38% to Fire Resistance",
                "+31% to Cold Resistance",
                "+12 to Dexterity",
                "14% increased Rarity of Items found",
                "+64 to Accuracy Rating",
            ]
            .map(line)
            .into(),
            ..Default::default()
        }
    }

    #[test]
    fn stat_ids_distinguish_local_and_global_modifiers() {
        let energy = line("+50 to maximum Energy Shield");
        assert_eq!(
            match_stat(&energy, "Helmet").unwrap().ids,
            ["explicit.stat_4052037485"]
        );
        assert_eq!(
            match_stat(&energy, "Ring").unwrap().ids,
            ["explicit.stat_3489782002"]
        );
        let mut implicit = line("+20% to Cold Resistance (implicit)");
        implicit.kind = "implicit".into();
        assert_eq!(
            match_stat(&implicit, "Ring").unwrap().ids,
            ["implicit.stat_4220027924"]
        );
        implicit.text = "164% increased Physical Damage".into();
        assert_eq!(
            match_stat(&implicit, "Bow").unwrap().ids,
            ["explicit.stat_1509134228"]
        );
        assert!(match_stat(&line("unknown text"), "Bow").is_none());
    }

    #[test]
    fn damage_range_and_negative_rolls() {
        let m = match_stat(&line("Adds 22 to 38 Physical Damage"), "Bow").unwrap();
        assert_eq!(m.value, Some(30.));
        assert_eq!(
            stat_filter(m.ids[0], m.value, 0.9),
            json!({"id":"explicit.stat_1940865751","value":{"min":27}})
        );
        let m = match_stat(&line("10% reduced Attribute Requirements"), "Ring").unwrap();
        assert_eq!(m.value, Some(-10.));
        assert_eq!(
            stat_filter(m.ids[0], m.value, 0.9),
            json!({"id":"explicit.stat_3639275092"})
        );
        assert_eq!(stat_filter("x", Some(0.5), 0.9)["value"]["min"], 0.4);
        assert_eq!(stat_filter("x", Some(3.), 0.1)["value"]["min"], 1);
    }

    #[test]
    fn search_breadth_changes_filters_and_minima() {
        let item = helmet();
        let search = |breadth| {
            build_trade_query(
                &item,
                TradeLinkOptions {
                    breadth,
                    ..Default::default()
                },
            )["query"]
                .take()
        };
        let exact = search(TradeBreadth::Exact);
        assert_eq!(exact["type"], "Gladiatorial Helm");
        assert_eq!(
            exact["filters"]["type_filters"]["filters"]["ilvl"]["min"],
            81
        );
        let filters = exact["stats"][0]["filters"].as_array().unwrap();
        assert_eq!(filters.len(), 6);
        assert_eq!(
            filters[0],
            json!({"id":"explicit.stat_3299347043","value":{"min":82}})
        );
        assert_eq!(filters[4]["id"], "explicit.stat_3917489142");
        let similar = search(TradeBreadth::Similar);
        assert!(similar.get("type").is_none());
        assert_eq!(
            similar["filters"]["type_filters"]["filters"]["category"]["option"],
            "armour.helmet"
        );
        assert_eq!(similar["stats"][0]["filters"][0]["value"]["min"], 69);
        assert_eq!(similar["stats"][0]["filters"][2]["disabled"], true);
        let broad = search(TradeBreadth::Broad);
        assert_eq!(broad["stats"][1]["value"]["min"], 2);
        assert_eq!(broad["stats"][1]["filters"][0]["value"]["min"], 55);
    }

    #[test]
    fn ratings_choose_the_most_important_stats_before_truncating() {
        let item = helmet();
        let ratings = item
            .explicits
            .iter()
            .enumerate()
            .map(|(i, m)| ModAssessment {
                parsed: m.clone(),
                rating: if i == 5 {
                    "great"
                } else if i > 0 {
                    "good"
                } else {
                    "filler"
                }
                .into(),
                ..Default::default()
            })
            .collect::<Vec<_>>();
        let search = |max_mods| {
            build_trade_query(
                &item,
                TradeLinkOptions {
                    assessments: &ratings,
                    max_mods,
                    strictness: Some(2.),
                    ..Default::default()
                },
            )
        };
        assert_eq!(search(6)["query"]["stats"][1]["value"]["min"], 4);
        assert_eq!(
            search(1)["query"]["stats"][0]["filters"][0],
            json!({"id":"explicit.stat_803737631","value":{"min":64}})
        );
    }

    #[test]
    fn unique_and_plain_bases() {
        let mut item = helmet();
        item.rarity = "Unique".into();
        item.name = Some("Example".into());
        item.corrupted = true;
        let q = build_trade_query(&item, Default::default());
        assert_eq!(q["query"]["name"], "Example");
        assert_eq!(
            q["query"]["filters"]["misc_filters"]["filters"]["corrupted"]["option"],
            "true"
        );
        assert!(
            q["query"]["filters"]["type_filters"]["filters"]
                .get("ilvl")
                .is_none()
        );
        for rarity in ["Normal", "Magic"] {
            item.rarity = rarity.into();
            item.item_level = Some(42);
            let q = build_trade_query(&item, Default::default());
            assert_eq!(q["query"]["type"], "Gladiatorial Helm");
            assert_eq!(
                q["query"]["filters"]["type_filters"]["filters"]["ilvl"]["min"],
                42
            );
        }
    }

    #[test]
    fn compressed_url_round_trips_only_the_inner_query() {
        let analysis = Analysis {
            item: helmet(),
            ..Default::default()
        };
        for breadth in [
            TradeBreadth::Exact,
            TradeBreadth::Similar,
            TradeBreadth::Broad,
        ] {
            let url = build_trade_url(&analysis, "HC SSF/Test League", breadth);
            let encoded = url
                .strip_prefix(&format!("{BASE}HC%20SSF%2FTest%20League/"))
                .unwrap();
            let bytes = URL_SAFE_NO_PAD.decode(encoded).unwrap();
            let decoded: Value = serde_json::from_reader(GzDecoder::new(bytes.as_slice())).unwrap();
            let query = build_trade_query(
                &analysis.item,
                TradeLinkOptions {
                    breadth,
                    ..Default::default()
                },
            );
            assert_eq!(decoded, query["query"]);
        }
    }
}
