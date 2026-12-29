//! Golden results from the TypeScript pipeline, using the item and price
//! fixtures in src/lib/__tests__/craft-value.test.ts. Offline and independent
//! of the latest market snapshot.
use crate::{
    advisor::{analyze_item, apply_price_awareness},
    craft::project_craft_value,
    parser::parse_item_text,
    prices::estimate_listing_price,
    trade::{TradeLinkOptions, build_trade_query},
    types::{Analysis, PriceSnapshot},
};

fn appraise(raw: &str) -> (Analysis, PriceSnapshot) {
    let prices = PriceSnapshot {
        source: "test".into(),
        divine_in_exalts: Some(200.),
        exalts: [
            ("exalted-orb", 1.),
            ("greater-exalted-orb", 4.),
            ("perfect-exalted-orb", 40.),
            ("divine-orb", 200.),
            ("orb-of-transmutation", 0.1),
            ("greater-orb-of-transmutation", 0.5),
            ("orb-of-augmentation", 0.1),
            ("regal-orb", 0.5),
            ("greater-regal-orb", 2.),
            ("chaos-orb", 5.),
            ("orb-of-annulment", 10.),
            ("omen-of-greater-exaltation", 20.),
            ("omen-of-sinistral-exaltation", 10.),
            ("omen-of-whittling", 30.),
            ("vaal-orb", 1.),
        ]
        .into_iter()
        .map(|(id, price)| (id.to_owned(), price))
        .collect(),
        ..Default::default()
    };
    let mut a = analyze_item(&parse_item_text(raw));
    apply_price_awareness(&mut a, &prices);
    (a, prices)
}

fn query(a: &Analysis) -> serde_json::Value {
    build_trade_query(
        &a.item,
        TradeLinkOptions {
            assessments: &a.mods,
            ..Default::default()
        },
    )["query"]
        .take()
}

const BOOTS: &str = "Item Class: Boots
Rarity: Rare
Doom Track
Expert Bound Boots
--------
Item Level: 82
--------
30% increased Movement Speed
+130 to maximum Life
+40% to Fire Resistance";

#[test]
fn rare_boots_price_craft_and_search() {
    let (a, prices) = appraise(&format!("{BOOTS}\n+38% to Cold Resistance"));
    assert_eq!(a.item.base_type.as_deref(), Some("Expert Bound Boots"));
    assert_eq!(
        a.item
            .explicits
            .iter()
            .map(|m| m.tier.unwrap())
            .collect::<Vec<_>>(),
        [2, 1, 2, 2]
    );
    assert_eq!((a.open_prefixes, a.open_suffixes), (1, 1));
    assert_eq!(a.score, 79.);
    assert_eq!(a.verdict, "craft");
    let listing = estimate_listing_price(&a, &prices).unwrap();
    assert_eq!(listing.note, "~price 1.5 divine");
    let p = project_craft_value(&a, &prices).unwrap();
    assert_eq!(p.sell_now_exalts, 311.4);
    assert!(p.recommend_craft);
    assert_eq!(a.steps[2].currency.as_deref(), Some("perfect-exalted-orb"));
    assert_eq!(p.steps[2].cumulative_cost_exalts, 50.);
    let q = query(&a);
    assert_eq!(
        q["filters"]["type_filters"]["filters"]["category"]["option"],
        "armour.boots"
    );
    let count = &q["stats"][1];
    assert_eq!(count["type"], "count");
    assert_eq!(count["value"]["min"], 3);
    assert_eq!(count["filters"][0]["id"], "explicit.stat_2250533757");
    assert_eq!(count["filters"][0]["value"]["min"].as_f64(), Some(22.));
}

#[test]
fn blocked_crafting_preserves_different_listing_discounts() {
    for (flag, note) in [
        ("Corrupted", "~price 11 exalted"),
        ("Mirrored", "~price 19 exalted"),
    ] {
        let (a, prices) = appraise(&format!("{BOOTS}\n--------\n{flag}"));
        assert_eq!(a.score, 57.);
        assert_eq!(a.verdict, "sell-as-is");
        assert_eq!(estimate_listing_price(&a, &prices).unwrap().note, note);
        assert!(project_craft_value(&a, &prices).is_none());
    }
}

#[test]
fn magic_boots_can_gain_a_suffix_before_regal() {
    let (a, prices) = appraise(
        "Item Class: Boots
Rarity: Magic
Hale Expert Bound Boots
--------
Item Level: 80
--------
+130 to maximum Life",
    );
    assert_eq!(a.score, 19.);
    assert_eq!((a.open_prefixes, a.open_suffixes), (0, 1));
    assert_eq!(a.steps[0].currency.as_deref(), Some("orb-of-augmentation"));
    assert_eq!(a.steps[1].currency.as_deref(), Some("regal-orb"));
    let p = project_craft_value(&a, &prices).unwrap();
    assert_eq!(p.sell_now_exalts, 2.);
    assert_eq!(p.expected_profit_exalts, Some(-0.1));
    assert!(!p.recommend_craft);
    let q = query(&a);
    assert_eq!(q["type"], "Bound Boots");
    assert_eq!(
        q["stats"][0]["filters"][0]["value"]["min"].as_f64(),
        Some(97.)
    );
}

#[test]
fn unique_uses_name_and_uncorrupted_filter_even_without_market_quotes() {
    let (a, prices) = appraise(
        "Item Class: Boots
Rarity: Unique
Wanderlust
Wrapped Sandals
--------
Item Level: 50
--------
+20 to Dexterity
10% increased Movement Speed",
    );
    assert_eq!(a.score, 65.);
    assert_eq!(
        estimate_listing_price(&a, &prices).unwrap().note,
        "~price 28 exalted"
    );
    let q = query(&a);
    assert_eq!(q["name"], "Wanderlust");
    assert_eq!(q["type"], "Wrapped Sandals");
    assert_eq!(
        q["filters"]["misc_filters"]["filters"]["corrupted"]["option"],
        "false"
    );
}
