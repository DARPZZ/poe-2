use crate::{
    arb::{self, ExchangeSnapshot},
    exchange, history,
    market::{self, PriceHistory},
    prices, refresh,
    types::PriceSnapshot,
};
use serde::{Deserialize, Serialize};
use std::{
    sync::mpsc::{Receiver, TryRecvError, channel},
    time::{Duration, Instant},
};

const INTERVAL: Duration = Duration::from_secs(6 * 3600);
const CACHE: &str = "market-v1";

#[derive(Serialize, Deserialize)]
pub struct Data {
    pub prices: PriceSnapshot,
    pub history: PriceHistory,
    pub exchange: ExchangeSnapshot,
}

enum Message {
    Prices(PriceSnapshot),
    Exchange(Result<ExchangeSnapshot, String>),
    History(Result<PriceHistory, String>),
    Failed(String),
}

pub struct Feeds {
    pub data: Data,
    pub revision: u64,
    pub status: String,
    pub auto: bool,
    exchange_error: Option<String>,
    next: Instant,
    worker: Option<Receiver<Message>>,
}

impl Feeds {
    pub fn new(storage: Option<&dyn eframe::Storage>) -> Self {
        let saved = storage
            .and_then(|s| s.get_string(CACHE))
            .and_then(|s| serde_json::from_str::<Data>(&s).ok())
            .filter(|d| {
                d.history.version == 1 && d.exchange.version == 1 && !d.prices.exalts.is_empty()
            });
        let data = saved.unwrap_or_else(|| Data {
            prices: prices::bundled(),
            history: market::bundled(),
            exchange: arb::bundled(),
        });
        let age = prices::price_age_hours(&data.prices)
            .unwrap_or(6.)
            .clamp(0., 6.);
        let auto = storage
            .and_then(|s| s.get_string("auto-refresh"))
            .as_deref()
            != Some("false");
        Self {
            data,
            revision: 1,
            auto,
            exchange_error: None,
            status: String::new(),
            worker: None,
            next: Instant::now() + Duration::from_secs_f64((6. - age) * 3600.),
        }
    }
    pub fn save(&self, s: &mut dyn eframe::Storage) {
        s.set_string("auto-refresh", self.auto.to_string());
        if let Ok(json) = serde_json::to_string(&self.data) {
            s.set_string(CACHE, json);
        }
    }
    pub fn busy(&self) -> bool {
        self.worker.is_some()
    }
    pub fn countdown(&self) -> String {
        let secs = self
            .next
            .saturating_duration_since(Instant::now())
            .as_secs();
        format!("Refresh in {}h {:02}m", secs / 3600, secs / 60 % 60)
    }
    pub fn start(&mut self, ctx: &egui::Context) {
        if self.busy() {
            return;
        }
        let (tx, rx) = channel();
        self.worker = Some(rx);
        self.exchange_error = None;
        self.status = "Updating prices...".into();
        let history = self.data.history.clone();
        let ctx = ctx.clone();
        std::thread::spawn(move || {
            let send = |msg| {
                let ok = tx.send(msg).is_ok();
                ctx.request_repaint();
                ok
            };
            match refresh::fetch() {
                Err(e) => {
                    send(Message::Failed(e));
                }
                Ok(p) => {
                    if !send(Message::Prices(p.clone())) {
                        return;
                    }
                    if !send(Message::Exchange(exchange::fetch(&p))) {
                        return;
                    }
                    send(Message::History(history::fetch(&history, &p)));
                }
            }
        });
    }
    pub fn update(&mut self, ctx: &egui::Context) {
        if self.auto && Instant::now() >= self.next {
            self.start(ctx);
        }
        ctx.request_repaint_after(Duration::from_secs(10));
        while let Some(rx) = &self.worker {
            match rx.try_recv() {
                Err(TryRecvError::Empty) => break,
                Ok(Message::Prices(prices)) => {
                    if self.data.exchange.league != prices.league {
                        self.data.exchange = ExchangeSnapshot {
                            version: 1,
                            league: prices.league.clone(),
                            ..Default::default()
                        };
                    }
                    history::append(&mut self.data.history, &prices);
                    self.data.prices = prices;
                    self.revision += 1;
                    self.status = "Updating exchanges...".into();
                }
                Ok(Message::Exchange(result)) => match result {
                    Ok(s) => {
                        self.data.exchange = s;
                        self.revision += 1;
                        self.status = "Updating history...".into();
                    }
                    Err(e) => {
                        self.exchange_error = Some(format!("Exchange unavailable ({e})."));
                        self.status = "Updating history...".into();
                    }
                },
                Ok(Message::History(result)) => {
                    let mut status = self.exchange_error.take().unwrap_or_default();
                    match result {
                        Ok(mut h) => {
                            history::append(&mut h, &self.data.prices);
                            self.data.history = h;
                            self.revision += 1;
                        }
                        Err(e) => status.push_str(&format!(" History unavailable ({e}).")),
                    }
                    self.status = status;
                    self.worker = None;
                    self.next = Instant::now() + INTERVAL;
                }
                error => {
                    let reason = if let Ok(Message::Failed(e)) = error {
                        e
                    } else {
                        "Interrupted".into()
                    };
                    self.status = format!("Using saved data. {reason}");
                    self.worker = None;
                    self.next = Instant::now() + Duration::from_secs(1800);
                }
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn interrupted_refresh_preserves_prices_and_clears_busy_state() {
        let mut feeds = Feeds::new(None);
        feeds.auto = false;
        let (tx, rx) = channel();
        feeds.worker = Some(rx);
        let old = feeds.data.prices.clone();
        drop(tx);
        feeds.update(&egui::Context::default());
        assert_eq!(feeds.data.prices, old);
        assert!(!feeds.busy());
        assert!(feeds.status.contains("Interrupted"));
    }

    #[test]
    fn league_changes_never_mix_old_and_new_markets() {
        let mut feeds = Feeds::new(None);
        feeds.auto = false;
        let (tx, rx) = channel();
        feeds.worker = Some(rx);
        let mut p = feeds.data.prices.clone();
        p.league = Some("Test league".into());
        p.updated_at = Some(chrono::Utc::now().to_rfc3339());
        tx.send(Message::Prices(p.clone())).unwrap();
        tx.send(Message::Exchange(Err("offline".into()))).unwrap();
        tx.send(Message::History(Err("offline".into()))).unwrap();
        feeds.update(&egui::Context::default());
        assert_eq!(feeds.data.history.league, p.league);
        assert_eq!(feeds.data.history.points.len(), 1);
        assert!(feeds.data.exchange.pairs.is_empty());
        assert!(feeds.status.contains("Exchange unavailable"));
        assert!(feeds.status.contains("History unavailable"));
        assert!(!feeds.busy());
    }
}
