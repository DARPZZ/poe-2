//! Deterministic crafting heuristics. Hit rates are fractions of eligible mod groups,
//! not drop weights or promises about exchange prices.
use crate::{
    data::{currency, mods},
    prices::estimate_listing_price,
    types::*,
};
use regex::Regex;
use std::{collections::HashSet, sync::LazyLock};

const WEAPONS: &[&str] = &[
    "One Hand Mace",
    "Two Hand Mace",
    "Spear",
    "Quarterstaff",
    "Bow",
    "Crossbow",
    "Claw",
    "Dagger",
    "One Hand Sword",
    "Two Hand Sword",
    "One Hand Axe",
    "Two Hand Axe",
    "Flail",
];
const CASTER: &[&str] = &["Wand", "Staff", "Sceptre", "Focus"];
const ARMOUR: &[&str] = &["Body Armour", "Helmet", "Gloves", "Boots", "Shield"];
const BOTH: &[&str] = &["prefix", "suffix"];

fn has_tag(def: &ModDef, needles: &[&str]) -> bool {
    def.tags.iter().any(|tag| {
        let tag = tag.to_lowercase().replace(['_', ' '], "-");
        needles
            .iter()
            .any(|&n| tag == n || (n.len() >= 4 && tag.contains(n)))
    })
}

fn find_def(m: &ParsedMod, item: &ParsedItem) -> Option<&'static ModDef> {
    if let Some(def) = mods().iter().find(|d| Some(&d.id) == m.mod_id.as_ref()) {
        return Some(def);
    }
    static PATTERNS: LazyLock<Vec<Option<Regex>>> = LazyLock::new(|| {
        mods()
            .iter()
            .map(|d| Regex::new(&format!("(?i){}", d.pattern)).ok())
            .collect()
    });
    let mut hits = mods()
        .iter()
        .zip(PATTERNS.iter())
        .filter(|(_, r)| r.as_ref().is_some_and(|r| r.is_match(&m.text)))
        .map(|(d, _)| d);
    hits.clone()
        .find(|d| d.item_classes.contains(&item.item_class))
        .or_else(|| hits.next())
}
struct Rated {
    assessment: ModAssessment,
    effective: f64,
    level: Option<u32>,
}

impl Rated {
    fn good(&self) -> bool {
        matches!(self.assessment.rating.as_str(), "great" | "good")
    }
    fn side(&self) -> &str {
        self.assessment
            .def
            .as_ref()
            .map_or(&self.assessment.parsed.kind, |d| &d.kind)
    }
}

fn assess(m: &ParsedMod, item: &ParsedItem) -> Rated {
    let Some(d) = find_def(m, item) else {
        return Rated {
            assessment: ModAssessment {
                parsed: m.clone(),
                def: None,
                roll_quality: None,
                rating: "unknown".into(),
                comment: "Unknown mod. Double-check the text against the item.".into(),
            },
            effective: 3.,
            level: None,
        };
    };
    let v = m.values.first().copied();
    let tier = m.tier.or_else(|| {
        let v = v?;
        d.tiers
            .iter()
            .find(|t| v >= t.min.min(t.max) && v <= t.min.max(t.max))
            .or_else(|| d.tiers.first().filter(|t| v > t.min.max(t.max)))
            .map(|t| t.tier)
    });
    let idx = d.tiers.iter().position(|t| Some(t.tier) == tier);
    let matched = idx.map(|i| &d.tiers[i]);
    let roll = matched.zip(v).map(|(t, v)| {
        if t.max == t.min {
            100.
        } else {
            ((v - t.min) / (t.max - t.min) * 100.)
                .clamp(0., 100.)
                .round()
        }
    });
    let factor = tier.map_or(0.7, |t| {
        let rank = idx.unwrap_or(t.saturating_sub(1) as usize);
        let weight = [1.0_f64, 0.9, 0.78, 0.65, 0.55, 0.45]
            .get(rank)
            .copied()
            .unwrap_or(0.35);
        let pos = idx.unwrap_or(0) as f64 / d.tiers.len().saturating_sub(1).max(1) as f64;
        weight.min(1. - 0.65 * pos)
    });
    let effective = d.value * factor * roll.map_or(0.9, |r| 0.8 + 0.2 * (r / 100.));
    let label = tier.map_or_else(
        || "tier unknown".to_owned(),
        |t| format!("T{t} of {}", d.tiers.len()),
    );
    let note = match roll {
        Some(r) if r >= 80. => ", near-max roll",
        Some(r) if r <= 25. => ", low roll",
        _ => "",
    };
    let (rating, comment) =
        if (d.value >= 7. && tier.is_some() && idx.unwrap_or(0) < 2 && factor >= 0.75)
            || effective >= 6.5
        {
            (
                "great",
                format!("Excellent ({label}{note}). Buyers actively search for this."),
            )
        } else if effective >= 4.5 {
            (
                "good",
                format!("Solid mod ({label}{note}). Adds real value."),
            )
        } else if effective >= 2.5 {
            ("ok", format!("Usable ({label}{note})."))
        } else {
            ("filler", format!("Filler ({label}). Adds little value."))
        };
    Rated {
        assessment: ModAssessment {
            parsed: m.clone(),
            def: Some(d.clone()),
            rating: rating.into(),
            comment,
            roll_quality: roll,
        },
        effective,
        level: matched.map(|t| t.ilvl),
    }
}

