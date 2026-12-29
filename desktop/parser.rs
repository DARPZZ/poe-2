//! Parse game clipboard exports (including advanced modifier headers) and OCR text.
use crate::data::{bases, class_from_item_class_line, classify_base, mods};
use crate::types::{ModDef, ParsedItem, ParsedMod};
use regex::Regex;
use std::sync::LazyLock;

macro_rules! re {
    ($pattern:literal) => {{
        static RE: LazyLock<Regex> = LazyLock::new(|| Regex::new($pattern).unwrap());
        &*RE
    }};
}

// All distance comparisons use ASCII-normalized names or modifier templates.
fn distance(a: &str, b: &str) -> usize {
    let mut row: Vec<_> = (0..=b.len()).collect();
    for (i, x) in a.bytes().enumerate() {
        let mut diagonal = i;
        row[0] = i + 1;
        for (j, y) in b.bytes().enumerate() {
            let prev = row[j + 1];
            row[j + 1] = (prev.min(row[j]) + 1).min(diagonal + usize::from(x != y));
            diagonal = prev;
        }
    }
    row[b.len()]
}

fn normalize_base(line: &str) -> String {
    let mut s = line.to_ascii_lowercase();
    s.retain(|c| !matches!(c, '\'' | '’' | '\x60' | '´'));
    re!("[^a-z0-9]+").replace_all(&s, " ").trim().to_owned()
}

struct Entry {
    name: &'static str,
    norm: String,
    joined: String,
    words: usize,
}

static ENTRIES: LazyLock<Vec<Entry>> = LazyLock::new(|| {
    let mut entries: Vec<_> = bases()
        .keys()
        .filter(|n| n.len() > 2)
        .map(|name| {
            let norm = normalize_base(name);
            Entry {
                name,
                joined: norm.replace(' ', ""),
                words: norm.split_whitespace().count(),
                norm,
            }
        })
        .collect();
    entries.sort_by_key(|e| std::cmp::Reverse(e.name.len()));
    entries
});

#[derive(Debug)]
pub struct BaseHit {
    pub base: String,
    pub cls: String,
    pub kind: &'static str,
    pub score: f64,
    pub rest: String,
}

fn base_hit(name: &str, rest: String, similarity: Option<f64>) -> BaseHit {
    let (kind, score) = match similarity {
        Some(sim) => ("fuzzy", sim * 0.9),
        None if rest.is_empty() => ("exact", 1.0),
        None => ("contained", 0.95),
    };
    BaseHit {
        base: name.into(),
        cls: classify_base(name),
        kind,
        score,
        rest,
    }
}

fn waystone(line: &str) -> Option<BaseHit> {
    let re = re!(r"(?i)w\s*a\s*y\s*[s5]\s*t\s*[o0]\s*n\s*e[^0-9]{0,12}?([0-9]{1,2})");
    let tier: u32 = re.captures(line)?[1].parse().ok()?;
    if !(1..=16).contains(&tier) {
        return None;
    }
    let rest = normalize_base(&re.replace(line, " "));
    Some(base_hit(&format!("Waystone (Tier {tier})"), rest, None))
}

pub fn match_base(line: &str) -> Option<BaseHit> {
    let norm = normalize_base(line);
    if norm.len() < 3 {
        return None;
    }
    if let Some(hit) = waystone(line) {
        return Some(hit);
    }
    let padded = format!(" {norm} ");
    for e in ENTRIES.iter() {
        if e.norm == norm {
            return Some(base_hit(e.name, String::new(), None));
        }
        if let Some((head, tail)) = padded.split_once(&format!(" {} ", e.norm)) {
            return Some(base_hit(
                e.name,
                format!("{head} {tail}").trim().into(),
                None,
            ));
        }
    }
    // Let OCR join or split a word. Rank by characters recovered first so that
    // a slightly misspelled ring beats a closer match for just its gemstone.
    let words: Vec<_> = norm.split_whitespace().collect();
    let mut best: Option<(_, &str, usize, usize)> = None;
    for e in ENTRIES.iter().filter(|e| e.joined.len() >= 5) {
        let n = e.joined.len();
        for size in e.words.saturating_sub(1).max(1)..=e.words + 1 {
            for (i, window) in words.windows(size).enumerate() {
                let len: usize = window.iter().map(|w| w.len()).sum();
                if len.abs_diff(n) > 3 {
                    continue;
                }
                let edits = distance(&window.concat(), &e.joined);
                if edits > n / 5 {
                    continue;
                }
                let rank = (
                    n - edits,
                    std::cmp::Reverse(edits),
                    1.0 - edits as f64 / len.max(n) as f64,
                );
                if best.as_ref().is_none_or(|(prev, ..)| rank > *prev) {
                    best = Some((rank, e.name, i, i + size));
                }
            }
        }
    }
    let (rank, name, start, end) = best?;
    let rest = [&words[..start], &words[end..]].concat().join(" ");
    Some(base_hit(name, rest, Some(rank.2)))
}

