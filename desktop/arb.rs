//! Currency exchange loops and price discrepancies between the two feeds.
use crate::{data::currency, types::PriceSnapshot};
use serde::{Deserialize, Serialize};
use std::{
    collections::{BTreeMap, HashMap, HashSet},
    time::{Duration, Instant},
};

const DIVINE: &str = "divine-orb";
const EXALTED: &str = "exalted-orb";
pub const DEFAULT_START: [&str; 3] = [DIVINE, EXALTED, "chaos-orb"];
pub const DEFAULT_FEE: f64 = 0.005;
pub const SUSPICIOUS_PROFIT: f64 = 0.2;

#[derive(Clone, Debug, Deserialize, Serialize)]
pub struct ExchangePair {
    pub from: String,
    pub to: String,
    pub rate: f64,
    pub volume: Option<f64>,
}

pub type ArbLeg = ExchangePair;

#[derive(Clone, Debug, Deserialize, Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct ExchangeSnapshot {
    pub version: u32,
    pub source: String,
    pub league: Option<String>,
    pub updated_at: String,
    pub pairs: Vec<ExchangePair>,
    #[serde(default)]
    pub alt_exalts: BTreeMap<String, f64>,
    pub alt_source: Option<String>,
}

pub fn parse_snapshot(raw: &str) -> Result<ExchangeSnapshot, String> {
    let snap: ExchangeSnapshot = serde_json::from_str(raw).map_err(|e| e.to_string())?;
    if snap.version != 1 {
        return Err(format!(
            "Unsupported exchange data version {}",
            snap.version
        ));
    }
    Ok(snap)
}

pub fn bundled() -> ExchangeSnapshot {
    parse_snapshot(include_str!("../public/exchange-pairs.json"))
        .expect("invalid bundled exchange data")
}

#[derive(Debug, Clone)]
pub struct ArbLoop {
    pub path: Vec<String>,
    pub legs: Vec<ArbLeg>,
    pub gross: f64,
    pub net: f64,
    pub profit_pct: f64,
    pub fee_per_trade: f64,
    pub bottleneck_volume: Option<f64>,
    pub start_amount_hint: Option<f64>,
    pub suspicious: bool,
}

#[derive(Debug, Clone, PartialEq)]
pub struct FindLoopsOptions {
    pub max_length: usize,
    pub fee_per_trade: f64,
    pub min_volume: f64,
    pub start: Option<Vec<String>>,
    pub limit: usize,
    pub include_suspicious: bool,
    pub max_branching: usize,
    pub time_budget_ms: u64,
}

impl Default for FindLoopsOptions {
    fn default() -> Self {
        Self {
            max_length: 4,
            fee_per_trade: DEFAULT_FEE,
            min_volume: 0.,
            start: None,
            limit: 50,
            include_suspicious: false,
            max_branching: 15,
            time_budget_ms: 250,
        }
    }
}

pub fn currency_name(id: &str) -> String {
    if let Some(c) = currency(id) {
        return c.name.clone();
    }
    id.split(['-', '_'])
        .filter_map(|word| {
            let mut chars = word.chars();
            Some(format!(
                "{}{}",
                chars.next()?.to_uppercase(),
                chars.as_str()
            ))
        })
        .collect::<Vec<_>>()
        .join(" ")
}

fn valid_rate(x: f64) -> bool {
    x.is_finite() && x > 0.
}

#[derive(Default)]
struct Node<'a> {
    liquidity: Option<f64>,
    // Keep all direct edges for closing cycles, even if they fall outside the
    // branching limit. Outgoing edges use input order to break volume ties.
    direct: HashMap<&'a str, &'a ArbLeg>,
    outgoing: Vec<&'a ArbLeg>,
}

type Graph<'a> = BTreeMap<&'a str, Node<'a>>;

fn volume(leg: &ArbLeg) -> Option<f64> {
    leg.volume.filter(|v| v.is_finite() && *v >= 0.)
}

