//! Blocking market feeds. The desktop runs these on its refresh thread.
use crate::{prices::normalize, types::PriceSnapshot};
use chrono::{SecondsFormat, Utc};
use reqwest::{StatusCode, blocking::Client, header};
use serde_json::{Value, json};
use std::{collections::BTreeMap, thread::sleep, time::Duration};
use urlencoding::encode;

pub const NINJA: &str = "https://poe.ninja/poe2/api/economy";
pub const SCOUT: &str = "https://api.poe2scout.com/poe2";
pub const SCOUT_CATEGORIES: &[&str] =
    &["currency", "ritual", "essences", "runes", "abyss", "breach"];
const NINJA_TYPES: &[&str] = &[
    "Currency",
    "Ritual",
    "Essences",
    "Runes",
    "SoulCores",
    "Abyss",
    "Breach",
];
const UNIQUE_TYPES: &[&str] = &[
    "UniqueWeapons",
    "UniqueArmours",
    "UniqueAccessories",
    "UniqueFlasks",
    "UniqueCharms",
    "UniqueJewels",
    "UniqueSanctumRelics",
    "UniqueTablets",
];
const DELAY: Duration = Duration::from_millis(1500);

pub fn client() -> Result<Client, String> {
    Client::builder()
        .user_agent("poe2-craft-advisor/0.1 (fan-made desktop app)")
        .timeout(Duration::from_secs(15))
        .build()
        .map_err(|e| e.to_string())
}

pub fn get_json(client: &Client, url: &str) -> Result<Value, String> {
    let send = || {
        client
            .get(url)
            .header(header::ACCEPT, "application/json")
            .send()
            .map_err(|e| e.to_string())
    };
    let mut res = send()?;
    if res.status() == StatusCode::TOO_MANY_REQUESTS {
        let delay = res
            .headers()
            .get(header::RETRY_AFTER)
            .and_then(|v| v.to_str().ok())
            .and_then(|v| v.parse::<u64>().ok())
            .unwrap_or(30);
        if delay > 120 {
            return Err(format!("Rate limited for {delay}s"));
        }
        sleep(Duration::from_secs(delay.max(1)));
        res = send()?;
    }
    res.error_for_status()
        .and_then(|r| r.json())
        .map_err(|e| e.to_string())
}

/// Use the same keys for the catalog, hourly observations and exchange pairs.
pub fn to_id(name: &str) -> String {
    let mut id = String::new();
    let mut separator = false;
    for c in name.chars() {
        if c.is_ascii_alphanumeric() {
            if separator && !id.is_empty() {
                id.push('-');
            }
            separator = false;
            id.push(c.to_ascii_lowercase());
        } else if c != '\'' && c != '’' {
            separator = true;
        }
    }
    id
}

fn positive(value: &Value) -> Option<f64> {
    value
        .as_f64()
        .or_else(|| value.as_str()?.parse().ok())
        .filter(|v| v.is_finite() && *v > 0.0)
}

fn rows(value: &Value) -> impl Iterator<Item = &Value> {
    value.as_array().into_iter().flatten()
}

fn precision(value: f64) -> f64 {
    // Five significant digits, as in the bundled snapshot.
    format!("{value:.4e}").parse().unwrap_or(value)
}

#[derive(Debug)]
struct Candidate {
    plain: bool,
    listings: f64,
    price: f64,
}

impl Candidate {
    fn preferred_to(&self, old: &Self) -> bool {
        // Prefer normal drops. Most listings wins, then lowest price.
        (self.plain, self.listings, -self.price) > (old.plain, old.listings, -old.price)
    }
}

#[derive(Default)]
struct Feed {
    by_name: BTreeMap<String, f64>,
    uniques: BTreeMap<String, Candidate>,
    divine: Option<f64>,
}

impl Feed {
    fn add_currency(&mut self, name: &str, price: f64) {
        if !name.is_empty() && price.is_finite() && price > 0.0 {
            self.by_name.entry(name.to_owned()).or_insert(price);
        }
    }

    fn add_unique(&mut self, name: &str, price: f64, base: &str, line: &Value) {
        if name.is_empty() || !price.is_finite() || price <= 0.0 {
            return;
        }
        let candidate = Candidate {
            plain: line["corrupted"] != true
                && line["variant"].as_str().unwrap_or("").is_empty()
                && !base.starts_with("Runemastered "),
            listings: positive(&line["listingCount"]).unwrap_or(0.0),
            price,
        };
        if self
            .uniques
            .get(name)
            .is_none_or(|old| candidate.preferred_to(old))
        {
            self.uniques.insert(name.to_owned(), candidate);
        }
    }

    fn ninja_currency(&mut self, overview: &Value) {
        let core = &overview["core"];
        let Some(rate) = positive(&core["rates"]["exalted"]) else {
            return;
        };
        if core["primary"] == "divine" && rows(&overview["lines"]).next().is_some() {
            self.divine.get_or_insert(rate);
        }
        let names: BTreeMap<_, _> = rows(&overview["items"])
            .chain(rows(&core["items"]))
            .filter_map(|item| Some((item["id"].as_str()?, item["name"].as_str()?)))
            .collect();
        for line in rows(&overview["lines"]) {
            let Some(name) = line["id"].as_str().and_then(|id| names.get(id)) else {
                continue;
            };
            if let Some(value) = positive(&line["primaryValue"]) {
                self.add_currency(name, value * rate);
            }
        }
    }

