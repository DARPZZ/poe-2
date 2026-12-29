//! Currency trends and local time-of-day signals over the compact price history.
use chrono::{DateTime, Local, NaiveDate, TimeZone, Timelike, Utc};
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, HashSet};

pub const FLIP_FEE: f64 = 0.02;
pub const MIN_TRADE_EXALTS: f64 = 1.0;
const MAX_PLAUSIBLE_MARGIN: f64 = 0.30;
const HOUR: i64 = 3_600_000;
const DAY: i64 = 24 * HOUR;
const BLOCKS: [(&str, &str); 4] = [
    ("night", "Night 00–06"),
    ("morning", "Morning 06–12"),
    ("afternoon", "Afternoon 12–18"),
    ("evening", "Evening 18–24"),
];

#[derive(Debug, Clone, Default, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PriceHistory {
    pub version: u32,
    pub league: Option<String>,
    pub updated_at: Option<String>,
    pub ids: Vec<String>,
    pub points: Vec<PricePoint>,
}

#[derive(Debug, Clone, Default, Deserialize, Serialize)]
pub struct PricePoint {
    pub t: String,
    pub d: f64,
    pub v: Vec<Option<f64>>,
}

pub fn bundled() -> PriceHistory {
    serde_json::from_str(include_str!("../public/price-history.json"))
        .expect("invalid bundled price history")
}

#[derive(Debug, Default, Clone, Copy, PartialEq, Eq)]
pub enum MarketUnit {
    #[default]
    Exalt,
    Divine,
}

#[derive(Debug, Clone, Copy)]
pub struct SeriesPoint {
    pub t: DateTime<Utc>,
    pub price: f64,
}

#[derive(Debug, Clone, Copy)]
pub struct HourStat {
    pub hour: usize,
    pub avg_deviation: f64,
    pub samples: usize,
}

#[derive(Debug, Clone, Copy)]
pub struct TimeBlockStat {
    pub key: &'static str,
    pub label: &'static str,
    pub start_hour: usize,
    pub end_hour: usize,
    pub avg_deviation: f64,
    pub samples: usize,
}

#[derive(Debug, Clone)]
pub struct FlipAdvice {
    pub buy_hour: Option<usize>,
    pub sell_hour: Option<usize>,
    pub buy_block: Option<&'static str>,
    pub sell_block: Option<&'static str>,
    pub expected_margin_pct: f64,
    pub confidence: &'static str,
    pub consistency: Option<f64>,
    pub paired_days: usize,
    pub worth_it: bool,
    pub plan: Option<FlipPlan>,
}

#[derive(Debug, Clone)]
pub struct FlipPlan {
    pub buy_hour: usize,
    pub sell_hour: usize,
    pub buy_limit: f64,
    pub sell_target: f64,
    pub net_profit: f64,
    pub net_return: f64,
    pub wins: usize,
    pub pairs: Vec<FlipPair>,
}

#[derive(Debug, Clone, Copy)]
pub struct FlipPair {
    pub day: NaiveDate,
    pub buy: f64,
    pub sell: f64,
    pub net_return: f64,
}

#[derive(Debug, Clone, Copy)]
pub struct Change {
    pub change: f64,
    pub hours: f64,
}

#[derive(Debug, Clone)]
pub struct CurrencyTrend {
    pub id: String,
    pub name: String,
    pub unit: MarketUnit,
    pub current: Option<f64>,
    pub last_at: Option<DateTime<Utc>>,
    pub age_hours: Option<f64>,
    pub change_last: Option<Change>,
    pub change_24h: Option<f64>,
    pub change_7d: Option<f64>,
    pub min_7d: Option<f64>,
    pub max_7d: Option<f64>,
    pub volatility: Option<f64>,
    pub slope_per_day: Option<f64>,
    pub trend: &'static str,
    pub hour_profile: [HourStat; 24],
    pub time_blocks: [TimeBlockStat; 4],
    pub cheapest_hour: Option<usize>,
    pub priciest_hour: Option<usize>,
    pub day_swing: f64,
    pub flip: FlipAdvice,
    pub tradeable: bool,
    pub untradeable_reason: Option<&'static str>,
    pub data_days: f64,
    pub points: usize,
    pub series: Vec<SeriesPoint>,
}

