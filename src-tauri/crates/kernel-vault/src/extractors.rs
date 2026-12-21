use crate::models::{MaterialSection, VaultError};
use std::path::Path;

pub(crate) fn extract_docx_sections(path: &Path) -> Result<Vec<MaterialSection>, VaultError> {
    let f = std::fs::File::open(path)?;
    let mut archive = zip::ZipArchive::new(f)
        .map_err(|e| VaultError::Io(std::io::Error::new(std::io::ErrorKind::InvalidData, e.to_string())))?;
    let mut xml = String::new();
    use std::io::Read;
    if let Ok(mut entry) = archive.by_name("word/document.xml") {
        let _ = entry.read_to_string(&mut xml);
    }
    let mut blocks = Vec::new();
    for para in xml.split("</w:p>") {
        let text = strip_xml_tags(para).trim().to_string();
        if !text.is_empty() {
            blocks.push(text);
        }
    }
    // Split into logical pages of ~18 paragraphs each so long Word docs paginate cleanly for annotation
    let mut sections = Vec::new();
    for (idx, chunk) in blocks.chunks(18).enumerate() {
        sections.push(MaterialSection {
            index: (idx + 1) as u32,
            title: format!("第 {} 页", idx + 1),
            blocks: chunk.to_vec(),
            tables: vec![],
            notes: None,
        });
    }
    Ok(sections)
}

pub(crate) fn extract_pptx_sections(path: &Path) -> Result<Vec<MaterialSection>, VaultError> {
    let f = std::fs::File::open(path)?;
    let mut archive = zip::ZipArchive::new(f)
        .map_err(|e| VaultError::Io(std::io::Error::new(std::io::ErrorKind::InvalidData, e.to_string())))?;
    let mut slide_entries: Vec<(u32, String)> = Vec::new();
    for i in 0..archive.len() {
        if let Ok(entry) = archive.by_index(i) {
            let name = entry.name().to_string();
            if let Some(rest) = name.strip_prefix("ppt/slides/slide") {
                if let Some(num_str) = rest.strip_suffix(".xml") {
                    if let Ok(num) = num_str.parse::<u32>() {
                        slide_entries.push((num, name));
                    }
                }
            }
        }
    }
    slide_entries.sort_by_key(|(n, _)| *n);

    use std::io::Read;
    let mut sections = Vec::new();
    for (num, name) in slide_entries {
        let mut xml = String::new();
        if let Ok(mut e) = archive.by_name(&name) {
            let _ = e.read_to_string(&mut xml);
        }
        let mut blocks = Vec::new();
        for para in xml.split("</a:p>") {
            let t = strip_xml_tags(para).trim().to_string();
            if !t.is_empty() {
                blocks.push(t);
            }
        }
        let notes_name = format!("ppt/notesSlides/notesSlide{num}.xml");
        let mut notes = None;
        if let Ok(mut ne) = archive.by_name(&notes_name) {
            let mut nxml = String::new();
            if ne.read_to_string(&mut nxml).is_ok() {
                let nt = strip_xml_tags(&nxml).trim().to_string();
                if !nt.is_empty() {
                    notes = Some(nt);
                }
            }
        }
        let title = blocks
            .first()
            .cloned()
            .unwrap_or_else(|| format!("幻灯片 {num}"));
        sections.push(MaterialSection {
            index: num,
            title,
            blocks,
            tables: vec![],
            notes,
        });
    }
    Ok(sections)
}

pub(crate) fn extract_ooxml_text(path: &Path, ext: &str) -> Result<String, VaultError> {
    let f = std::fs::File::open(path)?;
    let mut archive = zip::ZipArchive::new(f)
        .map_err(|e| VaultError::Io(std::io::Error::new(std::io::ErrorKind::InvalidData, e.to_string())))?;
    let mut out = String::new();
    for i in 0..archive.len() {
        let Ok(mut entry) = archive.by_index(i) else {
            continue;
        };
        let name = entry.name().to_string();
        let wanted = match ext {
            "docx" => name == "word/document.xml",
            "pptx" => name.starts_with("ppt/slides/slide") && name.ends_with(".xml"),
            "xlsx" => name == "xl/sharedStrings.xml" || (name.starts_with("xl/worksheets/sheet") && name.ends_with(".xml")),
            _ => false,
        };
        if !wanted {
            continue;
        }
        let mut xml = String::new();
        use std::io::Read;
        if entry.read_to_string(&mut xml).is_ok() {
            if ext == "pptx" {
                out.push_str(&format!("\n--- {name} ---\n"));
            }
            out.push_str(&strip_xml_tags(&xml));
            out.push('\n');
        }
    }
    Ok(out.trim().to_string())
}