fn find_base(line: &str) -> Option<BaseHit> {
    if let Some(hit) = match_base(line) {
        return Some(hit);
    }
    let words: Vec<_> = line.split_whitespace().collect();
    // Bound guesses for malformed clipboard headers.
    for len in (1..=words.len().min(16)).rev() {
        for (i, window) in words.windows(len).enumerate() {
            let candidate = window.join(" ");
            if classify_base(&candidate) != "Unknown" {
                let rest = [&words[..i], &words[i + len..]].concat().join(" ");
                return Some(base_hit(&candidate, rest, None));
            }
        }
    }
    None
}

fn normalize(line: &str) -> String {
    let line = line.replace(['‘', '’'], "'").replace(['“', '”'], "\"");
    re!("[‐-―−]")
        .replace_all(&line, "-")
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
}

fn clean_ocr(line: &str) -> String {
    let line = line
        .trim_start_matches(|c: char| !c.is_ascii_alphanumeric() && !"+-({\"'".contains(c))
        .trim_end_matches(|c: char| !c.is_ascii_alphanumeric() && !"%)\"'.}".contains(c));
    let mut out = String::new();
    let mut chars = line.chars().peekable();
    let mut prev = ' ';
    while let Some(c) = chars.next() {
        let next = *chars.peek().unwrap_or(&' ');
        let digit = prev.is_ascii_digit();
        let ch = match c {
            'o' | 'O' if digit || next.is_ascii_digit() => '0',
            'l' | 'I' | '|' if digit || (matches!(prev, '+' | ' ') && next.is_ascii_digit()) => '1',
            'B' if digit && !next.is_ascii_alphabetic() => '8',
            'S' if digit && !next.is_ascii_alphabetic() => '5',
            ' ' if (digit && next == '%') || (prev == '+' && next.is_ascii_digit()) => continue,
            _ => c,
        };
        out.push(ch);
        prev = ch;
    }
    out
}

fn tags() -> &'static Regex {
    re!(
        r"(?i)\((implicit|rune|enchant|enchanted|fractured|desecrated|crafted|augmented|unmet|veiled|corrupted)\)"
    )
}

fn strip_annotations(line: &str) -> String {
    let text = normalize(&tags().replace_all(line, " "));
    re!(r"(\d)\s*\(\s*-?\d+(?:\.\d+)?\s*-\s*-?\d+(?:\.\d+)?\s*\)")
        .replace_all(&text, "$1")
        .into_owned()
}

fn numbers(line: &str) -> Vec<f64> {
    re!(r"(^|[^\d.])(-?)([0-9]+(?:\.[0-9]+)?)")
        .captures_iter(line)
        .filter_map(|m| {
            let value: f64 = m[3].parse().ok()?;
            let negative = &m[2] == "-" && matches!(&m[1], "" | " " | "(");
            value
                .is_finite()
                .then_some(if negative { -value } else { value })
        })
        .collect()
}

fn tier_for(def: &ModDef, values: &[f64]) -> Option<u32> {
    let within = |v: f64, a: f64, b: f64| (a.min(b)..=a.max(b)).contains(&v);
    let &x = values.first()?;
    for t in &def.tiers {
        if !within(x, t.min, t.max) {
            continue;
        }
        if let (Some(&y), Some(lo), Some(hi)) = (values.get(1), t.min2, t.max2) {
            if !within(y, lo, hi) {
                continue;
            }
        }
        return Some(t.tier);
    }
    // Two-roll damage lines may be stored as a range, or as an average.
    let sum = x + values.get(1)?;
    for t in &def.tiers {
        if let (Some(lo), Some(hi)) = (t.min2, t.max2) {
            if within(sum, t.min + lo, t.max + hi) {
                return Some(t.tier);
            }
        }
    }
    def.tiers
        .iter()
        .find(|t| {
            within(
                sum,
                t.min + t.min2.unwrap_or(t.min),
                t.max + t.max2.unwrap_or(t.max),
            )
        })
        .map(|t| t.tier)
}