struct Build {
    name: &'static str,
    support: usize,
    tags: &'static [&'static str],
}
fn archetype(class: &str, affixes: &[&Rated]) -> Option<Build> {
    let useful = affixes
        .iter()
        .filter(|m| m.good() || m.assessment.rating == "ok");
    let count = |tags: &[&str]| {
        useful
            .clone()
            .filter(|m| m.assessment.def.as_ref().is_some_and(|d| has_tag(d, tags)))
            .count()
    };
    let life = count(&["life"]);
    let res = count(&["resist"]);
    let es = count(&["energy-shield", "es"]);
    let eva = count(&["evasion"]);
    let arm = count(&["armour"]);
    let spell = count(&["caster", "spell"]);
    let minion = count(&["minion"]);
    let attack = count(&["attack"]);
    let phys = count(&["physical"]);
    let ele = count(&["elemental", "fire", "cold", "lightning"]);
    let crit = count(&["critical", "crit"]);
    let ms = useful
        .clone()
        .filter(|m| {
            m.assessment
                .parsed
                .text
                .to_lowercase()
                .contains("movement speed")
        })
        .count();
    let mut best = None::<Build>;
    let mut add = |name, support, tags| {
        if best.as_ref().is_none_or(|b| b.support < support) {
            best = Some(Build {
                name,
                support,
                tags,
            })
        }
    };
    if class == "Boots" && ms > 0 && count(&["movement", "speed"]) > 0 {
        add(
            if life > 0 && res > 0 {
                "Movement speed boots with Life + Resistances"
            } else if res > 0 {
                "Movement speed boots with Resistances"
            } else {
                "Movement speed boots"
            },
            ms + life + res,
            &["movement", "life", "resist"],
        );
    }
    if minion > 0 {
        add("Minion", minion * 2, &["minion"])
    }
    if spell > 0 {
        add(
            if crit > 0 {
                "Spell caster (crit)"
            } else {
                "Spell caster"
            },
            spell + crit,
            &["caster", "spell", "critical"],
        )
    }
    if attack + phys >= 2 || (phys > 0 && WEAPONS.contains(&class)) {
        add(
            "Physical attack",
            attack + phys + crit,
            &["attack", "physical", "critical"],
        )
    }
    if ele >= 2 && attack > 0 {
        add("Elemental attack", ele + attack, &["attack", "elemental"])
    }
    if life > 0 && res > 0 {
        add("Life + Resistances", life + res, &["life", "resist"])
    }
    if es > 0 && eva > 0 {
        add(
            "Evasion/ES hybrid",
            es + eva + res,
            &["evasion", "energy-shield"],
        )
    }
    if arm > 0 && eva > 0 {
        add(
            "Armour/Evasion hybrid",
            arm + eva + res,
            &["armour", "evasion"],
        )
    }
    if es >= 2 {
        add("Energy Shield", es + res, &["energy-shield", "mana"])
    }
    if best.is_none() && res >= 2 {
        best = Some(Build {
            name: "Resistances",
            support: res,
            tags: &["resist"],
        })
    }
    best.filter(|b| b.support >= 2)
}

// Exclude occupied groups even if another tier of that group could roll.
struct Pool {
    available: Vec<&'static ModDef>,
    level: u32,
}
impl Pool {
    fn new<'a>(item: &ParsedItem, assessments: impl Iterator<Item = &'a ModAssessment>) -> Self {
        let present: HashSet<_> = assessments
            .filter_map(|m| m.def.as_ref().map(|d| &d.group))
            .collect();
        Self {
            available: mods()
                .iter()
                .filter(|m| {
                    m.item_classes.contains(&item.item_class) && !present.contains(&m.group)
                })
                .collect(),
            level: item.item_level.unwrap_or(100),
        }
    }
    fn eligible<'a>(
        &'a self,
        sides: &'a [&'a str],
        min: u32,
    ) -> impl Iterator<Item = &'static ModDef> + 'a {
        self.available.iter().copied().filter(move |m| {
            sides.contains(&m.kind.as_str())
                && m.tiers.iter().any(|t| (min..=self.level).contains(&t.ilvl))
        })
    }
    fn chance(&self, sides: &[&str], min: u32) -> Option<f64> {
        let mut n = 0;
        let mut hits = 0;
        for d in self.eligible(sides, min) {
            n += 1;
            hits += i32::from(d.value >= 7.);
        }
        (n > 0).then(|| hits as f64 / n as f64)
    }
    fn targets(&self, sides: &[&str], arch: Option<&Build>) -> Vec<TargetMod> {
        let mut choices: Vec<_> = self.eligible(sides, 0).filter(|d| d.value >= 4.).collect();
        let fit = |d: &ModDef| arch.filter(|a| has_tag(d, a.tags));
        let score = |d: &ModDef| d.value + if fit(d).is_some() { 2. } else { 0. };
        choices.sort_by(|a, b| {
            score(b)
                .total_cmp(&score(a))
                .then(b.value.total_cmp(&a.value))
                .then(a.id.cmp(&b.id))
        });
        let mut seen = HashSet::new();
        choices
            .into_iter()
            .filter(|d| seen.insert(&d.group))
            .take(6)
            .map(|d| {
                let demand = if d.value >= 8. {
                    "Top-demand"
                } else if d.value >= 6. {
                    "Valuable"
                } else {
                    "Useful"
                };
                let best = d.tiers.iter().find(|t| t.ilvl <= self.level).unwrap();
                let fits =
                    fit(d).map_or_else(String::new, |a| format!(" Fits the {} build.", a.name));
                TargetMod {
                    def: d.clone(),
                    reason: format!(
                        "{demand} {}. Best tier at this item level is T{}.{fits}",
                        d.kind, best.tier
                    ),
                }
            })
            .collect()
    }
    fn essence(
        &self,
        arch: Option<&Build>,
        good: &[&Rated],
    ) -> Option<(&'static str, &'static ModDef, &'static str)> {
        static ESSENCES: LazyLock<Vec<(&str, Regex)>> = LazyLock::new(|| {
            [
                ("essence-of-abrasion", r"(?i)^Adds # to # Physical Damage"),
                ("essence-of-the-body", r"(?i)^\+# to maximum Life$"),
                ("essence-of-sorcery", r"(?i)^#% increased Spell Damage"),
                (
                    "essence-of-command",
                    r"(?i)^Allies in your Presence deal #% increased Damage$",
                ),
                ("essence-of-haste", r"(?i)^#% increased Attack Speed$"),
                ("essence-of-alacrity", r"(?i)^#% increased Cast Speed$"),
                (
                    "essence-of-enhancement",
                    r"(?i)^#% increased (Armour|Evasion|Energy Shield)",
                ),
                (
                    "essence-of-seeking",
                    r"(?i)^#% increased Critical Hit Chance",
                ),
                ("essence-of-insulation", r"(?i)^\+#% to Fire Resistance$"),
                ("essence-of-thawing", r"(?i)^\+#% to Cold Resistance$"),
                (
                    "essence-of-grounding",
                    r"(?i)^\+#% to Lightning Resistance$",
                ),
                ("essence-of-ruin", r"(?i)^\+#% to Chaos Resistance$"),
                ("essence-of-flames", r"(?i)^Adds # to # Fire Damage"),
                ("essence-of-ice", r"(?i)^Adds # to # Cold Damage"),
                (
                    "essence-of-electricity",
                    r"(?i)^Adds # to # Lightning Damage",
                ),
                ("essence-of-the-mind", r"(?i)^\+# to maximum Mana$"),
                (
                    "essence-of-the-infinite",
                    r"(?i)^\+# to (Strength|Dexterity|Intelligence|all Attributes)$",
                ),
                ("essence-of-opulence", r"(?i)Rarity of Items found"),
                ("essence-of-battle", r"(?i)^\+# to Accuracy Rating$"),
            ]
            .into_iter()
            .map(|(id, p)| (id, Regex::new(p).unwrap()))
            .collect()
        });
        let tags: Vec<_> = good
            .iter()
            .filter_map(|m| m.assessment.def.as_ref())
            .flat_map(|d| d.tags.iter())
            .map(String::as_str)
            .filter(|t| {
                ![
                    "defence",
                    "utility",
                    "attack",
                    "caster",
                    "elemental",
                    "regen",
                ]
                .contains(t)
            })
            .collect();
        let mut best = None;
        let mut score = f64::NEG_INFINITY;
        for (id, re) in ESSENCES.iter() {
            if let Some(d) = self
                .available
                .iter()
                .copied()
                .rev()
                .filter(|d| re.is_match(&d.template))
                .max_by(|a, b| a.value.total_cmp(&b.value))
            {
                let (bonus, reason) = if arch.is_some_and(|a| has_tag(d, a.tags)) {
                    (3., "It fits this build.")
                } else if has_tag(d, &tags) {
                    (1.5, "It pairs well with your good mods.")
                } else {
                    (
                        0.,
                        "It is the highest-value guaranteed mod still available.",
                    )
                };
                if d.value + bonus > score {
                    score = d.value + bonus;
                    best = Some((*id, d, reason));
                }
            }
        }
        best
    }
}