pub fn analyze_market(history: &PriceHistory, unit: MarketUnit) -> Vec<CurrencyTrend> {
    let rows = timeline(history);
    let now = Utc::now();
    let (base, other) = match unit {
        MarketUnit::Exalt => ("exalted-orb", "divine-orb"),
        MarketUnit::Divine => ("divine-orb", "exalted-orb"),
    };
    let mut seen = HashSet::new();
    history
        .ids
        .iter()
        .map(String::as_str)
        .chain([other])
        .filter(|&id| id != base && seen.insert(id))
        .map(|id| analyze(history, &rows, id, unit, now, &Local))
        .filter(|t| t.points > 0)
        .collect()
}

pub fn analyze_currency(history: &PriceHistory, id: &str, unit: MarketUnit) -> CurrencyTrend {
    analyze(history, &timeline(history), id, unit, Utc::now(), &Local)
}

type Row<'a> = (DateTime<Utc>, &'a PricePoint);

fn timeline(history: &PriceHistory) -> Vec<Row<'_>> {
    let mut rows: Vec<_> = history
        .points
        .iter()
        .filter_map(|p| Some((p.t.parse::<DateTime<Utc>>().ok()?, p)))
        .collect();
    rows.sort_by_key(|r| r.0);
    rows
}

fn series_for(
    history: &PriceHistory,
    rows: &[Row<'_>],
    id: &str,
    unit: MarketUnit,
) -> (Vec<SeriesPoint>, Option<f64>) {
    let idx = history.ids.iter().position(|c| c == id);
    let valid = |v: &f64| v.is_finite() && *v > 0.0;
    let mut latest_exalts = None;
    let series = rows
        .iter()
        .filter_map(|&(t, p)| {
            let d = Some(p.d).filter(valid);
            let column = || p.v.get(idx?).copied().flatten().filter(valid);
            let ex = match id {
                "divine-orb" => d.or_else(column)?,
                "exalted-orb" => 1.0,
                _ => column()?,
            };
            latest_exalts = Some(ex);
            let price = match unit {
                MarketUnit::Exalt => ex,
                MarketUnit::Divine => ex / d?,
            };
            valid(&price).then_some(SeriesPoint { t, price })
        })
        .collect();
    (series, latest_exalts)
}

fn median(mut v: Vec<f64>) -> f64 {
    if v.is_empty() {
        return 0.0;
    }
    v.sort_unstable_by(f64::total_cmp);
    let m = v.len() / 2;
    if v.len().is_multiple_of(2) {
        (v[m - 1] + v[m]) / 2.0
    } else {
        v[m]
    }
}

fn stddev(v: &[f64]) -> Option<f64> {
    if v.len() < 2 {
        return None;
    }
    let mean = v.iter().sum::<f64>() / v.len() as f64;
    Some((v.iter().map(|x| (x - mean).powi(2)).sum::<f64>() / (v.len() - 1) as f64).sqrt())
}

/// Least-squares slope of log prices over the past three days.
fn daily_slope(series: &[SeriesPoint]) -> Option<f64> {
    let end = series.last()?.t.timestamp_millis();
    let recent = &series[series.partition_point(|p| p.t.timestamp_millis() < end - 3 * DAY)..];
    if recent.len() < 3 {
        return None;
    }
    let x = |p: &SeriesPoint| (p.t.timestamp_millis() - end) as f64 / DAY as f64;
    let mx = recent.iter().map(x).sum::<f64>() / recent.len() as f64;
    let my = recent.iter().map(|p| p.price.ln()).sum::<f64>() / recent.len() as f64;
    let mut num = 0.0;
    let mut den = 0.0;
    for p in recent {
        num += (x(p) - mx) * (p.price.ln() - my);
        den += (x(p) - mx).powi(2);
    }
    (den > 0.0).then(|| num / den)
}

struct Deviation {
    hour: usize,
    dev: f64,
}

/// Centered 24h geometric moving average. Half weight at the edges cancels
/// a daily cycle for both hourly and six-hourly data.
fn detrend(series: &[SeriesPoint], zone: &impl TimeZone) -> Vec<Deviation> {
    const INNER: i64 = 21 * HOUR / 2;
    const OUTER: i64 = 27 * HOUR / 2;
    let mut out = vec![];
    let (mut left, mut right) = (0, 0);
    for p in series {
        let t = p.t.timestamp_millis();
        while series[left].t.timestamp_millis() < t - OUTER {
            left += 1;
        }
        while right < series.len() && series[right].t.timestamp_millis() <= t + OUTER {
            right += 1;
        }
        if series[left].t.timestamp_millis() > t - INNER
            || series[right - 1].t.timestamp_millis() < t + INNER
        {
            continue;
        }
        let mut sum = 0.0;
        let mut weight = 0.0;
        for q in &series[left..right] {
            let w = if (q.t.timestamp_millis() - t).abs() >= INNER {
                0.5
            } else {
                1.0
            };
            sum += w * q.price.ln();
            weight += w;
        }
        let local = p.t.with_timezone(zone);
        out.push(Deviation {
            hour: local.hour() as usize,
            dev: p.price / (sum / weight).exp() - 1.0,
        });
    }
    out
}

fn best_hour(profile: &[HourStat], high: bool) -> Option<usize> {
    profile
        .iter()
        .filter(|h| h.samples > 0)
        .reduce(|a, b| {
            if (high && b.avg_deviation > a.avg_deviation)
                || (!high && b.avg_deviation < a.avg_deviation)
            {
                b
            } else {
                a
            }
        })
        .map(|h| h.hour)
}

/// Compare observed quotes at the proposed hours. Key both legs by the local
/// purchase date, so an overnight sale must be on the very next calendar day.
fn paired_prices(
    series: &[SeriesPoint],
    zone: &impl TimeZone,
    buy: usize,
    sell: usize,
) -> Vec<FlipPair> {
    let mut days = BTreeMap::<NaiveDate, (Option<f64>, Option<f64>)>::new();
    for p in series {
        let local = p.t.with_timezone(zone);
        let hour = local.hour() as usize;
        let day = local.date_naive();
        if hour == buy {
            days.entry(day).or_default().0 = Some(p.price);
        } else if hour == sell {
            let key = if sell < buy {
                day.pred_opt()
            } else {
                Some(day)
            };
            if let Some(key) = key {
                days.entry(key).or_default().1 = Some(p.price);
            }
        }
    }
    days.into_iter()
        .filter_map(|(day, (buy, sell))| {
            let (buy, sell) = (buy?, sell?);
            Some(FlipPair {
                day,
                buy,
                sell,
                net_return: sell / buy - (1.0 + FLIP_FEE),
            })
        })
        .collect()
}

fn flip_advice(
    series: &[SeriesPoint],
    zone: &impl TimeZone,
    profile: &[HourStat],
    blocks: &[TimeBlockStat],
    data_days: f64,
    tradeable: bool,
) -> FlipAdvice {
    // Use blocks for ranking, since choosing a single hour tends to pick outliers.
    let sampled = blocks.iter().filter(|b| b.samples >= 2);
    let buy = sampled
        .clone()
        .min_by(|a, b| a.avg_deviation.total_cmp(&b.avg_deviation));
    let sell = sampled.min_by(|a, b| b.avg_deviation.total_cmp(&a.avg_deviation));
    let buy_hour = buy.and_then(|b| best_hour(&profile[b.start_hour..b.end_hour], false));
    let sell_hour = sell.and_then(|b| best_hour(&profile[b.start_hour..b.end_hour], true));
    let block_margin = buy.zip(sell).map_or(0.0, |(b, s)| {
        (1.0 + s.avg_deviation) / (1.0 + b.avg_deviation) - 1.0
    });
    let pairs = match (buy_hour, sell_hour) {
        (Some(b), Some(s)) if b != s => paired_prices(series, zone, b, s),
        _ => vec![],
    };
    let paired_days = pairs.len();
    let wins = pairs.iter().filter(|p| p.net_return > 0.0).count();
    // Don't extrapolate a sustained rise or a single exceptional sale.
    let typical = median(pairs.iter().map(|p| p.sell / p.buy - 1.0).collect());
    let expected_margin_pct = block_margin.min(typical);
    let consistency = (paired_days > 0).then(|| wins as f64 / paired_days as f64);
    let confidence = if !tradeable
        || block_margin > MAX_PLAUSIBLE_MARGIN
        || data_days < 3.0
        || paired_days < 3
        || consistency.unwrap_or(0.0) < 0.7
    {
        "low"
    } else if data_days >= 7.0 && paired_days >= 5 && consistency.unwrap_or(0.0) >= 0.85 {
        "high"
    } else {
        "medium"
    };
    let plan = (|| {
        let net_return = expected_margin_pct - FLIP_FEE;
        if confidence == "low" || net_return <= 0.0 {
            return None;
        }
        let end = series.last()?.t;
        let recent = &series[series.partition_point(|p| end - p.t >= chrono::Duration::days(1))..];
        if recent.len() < 3 || end - recent.first()?.t < chrono::Duration::hours(12) {
            return None;
        }
        let base = median(recent.iter().map(|p| p.price).collect());
        let buy_limit = base * (1.0 + buy?.avg_deviation);
        Some(FlipPlan {
            buy_hour: buy_hour?,
            sell_hour: sell_hour?,
            buy_limit,
            sell_target: buy_limit * (1.0 + expected_margin_pct),
            net_profit: buy_limit * net_return,
            net_return,
            wins,
            pairs,
        })
    })();
    FlipAdvice {
        buy_hour,
        sell_hour,
        buy_block: buy.map(|b| b.key),
        sell_block: sell.map(|b| b.key),
        expected_margin_pct,
        confidence,
        consistency,
        paired_days,
        worth_it: plan.is_some(),
        plan,
    }
}

fn currency_name(id: &str) -> String {
    if let Some(c) = crate::data::currency(id) {
        return c.name.clone();
    }
    id.split('-')
        .map(|word| {
            let mut chars = word.chars();
            chars
                .next()
                .map(|c| format!("{}{}", c.to_uppercase(), chars.as_str()))
                .unwrap_or_default()
        })
        .collect::<Vec<_>>()
        .join(" ")
}

fn analyze(
    history: &PriceHistory,
    rows: &[Row<'_>],
    id: &str,
    unit: MarketUnit,
    now: DateTime<Utc>,
    zone: &impl TimeZone,
) -> CurrencyTrend {
    let (series, ex_now) = series_for(history, rows, id, unit);
    let last = series.last();
    let last_ms = last.map_or(0, |p| p.t.timestamp_millis());
    let first_ms = series.first().map_or(last_ms, |p| p.t.timestamp_millis());
    let data_days = (last_ms - first_ms) as f64 / DAY as f64;
    let change_last = series.windows(2).next_back().map(|p| Change {
        change: p[1].price / p[0].price - 1.0,
        hours: (last_ms - p[0].t.timestamp_millis()) as f64 / HOUR as f64,
    });
    let change_over = |span: i64, tolerance: i64| {
        let target = last_ms - span;
        let delta = |p: &SeriesPoint| (p.t.timestamp_millis() - target).abs();
        let best = series.iter().min_by_key(|p| delta(p))?;
        (delta(best) <= tolerance).then_some(last?.price / best.price - 1.0)
    };
    let change_24h = change_over(DAY, 4 * HOUR);
    let change_7d = change_over(7 * DAY, 12 * HOUR);
    let week = series
        .iter()
        .filter(|p| p.t.timestamp_millis() >= last_ms - 7 * DAY)
        .map(|p| p.price);
    let min_7d = week.clone().reduce(f64::min);
    let max_7d = week.reduce(f64::max);
    let returns: Vec<_> = series
        .windows(2)
        .filter(|p| p[1].t.timestamp_millis() - p[0].t.timestamp_millis() <= 13 * HOUR)
        .map(|p| (p[1].price / p[0].price).ln())
        .collect();
    let volatility = stddev(&returns);
    let slope_per_day = daily_slope(&series);
    let score = change_24h.or(slope_per_day).unwrap_or_default();
    let trend = if score > 0.015 && slope_per_day.unwrap_or(score) > 0.0 {
        "rising"
    } else if score < -0.015 && slope_per_day.unwrap_or(score) < 0.0 {
        "falling"
    } else {
        "flat"
    };

    let devs = detrend(&series, zone);
    let hour_profile: [HourStat; 24] = std::array::from_fn(|hour| {
        let v: Vec<_> = devs
            .iter()
            .filter(|d| d.hour == hour)
            .map(|d| d.dev)
            .collect();
        HourStat {
            hour,
            samples: v.len(),
            avg_deviation: median(v),
        }
    });
    let time_blocks = std::array::from_fn(|i| {
        let (key, label) = BLOCKS[i];
        let v: Vec<_> = devs
            .iter()
            .filter(|d| d.hour / 6 == i)
            .map(|d| d.dev)
            .collect();
        TimeBlockStat {
            key,
            label,
            start_hour: i * 6,
            end_hour: (i + 1) * 6,
            samples: v.len(),
            avg_deviation: median(v),
        }
    });
    let cheapest_hour = best_hour(&hour_profile, false);
    let priciest_hour = best_hour(&hour_profile, true);
    let day_swing = cheapest_hour.zip(priciest_hour).map_or(0.0, |(a, b)| {
        hour_profile[b].avg_deviation - hour_profile[a].avg_deviation
    });

    let slots = rows
        .iter()
        .filter(|(t, _)| (first_ms..=last_ms).contains(&t.timestamp_millis()))
        .count();
    let coverage = series.len() as f64 / slots.max(1) as f64;
    let untradeable_reason = match ex_now {
        None => Some("No price data."),
        Some(ex) if ex < MIN_TRADE_EXALTS => {
            Some("Worth under 1 exalted and too thinly traded to flip.")
        }
        _ if rows
            .last()
            .is_some_and(|(t, _)| t.timestamp_millis() - last_ms > 7 * HOUR) =>
        {
            Some("The latest quote is more than 7 hours behind the market history.")
        }
        _ if coverage < 0.6 => Some("Many samples have no price."),
        _ if median(returns.into_iter().map(f64::abs).collect()) > 0.08 => {
            Some("The price jumps too much between samples to be reliable.")
        }
        _ => None,
    };
    let tradeable = untradeable_reason.is_none();
    let flip = flip_advice(
        &series,
        zone,
        &hour_profile,
        &time_blocks,
        data_days,
        tradeable,
    );
    CurrencyTrend {
        id: id.into(),
        name: currency_name(id),
        unit,
        current: last.map(|p| p.price),
        last_at: last.map(|p| p.t),
        age_hours: last.map(|_| (now.timestamp_millis() - last_ms).max(0) as f64 / HOUR as f64),
        change_last,
        change_24h,
        change_7d,
        min_7d,
        max_7d,
        volatility,
        slope_per_day,
        trend,
        hour_profile,
        time_blocks,
        cheapest_hour,
        priciest_hour,
        day_swing,
        flip,
        tradeable,
        untradeable_reason,
        data_days,
        points: series.len(),
        series,
    }
}

pub fn top_flips(trends: &[CurrencyTrend], n: usize) -> Vec<&CurrencyTrend> {
    let mut top: Vec<_> = trends.iter().filter(|t| t.flip.worth_it).collect();
    top.sort_by(|a, b| {
        b.flip
            .expected_margin_pct
            .total_cmp(&a.flip.expected_margin_pct)
    });
    top.truncate(n);
    top
}

pub fn biggest_movers<'a>(
    trends: &'a [CurrencyTrend],
    n: usize,
    window: &str,
) -> Vec<&'a CurrencyTrend> {
    let change = |t: &CurrencyTrend| {
        if window == "24h" {
            t.change_24h
        } else {
            t.change_7d
        }
    };
    let mut top: Vec<_> = trends
        .iter()
        .filter(|t| t.tradeable && change(t).is_some())
        .collect();
    top.sort_by(|a, b| {
        change(b)
            .unwrap()
            .abs()
            .total_cmp(&change(a).unwrap().abs())
    });
    top.truncate(n);
    top
}

