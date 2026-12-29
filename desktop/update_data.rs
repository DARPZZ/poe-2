use poe2_appraiser::{exchange, history, market::PriceHistory, refresh};
use serde_json::{Value, json};
use std::{error::Error, fs, path::Path};

fn write(path: &str, data: impl serde::Serialize) -> Result<(), Box<dyn Error>> {
    let path = Path::new(env!("CARGO_MANIFEST_DIR")).join(path);
    let temp = path.with_extension("json.tmp");
    let mut bytes = serde_json::to_vec(&data)?;
    bytes.push(b'\n');
    fs::write(&temp, bytes)?;
    fs::rename(temp, path)?;
    Ok(())
}

fn stats(data: &Value) -> Vec<Value> {
    let mut entries = vec![];
    for group in data["result"].as_array().into_iter().flatten() {
        for e in group["entries"].as_array().into_iter().flatten() {
            if let (Some(id), Some(text)) = (e["id"].as_str(), e["text"].as_str())
                && let Some((kind, _)) = id.split_once('.')
                && matches!(
                    kind,
                    "explicit" | "implicit" | "fractured" | "desecrated" | "rune" | "enchant"
                )
            {
                entries.push(json!({"id":id,"text":text,"type":kind}));
            }
        }
    }
    entries.sort_by(|a, b| a["id"].as_str().cmp(&b["id"].as_str()));
    entries
}

fn main() -> Result<(), Box<dyn Error>> {
    let args: Vec<_> = std::env::args().skip(1).collect();
    let save = matches!(args.get(1).map(String::as_str), Some("--write"));
    if args.len() > 2 || (args.len() == 2 && !save) {
        return Err("Expected prices or stats, optionally followed by --write".into());
    }
    match args.first().map(String::as_str) {
        Some("stats") => {
            let data = refresh::get_json(
                &refresh::client()?,
                "https://www.pathofexile.com/api/trade2/data/stats",
            )?;
            let entries = stats(&data);
            if entries.is_empty() {
                return Err("Empty trade stat catalog".into());
            }
            println!("{} trade stats", entries.len());
            if save {
                write("src/data/trade-stats.json", entries)?;
            }
        }
        Some("prices") => {
            let mut prices = refresh::fetch()?;
            println!(
                "{} • {} • {} currencies • {} unique items",
                prices.source,
                prices.league.as_deref().unwrap_or_default(),
                prices.exalts.len() - prices.estimated_ids.len(),
                prices.uniques.len()
            );
            let exchange = exchange::fetch(&prices)?;
            let existing: PriceHistory = serde_json::from_slice(&fs::read(
                Path::new(env!("CARGO_MANIFEST_DIR")).join("public/price-history.json"),
            )?)?;
            let mut history = history::fetch(&existing, &prices).unwrap_or_else(|e| {
                eprintln!("Hourly history unavailable ({e}). Using latest sample.");
                existing
            });
            history::append(&mut history, &prices);
            println!(
                "{} pairs, {} samples",
                exchange.pairs.len(),
                history.points.len()
            );
            if save {
                for id in prices.estimated_ids.drain(..) {
                    prices.exalts.remove(&id);
                }
                write("public/prices.json", prices)?;
                write("public/price-history.json", history)?;
                write("public/exchange-pairs.json", exchange)?;
            }
        }
        _ => return Err("Expected prices or stats, optionally followed by --write".into()),
    }
    Ok(())
}

#[test]
fn uses_stat_prefix_for_runes() {
    let result = stats(
        &json!({"result":[{"entries":[{"id":"rune.a","text":"Stat","type":"augment"},{"id":"other.a","text":"Other"}]}]}),
    );
    assert_eq!(
        result,
        vec![json!({"id":"rune.a","text":"Stat","type":"rune"})]
    );
}
