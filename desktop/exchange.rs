//! Currency exchange rates for the desktop refresh thread.
use crate::{
    arb::{ExchangePair, ExchangeSnapshot},
    refresh::{NINJA, SCOUT, client, get_json, to_id},
    types::PriceSnapshot,
};
use chrono::{SecondsFormat, Utc};
use reqwest::blocking::Client;
use serde_json::Value;
use std::{collections::BTreeMap, thread::sleep, time::Duration};
use urlencoding::encode;

const SCOUT_SOURCE: &str = "poe2scout exchange (GGG hourly)";
const NINJA_SOURCE: &str = "poe.ninja exchange (daily, vs Divine/Exalted/Chaos)";
const MIN_PAIRS: usize = 20;
const MIN_UNITS: f64 = 3.0;
const MIN_TURNOVER: f64 = 100.0;

fn rows(v: &Value) -> impl Iterator<Item = &Value> {
    v.as_array().into_iter().flatten()
}

fn number(v: &Value) -> Option<f64> {
    v.as_f64()
        .or_else(|| v.as_str()?.trim().parse().ok())
        .filter(|n| n.is_finite())
}

fn positive(v: &Value) -> Option<f64> {
    number(v).filter(|n| *n > 0.0)
}

fn scout_id(v: &Value) -> String {
    to_id(
        v["Text"]
            .as_str()
            .or_else(|| v["Name"].as_str())
            .unwrap_or_default(),
    )
}

#[derive(Default)]
struct Pairs(BTreeMap<(String, String), ExchangePair>);

impl Pairs {
    fn add(&mut self, from: &str, to: &str, rate: f64, volume: Option<f64>, prefer_busy: bool) {
        if from.is_empty() || to.is_empty() || from == to || !rate.is_finite() || rate <= 0.0 {
            return;
        }
        let key = (from.to_owned(), to.to_owned());
        if self
            .0
            .get(&key)
            .is_some_and(|p| !prefer_busy || p.volume >= volume)
        {
            return;
        }
        let rate = format!("{rate:.5e}").parse().unwrap_or(rate);
        let volume = volume.map(f64::round).filter(|v| v.is_finite() && *v > 0.0);
        self.0.insert(
            key,
            ExchangePair {
                from: from.into(),
                to: to.into(),
                rate,
                volume,
            },
        );
    }

    fn finish(self) -> Vec<ExchangePair> {
        self.0.into_values().collect()
    }
}

/// Hourly traded amounts give a single average rate per pair. Its two directions are reciprocal.
fn scout_pairs(raw: &Value) -> Vec<ExchangePair> {
    let mut out = Pairs::default();
    for row in rows(raw) {
        let (Some(a), Some(b)) = (
            positive(&row["CurrencyOneData"]["VolumeTraded"]),
            positive(&row["CurrencyTwoData"]["VolumeTraded"]),
        ) else {
            continue;
        };
        if a < MIN_UNITS
            || b < MIN_UNITS
            || number(&row["Volume"]).is_some_and(|n| n < MIN_TURNOVER)
        {
            continue;
        }
        let one = scout_id(&row["CurrencyOne"]);
        let two = scout_id(&row["CurrencyTwo"]);
        out.add(&one, &two, b / a, Some(a), true);
        out.add(&two, &one, a / b, Some(b), true);
    }
    out.finish()
}