pub fn format_pct(value: Option<f64>) -> String {
    let Some(p) = value.map(|v| 100.0 * v).filter(|p| p.is_finite()) else {
        return "–".into();
    };
    if p.abs() < 0.05 {
        "0.0%".into()
    } else if p.abs() >= 10.0 {
        format!("{p:+.0}%")
    } else {
        format!("{p:+.1}%")
    }
}

pub fn hour_label(hour: usize) -> String {
    format!("{:02}:00", hour % 24)
}

pub fn block_label(key: &str) -> &'static str {
    BLOCKS.iter().find(|b| b.0 == key).map_or("–", |b| b.1)
}

#[cfg(test)]
mod tests {
    use super::*;
    use MarketUnit::*;
    const ID: &str = "chaos-orb";

    fn history(count: usize, price: impl Fn(usize) -> f64) -> PriceHistory {
        let start = Utc.with_ymd_and_hms(2026, 12, 1, 3, 7, 0).unwrap();
        let points = (0..count)
            .map(|i| PricePoint {
                t: (start + chrono::Duration::hours(i as i64 * 6)).to_rfc3339(),
                d: 400.0,
                v: vec![Some(price(i))],
            })
            .collect();
        PriceHistory {
            version: 1,
            ids: vec![ID.into()],
            points,
            ..Default::default()
        }
    }

