//! Embedded game reference data. Modifier order matters for matching and tie-breaking.
//! Tier ranges and currency fallback prices include estimates from the original dataset.
use crate::types::{CurrencyDef, ModDef};
use regex::Regex;
use serde::Deserialize;
use std::{collections::BTreeMap, sync::LazyLock};

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BaseInfo {
    pub item_class: String,
    pub level: Option<u32>,
    #[serde(default)]
    pub defences: Vec<String>,
}

pub fn bases() -> &'static BTreeMap<String, BaseInfo> {
    static BASES: LazyLock<BTreeMap<String, BaseInfo>> = LazyLock::new(|| {
        serde_json::from_str(include_str!("assets/bases.json"))
            .expect("invalid embedded base types")
    });
    &BASES
}

pub fn mods() -> &'static [ModDef] {
    static MODS: LazyLock<Vec<ModDef>> = LazyLock::new(|| {
        serde_json::from_str(include_str!("assets/mods.json")).expect("invalid embedded modifiers")
    });
    &MODS
}

pub fn currencies() -> &'static [CurrencyDef] {
    static CURRENCIES: LazyLock<Vec<CurrencyDef>> = LazyLock::new(|| {
        serde_json::from_str(include_str!("assets/currencies.json"))
            .expect("invalid embedded currencies")
    });
    &CURRENCIES
}

pub fn currency(id: &str) -> Option<&'static CurrencyDef> {
    currencies().iter().find(|c| c.id == id)
}

pub fn currency_notes() -> &'static [String] {
    static NOTES: LazyLock<Vec<String>> = LazyLock::new(|| {
        serde_json::from_str(include_str!("assets/currency_notes.json"))
            .expect("invalid embedded currency notes")
    });
    &NOTES
}

#[derive(Deserialize)]
struct Classification {
    nouns: BTreeMap<String, String>,
    prefixes: Vec<String>,
    substrings: Vec<(String, String)>,
    headers: BTreeMap<String, String>,
}

static RULES: LazyLock<Classification> = LazyLock::new(|| {
    serde_json::from_str(include_str!("assets/classification.json")).expect("invalid class rules")
});

static LOOKUP: LazyLock<BTreeMap<String, &'static str>> = LazyLock::new(|| {
    bases()
        .iter()
        .map(|(name, info)| (name.to_ascii_lowercase(), info.item_class.as_str()))
        .collect()
});

fn normalize(s: &str) -> String {
    s.chars()
        .map(|c| match c {
            '‘' | '’' | '\u{60}' | '´' => '\'',
            '\'' | '-' => c,
            c if c.is_ascii_alphanumeric() => c.to_ascii_lowercase(),
            _ => ' ',
        })
        .collect::<String>()
        .trim_matches(|c: char| !c.is_ascii_alphabetic())
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
}

/// Accept either a copied header or its value. OCR can lose spaces within words.
pub fn class_from_item_class_line(line: &str) -> Option<String> {
    static HEADER: LazyLock<Regex> =
        LazyLock::new(|| Regex::new(r"(?i)^\s*item\s*class\s*[:;]?\s*").unwrap());
    static HEADERS: LazyLock<BTreeMap<String, String>> = LazyLock::new(|| {
        RULES
            .headers
            .iter()
            .map(|(k, v)| (k.replace(' ', ""), v.clone()))
            .collect()
    });
    let key = normalize(&HEADER.replace(line, "")).replace(['-', ' '], "");
    HEADERS.get(&key).cloned()
}

fn strip_prefixes(mut name: &str) -> &str {
    while let Some((first, rest)) = name.split_once(' ') {
        if !RULES.prefixes.iter().any(|prefix| prefix == first) {
            break;
        }
        name = rest;
    }
    name
}

fn letters(text: &str) -> String {
    text.chars().filter(char::is_ascii_alphabetic).collect()
}

pub fn classify_base(base: &str) -> String {
    static TWO_HAND: LazyLock<Regex> =
        LazyLock::new(|| Regex::new(r"\b(two[- ]hand(ed)?|great)\b").unwrap());
    let name = normalize(base);
    if let Some(class) = LOOKUP.get(&name) {
        return class.to_string();
    }
    let stripped = strip_prefixes(&name);
    let stripped = strip_prefixes(
        stripped
            .split_once(" of ")
            .map_or(stripped, |(left, _)| left),
    );

    // Magic affixes can add arbitrary words in front of a known base.
    let mut tail = stripped;
    loop {
        if let Some(class) = LOOKUP.get(tail) {
            return class.to_string();
        }
        let Some((_, rest)) = tail.split_once(' ') else {
            break;
        };
        tail = strip_prefixes(rest);
    }

    for word in stripped.split_whitespace().rev() {
        if let Some(class) = RULES.nouns.get(&letters(word)) {
            if class.starts_with("One Hand ") && TWO_HAND.is_match(stripped) {
                return class.replacen("One", "Two", 1);
            }
            return class.clone();
        }
    }
    // For glued words, try more specific substrings before broad ones like "bow".
    let glued = letters(stripped);
    RULES
        .substrings
        .iter()
        .find(|(needle, _)| glued.contains(needle))
        .map_or_else(|| "Unknown".into(), |(_, class)| class.clone())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::BTreeSet;

    #[test]
    fn classify_every_base() {
        assert!(bases().len() > 800);
        for (name, base) in bases() {
            assert_eq!(classify_base(name), base.item_class, "{name}");
            assert!(base.level.is_none_or(|level| (1..=100).contains(&level)));
            assert!(
                base.defences
                    .iter()
                    .all(|d| matches!(d.as_str(), "armour" | "evasion" | "energy_shield"))
            );
        }
    }

    #[test]
    fn noisy_class_and_base_names() {
        assert_eq!(
            class_from_item_class_line(" ItemClass; twohandmaces").as_deref(),
            Some("Two Hand Mace")
        );
        assert_eq!(class_from_item_class_line("Foci").as_deref(), Some("Focus"));
        assert_eq!(class_from_item_class_line("unknown"), None);
        assert_eq!(
            classify_base("Brutal Expert Golden Hoop of the Whale"),
            "Ring"
        );
        assert_eq!(classify_base("Two-Handed Axe"), "Two Hand Axe");
        assert_eq!(classify_base("FineCrossbow"), "Crossbow");
        assert_eq!(classify_base(" 123 "), "Unknown");
    }

    #[test]
    fn check_modifier_tiers_and_currency_ids() {
        let mut ids = BTreeSet::new();
        assert!(mods().len() > 190);
        for m in mods() {
            assert!(ids.insert(&m.id));
            assert!(matches!(m.kind.as_str(), "prefix" | "suffix"));
            assert!(!m.item_classes.is_empty() && !m.tiers.is_empty());
            for (index, tier) in m.tiers.iter().enumerate() {
                assert_eq!(tier.tier as usize, index + 1);
                assert!(tier.min <= tier.max);
                assert_eq!(tier.min2.is_some(), tier.max2.is_some());
                assert!(tier.min2 <= tier.max2);
            }
        }
        ids.clear();
        for c in currencies() {
            assert!(ids.insert(&c.id));
            assert!(c.approx_exalts > 0.0 && !c.name.is_empty());
        }
        assert_eq!(currency("exalted-orb").unwrap().approx_exalts, 1.0);
        assert!(!currency_notes().is_empty());
    }
}