fn effect(kind: &str) -> StepEffect {
    StepEffect {
        kind: kind.into(),
        ..Default::default()
    }
}
fn add_mod(side: Option<&str>, rarity: Option<&str>, bonus: bool) -> StepEffect {
    StepEffect {
        count: Some(1),
        to_rarity: rarity.map(str::to_owned),
        side: side.map(str::to_owned),
        min_tier_bonus: bonus,
        ..effect("add-mod")
    }
}
fn name(id: &str) -> &str {
    currency(id).map_or(id, |c| &c.name)
}
fn rounded(chance: f64) -> f64 {
    (chance.clamp(0., 1.) * 100.).round() / 100.
}
fn pct(chance: f64) -> String {
    format!("{}%", (chance * 100.).round())
}
fn average(nums: impl Iterator<Item = f64>) -> Option<f64> {
    let (sum, n) = nums.fold((0., 0), |(sum, n), v| (sum + v, n + 1));
    (n > 0).then(|| sum / n as f64)
}
fn branch(title: &str) -> &'static str {
    if title.starts_with("Alternative") || title.starts_with("Or ") {
        "alternative"
    } else if ["Optional", "Later", "Consider"]
        .iter()
        .any(|&p| title.starts_with(p))
    {
        "optional"
    } else if title.starts_with("Avoid") || title.starts_with("Don't") {
        "avoid"
    } else {
        "main"
    }
}
fn advice(title: &str, why: impl Into<String>, kind: &str) -> CraftStep {
    CraftStep {
        title: title.into(),
        currency: None,
        why: why.into(),
        success_chance: None,
        risk: "none".into(),
        effect: Some(effect(kind)),
        branch: "main".into(),
    }
}

#[derive(Default)]
struct Plan {
    steps: Vec<CraftStep>,
    buys: Vec<ShoppingItem>,
}
impl Plan {
    fn buy(&mut self, id: &str, count: u32, optional: bool, why: &str) {
        if let Some(b) = self.buys.iter_mut().find(|b| b.currency == id) {
            b.count += count;
            if b.optional && !optional {
                b.optional = false;
                b.why = why.into()
            }
        } else {
            self.buys.push(ShoppingItem {
                currency: id.into(),
                count,
                optional,
                why: why.into(),
            })
        }
    }
    // The shopping quantity can differ from the number of modifiers in a single action.
    #[allow(clippy::too_many_arguments)]
    fn add(
        &mut self,
        id: &str,
        title: &str,
        why: &str,
        risk: &str,
        effect: StepEffect,
        chance: Option<f64>,
        count: u32,
        buy_why: &str,
    ) {
        let title = title.replace("{}", name(id));
        let branch = branch(&title);
        if branch != "avoid" {
            self.buy(id, count, branch != "main", buy_why);
        }
        self.steps.push(CraftStep {
            title,
            currency: Some(id.into()),
            why: why.into(),
            risk: risk.into(),
            effect: Some(effect),
            branch: branch.into(),
            success_chance: chance.map(rounded),
        })
    }
}
fn kind(s: &CraftStep) -> &str {
    s.effect.as_ref().map_or("none", |e| &e.kind)
}
fn primary(s: &CraftStep) -> bool {
    s.branch == "main"
        && s.currency.is_some()
        && !matches!(kind(s), "quality" | "socket" | "modifier" | "none")
}
fn next_move(steps: &[CraftStep]) -> String {
    let Some(i) = steps.iter().position(primary) else {
        return "A little crafting should add value.".into();
    };
    let omen = i
        .checked_sub(1)
        .map(|p| &steps[p])
        .filter(|s| kind(s) == "modifier" && s.branch == "main")
        .and_then(|s| s.currency.as_deref())
        .map_or_else(String::new, |id| format!(" (with an {})", name(id)));
    let mut title = steps[i].title.clone();
    if let Some(first) = title.get_mut(..1) {
        first.make_ascii_lowercase()
    }
    format!("Next step: {title}{omen}.")
}
fn open_sides(p: u32, s: u32) -> Vec<&'static str> {
    let mut sides = Vec::new();
    if p > 0 {
        sides.push("prefix")
    }
    if s > 0 {
        sides.push("suffix")
    }
    sides
}

