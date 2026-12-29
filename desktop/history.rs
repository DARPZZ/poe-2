//! Maintain a compact 21-day history. Each point's values share the ID column order.
use crate::{
    market::{PriceHistory, PricePoint},
    refresh::{SCOUT, SCOUT_CATEGORIES, client, get_json, to_id},
    types::PriceSnapshot,
};
use chrono::{DateTime, Duration, SecondsFormat, Utc};
use std::collections::{BTreeMap, HashSet};

const RETENTION: Duration = Duration::days(21);
const MIN_INTERVAL: Duration = Duration::hours(5);
const DIVINE: &str = "divine-orb";
const EXALTED: &str = "exalted-orb";
type Row = BTreeMap<String, f64>;

fn timestamp(value: &str) -> Option<DateTime<Utc>> {
    value.parse().ok()
}

fn round4(value: f64) -> f64 {
    format!("{value:.3e}")
        .parse::<f64>()
        .ok()
        .filter(|v| v.is_finite())
        .unwrap_or(value)
}

fn prepare(h: &mut PriceHistory, league: &Option<String>, now: DateTime<Utc>) {
    if h.version != 1 || (h.league.is_some() && league.is_some() && h.league != *league) {
        *h = PriceHistory {
            version: 1,
            ..Default::default()
        };
    }
    if league.is_some() {
        h.league.clone_from(league);
    }
    h.points
        .retain(|p| timestamp(&p.t).is_some_and(|t| t >= now - RETENTION));
    h.points.sort_by_cached_key(|p| timestamp(&p.t));
    h.updated_at = h.points.last().map(|p| p.t.clone());
    let columns: Vec<_> = (0..h.ids.len())
        .filter(|&i| {
            h.points
                .iter()
                .any(|p| p.v.get(i).is_some_and(Option::is_some))
        })
        .collect();
    h.ids = columns.iter().map(|&i| h.ids[i].clone()).collect();
    for p in &mut h.points {
        p.v = columns
            .iter()
            .map(|&i| p.v.get(i).copied().flatten())
            .collect();
    }
}

fn push(h: &mut PriceHistory, time: DateTime<Utc>, d: f64, row: &Row) {
    let prev = h.ids.len();
    let known: HashSet<_> = h.ids.iter().collect();
    let new: Vec<_> = row
        .keys()
        .filter(|id| !known.contains(id))
        .cloned()
        .collect();
    h.ids.extend(new);
    if h.ids.len() != prev {
        for p in &mut h.points {
            p.v.resize(h.ids.len(), None);
        }
    }
    let t = time.to_rfc3339_opts(SecondsFormat::Millis, true);
    let v = h
        .ids
        .iter()
        .map(|id| row.get(id).copied().map(round4))
        .collect();
    h.updated_at = Some(t.clone());
    h.points.push(PricePoint { t, d: round4(d), v });
}

fn observed(prices: &PriceSnapshot) -> Row {
    let mut skip: HashSet<_> = prices.estimated_ids.iter().cloned().collect();
    for name in prices.uniques.keys() {
        skip.insert(name.clone());
        skip.insert(to_id(name));
    }
    prices
        .exalts
        .iter()
        .filter(|(id, x)| !skip.contains(*id) && x.is_finite() && **x > 0.0)
        .map(|(id, x)| (id.clone(), *x))
        .collect()
}

/// Fallback for when hourly data cannot be retrieved. Use observation time
/// rather than cache load time so reopened sessions do not invent samples.
pub fn append(history: &mut PriceHistory, prices: &PriceSnapshot) {
    if prices.is_fallback || prices.estimated_ids.iter().any(|s| s == DIVINE) {
        return;
    }
    let Some(d) = prices.divine_in_exalts.filter(|x| x.is_finite() && *x > 0.) else {
        return;
    };
    let now = prices
        .updated_at
        .as_deref()
        .and_then(timestamp)
        .unwrap_or_else(Utc::now);
    prepare(history, &prices.league, now);
    if history
        .updated_at
        .as_deref()
        .and_then(timestamp)
        .is_some_and(|last| now - last < MIN_INTERVAL)
    {
        return;
    }
    push(history, now, d, &observed(prices));
}

fn hour(t: DateTime<Utc>) -> i64 {
    (t.timestamp() + 1800).div_euclid(3600)
}

fn merge(h: &mut PriceHistory, rows: BTreeMap<i64, Row>, now: DateTime<Utc>) {
    let after = h.updated_at.as_deref().and_then(timestamp).map(hour);
    for (key, mut row) in rows {
        if after.is_some_and(|last| key <= last) {
            continue;
        }
        let Some(t) = DateTime::from_timestamp(key * 3600, 0) else {
            continue;
        };
        if t < now - RETENTION || t > now + Duration::hours(1) {
            continue;
        }
        if let Some(&d) = row.get(DIVINE) {
            row.insert(EXALTED.into(), 1.);
            push(h, t, d, &row);
        }
    }
}