    fn utc(h: &PriceHistory) -> CurrencyTrend {
        analyze(h, &timeline(h), ID, Exalt, Utc::now(), &Utc)
    }

    fn wave(i: usize) -> f64 {
        100.0 * (1.0 + 0.005 * i as f64) * [0.95, 1.0, 1.05, 1.0][i % 4]
    }

    #[test]
    fn converts_per_sample_and_ignores_missing_or_invalid_points() {
        let mut h = history(4, |i| 10.0 + i as f64);
        h.points[1].v[0] = None;
        h.points[2].t = "bad".into();
        h.points[3].d = 430.0;
        h.points.reverse();
        assert_eq!(
            utc(&h).series.iter().map(|p| p.price).collect::<Vec<_>>(),
            [10.0, 13.0]
        );
        assert_eq!(analyze_currency(&h, ID, Divine).current, Some(13.0 / 430.0));
        assert_eq!(
            analyze_currency(&h, "divine-orb", Exalt).current,
            Some(430.0)
        );
        assert_eq!(
            analyze_currency(&h, "exalted-orb", Divine).current,
            Some(1.0 / 430.0)
        );
        assert_eq!(analyze_currency(&h, "unknown", Exalt).points, 0);
    }

    #[test]
    fn separates_daily_cycle_from_steady_growth() {
        let h = history(40, wave);
        let t = utc(&h);
        assert_eq!((t.cheapest_hour, t.priciest_hour), (Some(3), Some(15)));
        assert_eq!(
            (t.flip.buy_block, t.flip.sell_block),
            (Some("night"), Some("afternoon"))
        );
        assert_eq!(t.hour_profile.iter().filter(|h| h.samples > 0).count(), 4);
        assert!((0.09..0.11).contains(&t.day_swing));
        assert_eq!(t.flip.confidence, "high");
        assert_eq!(t.flip.consistency, Some(1.0));
        assert!(t.flip.worth_it);
        let shifted = analyze(
            &h,
            &timeline(&h),
            ID,
            Divine,
            Utc::now(),
            &chrono::FixedOffset::east_opt(3600).unwrap(),
        );
        assert_eq!(
            (shifted.flip.buy_hour, shifted.flip.sell_hour),
            (Some(4), Some(16))
        );
        let rising = utc(&history(40, |i| 100.0 + i as f64));
        assert!(rising.day_swing < 0.002);
        assert!(!rising.flip.worth_it);
        assert_eq!(rising.trend, "rising");
    }

