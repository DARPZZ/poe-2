use egui::{Color32, Context, CornerRadius, FontId, RichText, Stroke, TextStyle, Ui};

pub const BG: Color32 = Color32::from_rgb(11, 11, 10);
pub const PANEL: Color32 = Color32::from_rgb(18, 18, 17);
pub const RULE: Color32 = Color32::from_rgb(48, 48, 44);
pub const MUTED: Color32 = Color32::from_rgb(161, 157, 146);
pub const TEXT: Color32 = Color32::from_rgb(216, 214, 207);
pub const ACCENT: Color32 = Color32::from_rgb(232, 163, 61);
pub const UP: Color32 = Color32::from_rgb(79, 191, 106);
pub const DOWN: Color32 = Color32::from_rgb(224, 87, 79);

pub fn heading(ui: &mut Ui, title: &str) {
    ui.label(
        RichText::new(title.to_uppercase())
            .monospace()
            .size(12.)
            .color(MUTED)
            .strong(),
    );
    ui.separator();
}

pub fn install(ctx: &Context) {
    let mut v = egui::Visuals::dark();
    v.panel_fill = PANEL;
    v.window_fill = PANEL;
    v.extreme_bg_color = BG;
    v.faint_bg_color = Color32::from_rgb(24, 24, 22);
    v.hyperlink_color = ACCENT;
    v.warn_fg_color = ACCENT;
    v.error_fg_color = DOWN;
    v.window_shadow = Default::default();
    v.popup_shadow = Default::default();
    v.window_corner_radius = CornerRadius::same(2);
    v.selection.bg_fill = Color32::from_rgb(83, 58, 22);
    v.selection.stroke = Stroke::new(1_f32, ACCENT);
    for w in [
        &mut v.widgets.noninteractive,
        &mut v.widgets.inactive,
        &mut v.widgets.hovered,
        &mut v.widgets.active,
        &mut v.widgets.open,
    ] {
        w.corner_radius = CornerRadius::same(2);
        w.bg_stroke = Stroke::new(1_f32, RULE);
        w.fg_stroke = Stroke::new(1_f32, TEXT);
        w.weak_bg_fill = Color32::from_rgb(32, 32, 29);
        w.expansion = 0.;
    }
    v.widgets.noninteractive.bg_fill = RULE;
    v.widgets.hovered.bg_stroke = Stroke::new(1_f32, ACCENT);
    v.widgets.hovered.weak_bg_fill = Color32::from_rgb(53, 45, 33);
    v.widgets.active.fg_stroke = Stroke::new(1_f32, ACCENT);
    ctx.set_visuals(v);
    ctx.style_mut(|s| {
        s.spacing.item_spacing = egui::vec2(8., 6.);
        s.spacing.button_padding = egui::vec2(9., 5.);
        s.text_styles
            .insert(TextStyle::Body, FontId::proportional(14.));
        s.text_styles
            .insert(TextStyle::Button, FontId::proportional(14.));
        s.text_styles
            .insert(TextStyle::Monospace, FontId::monospace(13.));
        s.text_styles
            .insert(TextStyle::Heading, FontId::proportional(18.));
        s.animation_time = 0.08;
    });
}