    fn ninja_uniques(&mut self, overview: &Value) {
        let Some(rate) = positive(&overview["core"]["rates"]["exalted"]) else {
            return;
        };
        for line in rows(&overview["lines"]) {
            if let (Some(name), Some(value)) =
                (line["name"].as_str(), positive(&line["primaryValue"]))
            {
                self.add_unique(
                    name,
                    value * rate,
                    line["baseType"].as_str().unwrap_or(""),
                    line,
                );
            }
        }
    }

    fn scout_items(&mut self, items: &Value) {
        for item in rows(items) {
            let Some(price) = positive(&item["CurrentPrice"]) else {
                continue;
            };
            let name = item["Name"].as_str().unwrap_or("");
            match item["CategoryApiId"].as_str().unwrap_or("") {
                category if SCOUT_CATEGORIES.contains(&category) => {
                    self.add_currency(item["Text"].as_str().unwrap_or(name), price);
                }
                "accessory" | "armour" | "weapon" | "flask" | "jewel" | "sanctum" | "map" => {
                    self.add_unique(name, price, item["Type"].as_str().unwrap_or(""), item);
                }
                _ => {}
            }
        }
    }

    fn snapshot(self, source: &str, league: &str) -> Result<PriceSnapshot, String> {
        let divine = self
            .divine
            .or_else(|| self.by_name.get("Divine Orb").copied())
            .ok_or("Missing Divine Orb rate")?;
        let mut exalts = BTreeMap::new();
        let mut essences = Vec::new();
        let mut bones = Vec::new();
        for (name, value) in self.by_name {
            let value = precision(value);
            let id = to_id(&name);
            if !id.is_empty() {
                exalts.entry(id).or_insert(value);
            }
            if name.starts_with("Perfect Essence of ") {
                essences.push(value);
            } else if matches!(
                name.as_str(),
                "Preserved Jawbone" | "Preserved Rib" | "Preserved Collarbone"
            ) {
                bones.push(value);
            }
        }
        for (id, mut values) in [("perfect-essence", essences), ("preserved-bone", bones)] {
            values.sort_by(f64::total_cmp);
            if let Some(median) = values.get(values.len() / 2) {
                exalts.entry(id.to_owned()).or_insert(*median);
            }
        }
        exalts.insert("exalted-orb".into(), 1.0);
        exalts.insert("divine-orb".into(), precision(divine));
        if exalts.len() < 10 {
            return Err(format!("Only {} currency prices", exalts.len()));
        }
        let uniques: BTreeMap<_, _> = self
            .uniques
            .into_iter()
            .map(|(name, c)| (name, precision(c.price)))
            .collect();
        normalize(
            &json!({
                "source":source,
                "league":league,
                "updatedAt":Utc::now().to_rfc3339_opts(SecondsFormat::Millis,true),
                "divineInExalts":precision(divine),
                "exalts":exalts,
                "uniques":uniques,
                "isFallback":false,
            })
            .to_string(),
        )
    }
}

fn scout(client: &Client, league: Option<&str>) -> Result<(String, Feed), String> {
    let leagues = get_json(client, &format!("{SCOUT}/Leagues"))?;
    let entry = match league {
        Some(league) => rows(&leagues).find(|l| l["Value"] == league),
        None => rows(&leagues)
            .find(|l| l["IsCurrent"] == true)
            .or_else(|| rows(&leagues).next()),
    }
    .ok_or("League unavailable")?;
    let name = entry["Value"].as_str().ok_or("Missing league name")?;
    sleep(DELAY);
    let items = get_json(client, &format!("{SCOUT}/Leagues/{}/Items", encode(name)))?;
    let mut feed = Feed {
        divine: positive(&entry["DivinePrice"]),
        ..Default::default()
    };
    feed.scout_items(&items);
    Ok((name.to_owned(), feed))
}

fn ninja(client: &Client, league: Option<&str>) -> Result<PriceSnapshot, String> {
    let leagues;
    let league = match league {
        Some(l) => l,
        None => {
            leagues = get_json(client, &format!("{NINJA}/leagues"))?;
            leagues[0]["name"]
                .as_str()
                .or_else(|| leagues[0]["id"].as_str())
                .ok_or("No leagues")?
        }
    };
    let encoded = encode(league);
    let mut feed = Feed::default();
    for category in NINJA_TYPES {
        sleep(DELAY);
        let url = format!("{NINJA}/exchange/current/overview?league={encoded}&type={category}");
        if let Ok(overview) = get_json(client, &url) {
            feed.ninja_currency(&overview);
        }
    }
    // Only spend time on optional uniques once we have usable currencies.
    let mut snapshot = feed.snapshot("poe.ninja", league)?;
    let mut uniques = Feed::default();
    for category in UNIQUE_TYPES {
        sleep(DELAY);
        let url = format!("{NINJA}/stash/current/item/overview?league={encoded}&type={category}");
        if let Ok(overview) = get_json(client, &url) {
            uniques.ninja_uniques(&overview);
        }
    }
    if uniques.uniques.is_empty() {
        if let Ok((_, other)) = scout(client, Some(league)) {
            uniques = other;
        }
    }
    snapshot.uniques = uniques
        .uniques
        .into_iter()
        .map(|(name, c)| (name, precision(c.price)))
        .collect();
    Ok(snapshot)
}