fn template_key(text: &str) -> String {
    re!(r"[0-9]+(?:\.[0-9]+)?")
        .replace_all(text, "#")
        .to_ascii_lowercase()
        .chars()
        .filter(|c| c.is_ascii_lowercase() || matches!(c, '#' | '%'))
        .collect()
}

struct Pattern {
    def: &'static ModDef,
    exact: Regex,
    key: String,
}

static PATTERNS: LazyLock<Vec<Pattern>> = LazyLock::new(|| {
    mods()
        .iter()
        .map(|def| Pattern {
            def,
            // Every expression in the embedded database is anchored at both ends.
            exact: Regex::new(&format!("(?i){}", def.pattern)).expect("embedded modifier pattern"),
            key: template_key(&def.template),
        })
        .collect()
});

pub struct ModHit {
    pub def: &'static ModDef,
    pub values: Vec<f64>,
    pub tier: Option<u32>,
}

pub fn match_mod(line: &str, class: &str) -> Option<ModHit> {
    match_clean(&strip_annotations(line), class)
}

fn match_clean(text: &str, class: &str) -> Option<ModHit> {
    if text.is_empty() || matches!(class, "Waystone" | "Tablet" | "Relic") {
        return None;
    }
    let class_pool: Vec<_> = PATTERNS
        .iter()
        .filter(|p| p.def.item_classes.iter().any(|c| c == class))
        .collect();
    let all: Vec<_> = PATTERNS.iter().collect();
    let hit = |def: &'static ModDef, values: Vec<f64>| {
        let values = if values.is_empty() {
            numbers(text)
        } else {
            values
        };
        Some(ModHit {
            def,
            tier: tier_for(def, &values),
            values,
        })
    };
    for pool in [&class_pool, &all] {
        for p in pool {
            let Some(matches) = p.exact.captures(text) else {
                continue;
            };
            let values = matches
                .iter()
                .skip(1)
                .flatten()
                .filter_map(|m| m.as_str().trim().parse::<f64>().ok())
                .filter(|v| v.is_finite())
                .collect();
            return hit(p.def, values);
        }
    }
    let key = template_key(text);
    if key.len() >= 6 {
        for pool in [&class_pool, &all] {
            let closest = pool
                .iter()
                .filter(|p| p.key.len().abs_diff(key.len()) <= p.key.len().div_ceil(8))
                .map(|p| (p, distance(&key, &p.key)))
                .min_by_key(|(_, d)| *d);
            if let Some((p, _)) = closest.filter(|(p, d)| *d <= (p.key.len() * 12 / 100).max(1)) {
                return hit(p.def, vec![]);
            }
        }
    }
    None
}