/// Convert each leg's primary-currency volume to units of the given currency.
fn ninja_pairs(details: &[Value]) -> Vec<ExchangePair> {
    let mut out = Pairs::default();
    for d in details {
        let Some(name) = d["item"]["name"].as_str() else {
            continue;
        };
        let item = to_id(name);
        let core = &d["core"];
        let primary = core["primary"].as_str();
        let primary_value = rows(&d["pairs"])
            .find(|p| p["id"].as_str() == primary)
            .and_then(|p| positive(&p["rate"]));
        for pair in rows(&d["pairs"]) {
            let (Some(id), Some(rate)) = (pair["id"].as_str(), positive(&pair["rate"])) else {
                continue;
            };
            let Some(name) = rows(&core["items"])
                .find(|c| c["id"] == id)
                .and_then(|c| c["name"].as_str())
            else {
                continue;
            };
            let other = to_id(name);
            let units = if Some(id) == primary {
                Some(1.0)
            } else {
                positive(&core["rates"][id])
            };
            let volume = positive(&pair["volumePrimaryValue"]);
            let value = primary_value.or_else(|| units.map(|u| rate / u));
            out.add(
                &item,
                &other,
                rate,
                volume.zip(value).map(|(v, x)| v / x),
                false,
            );
            out.add(
                &other,
                &item,
                rate.recip(),
                volume.zip(units).map(|(v, u)| v * u),
                false,
            );
        }
    }
    out.finish()
}

fn from_ninja(client: &Client, league: &str) -> Result<Vec<ExchangePair>, String> {
    let url = format!("{NINJA}/exchange/current");
    let query = format!("league={}&type=Currency", encode(league));
    let overview = get_json(client, &format!("{url}/overview?{query}"))?;
    let ids: BTreeMap<_, _> = rows(&overview["items"])
        .chain(rows(&overview["core"]["items"]))
        .filter_map(|i| Some((i["id"].as_str()?, i["detailsId"].as_str()?)))
        .collect();
    let mut lines: Vec<_> = rows(&overview["lines"]).collect();
    let volume = |v: &Value| positive(&v["volumePrimaryValue"]).unwrap_or(0.0);
    lines.sort_by(|a, b| volume(b).total_cmp(&volume(a)));
    let mut details = Vec::new();
    for id in lines
        .into_iter()
        .take(40)
        .filter_map(|l| ids.get(l["id"].as_str()?))
    {
        sleep(Duration::from_millis(400));
        let endpoint = format!("{url}/details?{query}&id={}", encode(id));
        if let Ok(detail) = get_json(client, &endpoint) {
            details.push(detail);
        }
    }
    let pairs = ninja_pairs(&details);
    if pairs.len() < MIN_PAIRS {
        return Err(format!("Only {} poe.ninja exchange pairs", pairs.len()));
    }
    Ok(pairs)
}

fn attach_reference(snapshot: &mut ExchangeSnapshot, source: &str, prices: &BTreeMap<String, f64>) {
    if source.is_empty() || snapshot.source.starts_with(source) {
        return;
    }
    for id in snapshot.pairs.iter().flat_map(|p| [&p.from, &p.to]) {
        if let Some(&v) = prices.get(id).filter(|&&v| v.is_finite() && v > 0.0) {
            snapshot
                .alt_exalts
                .entry(id.clone())
                .or_insert_with(|| format!("{v:.4e}").parse().unwrap_or(v));
        }
    }
    if !snapshot.alt_exalts.is_empty() {
        snapshot.alt_source = Some(source.into());
    }
}

