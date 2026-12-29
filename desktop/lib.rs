//! Shared appraisal engine and market feeds used by the desktop and data updater.
pub mod advisor;
pub mod arb;
pub mod craft;
pub mod data;
pub mod exchange;
pub mod history;
pub mod market;
pub mod parser;
pub mod prices;
pub mod refresh;
pub mod trade;
pub mod types;

#[cfg(test)]
mod parity;