fn meta(item: &mut ParsedItem, line: &str) -> bool {
    let line = line.to_ascii_lowercase();
    let line = line.as_str();
    let req = &mut item.requirements;
    if re!(r"^item class\s*:").is_match(line) {
        let class = line.split_once(':').unwrap().1.trim();
        if let Some(cls) = class_from_item_class_line(class).or_else(|| match class {
            "axes" | "axe" => Some("One Hand Axe".into()),
            "maces" | "mace" => Some("One Hand Mace".into()),
            "swords" | "sword" => Some("One Hand Sword".into()),
            "body armor" | "body armors" => Some("Body Armour".into()),
            "warstaff" => Some("Quarterstaff".into()),
            _ => None,
        }) {
            item.item_class = cls;
        }
    } else if let Some(m) = re!(r"^rarity\s*:\s*(\w+)").captures(line) {
        item.rarity = ["Normal", "Magic", "Rare", "Unique", "Currency", "Gem"]
            .into_iter()
            .find(|r| r.eq_ignore_ascii_case(&m[1]))
            .unwrap_or("Unknown")
            .into();
    } else if let Some(m) = re!(r"^item ?level\s*:?\s*(\d+)").captures(line) {
        item.item_level = m[1].parse().ok();
    } else if let Some(m) = re!(r"^quality(?:\s*\([^)]*\))?\s*:\s*\+?(\d+)").captures(line) {
        item.quality = m[1].parse().ok();
    } else if let Some(m) = re!(r"^sockets?\s*:\s*(.*)").captures(line) {
        let count = re!(r"[srgbwa]\b").find_iter(&m[1]).count();
        item.sockets = if count > 0 {
            Some(count as u32)
        } else {
            re!(r"\d+")
                .find(&m[1])
                .and_then(|n| n.as_str().parse().ok())
        };
    } else if line.starts_with("requires") {
        if let Some(m) = re!(r"level\s*:?\s*(\d+)").captures(line) {
            req.level = m[1].parse().ok();
        }
        for m in re!(r"(\d+)\s*(?:\(\w+\)\s*)?(str|dex|int)").captures_iter(line) {
            let value = m[1].parse().ok();
            match &m[2] {
                "str" => req.str = value,
                "dex" => req.dex = value,
                _ => req.int = value,
            }
        }
    } else if let Some(m) =
        re!(r"^(level|str|dex|int|strength|dexterity|intelligence)\s*:\s*(\d+)").captures(line)
    {
        let v = m[2].parse().ok();
        match &m[1][..3] {
            "lev" => req.level = v,
            "str" => req.str = v,
            "dex" => req.dex = v,
            _ => req.int = v,
        }
    } else {
        match line {
            "corrupted" => item.corrupted = true,
            "mirrored" => item.mirrored = true,
            "unidentified" => item.unidentified = true,
            "requirements" | "requirements:" | "fractured item" | "split" | "unmodifiable"
            | "sanctified" => (),
            _ => return false,
        }
    }
    true
}

fn ignored(line: &str) -> bool {
    (re!(r"^[A-Za-z][A-Za-z' ]{1,40}:\s*\S").is_match(line) && !re!(r"(?i)^(adds|grants)\b").is_match(line))
        || re!(r"(?i)^(right[- ]click|left[- ]click|shift[- ]click|ctrl[- ]click|place (?:in|into|this)|can (?:only )?be (?:used|placed|socketed|anointed)|can only be|travel to|this item can|this is a support gem|use this|used when|lasts \d|consumes \d|currently has \d|recovers \d|cannot be (?:traded|modified)|note:|~(?:price|b/o)|unidentified items|items? (?:dropped|found) in|socket (?:into|this)|combine|bring this|opens? a portal|grants? access|stack size)").is_match(line)
}

fn looks_like_mod(line: &str) -> bool {
    if line.bytes().any(|b| b.is_ascii_digit()) {
        re!(r"(?i)%|\bto\b|increased|reduced|adds|more|less|gain|grants|chance|per second|regenerate|leech|level of|maximum|damage|taken|life|mana|resist|attribute|skill|armour|evasion|energy shield").is_match(line)
    } else {
        line.len() < 90
            && re!(r"(?i)^(cannot|has no|you|your|grants|gain|regenerate|allies|enemies)\b")
                .is_match(line)
    }
}

fn parse_body(item: &mut ParsedItem, line: &str, header: &str) {
    if meta(item, line) {
        return;
    }
    let text = strip_annotations(line);
    let hit = match_clean(&text, &item.item_class);
    if hit.is_none() {
        if ignored(line) {
            return;
        }
        if !looks_like_mod(&text) {
            item.unparsed.push(line.into());
            return;
        }
    }
    let flags: Vec<_> = tags()
        .captures_iter(line)
        .map(|m| m[1].to_ascii_lowercase())
        .collect();
    let has = |s: &str| flags.iter().any(|k| k == s) || header.contains(s);
    let kind = if has("implicit") {
        "implicit"
    } else if has("rune") || header.contains("socket") {
        "rune"
    } else if has("enchant") || has("enchanted") {
        "enchant"
    } else if header.contains("prefix") {
        "prefix"
    } else if header.contains("suffix") {
        "suffix"
    } else {
        hit.as_ref().map_or("unknown", |m| m.def.kind.as_str())
    };
    let implicit = matches!(kind, "implicit" | "rune" | "enchant");
    let mut tier = re!(r"\((?:tier|rank)\s*:?\s*(\d+)\)")
        .captures(header)
        .and_then(|m| m[1].parse().ok());
    if kind == "implicit" {
        tier = None;
    }
    if !implicit && tier.is_none() {
        tier = hit.as_ref().and_then(|m| m.tier);
    }
    let m = ParsedMod {
        kind: kind.into(),
        mod_id: hit.as_ref().filter(|_| !implicit).map(|h| h.def.id.clone()),
        tier,
        values: hit.map_or_else(|| numbers(&text), |h| h.values),
        text,
        fractured: has("fractured"),
        desecrated: has("desecrated"),
        corrupted: flags.iter().any(|s| s == "corrupted"),
    };
    if implicit {
        item.implicits.push(m);
    } else {
        item.explicits.push(m);
    }
}