pub fn analyze_item(item: &ParsedItem) -> Analysis {
    let rarity = item.rarity.as_str();
    let class = item.item_class.as_str();
    let mut out = Analysis {
        item: item.clone(),
        ..Default::default()
    };
    if matches!(rarity, "Currency" | "Gem") {
        out.verdict = "sell-as-is".into();
        out.summary = format!(
            "This {} has no equipment mods to craft. Sell or use it.",
            rarity.to_lowercase()
        );
        out.trade_tips
            .push("Check current exchange rates in the Currency Exchange before selling.".into());
        return out;
    }
    let rated: Vec<_> = item
        .implicits
        .iter()
        .chain(&item.explicits)
        .map(|m| assess(m, item))
        .collect();
    let affixes: Vec<_> = rated
        .iter()
        .skip(item.implicits.len())
        .filter(|m| {
            !matches!(
                m.assessment.parsed.kind.as_str(),
                "implicit" | "enchant" | "rune"
            )
        })
        .collect();
    let pool = Pool::new(item, affixes.iter().map(|m| &m.assessment));
    let good: Vec<_> = affixes.iter().copied().filter(|m| m.good()).collect();
    let count = |s: &str| affixes.iter().filter(|m| m.assessment.rating == s).count();
    let (great, filler, unknown) = (count("great"), count("filler"), count("unknown"));
    let avg = average(good.iter().filter_map(|m| m.assessment.roll_quality));
    let fractured = affixes.iter().any(|m| m.assessment.parsed.fractured);
    let arch = archetype(class, &affixes);

    let limit: u32 = match rarity {
        "Rare" if class == "Jewel" => 2,
        "Rare" => 3,
        "Magic" => 1,
        _ => 0,
    };
    let mut p = affixes.iter().filter(|m| m.side() == "prefix").count() as u32;
    let mut s = affixes.iter().filter(|m| m.side() == "suffix").count() as u32;
    // Put uncertain affixes on the less occupied side, never claiming extra open slots.
    for _ in p + s..affixes.len() as u32 {
        if p <= s { p += 1 } else { s += 1 }
    }
    let (op, os) = if item.unidentified {
        (0, 0)
    } else {
        (limit.saturating_sub(p), limit.saturating_sub(s))
    };
    out.open_prefixes = op;
    out.open_suffixes = os;
    let open = op + os;
    let sides = open_sides(op, os);
    let level = item.item_level.unwrap_or(0);
    let high = level >= 75;
    let can_craft = !item.corrupted && !item.mirrored && rarity != "Unique";
    let quality = item.quality.unwrap_or(0);
    let mut score = if rarity == "Unique" {
        35. + average(rated.iter().filter_map(|m| m.assessment.roll_quality)).unwrap_or(50.) * 0.3
    } else {
        let mut value = affixes.iter().map(|m| m.effective).sum::<f64>() / 48. * 100.;
        if let Some(a) = &arch {
            value += ((a.support - 1) * 4).min(10) as f64
        }
        if rarity == "Rare" {
            value -= filler as f64 * 4.
        }
        if can_craft {
            value += if level >= 81 {
                6.
            } else if high {
                3.
            } else {
                0.
            }
        }
        if rarity == "Normal" && item.item_level.is_some() {
            value = value.max(if level >= 81 {
                25.
            } else if high {
                15.
            } else {
                3.
            });
        }
        value
    };
    score = (score + (quality.min(20) as f64 / 20.) * 3.)
        .clamp(0., 100.)
        .round();
    out.score = score;
    let w = &mut out.warnings;
    let n = item.unparsed.len();
    if n > 0 {
        w.push(format!(
            "{n} line(s) couldn't be read. Check the mods against the item in game."
        ))
    }
    static NOISE: LazyLock<Regex> = LazyLock::new(|| Regex::new(r"[|¦{}\\~]{2,}|\?\?").unwrap());
    if n >= 3 || NOISE.is_match(&item.raw_text) {
        w.push(
            "The screenshot text looks noisy. Try a clearer screenshot or Ctrl+C item text.".into(),
        )
    }
    if unknown > 0 {
        w.push(format!(
            "{unknown} mod{} not recognised. Slot counts are conservative.",
            if unknown > 1 { "s" } else { "" }
        ))
    }
    if item.item_level.is_none() && rarity != "Unique" {
        w.push("Item level not found. Top-tier mod availability is a guess.".into())
    } else if !high && can_craft {
        w.push(format!(
            "Item level {level} is below 75, so the best tiers may be unavailable."
        ))
    }
    if item.unidentified {
        w.push("Item is unidentified. Identify it before crafting.".into())
    }
    if item.mirrored {
        w.push("Mirrored items cannot be modified.".into())
    }
    if item.corrupted {
        w.push("Corrupted items cannot be modified with currency.".into())
    }
    if rarity == "Unknown" {
        w.push("Couldn't detect rarity. Check the item text.".into())
    }
    let mut plan = Plan::default();
    let essence = |plan: &mut Plan, title: &str, risk: &str| {
        if let Some((id, d, reason)) = pool.essence(arch.as_ref(), &good) {
            plan.add(
                id,
                title,
                &format!("Guarantees \"{}\" on upgrade to rare. {reason}", d.template),
                risk,
                StepEffect {
                    mod_group: Some(d.group.clone()),
                    to_rarity: Some("Rare".into()),
                    ..effect("guaranteed-mod")
                },
                None,
                1,
                &format!("Guarantees \"{}\" when going rare", d.template),
            );
        }
    };
    let add = || add_mod(None, None, false);
    let regal = || add_mod(None, Some("Rare"), false);
    let verdict;
    if item.unidentified {
        verdict = "sell-as-is";
        plan.steps.push(advice(
            "Identify the item",
            "Mods are hidden until identified. Appraise it again before spending currency.",
            "identify",
        ));
    } else if item.mirrored {
        verdict = if score >= 60. {
            "premium"
        } else {
            "sell-as-is"
        };
    } else if rarity == "Unique" {
        verdict = "sell-as-is";
        if item.corrupted {
            plan.steps.push(advice(
                "No crafting possible",
                "Corrupted uniques cannot be modified. Check prices before listing.",
                "none",
            ));
        } else {
            let title = if avg.is_some_and(|v| v < 60.) {
                "Reroll values with a {}"
            } else {
                "Consider a {} only if rolls are low"
            };
            plan.add("divine-orb",title,"Compare your rolls with trade listings. Rerolling is worthwhile only on valuable uniques with poor rolls.","low",effect("reroll-values"),None,1,"Reroll low values");
            plan.add(
                "vaal-orb",
                "Avoid {} unless you're gambling",
                "Corrupting has unpredictable results and locks the item permanently.",
                "high",
                effect("corrupt"),
                None,
                0,
                "",
            );
        }
    } else if item.corrupted {
        verdict = if score >= 70. {
            "premium"
        } else if score >= 40. {
            "sell-as-is"
        } else {
            "vendor"
        };
        plan.steps.push(advice(
            "No crafting possible",
            "Corrupted items cannot be modified with currency.",
            "none",
        ));
    } else if rarity == "Normal" || (rarity == "Unknown" && affixes.is_empty()) {
        if high {
            verdict = "craft";
            plan.add(
                "greater-orb-of-transmutation",
                "Make it magic with a {}",
                "The high item level permits top tiers and Greater skips weak low-level mods.",
                "low",
                add_mod(None, Some("Magic"), true),
                None,
                1,
                "Normal to magic with one mod",
            );
            plan.add(
                "orb-of-augmentation",
                "Fill the other slot with an {}",
                "See a second mod before committing a Regal.",
                "low",
                add(),
                None,
                1,
                "Adds the second magic mod",
            );
            plan.add(
                "regal-orb",
                "If either mod is good, {} it",
                "Upgrades to rare with a third mod. Appraise the result before adding more.",
                "low",
                regal(),
                None,
                1,
                "Keep both magic mods",
            );
            essence(
                &mut plan,
                "Alternative: upgrade with {} instead of Augment and Regal",
                "low",
            );
            plan.add(
                "orb-of-alchemy",
                "Or gamble straight to rare with an {}",
                "All four mods are random.",
                "medium",
                StepEffect {
                    count: Some(4),
                    ..regal()
                },
                None,
                1,
                "Fast random rare",
            );
        } else {
            verdict = "vendor";
            plan.steps.push(advice(
                "Vendor it",
                "Low-level plain bases rarely sell.",
                "none",
            ));
        }
    } else if rarity == "Magic" {
        if good.len() >= 2 {
            verdict = "craft";
            plan.add(
                if high {
                    "greater-regal-orb"
                } else {
                    "regal-orb"
                },
                "Upgrade to rare with a {}",
                "Keep both good mods and add a third.",
                "low",
                add_mod(None, Some("Rare"), high),
                pool.chance(BOTH, if high { 35 } else { 0 }),
                1,
                "Upgrade to rare",
            );
            plan.add(
                "exalted-orb",
                "Then add mods with {}s",
                "Each Exalt adds a random mod. Stop and check prices after a good hit.",
                "medium",
                add(),
                pool.chance(BOTH, 0),
                3,
                "One per open slot after the Regal",
            );
        } else if good.len() == 1 && open > 0 {
            verdict = "craft";
            plan.add(
                "orb-of-augmentation",
                "Add a second mod with an {}",
                &format!(
                    "The {} is good and the {} slot is empty.",
                    good[0].side(),
                    sides.join("/")
                ),
                "low",
                add(),
                pool.chance(&sides, 0),
                1,
                "Fill the empty slot",
            );
            plan.add(
                "regal-orb",
                "If the Aug hits, {} it",
                "Lock in two good mods as a rare.",
                "low",
                regal(),
                None,
                1,
                "Upgrade to rare after a good Aug",
            );
        } else if good.len() == 1 {
            verdict = if high { "craft" } else { "sell-as-is" };
            plan.add(
                "regal-orb",
                "{} anyway",
                "The filler stays, but adding more mods can still produce a sellable rare.",
                "medium",
                regal(),
                pool.chance(BOTH, 0),
                1,
                "Keep the good mod",
            );
            essence(&mut plan, "Or upgrade with {} instead of the Regal", "low")
        } else {
            verdict = "vendor";
            plan.steps.push(advice(
                "Vendor it",
                "No mod worth keeping and magic items have no cheap reroll.",
                "none",
            ));
            if high {
                essence(&mut plan, "Or use it as an {} base", "medium")
            }
        }
    } else {
        let removable: Vec<_> = affixes
            .iter()
            .copied()
            .filter(|m| !m.assessment.parsed.fractured)
            .collect();
        let bad: Vec<_> = removable
            .iter()
            .filter(|m| m.assessment.rating == "filler")
            .collect();
        if (great >= 4 || (great >= 3 && good.len() >= 4 && open > 0))
            && !fractured
            && affixes.len() >= 4
        {
            plan.add("fracturing-orb","Consider a {} to lock a mod","Locks a random mod permanently before further crafting. Chance shown is for an excellent mod.","medium",effect("fracture"),Some(great as f64/affixes.len() as f64),1,"Lock one random mod");
        }
        let single = if sides.len() == 1 {
            Some(sides[0])
        } else {
            None
        };
        let replace = |target: &str| StepEffect {
            target: Some(target.into()),
            ..effect("replace-mod")
        };
        if open > 0 && !good.is_empty() {
            verdict = "craft";
            let strong = good.len() >= 3;
            let (ex, min) = if high && strong {
                if score >= 70. {
                    ("perfect-exalted-orb", 50)
                } else {
                    ("greater-exalted-orb", 35)
                }
            } else {
                ("exalted-orb", 0)
            };
            let mut forced = single;
            if op > 0 && os > 0 {
                let chances = pool.chance(&["prefix"], 0).zip(pool.chance(&["suffix"], 0));
                if let Some((a, b)) = chances.filter(|(a, b)| (a - b).abs() >= 0.05) {
                    let (id, side, n) = if a > b {
                        ("omen-of-sinistral-exaltation", "prefix", op)
                    } else {
                        ("omen-of-dextral-exaltation", "suffix", os)
                    };
                    forced = Some(side);
                    plan.add(
                        id,
                        "Use an {} with each Exalt",
                        &format!(
                            "Force a {side} for a better hit rate ({} vs {}).",
                            pct(a.max(b)),
                            pct(a.min(b))
                        ),
                        "none",
                        effect("modifier"),
                        None,
                        n,
                        &format!("Force {n} {side} rolls"),
                    );
                } else if !strong {
                    plan.add(
                        "omen-of-greater-exaltation",
                        "Optional: an {} on the first Exalt",
                        "Adds two mods at once. Skip this if filler would hurt the item.",
                        "low",
                        effect("modifier"),
                        None,
                        1,
                        "Add two mods on one Exalt",
                    );
                }
            }
            let selected = forced.map_or_else(|| sides.clone(), |side| vec![side]);
            let chance = pool
                .chance(&selected, min)
                .or_else(|| pool.chance(&selected, 0));
            let note = if strong {
                format!(
                    "About {} of rolls add value. Selling now avoids risking filler.",
                    chance.map(pct).unwrap_or_else(|| "a modest share".into())
                )
            } else {
                "A good hit could raise the price substantially.".into()
            };
            let side_note = single.map_or_else(String::new, |side| {
                format!(" Only {side}es are open, so a directional omen is unnecessary.")
            });
            plan.add(
                ex,
                if min > 0 {
                    "Add a mod with a {}"
                } else {
                    "Add a mod with an {}"
                },
                &format!("{open} open slots ({op}P/{os}S).{side_note} {note}"),
                if strong { "medium" } else { "low" },
                add_mod(forced, None, min > 0),
                chance,
                open,
                &format!("One per open slot ({op}P/{os}S)"),
            );
            if !bad.is_empty() {
                plan.add(
                    "omen-of-whittling",
                    "Later: {} + Chaos Orb to replace filler",
                    "Chaos removes the lowest-level mod, usually filler.",
                    "medium",
                    replace("worst"),
                    None,
                    1,
                    "Target the lowest-level mod",
                );
                plan.buy("chaos-orb", 1, true, "Replace the targeted mod");
            }
        } else if !bad.is_empty() && good.len() >= 2 {
            verdict = "craft";
            let lowest = removable.iter().filter_map(|m| m.level).min();
            if lowest.is_some()
                && removable
                    .iter()
                    .filter(|m| m.level == lowest)
                    .all(|m| matches!(m.assessment.rating.as_str(), "filler" | "ok"))
            {
                plan.add(
                    "omen-of-whittling",
                    "Use an {}",
                    "The lowest-level mods are weak. Make Chaos remove one of them.",
                    "none",
                    effect("modifier"),
                    None,
                    1,
                    "Target the lowest-level mod",
                );
                plan.add(
                    "chaos-orb",
                    "Then a {}",
                    "Replace the weak mod. Chance shown is for a desirable new mod.",
                    "medium",
                    replace("worst"),
                    pool.chance(BOTH, 0),
                    1,
                    "Replace the weak mod",
                );
            } else {
                plan.add("chaos-orb","{} (risky)",&format!("Only {} of {} removable mods are filler. A random swap could cost you a good mod.",bad.len(),removable.len()),"high",replace("random"),Some(bad.len() as f64/removable.len() as f64),3,"Allow several tries");
            }
            let side = bad[0].side();
            if BOTH.contains(&side) {
                let total = removable.iter().filter(|m| m.side() == side).count();
                let hits = bad.iter().filter(|m| m.side() == side).count();
                let omen = if side == "prefix" {
                    "omen-of-sinistral-annulment"
                } else {
                    "omen-of-dextral-annulment"
                };
                plan.add(
                    omen,
                    "Alternative: {} + Orb of Annulment",
                    &format!("Limit removal to {side}es. {hits} out of {total} are filler."),
                    "high",
                    StepEffect {
                        side: Some(side.into()),
                        target: Some("random".into()),
                        ..effect("remove-mod")
                    },
                    Some(hits as f64 / total as f64),
                    1,
                    "Limit the Annulment to one side",
                );
                plan.buy(
                    "orb-of-annulment",
                    1,
                    true,
                    "Remove a random mod on that side",
                );
                plan.add(
                    "exalted-orb",
                    "Alternative, then: {} the freed slot",
                    &format!("Only the {side} slot is open. No directional omen needed."),
                    "medium",
                    add_mod(Some(side), None, false),
                    pool.chance(&[side], 0),
                    1,
                    "Refill the freed slot",
                );
            }
        } else if open == 0
            && filler == 0
            && avg.is_some_and(|v| (good.len() >= 3 && v < 50.) || (great >= 2 && v < 70.))
        {
            verdict = "craft";
            plan.add("divine-orb","Reroll values with a {}",&format!("The mods are desirable but average only {:.0}% of their range. A Divine keeps the mods but may lower some values.",avg.unwrap()),if avg.unwrap()<50.{"low"}else{"medium"},effect("reroll-values"),None,1,"Improve low rolls");
        } else if open == 0 {
            verdict = if score >= 70. {
                "premium"
            } else if score >= 35. {
                "sell-as-is"
            } else {
                "vendor"
            };
            plan.steps.push(if verdict == "vendor" {
                advice(
                    "Vendor it",
                    "All slots are used and the mods are too weak to justify spending currency.",
                    "none",
                )
            } else {
                advice(
                    "Sell as-is",
                    "All slots are used. Check similar listings before selling.",
                    "none",
                )
            });
        } else {
            verdict = "vendor";
            if high {
                plan.add(
                    "exalted-orb",
                    "Optional: one cheap {} gamble",
                    "The item level is high but the current mods are weak.",
                    "medium",
                    add_mod(single, None, false),
                    pool.chance(&sides, 0),
                    1,
                    "One gamble on an open slot",
                )
            }
            plan.steps.push(advice(
                "Vendor it",
                "No mods buyers want right now.",
                "none",
            ));
        }
        if verdict != "vendor"
            && avg.is_some_and(|v| v < 40.)
            && good.len() >= 3
            && !plan
                .steps
                .iter()
                .any(|s| s.currency.as_deref() == Some("divine-orb"))
        {
            plan.add(
                "divine-orb",
                "Finish with a {}",
                "Rerolling low values on good mods may raise the price.",
                "low",
                effect("reroll-values"),
                None,
                1,
                "Improve low rolls",
            );
        }
    }

    if can_craft && !item.unidentified {
        if verdict != "vendor" {
            let weapon = WEAPONS.contains(&class);
            let armour = ARMOUR.contains(&class);
            let caster = CASTER.contains(&class);
            let q = if weapon || class == "Quiver" {
                Some("blacksmiths-whetstone")
            } else if armour {
                Some("armourers-scrap")
            } else if caster {
                Some("arcanists-etcher")
            } else if matches!(class, "Flask" | "Charm") {
                Some("glassblowers-bauble")
            } else {
                None
            };
            let socket = |plan: &mut Plan| {
                if (weapon || armour || caster) && item.sockets.unwrap_or(0) == 0 {
                    plan.add(
                        "artificers-orb",
                        "Add a socket with an {}",
                        "An empty rune socket adds value.",
                        "none",
                        effect("socket"),
                        Some(1.),
                        1,
                        "Add a rune socket",
                    )
                }
            };
            if rarity == "Normal" {
                socket(&mut plan)
            }
            if let Some(id) = q.filter(|_| quality < 20) {
                let per = match rarity {
                    "Normal" => 5,
                    "Magic" => 2,
                    _ => 1,
                };
                plan.add(
                    id,
                    "Top up quality with {}",
                    "Raises the base stats buyers filter on.",
                    "none",
                    StepEffect {
                        to: Some(20),
                        ..effect("quality")
                    },
                    Some(1.),
                    (20 - quality).div_ceil(per),
                    &format!("{quality}% to 20% quality (+{per}% each)"),
                );
            }
            if rarity != "Normal" {
                socket(&mut plan)
            }
            if rarity == "Rare" && verdict == "premium" && !fractured {
                plan.add(
                    "vaal-orb",
                    "Don't use a {}",
                    "Corrupting risks its value and prevents further crafting.",
                    "high",
                    effect("corrupt"),
                    None,
                    0,
                    "",
                );
            }
        }
        let target_sides = if rarity == "Rare" {
            sides
        } else {
            open_sides(3u32.saturating_sub(p), 3u32.saturating_sub(s))
        };
        out.target_mods = pool.targets(&target_sides, arch.as_ref());
    }

    let tips = &mut out.trade_tips;
    let mut res = 0.;
    let mut life = None;
    let mut search = vec![];
    for m in &affixes {
        let parsed = &m.assessment.parsed;
        let Some(&v) = parsed.values.first() else {
            continue;
        };
        let text = parsed.text.to_lowercase();
        if text.contains("resistance") && !text.contains("chaos") {
            res += if text.contains("all elemental") {
                3. * v
            } else {
                v
            }
        }
        if text.contains("maximum life") && life.is_none() {
            life = Some(v)
        }
        if let Some(d) = &m.assessment.def {
            search.push((
                m.effective,
                format!("\"{}\" ≥ {}", d.template, (v * 0.8).floor()),
            ))
        }
    }
    if res >= 30. {
        tips.push(format!(
            "Search trade with pseudo \"+% total Elemental Resistance\" ≥ {}.",
            (res * 0.85).floor()
        ))
    }
    if let Some(v) = life.filter(|&v| v != 0.) {
        tips.push(format!(
            "Add pseudo \"+# total maximum Life\" ≥ {}.",
            (v * 0.85).floor()
        ))
    }
    if !search.is_empty() && rarity != "Normal" {
        search.sort_by(|a, b| b.0.total_cmp(&a.0));
        tips.push(format!(
            "Compare listings at 80% of your values with filters {}.",
            search
                .into_iter()
                .take(3)
                .map(|(_, x)| x)
                .collect::<Vec<_>>()
                .join(", ")
        ))
    }
    if rarity == "Unique" {
        tips.push(format!(
            "Search for {} and compare roll values and corruption status.",
            item.name.as_deref().unwrap_or("the unique by name")
        ))
    }
    if let Some(base) = item
        .base_type
        .as_ref()
        .filter(|_| matches!(rarity, "Normal" | "Magic") && high)
    {
        tips.push(format!(
            "Crafting bases sell too. Search \"{base}\" with item level ≥ {level}."
        ))
    }
    if fractured {
        tips.push(
            "Enable the fractured-mod filter. Crafters seek fractured bases with a good mod."
                .into(),
        )
    }
    if verdict != "vendor" {
        tips.push(
            if score > 85. {
                "List in Divine Orbs."
            } else if score >= 50. {
                "List in Exalted Orbs. Consider Divines for items above 100 Exalts."
            } else {
                "List in Exalted Orbs at a low price for a quick sale."
            }
            .into(),
        )
    }
    out.archetype = arch.map(|a| a.name.into());
    let build = out
        .archetype
        .as_ref()
        .map_or_else(String::new, |n| format!(" {n}"));
    let quality = match good.len() {
        0 => "no standout mods".into(),
        1 => "1 good mod".into(),
        n => format!("{n} good mods"),
    };
    out.summary = if item.unidentified {
        "Identify this item and appraise it again to reveal its mods.".into()
    } else {
        match verdict {
            "premium" => format!(
                "Strong{build} item with {quality}. Check comparable prices carefully and list it."
            ),
            "craft" => {
                let valuable = rarity == "Rare" && score >= 80.;
                let slots = match open {
                    0 => String::new(),
                    1 => " and 1 open slot".into(),
                    _ => format!(" and {open} open slots"),
                };
                format!(
                    "{}{build} item with {quality}{slots}. Try crafting it. {}{}",
                    if valuable { "Strong" } else { "Promising" },
                    next_move(&plan.steps),
                    if valuable {
                        " It's already valuable as-is. Crafting is a gamble with a high ceiling."
                    } else {
                        ""
                    }
                )
            }
            "sell-as-is" => format!(
                "Decent{build} item with {quality}. Further crafting is unlikely to pay off."
            ),
            _ => format!("This item has {quality}. Vendor it and keep mapping."),
        }
    };
    out.verdict = verdict.into();
    out.steps = plan.steps;
    out.shopping_list = plan.buys;
    out.mods = rated.into_iter().map(|m| m.assessment).collect();
    out
}