    #[test]
    fn overnight_plans_use_only_complete_forward_pairs_and_subtract_spread() {
        let mut h = history(40, |i| [105., 100., 100., 95.][i % 4]);
        h.points[12].v[0] = None; // missing 03:00 sale for the third night
        h.points[20].v[0] = Some(96.); // gross gain, net loss
        let t = utc(&h);
        let plan = t.flip.plan.unwrap();
        assert_eq!((plan.buy_hour, plan.sell_hour), (21, 3));
        assert_eq!((plan.wins, plan.pairs.len()), (7, 8));
        assert_eq!(plan.pairs[2].day.to_string(), "2026-12-04");
        assert_eq!(plan.pairs.last().unwrap().day.to_string(), "2026-12-09");
        assert!(plan.pairs[3].net_return < 0.);
        assert!((plan.buy_limit - 95.).abs() < 0.1);
        assert!((plan.sell_target - 105.).abs() < 0.1);
        assert!((plan.net_profit - (plan.sell_target - plan.buy_limit * 1.02)).abs() < 1e-10);
        assert!((plan.net_profit / plan.buy_limit - plan.net_return).abs() < 1e-10);
    }

    #[test]
    fn falling_prices_and_old_patterns_do_not_produce_plans() {
        // Even with a repeatable day/night cycle, every overnight sale loses money.
        let falling = history(40, |i| {
            [103., 100., 100., 97.][i % 4] * 0.92_f64.powi((i / 4) as i32)
        });
        let t = utc(&falling);
        assert_eq!(t.flip.consistency, Some(0.));
        assert!(t.flip.plan.is_none());
        let mut h = history(40, wave);
        h.points.drain(34..39);
        assert!(utc(&h).flip.plan.is_none());
        let mut lagging = history(40, wave);
        for point in &mut lagging.points[38..] {
            point.v[0] = None;
        }
        assert!(utc(&lagging).flip.plan.is_none());
        let small = history(40, |i| [101., 100., 100., 100.][i % 4]);
        assert_eq!(utc(&small).flip.consistency, Some(0.));
    }