fn is_name(line: &str) -> bool {
    ((3..=60).contains(&line.len())
        && !re!(r"(?i)\d|:|^\{|^(corrupted|mirrored|unidentified|requirements|requires)\b")
            .is_match(line)
        && re!("[a-zA-Z]{3}").is_match(line)
        || waystone(line).is_some())
        && match_mod(line, "Unknown").is_none()
}

fn parse_names(item: &mut ParsedItem, names: &[String]) {
    let Some(first) = names.first() else { return };
    let second = names.get(1);
    let base = match item.rarity.as_str() {
        "Rare" | "Unique" => {
            if second.is_some() {
                item.name = Some(first.clone());
            }
            second.unwrap_or(first).clone()
        }
        "Magic" => {
            item.name = Some(first.clone());
            find_base(first).map(|h| h.base).unwrap_or_else(|| {
                let name = re!(r"(?i)\s+of\s+.*$").replace(first, "");
                if name.split_whitespace().count() >= 3 {
                    name.split_once(' ').unwrap().1.into()
                } else {
                    name.into_owned()
                }
            })
        }
        "Unknown" => {
            let first_hit = find_base(first);
            let second_hit = second.and_then(|name| find_base(name));
            if let Some(second) = second.filter(|_| second_hit.is_some() || first_hit.is_none()) {
                item.name = Some(first.clone());
                item.rarity = "Rare".into();
                second_hit.map(|h| h.base).unwrap_or_else(|| second.clone())
            } else if let Some(hit) = first_hit {
                let exact = hit.kind == "exact";
                if !exact || second.is_some() {
                    item.name = Some(first.clone());
                }
                item.rarity = if exact { "Normal" } else { "Magic" }.into();
                hit.base
            } else {
                first.clone()
            }
        }
        _ => first.clone(),
    };
    if item.item_class == "Unknown" {
        item.item_class = classify_base(&base);
        if item.item_class == "Unknown" {
            if let Some(hit) = find_base(&base) {
                item.item_class = hit.cls;
            } else if let Some(cls) = base
                .split_whitespace()
                .next_back()
                .and_then(class_from_item_class_line)
            {
                item.item_class = cls;
            }
        }
    }
    item.base_type = Some(base);
}

