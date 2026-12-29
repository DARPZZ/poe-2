//! English item tooltip OCR. Pixels never leave this machine.
use image::DynamicImage;
use regex::{Captures, Regex};

#[cfg(not(windows))]
pub fn recognize(_: DynamicImage) -> Result<String, String> {
    Err("Image recognition requires Windows. Paste item text instead.".into())
}

/// Call from a fresh worker thread. Both WinRT setup and the blocking wait
/// for recognition belong off the UI thread.
#[cfg(windows)]
pub fn recognize(image: DynamicImage) -> Result<String, String> {
    use windows::Globalization::Language;
    use windows::Media::Ocr::OcrEngine;
    use windows::Win32::System::WinRT::{RO_INIT_MULTITHREADED, RoInitialize, RoUninitialize};
    use windows::core::HSTRING;

    struct Apartment;
    impl Drop for Apartment {
        fn drop(&mut self) {
            // SAFETY: constructed once on this thread after successful initialization.
            unsafe { RoUninitialize() }
        }
    }

    if image.width() == 0 || image.height() == 0 {
        return Err("The screenshot is empty.".into());
    }
    // SAFETY: this worker owns the matching RoUninitialize through Apartment.
    unsafe { RoInitialize(RO_INIT_MULTITHREADED) }.map_err(|e| e.to_string())?;
    let _apartment = Apartment;
    let language = Language::CreateLanguage(&HSTRING::from("en-US")).map_err(|e| e.to_string())?;
    let engine = OcrEngine::TryCreateFromLanguage(&language)
        .or_else(|_| OcrEngine::TryCreateFromUserProfileLanguages())
        .map_err(|e| {
            format!("Install English OCR in Windows language settings, or paste the item text. {e}")
        })?;

    for binary in [false, true] {
        let (gray, rarity) = crate::vision::prepare(&image, binary);
        let raw = read_lines(&engine, gray).map_err(|e| format!("Windows OCR failed. {e}"))?;
        let text = clean_ocr_text(&raw);
        if !text.is_empty() {
            return Ok(with_rarity(text, rarity.as_deref()));
        }
    }
    Err("No item text found. Try a closer crop or paste text copied in game.".into())
}

#[cfg(windows)]
fn read_lines(
    engine: &windows::Media::Ocr::OcrEngine,
    mut gray: image::GrayImage,
) -> windows::core::Result<String> {
    use windows::Graphics::Imaging::{BitmapPixelFormat, SoftwareBitmap};
    use windows::Media::Ocr::OcrEngine;
    use windows::Storage::Streams::DataWriter;

    let max = OcrEngine::MaxImageDimension()?;
    let edge = gray.width().max(gray.height());
    if edge > max {
        let scale = |len: u32| ((len as f64 * max as f64 / edge as f64).round() as u32).max(1);
        gray = image::imageops::resize(
            &gray,
            scale(gray.width()),
            scale(gray.height()),
            image::imageops::FilterType::Triangle,
        );
    }
    let writer = DataWriter::new()?;
    writer.WriteBytes(gray.as_raw())?;
    let bitmap = SoftwareBitmap::CreateCopyFromBuffer(
        &writer.DetachBuffer()?,
        BitmapPixelFormat::Gray8,
        gray.width() as i32,
        gray.height() as i32,
    )?;
    let lines = engine.RecognizeAsync(&bitmap)?.get()?.Lines()?;
    let mut text = String::new();
    for i in 0..lines.Size()? {
        text.push_str(&lines.GetAt(i)?.Text()?.to_string_lossy());
        text.push('\n');
    }
    Ok(text)
}

fn with_rarity(text: String, rarity: Option<&str>) -> String {
    let Some(rarity) = rarity else { return text };
    if text
        .lines()
        .any(|line| line.to_ascii_lowercase().starts_with("rarity:"))
    {
        return text;
    }
    // A copied item's name is separated from its properties. Reproduce that
    // boundary so a one-line magic name doesn't swallow the first property.
    let names = if matches!(rarity, "Rare" | "Unique") {
        2
    } else {
        1
    };
    let mut lines = text.lines();
    let mut result = format!("Rarity: {rarity}");
    for _ in 0..names {
        let Some(name) = lines.next() else {
            return text;
        };
        if name == "--------" || name.contains(':') || name.starts_with(['+', '-']) {
            return text;
        }
        result.push('\n');
        result.push_str(name);
    }
    let rest = lines
        .skip_while(|l| *l == "--------")
        .collect::<Vec<_>>()
        .join("\n");
    if !rest.is_empty() {
        result.push_str("\n--------\n");
        result.push_str(&rest);
    }
    result
}

/// Only substitute lookalikes in numeric context, never in names like "Iron".
fn fix_digits(line: &str) -> String {
    let mut chars: Vec<_> = line.chars().collect();
    for _ in 0..2 {
        for i in 0..chars.len() {
            let prev = if i == 0 { ' ' } else { chars[i - 1] };
            let next = chars.get(i + 1).copied().unwrap_or(' ');
            let start = " +(-".contains(prev);
            let number = prev.is_ascii_digit() && (next.is_ascii_digit() || " %.,)".contains(next));
            let fraction =
                ".,".contains(next) && chars.get(i + 2).is_some_and(char::is_ascii_digit);
            chars[i] = match chars[i] {
                'o' | 'O' if number || start && (next.is_ascii_digit() || fraction) => '0',
                'I' | 'l' | '|' if number || start && next.is_ascii_digit() => '1',
                'S' if prev.is_ascii_digit() && (next == '%' || next.is_ascii_digit()) => '5',
                other => other,
            };
        }
    }
    chars.into_iter().collect()
}