fn graph<'a>(pairs: &'a [ExchangePair], opts: &FindLoopsOptions) -> Graph<'a> {
    let mut nodes = Graph::new();
    for pair in pairs {
        let vol = volume(pair);
        if pair.from == pair.to
            || !valid_rate(pair.rate)
            || vol.is_some_and(|v| v < opts.min_volume)
        {
            continue;
        }
        let node = nodes.entry(&pair.from).or_default();
        if let Some(v) = vol {
            *node.liquidity.get_or_insert(0.) += v;
        }
        let best = node.direct.entry(&pair.to).or_insert_with(|| {
            node.outgoing.push(pair);
            pair
        });
        if pair.rate > best.rate {
            *best = pair;
        }
    }
    for node in nodes.values_mut() {
        for leg in &mut node.outgoing {
            *leg = node.direct[leg.to.as_str()];
        }
        node.outgoing
            .sort_by(|a, b| volume(b).partial_cmp(&volume(a)).unwrap());
        node.outgoing.truncate(opts.max_branching.max(1));
    }
    nodes
}

struct Search<'a> {
    graph: Graph<'a>,
    fee: f64,
    max_length: usize,
    include_suspicious: bool,
    started: Instant,
    budget: Duration,
    seen: HashSet<Vec<&'a str>>,
    results: Vec<ArbLoop>,
}

impl<'a> Search<'a> {
    // Routes are simple cycles of at most four legs. With the default branching
    // limit, only 1 + 15 + 225 + 3375 nodes need visiting per start.
    fn visit(&mut self, path: &mut Vec<&'a str>, gross: f64) {
        let id = *path.last().unwrap();
        let Some(node) = self.graph.get(id) else {
            return;
        };
        let branches = node.outgoing.len();
        if let Some(close) = node.direct.get(path[0]) {
            let net = gross * close.rate * (1. - self.fee).powi(path.len() as i32);
            if net > 1. && net.is_finite() {
                self.record(path);
            }
        }
        if path.len() < self.max_length {
            for i in 0..branches {
                if self.started.elapsed() >= self.budget {
                    break;
                }
                let leg = self.graph[id].outgoing[i];
                if !path.contains(&leg.to.as_str()) {
                    path.push(&leg.to);
                    self.visit(path, gross * leg.rate);
                    path.pop();
                }
            }
        }
    }