pub fn parse_item_text(text: &str) -> ParsedItem {
    let mut item = ParsedItem {
        rarity: "Unknown".into(),
        item_class: "Unknown".into(),
        raw_text: text.into(),
        ..Default::default()
    };
    let header = re!(r"(?i)^(item class|rarity)\s*:");
    let copied = text
        .split(['\n', '\r'])
        .any(|s| header.is_match(s.trim_start()));
    let lines: Vec<_> = text
        .split(['\n', '\r'])
        .map(normalize)
        .map(|s| {
            if copied {
                s
            } else if re!(r"^[-_=~.\s]{4,}$").is_match(&s) {
                "----".into()
            } else {
                clean_ocr(&s)
            }
        })
        .filter(|s| !s.is_empty())
        .collect();
    for (index, section) in lines
        .split(|s| re!("^-{4,}$").is_match(s))
        .filter(|sec| !sec.is_empty())
        .enumerate()
    {
        let mut body = section;
        if index == 0 {
            while body.first().is_some_and(|s| header.is_match(s)) {
                meta(&mut item, &body[0]);
                body = &body[1..];
            }
            let n = body
                .iter()
                .take(2)
                .take_while(|s| copied || is_name(s))
                .count();
            parse_names(&mut item, &body[..n]);
            body = &body[n..];
        }
        let mut advanced = String::new();
        for line in body {
            if line.starts_with('{') && line.ends_with('}') {
                advanced = line.to_ascii_lowercase();
            } else {
                parse_body(&mut item, line, &advanced);
            }
        }
    }
    if item.rarity == "Unknown" {
        if item.explicits.len() > 6 {
            item.rarity = "Unique".into();
        } else if item.explicits.len() > 2 && item.name.is_some() {
            item.rarity = "Rare".into();
        }
    }
    item
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn copied_ring() {
        let text = "Item Class: Rings\r\nRarity: Rare\r\nDoom Coil\r\nSapphire Ring\r\n--------\r\nRequires: Level 45, 37 Dex\r\nItem Level: 79\r\n--------\r\n+20% to Cold Resistance (implicit)\r\n--------\r\n+72 to maximum Life\r\n+32% to Fire Resistance\r\nAdds 3 to 5 Physical Damage to Attacks\r\n+14 to Dexterity\r\nCorrupted";
        let p = parse_item_text(text);
        assert_eq!(p.raw_text, text);
        assert_eq!(p.item_class, "Ring");
        assert_eq!(p.item_level, Some(79));
        assert_eq!(p.requirements.level, Some(45));
        assert_eq!(p.requirements.dex, Some(37));
        assert!(p.corrupted && p.unparsed.is_empty());
        assert_eq!(p.implicits[0].mod_id, None);
        let mods: Vec<_> = p
            .explicits
            .iter()
            .map(|m| (m.mod_id.as_deref().unwrap(), m.tier.unwrap()))
            .collect();
        assert_eq!(
            mods,
            [
                ("life_jewel", 3),
                ("res_fire", 3),
                ("added_phys_attacks", 6),
                ("attr_dex", 6)
            ]
        );
    }

    #[test]
    fn advanced_copy() {
        let p = parse_item_text(
            "Item Class: Helmets\nRarity: Rare\nGolem Visage\nIron Crown\n--------\nQuality: +20% (augmented)\nSockets: S S\nRequirements:\nLevel: 33\nStr: 57\n--------\n{ Prefix Modifier (Tier: 6) }\n+35(30-39) to maximum Life\n{ Fractured Suffix Modifier (Tier: 2) }\n+29(28-30) to Dexterity\n--------\n+12% to Fire Resistance (rune)\nMirrored",
        );
        assert_eq!(
            (p.quality, p.sockets, p.requirements.str),
            (Some(20), Some(2), Some(57))
        );
        assert_eq!(p.explicits[0].text, "+35 to maximum Life");
        assert_eq!(p.explicits[0].tier, Some(6));
        assert!(p.explicits[1].fractured && p.mirrored);
        assert_eq!(p.implicits[0].kind, "rune");
        assert!(p.unparsed.is_empty());
    }

    #[test]
    fn ocr() {
        let p = parse_item_text(
            "@ Doom Coil »\nSapphlre Rlng\n______\n+7O to maximum Lifc.\n* +32 % to Fire Resistance",
        );
        assert_eq!(p.rarity, "Rare");
        assert_eq!(p.base_type.as_deref(), Some("Sapphire Ring"));
        assert_eq!(p.explicits[0].mod_id.as_deref(), Some("life_jewel"));
        assert_eq!(p.explicits[0].values, [70.0]);
        assert_eq!(p.explicits[1].values, [32.0]);
        assert_eq!(parse_item_text("Iron Ring").rarity, "Normal");
        let hit = match_base("Hale Sapphire Ring of the Fox").unwrap();
        assert_eq!(hit.rest, "hale of the fox");
        assert!(hit.score >= 0.95);
    }

    #[test]
    fn waystone() {
        let p = parse_item_text(
            "WAYST0NE (TIER 15)\nMonsters deal 25% of Damage as Extra Fire\nCan be used in a Map Device.",
        );
        assert_eq!(p.base_type.as_deref(), Some("Waystone (Tier 15)"));
        assert_eq!(p.item_class, "Waystone");
        assert_eq!(p.explicits[0].mod_id, None);
        assert!(p.unparsed.is_empty());
    }

    #[test]
    fn decimal_tier() {
        let hit = match_mod("12.5 Life Regeneration per second", "Ring").unwrap();
        assert_eq!(hit.values, [12.5]);
        assert_eq!(hit.tier, Some(5));
    }
}