fn corrected_word(word: &str) -> &str {
    match word {
        "Lite" | "Llfe" => "Life",
        "Iife" => "life",
        "Resistanee" | "Resistanc" => "Resistance",
        "Damaqe" | "Darnage" | "Damaga" => "Damage",
        "maximurn" | "rnaximum" | "maxirnum" | "rnaxirnum" => "maximum",
        "Enerqy" | "Enargy" => "Energy",
        "Rarlty" | "Rarily" => "Rarity",
        "Ouality" | "Qualily" => "Quality",
        "Requlres" => "Requires",
        "Arrnour" | "Armor" => "Armour",
        "Evaslon" => "Evasion",
        "Corrupled" | "Cornupted" => "Corrupted",
        "Fraclured" => "Fractured",
        "Spirlt" => "Spirit",
        "Strenqth" => "Strength",
        "Inteliigence" | "Intelllgence" => "Intelligence",
        "Dexterlty" => "Dexterity",
        "Attrlbutes" => "Attributes",
        "Lightnlng" => "Lightning",
        "Physlcal" => "Physical",
        "Critlcal" => "Critical",
        "Increasad" | "lncreased" | "Increased" => "increased",
        "reduoed" => "reduced",
        "Movernent" => "Movement",
        "Accuraey" => "Accuracy",
        "Unidentifled" => "Unidentified",
        "ltem" | "Ilem" => "Item",
        _ => word,
    }
}

pub fn clean_ocr_text(raw: &str) -> String {
    let words = Regex::new(r"\b[A-Za-z]+\b").unwrap();
    let spacing = [
        (r"(^|[ (])\+ (\d)", "$1+$2"),
        (r"(\d) %", "$1%"),
        (r"(\d) *([.-]) *(\d)", "$1$2$3"),
        (" :", ":"),
    ]
    .map(|(re, to)| (Regex::new(re).unwrap(), to));
    let mut out: Vec<String> = vec![];
    for raw_line in raw.split(['\n', '\r']) {
        let line = raw_line
            .split_whitespace()
            .collect::<Vec<_>>()
            .join(" ")
            .replace(['—', '–', '−'], "-")
            .replace(['‘', '’', '\u{60}'], "'")
            .replace(['“', '”'], "\"");
        if line.chars().count() >= 3 && line.chars().all(|c| " -_=~.·•:'\"*<>".contains(c)) {
            if out.last().is_some_and(|s| s != "--------") {
                out.push("--------".into());
            }
            continue;
        }
        let line = line
            .trim_start_matches(|c: char| " |\\/_~'\".,;:*»«©®™°¢".contains(c))
            .trim_end_matches(|c: char| " |\\/_~'\",;*»«©®™°¢".contains(c));
        let alnum = line.chars().filter(char::is_ascii_alphanumeric).count();
        if alnum == 0
            || (line.len() < 3 && !line.chars().all(|c| c.is_ascii_digit()))
            || alnum * 2 < line.chars().filter(|c| *c != ' ').count()
        {
            continue;
        }
        let mut line = fix_digits(line);
        for (re, to) in &spacing {
            line = re.replace_all(&line, *to).into_owned();
        }
        let mut line = words
            .replace_all(&line, |c: &Captures| corrected_word(&c[0]).to_owned())
            .into_owned();
        if let Some(first) = line.get_mut(..1) {
            first.make_ascii_uppercase();
        }
        out.push(line);
    }
    if out.last().is_some_and(|s| s == "--------") {
        out.pop();
    }
    out.join("\n")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[cfg(windows)]
    #[test]
    #[ignore = "requires Windows OCR and POE2_OCR_SAMPLE pointing to an English item screenshot"]
    fn windows_recognizes_item() {
        let path = std::env::var("POE2_OCR_SAMPLE").unwrap();
        let text = recognize(image::open(path).unwrap()).unwrap();
        println!("{text}");
        assert!(text.contains("Item Level") || text.contains("Rarity:"));
    }
    #[test]
    fn repairs_tooltip_lines_without_damaging_names() {
        assert_eq!(
            clean_ocr_text(
                "---\r\n| Iron Ring |\n___\n---\nOuality : + 2O %\n+ I5 to rnaximum Llfe\nAdds 1O - 21 Physlcal Damaqe\n1S% lncreased Movernent Speed\n---"
            ),
            "Iron Ring\n--------\nQuality: +20%\n+15 to maximum Life\nAdds 10-21 Physical Damage\n15% increased Movement Speed"
        );
    }

    #[test]
    fn inferred_header_respects_name_boundaries_and_explicit_rarity() {
        let text = with_rarity("Iron Ring\n+25 to Strength".into(), Some("Normal"));
        assert_eq!(text, "Rarity: Normal\nIron Ring\n--------\n+25 to Strength");
        assert_eq!(with_rarity(text.clone(), Some("Magic")), text);
    }
}