/// A failed fetch never writes to the app's cache.
pub fn fetch() -> Result<PriceSnapshot, String> {
    let client = client()?;
    let league = std::env::var("POE2_LEAGUE")
        .ok()
        .filter(|s| !s.trim().is_empty());
    ninja(&client, league.as_deref()).or_else(|primary| {
        scout(&client, league.as_deref())
            .and_then(|(name, feed)| feed.snapshot("poe2scout", &name))
            .map_err(|err| format!("poe.ninja: {primary}. poe2scout: {err}"))
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ids_match_catalog() {
        assert_eq!(to_id(" - Artificer's   Orb! "), "artificers-orb");
        assert_eq!(to_id("Orb of Alchemy"), "orb-of-alchemy");
    }

    #[test]
    fn ninja_matches_ids_and_normalizes_primary_price() {
        let mut feed = Feed::default();
        feed.ninja_currency(&json!({
            "core":{"primary":"divine","rates":{"exalted":"200"},"items":[{"id":"chaos","name":"Chaos Orb"}]},
            "items":[{"id":"mirror","name":"Mirror of Kalandra"}],
            "lines":[
                {"id":"chaos","primaryValue":0.04},
                {"id":"chaos","primaryValue":0.03},
                {"id":"mirror","primaryValue":101},
                {"id":"absent","primaryValue":1}
            ]
        }));
        assert_eq!(feed.by_name.len(), 2);
        assert_eq!(feed.by_name["Chaos Orb"], 8.0);
        assert_eq!(feed.by_name["Mirror of Kalandra"], 20200.0);
        assert_eq!(feed.divine, Some(200.0));
        assert!(feed.snapshot("poe.ninja", "Test").is_err());
    }

    #[test]
    fn conservative_unique_selection() {
        let mut feed = Feed::default();
        feed.ninja_uniques(&json!({
            "core":{"rates":{"exalted":200}},
            "lines":[
                {"name":"A","primaryValue":1,"corrupted":true,"listingCount":500},
                {"name":"A","primaryValue":1,"variant":"test","listingCount":500},
                {"name":"A","primaryValue":1,"baseType":"Runemastered Belt","listingCount":500},
                {"name":"A","primaryValue":2,"listingCount":4},
                {"name":"A","primaryValue":5,"listingCount":10},
                {"name":"A","primaryValue":4,"listingCount":10},
                {"name":"B","primaryValue":3,"corrupted":true}
            ]
        }));
        assert_eq!(feed.uniques["A"].price, 800.0);
        assert_eq!(feed.uniques["B"].price, 600.0);
    }

    #[test]
    fn scout_prices_stay_in_exalts_with_synthetic_medians() {
        let mut feed = Feed::default();
        feed.scout_items(&json!([
            {"CategoryApiId":"currency","Text":"Divine Orb","CurrentPrice":210.1234},
            {"CategoryApiId":"currency","Text":"Chaos Orb","CurrentPrice":"8"},
            {"CategoryApiId":"essences","Name":"Perfect Essence of X","CurrentPrice":4},
            {"CategoryApiId":"essences","Name":"Perfect Essence of Y","CurrentPrice":7},
            {"CategoryApiId":"essences","Name":"Perfect Essence of Z","CurrentPrice":6},
            {"CategoryApiId":"abyss","Name":"Preserved Rib","CurrentPrice":4},
            {"CategoryApiId":"abyss","Name":"Preserved Jawbone","CurrentPrice":9},
            {"CategoryApiId":"abyss","Name":"Preserved Collarbone","CurrentPrice":3},
            {"CategoryApiId":"accessory","Name":"Headhunter","CurrentPrice":3210},
            {"CategoryApiId":"currency","Name":"Bad Price","CurrentPrice":0}
        ]));
        let p = feed.snapshot("poe2scout", "Test").unwrap();
        assert_eq!(p.divine_in_exalts, Some(210.12));
        assert_eq!(p.exalts["exalted-orb"], 1.0);
        assert_eq!(p.exalts["perfect-essence"], 6.0);
        assert_eq!(p.exalts["preserved-bone"], 4.0);
        assert_eq!(p.exalts["chaos-orb"], 8.0);
        assert_eq!(p.uniques["Headhunter"], 3210.0);
        assert!(!p.exalts.contains_key("bad-price"));
        assert!(!p.exalts.contains_key("headhunter"));
    }
}