/// Call after fetching prices, on the same worker. Reuse its league to avoid mixing economies.
pub fn fetch(prices: &PriceSnapshot) -> Result<ExchangeSnapshot, String> {
    let league = prices
        .league
        .as_deref()
        .filter(|s| !s.is_empty())
        .ok_or("Exchange needs a league")?;
    let client = client()?;
    let scout = format!("{SCOUT}/Leagues/{}", encode(league));
    let (source, pairs) =
        match get_json(&client, &format!("{scout}/SnapshotPairs")).map(|raw| scout_pairs(&raw)) {
            Ok(pairs) if pairs.len() >= MIN_PAIRS => (SCOUT_SOURCE, pairs),
            _ => (NINJA_SOURCE, from_ninja(&client, league)?),
        };
    let mut snapshot = ExchangeSnapshot {
        version: 1,
        source: source.into(),
        league: Some(league.into()),
        updated_at: Utc::now().to_rfc3339_opts(SecondsFormat::Millis, true),
        pairs,
        ..Default::default()
    };
    let mut reference = prices.exalts.clone();
    for id in &prices.estimated_ids {
        reference.remove(id);
    }
    if !prices.is_fallback {
        attach_reference(&mut snapshot, &prices.source, &reference);
    }
    if source == NINJA_SOURCE && snapshot.alt_exalts.is_empty() {
        if let Ok(items) = get_json(&client, &format!("{scout}/Items")) {
            let mut alt = BTreeMap::new();
            for item in rows(&items) {
                if let Some(price) = positive(&item["CurrentPrice"]) {
                    alt.entry(scout_id(item)).or_insert(price);
                }
            }
            attach_reference(&mut snapshot, "poe2scout", &alt);
        }
    }
    Ok(snapshot)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn hourly_rates_filter_noise_and_choose_volume() {
        let record = |name: &str, a: &str, b: i32, v: i32| {
            json!({
                "CurrencyOne":{"Text":"Gemcutter's Prism"},
                "CurrencyTwo":{"Name":name},
                "CurrencyOneData":{"VolumeTraded":a},
                "CurrencyTwoData":{"VolumeTraded":b},
                "Volume":v
            })
        };
        let pairs = scout_pairs(&json!([
            record("Vaal Orb", "4", 10, 200),
            record("Vaal Orb", "40", 160, 100),
            record("Bad", "20", 40, 50),
            record("Bad", "1", 200, 300),
            record("Bad", "NaN", 300, 300),
            record("Gemcutters Prism", "90", 90, 300),
            null
        ]));
        assert_eq!(pairs.len(), 2);
        assert_eq!(pairs[0].from, "gemcutters-prism");
        assert_eq!(pairs[0].to, "vaal-orb");
        assert_eq!(pairs[0].rate, 4.0);
        assert_eq!(pairs[0].volume, Some(40.0));
        assert_eq!(pairs[1].rate, 0.25);
        assert_eq!(pairs[1].volume, Some(160.0));
    }

    #[test]
    fn daily_rates_deduplicate_and_convert_units() {
        let core = json!({"primary":"divine","rates":{"exalted":200,"chaos":20},
            "items":[{"id":"divine","name":"Divine Orb"},{"id":"chaos","name":"Chaos Orb"},{"id":"exalted","name":"Exalted Orb"}]});
        let pairs = ninja_pairs(&[
            json!({"item":{"name":"Chaos Orb"},"core":core,"pairs":[
                {"id":"divine","rate":0.05,"volumePrimaryValue":1000},
                {"id":"exalted","rate":"11","volumePrimaryValue":100},
                {"id":"chaos","rate":1}]}),
            json!({"item":{"name":"Divine Orb"},"core":core,"pairs":[{"id":"chaos","rate":99}]}),
        ]);
        assert_eq!(pairs.len(), 4);
        assert_eq!(pairs[0].volume, Some(20000.0));
        assert_eq!(pairs[1].rate, 11.0);
        assert_eq!(pairs[2].rate, 20.0);
        assert_eq!(pairs[2].volume, Some(1000.0));
        assert_eq!(pairs[3].volume, Some(20000.0));
    }

    #[test]
    fn reference_requires_another_source_and_a_real_market() {
        let mut pairs = Pairs::default();
        pairs.add("a", "b", 2.0, None, false);
        pairs.add("b", "c", f64::NAN, None, false);
        let mut snap = ExchangeSnapshot {
            source: SCOUT_SOURCE.into(),
            pairs: pairs.finish(),
            ..Default::default()
        };
        let prices = BTreeMap::from([
            ("a".into(), 230.12345),
            ("b".into(), 0.0),
            ("c".into(), 12.0),
        ]);
        attach_reference(&mut snap, "poe2scout", &prices);
        assert!(snap.alt_source.is_none());
        attach_reference(&mut snap, "poe.ninja", &prices);
        assert_eq!(snap.alt_source.as_deref(), Some("poe.ninja"));
        assert_eq!(snap.alt_exalts, BTreeMap::from([("a".into(), 230.12)]));
    }
}
