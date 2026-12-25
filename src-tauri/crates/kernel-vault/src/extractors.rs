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
    if ext == "xlsx" {
        return extract_xlsx_text(path);
    }
    if ext == "pptx" {
        return extract_pptx_ordered_text(path);
    }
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

fn extract_pptx_ordered_text(path: &Path) -> Result<String, VaultError> {
    let sections = extract_pptx_sections(path)?;
    let mut out = String::new();
    for section in sections {
        if !out.is_empty() && !out.ends_with('\n') {
            out.push('\n');
        }
        out.push_str(&format!("--- slide {} ---\n", section.index));
        for block in section.blocks {
            out.push_str(block.trim());
            out.push('\n');
        }
        if let Some(notes) = section.notes {
            out.push_str("Notes: ");
            out.push_str(notes.trim());
            out.push('\n');
        }
    }
    Ok(out.trim().to_string())
}

fn xml_text_fragments_without_space(xml: &str) -> String {
    let mut out = String::new();
    let mut rest = xml;
    while let Some(start) = rest.find("<t") {
        let after_name = &rest[start + 2..];
        let Some(tag_end) = after_name.find('>') else { break };
        let boundary = after_name.chars().next().map(|c| c == '>' || c.is_whitespace()).unwrap_or(false);
        if !boundary {
            rest = &rest[start + 2..];
            continue;
        }
        let content_start = &after_name[tag_end + 1..];
        let Some(close) = content_start.find("</t>") else { break };
        out.push_str(&decode_xml_entities(&content_start[..close]));
        rest = &content_start[close + 4..];
    }
    out
}

fn xlsx_cell_text(cell: &str, cell_type: &str, shared: &[String]) -> String {
    if cell_type == "inlineStr" {
        if let Some(start) = cell.find("<is>") {
            let rest = &cell[start + 4..];
            if let Some(end) = rest.find("</is>") {
                return xml_text_fragments_without_space(&rest[..end]);
            }
        }
        return String::new();
    }
    let Some(value_start) = cell.find("<v>") else { return String::new() };
    let rest = &cell[value_start + 3..];
    let Some(value_end) = rest.find("</v>") else { return String::new() };
    let raw = rest[..value_end].trim();
    match cell_type {
        "s" => raw.parse::<usize>().ok().and_then(|index| shared.get(index).cloned()).unwrap_or_default(),
        "b" => {
            if raw == "1" { "TRUE".into() } else if raw == "0" { "FALSE".into() } else { raw.into() }
        }
        _ => decode_xml_entities(raw),
    }
}

fn xml_attr(tag: &str, name: &str) -> Option<String> {
    let needle = format!("{name}=\"");
    let start = tag.find(&needle)? + needle.len();
    let rest = &tag[start..];
    let end = rest.find('"')?;
    Some(rest[..end].to_string())
}