    fn record(&mut self, path: &[&'a str]) {
        // Rotation to the preferred, then most liquid currency also gives a
        // canonical key. Each currency occurs only once within a path.
        let rank = |id: &str| {
            DEFAULT_START
                .iter()
                .position(|&s| s == id)
                .unwrap_or(DEFAULT_START.len())
        };
        let best = (0..path.len())
            .min_by(|&i, &j| {
                let (a, b) = (path[i], path[j]);
                rank(a)
                    .cmp(&rank(b))
                    .then_with(|| {
                        self.graph[b]
                            .liquidity
                            .unwrap_or_default()
                            .total_cmp(&self.graph[a].liquidity.unwrap_or_default())
                    })
                    .then_with(|| a.cmp(b))
            })
            .unwrap();
        let mut cycle = path.to_vec();
        cycle.rotate_left(best);
        if !self.seen.insert(cycle.clone()) {
            return;
        }
        cycle.push(cycle[0]);
        let mut held = 1.;
        let mut gross = 1.;
        let mut bottleneck: Option<f64> = None;
        let mut legs = Vec::with_capacity(path.len());
        for edge in cycle.windows(2) {
            let mut leg = self.graph[edge[0]].direct[edge[1]].clone();
            leg.volume = volume(&leg);
            if let Some(vol) = leg.volume {
                let capacity = vol / held;
                bottleneck = Some(bottleneck.unwrap_or(capacity).min(capacity));
            }
            gross *= leg.rate;
            held *= leg.rate * (1. - self.fee);
            legs.push(leg);
        }
        let net = gross * (1. - self.fee).powi(legs.len() as i32);
        let suspicious = net - 1. > SUSPICIOUS_PROFIT;
        if net <= 1. || !net.is_finite() || (suspicious && !self.include_suspicious) {
            return;
        }
        self.results.push(ArbLoop {
            path: cycle.into_iter().map(str::to_owned).collect(),
            legs,
            gross,
            net,
            profit_pct: net - 1.,
            fee_per_trade: self.fee,
            bottleneck_volume: bottleneck,
            start_amount_hint: bottleneck.map(|v| v * 0.1),
            suspicious,
        });
    }
}

pub fn find_loops(snap: &ExchangeSnapshot, opts: &FindLoopsOptions) -> Vec<ArbLoop> {
    let graph = graph(&snap.pairs, opts);
    let mut starts: Vec<&str> = match &opts.start {
        Some(ids) => ids.iter().map(String::as_str).collect(),
        None => DEFAULT_START.to_vec(),
    };
    starts.retain(|id| graph.contains_key(id));
    if starts.is_empty() && opts.start.is_none() {
        starts.extend(graph.iter().filter_map(|(&id, n)| n.liquidity.map(|_| id)));
        starts.sort_by(|a, b| graph[b].liquidity.partial_cmp(&graph[a].liquidity).unwrap());
        starts.truncate(10);
    }
    let mut search = Search {
        graph,
        fee: opts.fee_per_trade.clamp(0., 0.99),
        max_length: opts.max_length.clamp(2, 4),
        include_suspicious: opts.include_suspicious,
        started: Instant::now(),
        budget: Duration::from_millis(opts.time_budget_ms),
        seen: HashSet::new(),
        results: Vec::new(),
    };
    for start in starts {
        search.visit(&mut vec![start], 1.);
    }
    search.results.sort_by(|a, b| {
        b.profit_pct
            .total_cmp(&a.profit_pct)
            .then_with(|| a.legs.len().cmp(&b.legs.len()))
    });
    search.results.truncate(opts.limit);
    search.results
}

fn fmt_amount(n: f64) -> String {
    let a = n.abs();
    if a >= 100. || a == 0. {
        return format!("{n:.0}");
    }
    if a < 1e-6 {
        return format!("{n:.2e}");
    }
    let precision = (2. - a.log10().floor()) as usize;
    format!("{n:.precision$}")
        .trim_end_matches('0')
        .trim_end_matches('.')
        .into()
}

pub fn describe_loop(route: &ArbLoop, amount: f64) -> Vec<String> {
    let mut lines = Vec::new();
    let mut held = amount;
    for leg in &route.legs {
        let got = held * leg.rate * (1. - route.fee_per_trade);
        lines.push(format!(
            "Trade {} {} for {} {}",
            fmt_amount(held),
            currency_name(&leg.from),
            fmt_amount(got),
            currency_name(&leg.to)
        ));
        held = got;
    }
    let pct = if amount > 0. {
        (held / amount - 1.) * 100.
    } else {
        0.
    };
    lines.push(format!(
        "You end with {} {} ({pct:+.1}%)",
        fmt_amount(held),
        currency_name(&route.path[0])
    ));
    lines
}

#[derive(Debug, Clone)]
pub struct CrossSourceGap {
    pub id: String,
    pub name: String,
    pub primary_exalts: f64,
    pub alt_exalts: f64,
    pub gap_pct: f64,
    pub buy_at: &'static str,
}

#[derive(Debug, Clone, PartialEq)]
pub struct GapOptions {
    pub min_gap_pct: f64,
    pub min_exalts: f64,
    pub min_turnover_exalts: f64,
    pub max_gap_pct: f64,
}

impl Default for GapOptions {
    fn default() -> Self {
        Self {
            min_gap_pct: 0.08,
            min_exalts: 1.,
            min_turnover_exalts: 500.,
            max_gap_pct: 0.6,
        }
    }
}

pub fn cross_source_gaps(
    prices: &PriceSnapshot,
    snap: &ExchangeSnapshot,
    opts: &GapOptions,
) -> Vec<CrossSourceGap> {
    let mut direct = HashMap::new();
    let mut via = HashMap::new();
    let pairs = snap.pairs.iter().filter(|p| valid_rate(p.rate));
    for p in pairs.clone() {
        match p.to.as_str() {
            EXALTED => direct.insert(p.from.as_str(), p.rate),
            DIVINE => via.insert(p.from.as_str(), p.rate),
            _ => continue,
        };
    }
    let div = direct.get(DIVINE);
    let mut turnover = HashMap::new();
    for p in pairs {
        let Some(vol) = volume(p) else { continue };
        let ex = match p.to.as_str() {
            EXALTED => p.rate,
            DIVINE if div.is_some() => p.rate * div.unwrap(),
            _ => continue,
        };
        *turnover.entry(p.from.as_str()).or_insert(0.) += ex * vol;
    }
    let mut gaps = Vec::new();
    for (id, &alt) in &snap.alt_exalts {
        let key = id.as_str();
        if key == EXALTED
            || !valid_rate(alt)
            || turnover.get(key).copied().unwrap_or_default() < opts.min_turnover_exalts
        {
            continue;
        }
        let Some(primary) = direct
            .get(key)
            .copied()
            .or_else(|| via.get(key).zip(div).map(|(rate, d)| rate * d))
            .or_else(|| prices.exalts.get(key).copied())
            .filter(|&p| valid_rate(p))
        else {
            continue;
        };
        let lo = primary.min(alt);
        let gap_pct = (primary - alt).abs() / lo;
        if lo < opts.min_exalts || gap_pct < opts.min_gap_pct || gap_pct > opts.max_gap_pct {
            continue;
        }
        gaps.push(CrossSourceGap {
            id: id.clone(),
            name: currency_name(id),
            primary_exalts: primary,
            alt_exalts: alt,
            gap_pct,
            buy_at: if primary <= alt { "primary" } else { "alt" },
        });
    }
    gaps.sort_by(|a, b| b.gap_pct.total_cmp(&a.gap_pct));
    gaps
}

#[cfg(test)]
mod tests {
    use super::*;
    const D: &str = DIVINE;
    const E: &str = EXALTED;
    const C: &str = "chaos-orb";
    const A: &str = "orb-of-annulment";
    const V: &str = "vaal-orb";