    #[test]
    fn computes_window_statistics_and_skips_gaps() {
        let mut h = history(36, |i| 100.0 * 1.01_f64.powi(i as i32));
        let t = utc(&h);
        assert_eq!(t.change_last.unwrap().hours, 6.0);
        assert!((t.change_24h.unwrap() - (1.01_f64.powi(4) - 1.0)).abs() < 1e-8);
        assert!((t.change_7d.unwrap() - (1.01_f64.powi(28) - 1.0)).abs() < 1e-8);
        assert!((t.min_7d.unwrap() - 100.0 * 1.01_f64.powi(7)).abs() < 1e-8);
        assert_eq!(t.current, t.max_7d);
        assert!(t.volatility.unwrap() < 1e-8);
        assert!((t.slope_per_day.unwrap() - 4.0 * 1.01_f64.ln()).abs() < 1e-8);
        h.points.drain(8..35);
        assert_eq!(utc(&h).change_24h, None);
        assert!(analyze_market(&PriceHistory::default(), Exalt).is_empty());
    }

    #[test]
    fn limits_confidence_and_excludes_thin_prices_from_rankings() {
        assert_eq!(utc(&history(6, wave)).flip.confidence, "low");
        assert_eq!(utc(&history(18, wave)).flip.confidence, "medium");
        let cheap = utc(&history(40, |i| wave(i) / 200.0));
        let noisy = utc(&history(40, |i| [10.0, 50.0][i % 2]));
        assert!(!cheap.tradeable && !noisy.tradeable);
        let trends = [cheap, noisy, utc(&history(40, wave))];
        assert_eq!(top_flips(&trends, 10).len(), 1);
        assert_eq!(biggest_movers(&trends, 10, "7d").len(), 1);
    }

    #[test]
    fn bundled_history_and_labels() {
        let h = bundled();
        assert_eq!(h.version, 1);
        assert!(!h.points.is_empty());
        assert_eq!(hour_label(24), "00:00");
        assert_eq!(block_label("night"), "Night 00–06");
        assert_eq!(format_pct(Some(0.0312)), "+3.1%");
        assert_eq!(format_pct(Some(-0.2)), "-20%");
        assert_eq!(format_pct(None), "–");
        assert_eq!(format_pct(Some(0.0)), "0.0%");
    }
}