/// Reprice from a fresh analysis whenever the snapshot changes.
pub fn apply_price_awareness(a: &mut Analysis, prices: &PriceSnapshot) {
    if let Some(estimate) = estimate_listing_price(a, prices) {
        reprice(a, prices, estimate.centre_exalts)
    }
}

fn reprice(a: &mut Analysis, prices: &PriceSnapshot, value: f64) {
    if !value.is_finite() || value <= 0. {
        return;
    }
    let price = |id: &str| {
        prices
            .exalts
            .get(id)
            .copied()
            .filter(|v| v.is_finite() && *v > 0.)
            .unwrap_or(0.)
    };
    let sides = open_sides(a.open_prefixes, a.open_suffixes);
    let upside =
        a.verdict == "craft" && !sides.is_empty() && a.mods.iter().any(|m| m.rating == "great");
    let limit = value * if upside { 4. } else { 1.5 };
    let pool = Pool::new(
        &a.item,
        a.mods
            .iter()
            .filter(|m| !matches!(m.parsed.kind.as_str(), "implicit" | "enchant" | "rune")),
    );
    let before = next_move(&a.steps);
    let mut steps = Vec::new();
    let mut swapped = None;
    let mut changed = false;
    // A modifier and its action must stay together, as must an annul and its refill.
    let mut input = std::mem::take(&mut a.steps).into_iter().peekable();
    while let Some(first) = input.next() {
        let mut line = vec![first];
        while kind(line.last().unwrap()) == "modifier" {
            if let Some(step) = input.next() {
                line.push(step)
            } else {
                break;
            }
        }
        while line[0].branch == "alternative"
            && input.peek().is_some_and(|s| {
                s.branch == "alternative" && s.title.starts_with("Alternative, then")
            })
        {
            line.push(input.next().unwrap())
        }
        let cost = line
            .iter()
            .filter_map(|s| s.currency.as_deref())
            .map(price)
            .sum::<f64>();
        let branch = line.last().unwrap().branch.as_str();
        if matches!(branch, "optional" | "alternative") && cost > value {
            changed = true;
            continue;
        }
        if branch == "main" && cost > limit {
            changed = true;
            let mut reduced = false;
            for step in &mut line {
                let Some(from) = step.currency.as_deref() else {
                    continue;
                };
                let alternatives: &[&str] = match from {
                    "perfect-exalted-orb" => &["greater-exalted-orb", "exalted-orb"],
                    "greater-exalted-orb" => &["exalted-orb"],
                    _ => continue,
                };
                let Some(&to) = alternatives
                    .iter()
                    .find(|id| price(id) > 0. && cost - price(from) + price(id) <= limit)
                else {
                    continue;
                };
                swapped = Some((from.to_owned(), to));
                let article = if to == "exalted-orb" { "an" } else { "a" };
                step.title = step
                    .title
                    .replace(
                        &format!("a {}", name(from)),
                        &format!("{article} {}", name(to)),
                    )
                    .replace(name(from), name(to));
                step.why.push_str(&format!(" A {} costs {:.1} ex against a {:.1} ex item. Using {article} {} costs less but allows weaker tiers.",name(from),price(from),value,name(to)));
                step.currency = Some(to.into());
                if let Some(e) = step.effect.as_mut().filter(|e| e.kind == "add-mod") {
                    e.min_tier_bonus = to != "exalted-orb";
                    let min = if e.min_tier_bonus { 35 } else { 0 };
                    step.success_chance = match e.side.as_deref() {
                        Some(side) => pool.chance(&[side], min),
                        None => pool.chance(&sides, min),
                    }
                    .map(rounded);
                }
                reduced = true;
                break;
            }
            if !reduced {
                for step in &mut line {
                    step.title = format!("Optional (pricey): {}", step.title);
                    step.branch = "optional".into();
                }
                line.last_mut().unwrap().why.push_str(&format!(" Costs about {cost:.1} ex on an item worth about {value:.1} ex. Only consider this for personal use."));
            }
        }
        steps.extend(line);
    }
    a.steps = steps;
    if !changed {
        return;
    }
    if a.verdict == "craft" {
        if !a.steps.iter().any(primary) {
            a.verdict = "sell-as-is".into();
            a.summary = format!(
                "At the current price of about {value:.1} ex, every useful craft costs more than this item is worth. List it as-is."
            );
            a.steps.insert(
                0,
                advice(
                    "Sell as-is",
                    "Current crafting costs exceed the item's likely gain.",
                    "none",
                ),
            )
        } else {
            a.summary = a.summary.replace(&before, &next_move(&a.steps))
        }
    }
    let mut plan = Plan::default();
    for b in std::mem::take(&mut a.shopping_list) {
        let id = swapped
            .as_ref()
            .filter(|(old, _)| old == &b.currency)
            .map_or(b.currency.as_str(), |(_, new)| *new);
        let mut used = false;
        let mut required = false;
        for s in &a.steps {
            // Combined steps carry both the omen and the currency it affects.
            let companion = match (s.currency.as_deref(), kind(s)) {
                (Some("omen-of-whittling"), "replace-mod") => Some("chaos-orb"),
                (
                    Some("omen-of-sinistral-annulment" | "omen-of-dextral-annulment"),
                    "remove-mod",
                ) => Some("orb-of-annulment"),
                _ => None,
            };
            if s.branch != "avoid" && (s.currency.as_deref() == Some(id) || companion == Some(id)) {
                used = true;
                required |= s.branch == "main";
            }
        }
        if used {
            plan.buy(id, b.count, !required, &b.why)
        }
    }
    a.shopping_list = plan.buys;
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::parser::parse_item_text;

    const BOOTS: &str = "Item Class: Boots
Rarity: Rare
Doom Track
Expert Bound Boots
--------
Item Level: 82
--------
30% increased Movement Speed
+130 to maximum Life
+40% to Fire Resistance
+38% to Cold Resistance";

    #[test]
    fn open_slots_and_synergy() {
        let a = analyze_item(&parse_item_text(BOOTS));
        assert_eq!(a.verdict, "craft");
        assert_eq!(
            a.archetype.as_deref(),
            Some("Movement speed boots with Life + Resistances")
        );
        assert_eq!((a.open_prefixes, a.open_suffixes), (1, 1));
        assert!(a.trade_tips.iter().any(|t| t.contains("≥ 66")));
        assert!(a.trade_tips.iter().any(|t| t.contains("≥ 110")));
        assert_eq!(
            a.shopping_list
                .iter()
                .find(|b| b.currency.ends_with("exalted-orb"))
                .unwrap()
                .count,
            2
        );
        assert!(
            a.steps
                .iter()
                .all(|s| s.effect.is_some() && !s.branch.is_empty())
        );
        assert!(
            a.shopping_list
                .iter()
                .all(|b| currency(&b.currency).is_some())
        );
    }

    #[test]
    fn unmodifiable_and_hidden_items() {
        let mut item = parse_item_text(BOOTS);
        item.corrupted = true;
        let a = analyze_item(&item);
        assert!(a.shopping_list.is_empty() && a.target_mods.is_empty());
        item.corrupted = false;
        item.mirrored = true;
        assert!(analyze_item(&item).steps.is_empty());
        item.mirrored = false;
        item.unidentified = true;
        let a = analyze_item(&item);
        assert_eq!(a.open_prefixes + a.open_suffixes, 0);
        assert_eq!(kind(&a.steps[0]), "identify");
        assert!(a.shopping_list.is_empty());
    }

    #[test]
    fn normal_base_upgrades_and_essences() {
        let mut item = ParsedItem {
            item_class: "Body Armour".into(),
            rarity: "Normal".into(),
            item_level: Some(82),
            ..Default::default()
        };
        let a = analyze_item(&item);
        assert_eq!(a.verdict, "craft");
        assert_eq!(
            a.steps[0].effect.as_ref().unwrap().to_rarity.as_deref(),
            Some("Magic")
        );
        assert_eq!(
            a.steps[2].effect.as_ref().unwrap().to_rarity.as_deref(),
            Some("Rare")
        );
        assert!(
            a.steps
                .iter()
                .any(|s| s.branch == "alternative" && kind(s) == "guaranteed-mod")
        );
        assert_eq!(
            a.shopping_list
                .iter()
                .find(|b| b.currency == "armourers-scrap")
                .unwrap()
                .count,
            4
        );
        item.item_level = Some(40);
        let a = analyze_item(&item);
        assert_eq!(a.verdict, "vendor");
        assert!(a.shopping_list.is_empty());
    }

    #[test]
    fn prefer_an_affordable_tier_before_selling() {
        let base = analyze_item(&parse_item_text(BOOTS));
        let mut prices = PriceSnapshot::default();
        prices.exalts.insert("perfect-exalted-orb".into(), 800.);
        prices.exalts.insert("greater-exalted-orb".into(), 100.);
        prices.exalts.insert("exalted-orb".into(), 1.);
        let mut a = base.clone();
        reprice(&mut a, &prices, 10.);
        assert_eq!(a.verdict, "craft");
        assert!(
            a.shopping_list
                .iter()
                .any(|b| b.currency == "exalted-orb" && !b.optional)
        );
        assert!(
            a.steps
                .iter()
                .any(|s| s.currency.as_deref() == Some("exalted-orb")
                    && !s.effect.as_ref().unwrap().min_tier_bonus)
        );
        let mut a = base;
        reprice(&mut a, &prices, 0.1);
        assert_eq!(a.verdict, "sell-as-is");
        assert_eq!(a.steps[0].title, "Sell as-is");
    }

    #[test]
    fn whittling_is_priced_together_with_chaos() {
        let mut a = analyze_item(&parse_item_text(&format!(
            "{BOOTS}\n+12 to maximum Mana\n+8 to Stun Threshold"
        )));
        assert_eq!(a.verdict, "craft");
        let mut prices = PriceSnapshot::default();
        prices.exalts.insert("omen-of-whittling".into(), 500.);
        prices.exalts.insert("chaos-orb".into(), 20.);
        reprice(&mut a, &prices, 218.);
        assert_eq!(a.verdict, "sell-as-is");
        for id in ["omen-of-whittling", "chaos-orb"] {
            assert!(
                a.steps
                    .iter()
                    .any(|s| s.currency.as_deref() == Some(id) && s.branch == "optional")
            );
        }
    }
}
