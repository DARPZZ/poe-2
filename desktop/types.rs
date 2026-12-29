use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct ParsedMod {
    pub text: String,
    pub kind: String,
    pub values: Vec<f64>,
    pub mod_id: Option<String>,
    pub tier: Option<u32>,
    pub fractured: bool,
    pub desecrated: bool,
    pub corrupted: bool,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Requirements {
    pub level: Option<u32>,
    pub str: Option<u32>,
    pub dex: Option<u32>,
    pub int: Option<u32>,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct ParsedItem {
    pub rarity: String,
    pub name: Option<String>,
    pub base_type: Option<String>,
    pub item_class: String,
    pub item_level: Option<u32>,
    pub quality: Option<u32>,
    pub sockets: Option<u32>,
    pub corrupted: bool,
    pub mirrored: bool,
    pub unidentified: bool,
    pub requirements: Requirements,
    pub implicits: Vec<ParsedMod>,
    pub explicits: Vec<ParsedMod>,
    pub raw_text: String,
    pub unparsed: Vec<String>,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Tier {
    pub tier: u32,
    pub ilvl: u32,
    pub min: f64,
    pub max: f64,
    pub min2: Option<f64>,
    pub max2: Option<f64>,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct ModDef {
    pub id: String,
    pub kind: String,
    pub group: String,
    pub pattern: String,
    pub template: String,
    pub item_classes: Vec<String>,
    pub tags: Vec<String>,
    pub tiers: Vec<Tier>,
    pub value: f64,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct CurrencyDef {
    pub id: String,
    pub name: String,
    pub effect: String,
    pub applies_to: Vec<String>,
    pub approx_exalts: f64,
    pub role: String,
    pub notes: Option<String>,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct ShoppingItem {
    pub currency: String,
    pub count: u32,
    pub optional: bool,
    pub why: String,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct StepEffect {
    pub kind: String,
    pub count: Option<u32>,
    pub side: Option<String>,
    pub to_rarity: Option<String>,
    pub min_tier_bonus: bool,
    pub mod_group: Option<String>,
    pub target: Option<String>,
    pub to: Option<u32>,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct CraftStep {
    pub title: String,
    pub currency: Option<String>,
    pub why: String,
    pub success_chance: Option<f64>,
    pub risk: String,
    pub effect: Option<StepEffect>,
    pub branch: String,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct ModAssessment {
    #[serde(rename = "mod")]
    pub parsed: ParsedMod,
    pub def: Option<ModDef>,
    pub roll_quality: Option<f64>,
    pub rating: String,
    pub comment: String,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct TargetMod {
    pub def: ModDef,
    pub reason: String,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Analysis {
    pub item: ParsedItem,
    pub score: f64,
    pub verdict: String,
    pub summary: String,
    pub archetype: Option<String>,
    pub open_prefixes: u32,
    pub open_suffixes: u32,
    pub mods: Vec<ModAssessment>,
    pub steps: Vec<CraftStep>,
    pub shopping_list: Vec<ShoppingItem>,
    pub target_mods: Vec<TargetMod>,
    pub trade_tips: Vec<String>,
    pub warnings: Vec<String>,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct BasePoint {
    pub ilvl: u32,
    pub exalts: f64,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct PriceSnapshot {
    pub source: String,
    pub updated_at: Option<String>,
    pub league: Option<String>,
    pub exalts: BTreeMap<String, f64>,
    pub divine_in_exalts: Option<f64>,
    pub is_fallback: bool,
    pub uniques: BTreeMap<String, f64>,
    pub bases: BTreeMap<String, Vec<BasePoint>>,
    pub estimated_ids: Vec<String>,
}