    fn pair(from: &str, to: &str, rate: f64) -> ExchangePair {
        ExchangePair {
            from: from.into(),
            to: to.into(),
            rate,
            volume: None,
        }
    }

    fn triangle(rate: f64) -> ExchangeSnapshot {
        ExchangeSnapshot {
            version: 1,
            pairs: vec![pair(D, C, rate), pair(C, A, 0.5), pair(A, D, 0.1)],
            ..Default::default()
        }
    }

    #[test]
    fn embedded_snapshot_and_schema() {
        let s = bundled();
        assert!(!s.pairs.is_empty());
        assert!(parse_snapshot("{}").is_err());
        assert!(
            parse_snapshot(r#"{"version":2,"source":"test","updatedAt":"2026","pairs":[]}"#)
                .is_err()
        );
        for route in find_loops(&s, &Default::default()) {
            assert!(route.profit_pct > 0. && route.profit_pct <= SUSPICIOUS_PROFIT);
            assert_eq!(route.path.first(), route.path.last());
            assert_eq!(
                route.path.iter().collect::<HashSet<_>>().len(),
                route.legs.len()
            );
        }
    }

    #[test]
    fn best_rate_fees_and_rotation() {
        let mut s = triangle(19.);
        s.pairs.extend([
            pair(D, C, 21.),
            pair(C, D, 0.04),
            pair(A, C, 1.8),
            pair(D, A, 9.),
        ]);
        let routes = find_loops(
            &s,
            &FindLoopsOptions {
                start: Some(vec![C.into(), A.into(), D.into()]),
                ..Default::default()
            },
        );
        assert_eq!(routes.len(), 1);
        let r = &routes[0];
        assert_eq!(r.path, [D, C, A, D]);
        assert!((r.gross - 1.05).abs() < 1e-10);
        assert!((r.net - 1.05 * 0.995_f64.powi(3)).abs() < 1e-10);
        assert_eq!(r.start_amount_hint, None);
        assert_eq!(
            describe_loop(r, 1.).last().unwrap(),
            "You end with 1.03 Divine Orb (+3.4%)"
        );
    }

    #[test]
    fn length_order_limit_and_start() {
        let mut s = triangle(21.);
        s.pairs
            .extend([pair(C, V, 10.), pair(V, E, 2.2), pair(E, D, 0.0025)]);
        let mut opts = FindLoopsOptions::default();
        let routes = find_loops(&s, &opts);
        assert_eq!(routes.len(), 2);
        assert_eq!(routes[0].path, [D, C, V, E, D]);
        assert!(routes[0].profit_pct > routes[1].profit_pct);
        opts.max_length = 3;
        assert_eq!(find_loops(&s, &opts)[0].path, [D, C, A, D]);
        opts.max_length = 4;
        opts.limit = 1;
        assert_eq!(find_loops(&s, &opts).len(), 1);
        opts.start = Some(vec!["unknown".into()]);
        assert!(find_loops(&s, &opts).is_empty());
    }

    #[test]
    fn rejects_bad_rates_thin_edges_and_outliers() {
        let mut opts = FindLoopsOptions::default();
        for rate in [0., f64::NAN, -1., f64::INFINITY, 20., 20.2, 40.] {
            assert!(find_loops(&triangle(rate), &opts).is_empty());
        }
        opts.include_suspicious = true;
        assert!(find_loops(&triangle(40.), &opts)[0].suspicious);
        opts.fee_per_trade = 0.;
        assert!((find_loops(&triangle(20.2), &opts)[0].profit_pct - 0.01).abs() < 1e-10);
    }

    #[test]
    fn volume_and_instructions() {
        let mut s = triangle(21.);
        s.pairs[1].volume = Some(210.);
        let mut opts = FindLoopsOptions {
            min_volume: 210.,
            fee_per_trade: 0.,
            ..Default::default()
        };
        let r = &find_loops(&s, &opts)[0];
        assert_eq!(r.bottleneck_volume, Some(10.));
        assert_eq!(r.start_amount_hint, Some(1.));
        assert_eq!(
            describe_loop(r, 1.),
            [
                "Trade 1 Divine Orb for 21 Chaos Orb",
                "Trade 21 Chaos Orb for 10.5 Orb of Annulment",
                "Trade 10.5 Orb of Annulment for 1.05 Divine Orb",
                "You end with 1.05 Divine Orb (+5.0%)"
            ]
        );
        assert_eq!(currency_name("some-new_thing"), "Some New Thing");
        opts.min_volume = 211.;
        assert!(find_loops(&s, &opts).is_empty());
    }

    #[test]
    fn fallback_to_liquid_starts() {
        let mut s = ExchangeSnapshot {
            pairs: vec![
                pair(A, V, 22.),
                pair(V, "regal", 4.),
                pair("regal", A, 0.0125),
            ],
            ..Default::default()
        };
        for (pair, v) in s.pairs.iter_mut().zip([5., 500., 50.]) {
            pair.volume = Some(v);
        }
        assert_eq!(find_loops(&s, &Default::default())[0].path[0], V);
    }

    #[test]
    fn gaps_by_exchange_rate_turnover_and_primary_fallback() {
        let mut prices = crate::prices::fallback_prices();
        prices.exalts = BTreeMap::from([(C.into(), 20.), (A.into(), 40.), (V.into(), 2.)]);
        let mut s = ExchangeSnapshot::default();
        let mut opts = GapOptions::default();
        assert!(cross_source_gaps(&prices, &s, &opts).is_empty());
        s.pairs = vec![
            pair(D, E, 400.),
            pair(C, E, 18.),
            pair(A, D, 0.1),
            pair(V, E, 2.),
            pair("junk", E, 10.),
        ];
        for (pair, v) in s.pairs.iter_mut().zip([100., 1000., 500., 10., 1000.]) {
            pair.volume = Some(v);
        }
        s.alt_exalts = BTreeMap::from([
            (C.into(), 25.),
            (A.into(), 50.),
            (V.into(), 2.3),
            ("junk".into(), 100.),
        ]);
        let gaps = cross_source_gaps(&prices, &s, &opts);
        assert_eq!(gaps.len(), 2);
        assert_eq!(gaps[0].primary_exalts, 18.);
        assert_eq!(gaps[1].primary_exalts, 40.);
        s.pairs.clear();
        opts.min_turnover_exalts = 0.;
        s.alt_exalts.insert(A.into(), 34.);
        opts.min_gap_pct = 0.16;
        let gaps = cross_source_gaps(&prices, &s, &opts);
        assert_eq!(gaps.len(), 2);
        assert_eq!(gaps[0].gap_pct, 0.25);
        assert_eq!(gaps[0].buy_at, "primary");
        assert_eq!(gaps[1].buy_at, "alt");
    }
}