fn strip_xml_tags(xml: &str) -> String {
    let mut out = String::with_capacity(xml.len() / 2);
    let mut in_tag = false;
    let mut last_space = true;
    for ch in xml.chars() {
        match ch {
            '<' => {
                in_tag = true;
                if !last_space {
                    out.push(' ');
                    last_space = true;
                }
            }
            '>' => in_tag = false,
            _ if !in_tag => {
                if ch.is_whitespace() {
                    if !last_space {
                        out.push(' ');
                        last_space = true;
                    }
                } else {
                    out.push(ch);
                    last_space = false;
                }
            }
            _ => {}
        }
    }
    decode_xml_entities(&out)
}

/// Decode one XML entity layer in a single pass. Sequential `replace("&amp;")`
/// first would turn `&amp;lt;` into `<` (double-unescaping literal source text),
/// and named-only replacement dropped numeric character references entirely.
fn decode_xml_entities(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    let mut rest = text;
    while let Some(amp) = rest.find('&') {
        out.push_str(&rest[..amp]);
        rest = &rest[amp..];
        let window = &rest[..rest.len().min(16)];
        let Some(end) = window.find(';') else {
            out.push('&');
            rest = &rest[1..];
            continue;
        };
        let entity = &rest[1..end];
        let numeric = entity
            .strip_prefix("#x")
            .or_else(|| entity.strip_prefix("#X"))
            .and_then(|hex| u32::from_str_radix(hex, 16).ok())
            .or_else(|| {
                entity
                    .strip_prefix('#')
                    .and_then(|dec| dec.parse::<u32>().ok())
            });
        let decoded = if let Some(code) = numeric {
            char::from_u32(code).filter(|ch| *ch != '\0')
        } else {
            match entity {
                "amp" => Some('&'),
                "lt" => Some('<'),
                "gt" => Some('>'),
                "quot" => Some('"'),
                "apos" => Some('\''),
                _ => None,
            }
        };
        if let Some(ch) = decoded {
            out.push(ch);
            rest = &rest[end + 1..];
        } else {
            // Unknown or malformed entities stay verbatim; never leave the '&'
            // at the start of the next iteration (which could cascade).
            out.push('&');
            rest = &rest[1..];
        }
    }
    out.push_str(rest);
    out
}

/// Lightweight pure-Rust PDF text extractor (pulls literal string runs inside text objects).
pub(crate) fn extract_basic_pdf_text(bytes: &[u8]) -> String {
    let raw = String::from_utf8_lossy(bytes);
    let mut out = String::new();
    let mut chars = raw.chars().peekable();
    let mut in_paren = false;
    let mut escaped = false;
    let mut current = String::new();
    while let Some(ch) = chars.next() {
        if !in_paren {
            if ch == '(' {
                in_paren = true;
                current.clear();
            }
        } else if escaped {
            match ch {
                'n' => current.push('\n'),
                'r' => current.push('\r'),
                't' => current.push('\t'),
                _ => current.push(ch),
            }
            escaped = false;
        } else if ch == '\\' {
            escaped = true;
        } else if ch == ')' {
            in_paren = false;
            let trimmed = current.trim();
            if trimmed.len() >= 2
                && trimmed
                    .chars()
                    .all(|c| !c.is_control() || c == '\n' || c == '\t')
            {
                out.push_str(trimmed);
                out.push(' ');
            }
        } else {
            current.push(ch);
        }
        if out.len() > 30_000 {
            break;
        }
    }
    out.trim().to_string()
}

#[cfg(test)]
mod xml_entity_tests {
    use super::*;

    #[test]
    fn xml_text_decodes_exactly_one_entity_layer_including_numeric_references() {
        assert_eq!(
            decode_xml_entities("A &amp; B &lt; C &gt; D &quot;x&quot; &apos;y&apos;"),
            "A & B < C > D \"x\" 'y'"
        );
        // `&amp;lt;` represents the literal text `&lt;`, not a second `<`.
        assert_eq!(decode_xml_entities("literal: &amp;lt; and &amp;amp;"), "literal: &lt; and &amp;");
        assert_eq!(decode_xml_entities("decimal &#65;&#47; hex &#x42;&#X1F600;"), "decimal A/ hex B😀");
        assert_eq!(decode_xml_entities("unknown &bogus; malformed &amp &#xD800; &#0; &"), "unknown &bogus; malformed &amp &#xD800; &#0; &");
    }

    #[test]
    fn xml_tag_stripping_uses_single_pass_decoder() {
        assert_eq!(strip_xml_tags("<w:t>价格 &amp; 折扣</w:t>").trim(), "价格 & 折扣");
        assert_eq!(strip_xml_tags("<a:t>x &lt; y &amp;lt; z</a:t>").trim(), "x < y &lt; z");
        assert_eq!(strip_xml_tags("<a:t>&#x4E2D;&#25991;</a:t>").trim(), "中文");
    }
}