/// Fetch missing hours from poe2scout on the background refresh thread.
/// A fresh league gets the entire retention period. Overlaps are ignored.
pub fn fetch(history: &PriceHistory, prices: &PriceSnapshot) -> Result<PriceHistory, String> {
    let league = prices.league.as_deref().ok_or("Missing league")?;
    let now = Utc::now();
    let mut h = history.clone();
    prepare(&mut h, &prices.league, now);
    let hours = h
        .updated_at
        .as_deref()
        .and_then(timestamp)
        .map(|last| (now - last).num_hours() + 3)
        .unwrap_or(RETENTION.num_hours())
        .clamp(12, RETENTION.num_hours());
    let url = format!("{SCOUT}/Leagues/{}/Items", urlencoding::encode(league));
    let client = client()?;
    let catalog = get_json(&client, &url)?;
    let mut wanted: HashSet<_> = observed(prices).into_keys().collect();
    wanted.extend(h.ids.iter().cloned());
    wanted.insert(DIVINE.into());
    wanted.remove(EXALTED);
    let mut items = BTreeMap::new();
    for item in catalog.as_array().ok_or("No currency catalog")? {
        if !SCOUT_CATEGORIES.contains(&item["CategoryApiId"].as_str().unwrap_or_default()) {
            continue;
        }
        let id = to_id(
            item["Text"]
                .as_str()
                .or_else(|| item["Name"].as_str())
                .unwrap_or_default(),
        );
        if let Some(n) = item["ItemId"].as_u64().filter(|_| wanted.remove(&id)) {
            items.insert(id, n);
        }
    }
    let divine = items.remove(DIVINE).ok_or("Missing Divine Orb")?;
    let total = items.len();
    let mut failures = 0;
    let mut rows = BTreeMap::<i64, Row>::new();
    for (id, item) in std::iter::once((DIVINE.to_owned(), divine)).chain(items) {
        std::thread::sleep(std::time::Duration::from_millis(250));
        let path = format!("{url}/{item}/History?logCount={}", hours + 1);
        let entries = get_json(&client, &path);
        let Some(points) = entries
            .as_ref()
            .ok()
            .and_then(|v| v["PriceHistory"].as_array())
        else {
            failures += 1;
            if id == DIVINE || failures > total / 2 {
                return Err("Hourly histories unavailable".into());
            }
            continue;
        };
        for point in points {
            let Some(t) = point["Time"].as_str().and_then(timestamp) else {
                continue;
            };
            let Some(v) = point["Price"]
                .as_f64()
                .or_else(|| point["Price"].as_str()?.parse().ok())
                .filter(|v| v.is_finite() && *v > 0.)
            else {
                continue;
            };
            rows.entry(hour(t)).or_default().insert(id.clone(), v);
        }
        if id == DIVINE && rows.is_empty() {
            return Err("Empty Divine Orb history".into());
        }
    }
    merge(&mut h, rows, now);
    Ok(h)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn snapshot(hours: i64, id: &str) -> PriceSnapshot {
        let time = timestamp("2026-12-01T00:07:00Z").unwrap() + Duration::hours(hours);
        PriceSnapshot {
            updated_at: Some(time.to_rfc3339()),
            league: Some("L1".into()),
            divine_in_exalts: Some(220.56),
            exalts: Row::from([
                (id.into(), 9.123456),
                ("fake".into(), 2.),
                ("kalandras-touch".into(), 5000.),
            ]),
            estimated_ids: vec!["fake".into()],
            uniques: Row::from([("Kalandra's Touch".into(), 5000.)]),
            ..Default::default()
        }
    }

    #[test]
    fn observations_exclude_estimates_and_uniques_and_keep_alignment() {
        let mut h = PriceHistory::default();
        append(&mut h, &snapshot(0, "a"));
        append(&mut h, &snapshot(4, "skip"));
        append(&mut h, &snapshot(5, "b"));
        assert_eq!(h.ids, ["a", "b"]);
        assert_eq!(h.points.len(), 2);
        assert_eq!(h.points[0].d, 220.6);
        assert_eq!(h.points[0].v, [Some(9.123), None]);
        assert_eq!(h.points[1].v, [None, Some(9.123)]);
    }

    #[test]
    fn trim_and_reset_on_league_change() {
        let mut h = PriceHistory::default();
        append(&mut h, &snapshot(0, "a"));
        append(&mut h, &snapshot(24, "b"));
        append(&mut h, &snapshot(22 * 24, "c"));
        assert_eq!(h.ids, ["b", "c"]);
        assert_eq!(h.points[0].v, [Some(9.123), None]);
        let mut next = snapshot(22 * 24 + 1, "d");
        next.league = Some("L2".into());
        append(&mut h, &next);
        assert_eq!(h.ids, ["d"]);
        assert_eq!(h.points.len(), 1);
    }

    #[test]
    fn hourly_gaps_and_overlap() {
        let now = timestamp("2026-12-01T00:58:00Z").unwrap();
        let k = hour(now);
        let row = Row::from([(DIVINE.into(), 200.)]);
        let mut h = PriceHistory::default();
        merge(
            &mut h,
            BTreeMap::from([
                (k, row.clone()),
                (k - 7, row.clone()),
                (k + 3, row.clone()),
                (k - 4, Row::new()),
            ]),
            now,
        );
        merge(&mut h, BTreeMap::from([(k, row)]), now);
        assert_eq!(h.points.len(), 2);
        assert_eq!(h.points[1].t, "2026-12-01T01:00:00.000Z");
        assert_eq!(h.points[0].v, [Some(200.), Some(1.)]);
    }
}