/// Resolve XLSX cell values through the shared-string table instead of dumping
/// the numeric `v` indexes (which are meaningless to the learner/model).
fn extract_xlsx_text(path: &Path) -> Result<String, VaultError> {
    let f = std::fs::File::open(path)?;
    let mut archive = zip::ZipArchive::new(f)
        .map_err(|e| VaultError::Io(std::io::Error::new(std::io::ErrorKind::InvalidData, e.to_string())))?;
    use std::io::Read;
    let mut shared = Vec::new();
    if let Ok(mut entry) = archive.by_name("xl/sharedStrings.xml") {
        let mut xml = String::new();
        let _ = entry.read_to_string(&mut xml);
        let mut rest = xml.as_str();
        while let Some(start) = rest.find("<si>") {
            let content = &rest[start + 4..];
            let Some(end) = content.find("</si>") else { break };
            shared.push(xml_text_fragments_without_space(&content[..end]));
            rest = &content[end + 5..];
        }
    }
    let mut sheets: Vec<(u32, String)> = Vec::new();
    for i in 0..archive.len() {
        if let Ok(entry) = archive.by_index(i) {
            let name = entry.name().to_string();
            if let Some(rest) = name.strip_prefix("xl/worksheets/sheet") {
                if let Some(num) = rest.strip_suffix(".xml").and_then(|n| n.parse::<u32>().ok()) {
                    sheets.push((num, name));
                }
            }
        }
    }
    sheets.sort_by_key(|(num, _)| *num);
    let mut out = String::new();
    for (num, name) in sheets {
        let mut xml = String::new();
        if let Ok(mut entry) = archive.by_name(&name) {
            let _ = entry.read_to_string(&mut xml);
        }
        if !out.is_empty() { out.push('\n'); }
        out.push_str(&format!("--- worksheet {num} ---\n"));
        let mut rest = xml.as_str();
        let mut last_row: Option<u32> = None;
        let mut first_cell_in_row = true;
        while let Some(start) = rest.find("<c ") {
            let after = &rest[start + 3..];
            let Some(tag_close) = after.find('>') else { break };
            let tag = &after[..tag_close];
            let body_start = &after[tag_close + 1..];
            if tag.ends_with('/') {
                rest = body_start;
                continue;
            }
            let Some(cell_end) = body_start.find("</c>") else { break };
            let cell = &body_start[..cell_end];
            rest = &body_start[cell_end + 4..];
            let row = xml_attr(tag, "r")
                .and_then(|r| r.trim_start_matches(|c: char| c.is_ascii_alphabetic()).parse::<u32>().ok());
            if row != last_row && row.is_some() {
                if last_row.is_some() { out.push('\n'); }
                last_row = row;
                first_cell_in_row = true;
            }
            let cell_type = xml_attr(tag, "t").unwrap_or_default();
            let text = xlsx_cell_text(cell, &cell_type, &shared);
            if !text.is_empty() {
                if !first_cell_in_row { out.push('\t'); }
                out.push_str(&text);
                first_cell_in_row = false;
            }
        }
        out.push('\n');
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

const PDF_EXTRACT_MAX_BYTES: usize = 30_000;
const PDF_STREAM_MAX_INFLATED: usize = 4 * 1024 * 1024;

/// Pull literal PDF string runs. Used only on plain PDF source when no
/// Flate-encoded text streams exist, or on streams already inflated below.
fn extract_pdf_literal_strings(raw: &str) -> String {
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
        if out.len() > PDF_EXTRACT_MAX_BYTES {
            break;
        }
    }
    out.trim().to_string()
}

fn inflate_pdf_stream(compressed: &[u8]) -> Option<Vec<u8>> {
    use flate2::read::{DeflateDecoder, ZlibDecoder};
    use std::io::Read;
    let mut out = Vec::new();
    let mut zlib = ZlibDecoder::new(compressed).take(PDF_STREAM_MAX_INFLATED as u64 + 1);
    if zlib.read_to_end(&mut out).is_ok() && out.len() <= PDF_STREAM_MAX_INFLATED {
        return Some(out);
    }
    // A few producers omit the two-byte zlib wrapper and store raw DEFLATE.
    out.clear();
    let mut deflate = DeflateDecoder::new(compressed).take(PDF_STREAM_MAX_INFLATED as u64 + 1);
    if deflate.read_to_end(&mut out).is_ok() && out.len() <= PDF_STREAM_MAX_INFLATED {
        Some(out)
    } else {
        None
    }
}

fn find_ascii(haystack: &[u8], needle: &[u8], from: usize) -> Option<usize> {
    haystack
        .get(from..)?
        .windows(needle.len())
        .position(|window| window == needle)
        .map(|offset| from + offset)
}

fn flated_pdf_text(bytes: &[u8]) -> Vec<String> {
    let mut out = Vec::new();
    let mut search_from = 0usize;
    let mut total_chars = 0usize;
    while let Some(index) = find_ascii(bytes, b"stream", search_from) {
        let keyword_end = index + b"stream".len();
        search_from = keyword_end;
        // Do not treat the suffix of `endstream` as a new `stream` keyword.
        if index >= 3 && &bytes[index - 3..index] == b"end" {
            continue;
        }
        if index > 0 && (bytes[index - 1].is_ascii_alphanumeric() || bytes[index - 1] == b'_') {
            continue;
        }
        let mut payload_start = keyword_end;
        if bytes.get(payload_start) == Some(&b'\r') {
            payload_start += 1;
            if bytes.get(payload_start) == Some(&b'\n') {
                payload_start += 1;
            }
        } else if bytes.get(payload_start) == Some(&b'\n') {
            payload_start += 1;
        } else {
            continue;
        }
        let dictionary_start = index.saturating_sub(8 * 1024);
        let dictionary = &bytes[dictionary_start..index];
        if find_ascii(dictionary, b"/FlateDecode", 0).is_none() {
            continue;
        }
        let Some(endstream) = find_ascii(bytes, b"endstream", payload_start) else {
            break;
        };
        let mut payload_end = endstream;
        if payload_end > payload_start && bytes[payload_end - 1] == b'\n' {
            payload_end -= 1;
            if payload_end > payload_start && bytes[payload_end - 1] == b'\r' {
                payload_end -= 1;
            }
        } else if payload_end > payload_start && bytes[payload_end - 1] == b'\r' {
            payload_end -= 1;
        }
        if let Some(inflated) = inflate_pdf_stream(&bytes[payload_start..payload_end]) {
            let looks_like_text = inflated.windows(2).any(|w| w == b"BT")
                && (inflated.windows(2).any(|w| w == b"Tj" || w == b"TJ"));
            if looks_like_text {
                let decoded = String::from_utf8_lossy(&inflated);
                let text = extract_pdf_literal_strings(&decoded);
                if !text.is_empty() {
                    total_chars += text.chars().count();
                    out.push(text);
                    if total_chars >= PDF_EXTRACT_MAX_BYTES {
                        break;
                    }
                }
            }
        }
        search_from = endstream + b"endstream".len();
    }
    out
}

/// Lightweight pure-Rust PDF text extractor. Prefers bounded /FlateDecode
/// content streams; uncompressed PDFs use literal runs from their source.
pub(crate) fn extract_basic_pdf_text(bytes: &[u8]) -> String {
    let flated = flated_pdf_text(bytes);
    if flated.is_empty() {
        return extract_pdf_literal_strings(&String::from_utf8_lossy(bytes));
    }
    let mut out = flated.join("\n");
    if out.chars().count() > PDF_EXTRACT_MAX_BYTES {
        out = out.chars().take(PDF_EXTRACT_MAX_BYTES).collect();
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

#[cfg(test)]
mod pdf_flate_tests {
    use super::*;
    use flate2::write::ZlibEncoder;
    use flate2::Compression;
    use std::io::Write;

    fn pdf_with_flate_content(content: &[u8]) -> Vec<u8> {
        let mut encoder = ZlibEncoder::new(Vec::new(), Compression::fast());
        encoder.write_all(content).unwrap();
        let compressed = encoder.finish().unwrap();
        let mut pdf = format!(
            "%PDF-1.4\n1 0 obj\n<< /Length {} /Filter /FlateDecode >>\nstream\n",
            compressed.len()
        )
        .into_bytes();
        pdf.extend_from_slice(&compressed);
        pdf.extend_from_slice(b"\r\nendstream\nendobj\n%%EOF\n");
        pdf
    }

    #[test]
    fn pdf_literal_strings_keep_plain_pdf_behavior() {
        assert_eq!(
            extract_basic_pdf_text(b"%PDF-1.4\nBT (Plain text) Tj ET\n%%EOF"),
            "Plain text"
        );
    }

    #[test]
    fn pdf_flated_text_stream_is_inflated_before_extracting_strings() {
        let pdf = pdf_with_flate_content(b"BT /F1 12 Tf 72 720 Td (Hello compressed PDF) Tj ET");
        assert_eq!(extract_basic_pdf_text(&pdf), "Hello compressed PDF");
    }

    #[test]
    fn pdf_flate_non_text_stream_does_not_replace_readable_content() {
        let mut pdf = b"%PDF-1.4\nBT (Readable fallback) Tj ET\n".to_vec();
        let mut encoder = ZlibEncoder::new(Vec::new(), Compression::fast());
        encoder.write_all(&vec![0u8; 1024]).unwrap();
        let compressed = encoder.finish().unwrap();
        pdf.extend_from_slice(
            format!("1 0 obj\n<< /Length {} /Filter /FlateDecode >>\nstream\n", compressed.len()).as_bytes(),
        );
        pdf.extend_from_slice(&compressed);
        pdf.extend_from_slice(b"\nendstream\nendobj\n");
        assert_eq!(extract_basic_pdf_text(&pdf), "Readable fallback");
    }
}

#[cfg(test)]
mod xlsx_text_tests {
    use super::*;
    use std::io::Write;

    #[test]
    fn xlsx_shared_strings_inline_numbers_and_boolean_are_resolved_in_row_order() {
        let root = std::env::temp_dir().join(format!("jj_xlsx_extract_{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&root).unwrap();
        let path = root.join("book.xlsx");
        let file = std::fs::File::create(&path).unwrap();
        let mut zip = zip::ZipWriter::new(file);
        let options = zip::write::SimpleFileOptions::default().compression_method(zip::CompressionMethod::Stored);
        let shared = "<sst><si><t>Apple &amp; Pear</t></si><si><r><t>Hel</t></r><r><t>lo</t></r></si><si><t>世界</t></si></sst>";
        let sheet = "<worksheet><sheetData><row r=\"1\"><c r=\"A1\" t=\"s\"><v>0</v></c><c r=\"B1\" t=\"s\"><v>1</v></c></row><row r=\"2\"><c r=\"A2\" t=\"s\"><v>2</v></c><c r=\"B2\"><v>42</v></c><c r=\"C2\" t=\"inlineStr\"><is><t>inline &amp; ok</t></is></c><c r=\"D2\" t=\"b\"><v>1</v></c></row></sheetData></worksheet>";
        zip.start_file("xl/sharedStrings.xml", options).unwrap();
        zip.write_all(shared.as_bytes()).unwrap();
        zip.start_file("xl/worksheets/sheet1.xml", options).unwrap();
        zip.write_all(sheet.as_bytes()).unwrap();
        zip.finish().unwrap();
        let text = extract_ooxml_text(&path, "xlsx").unwrap();
        assert_eq!(
            text,
            "--- worksheet 1 ---\nApple & Pear\tHello\n世界\t42\tinline & ok\tTRUE"
        );
        let _ = std::fs::remove_dir_all(root);
    }
}

#[cfg(test)]
mod pptx_text_tests {
    use super::*;
    use std::io::Write;

    #[test]
    fn pptx_generic_extraction_uses_slide_number_order_and_includes_speaker_notes() {
        let root = std::env::temp_dir().join(format!("jj_pptx_extract_{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&root).unwrap();
        let path = root.join("deck.pptx");
        let file = std::fs::File::create(&path).unwrap();
        let mut zip = zip::ZipWriter::new(file);
        let options = zip::write::SimpleFileOptions::default().compression_method(zip::CompressionMethod::Stored);
        // Deliberately insert slide 2 before slide 1, as real ZIP ordering is arbitrary.
        for (name, text) in [
            ("ppt/slides/slide2.xml", "Second slide"),
            ("ppt/notesSlides/notesSlide2.xml", "Notes for two"),
            ("ppt/slides/slide1.xml", "First slide"),
            ("ppt/notesSlides/notesSlide1.xml", "Notes for one"),
        ] {
            zip.start_file(name, options).unwrap();
            zip.write_all(format!("<a:p><a:t>{text}</a:t></a:p>").as_bytes()).unwrap();
        }
        zip.finish().unwrap();
        let text = extract_ooxml_text(&path, "pptx").unwrap();
        assert_eq!(
            text,
            "--- slide 1 ---\nFirst slide\nNotes: Notes for one\n--- slide 2 ---\nSecond slide\nNotes: Notes for two"
        );
        let sections = extract_pptx_sections(&path).unwrap();
        assert_eq!(sections.iter().map(|s| s.index).collect::<Vec<_>>(), vec![1, 2]);
        assert_eq!(sections[0].notes.as_deref(), Some("Notes for one"));
        assert_eq!(sections[1].notes.as_deref(), Some("Notes for two"));
        let store = crate::VaultStore::new(root.join("vault")).unwrap();
        let upload = store.extract_uploaded_bytes("deck.PPTX", &std::fs::read(&path).unwrap()).unwrap();
        assert!(upload.contains("Notes for one") && upload.contains("Notes for two"));
        assert!(upload.find("Notes for one").unwrap() < upload.find("Second slide").unwrap());
        let _ = std::fs::remove_dir_all(root);
    }
}
