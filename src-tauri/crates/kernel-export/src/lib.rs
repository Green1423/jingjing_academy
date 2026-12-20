use base64::Engine;
use kernel_vault::*;
use serde_json::{json, Value};
use std::io::{Cursor, Write};
use std::path::Path;
use thiserror::Error;
use zip::write::SimpleFileOptions;
use zip::ZipWriter;

#[derive(Debug, Error)]
pub enum ExportError {
    #[error("ZIP error: {0}")]
    Zip(#[from] zip::result::ZipError),
    #[error("IO error: {0}")]
    Io(#[from] std::io::Error),
    #[error("JSON error: {0}")]
    Json(#[from] serde_json::Error),
}

fn xml_escape(s: &str) -> String {
    // XML 1.0 forbids most C0 controls even when numeric-escaped. Source
    // material/PDF extraction can contain them and corrupt PPTX/XLSX XML.
    s.chars()
        .filter(|c| {
            matches!(*c, '\t' | '\n' | '\r')
                || ((*c as u32) >= 0x20 && *c != '\u{7f}' && !('\u{80}'..='\u{9f}').contains(c))
        })
        .collect::<String>()
        .replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
        .replace('\'', "&apos;")
}

/// Converts 1920x1080 logical slide coords to standard 16:9 widescreen PPTX EMUs (12192000 x 6858000).
fn px_to_emu_x(x: f64) -> i64 {
    ((x / 1920.0) * 12_192_000.0).round() as i64
}

fn px_to_emu_y(y: f64) -> i64 {
    ((y / 1080.0) * 6_858_000.0).round() as i64
}

/// Pure-Rust OOXML `.pptx` exporter supporting Text, Table, Callout, and Image caption blocks.
/// Inline `data:image/...` payloads are embedded; local file paths are *not* read by this
/// entry point because there is no notebook workspace to confine them to. Callers that
/// want local slide images must use [`export_slide_deck_pptx_within`].
pub fn export_slide_deck_pptx(deck: &SlideDeck) -> Result<Vec<u8>, ExportError> {
    export_slide_deck_pptx_within(deck, None)
}

/// Same exporter, but local image paths are read only after canonicalization and only when
/// they resolve to a regular file inside `workspace_root` (the notebook workspace).
/// Absolute host paths, `..` traversal, and symlinks escaping the workspace are skipped
/// (the slide falls back to its text placeholder, exactly like an unresolved image).
pub fn export_slide_deck_pptx_within(
    deck: &SlideDeck,
    workspace_root: Option<&Path>,
) -> Result<Vec<u8>, ExportError> {
    let mut buf = Cursor::new(Vec::new());
    let mut zip = ZipWriter::new(&mut buf);
    let opts = SimpleFileOptions::default().compression_method(zip::CompressionMethod::Deflated);

    let frames = if deck.frames.is_empty() {
        vec![SlideFrame {
            id: "empty".into(),
            title: deck.title.clone(),
            blocks: vec![],
            notes: None,
        }]
    } else {
        deck.frames.clone()
    };

    // 1. [Content_Types].xml (includes png/jpeg/gif media defaults + speaker notes overrides)
    let mut slide_overrides = String::new();
    let mut notes_overrides = String::new();
    for (idx, frame) in frames.iter().enumerate() {
        let i = idx + 1;
        slide_overrides.push_str(&format!(
            r#"<Override PartName="/ppt/slides/slide{i}.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/>"#
        ));
        if frame.notes.as_deref().map(|s| !s.trim().is_empty()).unwrap_or(false) {
            notes_overrides.push_str(&format!(
                r#"<Override PartName="/ppt/notesSlides/notesSlide{i}.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.notesSlide+xml"/>"#
            ));
        }
    }
    let content_types = format!(
        r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Default Extension="png" ContentType="image/png"/>
  <Default Extension="jpg" ContentType="image/jpeg"/>
  <Default Extension="jpeg" ContentType="image/jpeg"/>
  <Default Extension="gif" ContentType="image/gif"/>
  <Override PartName="/ppt/presentation.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml"/>
  <Override PartName="/ppt/slideMasters/slideMaster1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideMaster+xml"/>
  <Override PartName="/ppt/slideLayouts/slideLayout1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideLayout+xml"/>
  <Override PartName="/ppt/theme/theme1.xml" ContentType="application/vnd.openxmlformats-officedocument.theme+xml"/>
  {slide_overrides}
  {notes_overrides}
</Types>"#
    );
    zip.start_file("[Content_Types].xml", opts)?;
    zip.write_all(content_types.as_bytes())?;

    // 2. _rels/.rels
    zip.start_file("_rels/.rels", opts)?;
    zip.write_all(
        br#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="ppt/presentation.xml"/>
</Relationships>"#,
    )?;

    // 3. ppt/presentation.xml & ppt/_rels/presentation.xml.rels
    let mut sld_id_list = String::new();
    let mut pres_rels = String::from(
        r#"<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideMaster" Target="slideMasters/slideMaster1.xml"/>"#,
    );
    for i in 1..=frames.len() {
        let rid = i + 1;
        let sld_id = 255 + i;
        sld_id_list.push_str(&format!(r#"<p:sldId id="{sld_id}" r:id="rId{rid}"/>"#));
        pres_rels.push_str(&format!(
            r#"<Relationship Id="rId{rid}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide{i}.xml"/>"#
        ));
    }

    let presentation_xml = format!(
        r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:presentation xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"
                xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"
                xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">
  <p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst>
  <p:sldIdLst>{sld_id_list}</p:sldIdLst>
  <p:sldSz cx="12192000" cy="6858000"/>
  <p:notesSz cx="6858000" cy="9144000"/>
</p:presentation>"#
    );
    zip.start_file("ppt/presentation.xml", opts)?;
    zip.write_all(presentation_xml.as_bytes())?;

    let pres_rels_xml = format!(
        r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  {pres_rels}
</Relationships>"#
    );
    zip.start_file("ppt/_rels/presentation.xml.rels", opts)?;
    zip.write_all(pres_rels_xml.as_bytes())?;

    // 4. Minimal valid SlideMaster, SlideLayout, Theme
    zip.start_file("ppt/slideMasters/slideMaster1.xml", opts)?;
    zip.write_all(
        br#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:sldMaster xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">
  <p:cSld><p:bg><p:bgPr><a:solidFill><a:srgbClr val="FAF9F6"/></a:solidFill><a:effectLst/></p:bgPr></p:bg><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/></p:spTree></p:cSld>
  <p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/>
  <p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rId1"/></p:sldLayoutIdLst>
</p:sldMaster>"#,
    )?;

    zip.start_file("ppt/slideMasters/_rels/slideMaster1.xml.rels", opts)?;
    zip.write_all(
        br#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout" Target="../slideLayouts/slideLayout1.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/theme" Target="../theme/theme1.xml"/>
</Relationships>"#,
    )?;

    zip.start_file("ppt/slideLayouts/slideLayout1.xml", opts)?;
    zip.write_all(
        br#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:sldLayout xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" type="blank">
  <p:cSld name="Blank"><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/></p:spTree></p:cSld>
</p:sldLayout>"#,
    )?;

    zip.start_file("ppt/slideLayouts/_rels/slideLayout1.xml.rels", opts)?;
    zip.write_all(
        br#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideMaster" Target="../slideMasters/slideMaster1.xml"/>
</Relationships>"#,
    )?;

    zip.start_file("ppt/theme/theme1.xml", opts)?;
    zip.write_all(
        br#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" name="JingJingM3">
  <a:themeElements>
    <a:clrScheme name="PaperCobalt">
      <a:dk1><a:srgbClr val="1C1B1F"/></a:dk1><a:lt1><a:srgbClr val="FAF9F6"/></a:lt1>
      <a:dk2><a:srgbClr val="365899"/></a:dk2><a:lt2><a:srgbClr val="F4F4F0"/></a:lt2>
      <a:accent1><a:srgbClr val="365899"/></a:accent1><a:accent2><a:srgbClr val="D99B26"/></a:accent2>
      <a:accent3><a:srgbClr val="3D7A5A"/></a:accent3><a:accent4><a:srgbClr val="575F72"/></a:accent4>
      <a:accent5><a:srgbClr val="8AB4F8"/></a:accent5><a:accent6><a:srgbClr val="F2B84B"/></a:accent6>
      <a:hlink><a:srgbClr val="365899"/></a:hlink><a:folHlink><a:srgbClr val="575F72"/></a:folHlink>
    </a:clrScheme>
    <a:fontScheme name="NotoSans">
      <a:majorFont><a:latin typeface="Calibri"/><a:ea typeface="Microsoft YaHei"/><a:cs typeface=""/></a:majorFont>
      <a:minorFont><a:latin typeface="Calibri"/><a:ea typeface="Microsoft YaHei"/><a:cs typeface=""/></a:minorFont>
    </a:fontScheme>
    <a:fmtScheme name="Clean"><a:fillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:fillStyleLst><a:lnStyleLst><a:ln w="9525"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln></a:lnStyleLst><a:effectStyleLst><a:effectStyle><a:effectLst/></a:effectStyle></a:effectStyleLst><a:bgFillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:bgFillStyleLst></a:fmtScheme>
  </a:themeElements>
</a:theme>"#,
    )?;

    // 5. Individual Slides (with real media embedding, 4-tone callouts, styled cards, zebra tables, footer & speaker notes)
    let mut media_counter = 0u32;
    let total_slides = frames.len();
    for (idx, frame) in frames.iter().enumerate() {
        let slide_num = idx + 1;
        let mut shapes_xml = String::new();
        let mut slide_rels_xml = String::from(
            r#"<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout" Target="../slideLayouts/slideLayout1.xml"/>"#,
        );
        let mut next_rel_id = 2u32;
        let mut next_shape_id = 3u32;

        // Subtle top cobalt accent bar (executive deck polish)
        shapes_xml.push_str(
            r#"<p:sp>
  <p:nvSpPr><p:cNvPr id="2" name="TopAccentBar"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr>
  <p:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="12192000" cy="76200"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:solidFill><a:srgbClr val="365899"/></a:solidFill><a:ln><a:noFill/></a:ln></p:spPr>
</p:sp>"#,
        );
        for block in &frame.blocks {
            let x = px_to_emu_x(block.x);
            let y = px_to_emu_y(block.y);
            let cx = px_to_emu_x(block.width).max(914_400);
            let cy = px_to_emu_y(block.height).max(457_200);
            let sid = next_shape_id;
            next_shape_id += 1;

            match &block.content {
                SlideBlockContent::Text { markdown } => {
                    let is_header = markdown.trim_start().starts_with("# ") && markdown.lines().count() <= 3;
                    let paras = render_pptx_paragraphs(markdown, block.font_scale.unwrap_or(1.0));
                    let fill_and_ln = if is_header {
                        r#"<a:noFill/><a:ln><a:noFill/></a:ln>"#
                    } else {
                        r#"<a:solidFill><a:srgbClr val="FFFFFF"/></a:solidFill><a:ln w="9525"><a:solidFill><a:srgbClr val="E2E6EE"/></a:solidFill></a:ln>"#
                    };
                    shapes_xml.push_str(&format!(
                        r#"<p:sp>
  <p:nvSpPr><p:cNvPr id="{sid}" name="Text {sid}"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr>
  <p:spPr><a:xfrm><a:off x="{x}" y="{y}"/><a:ext cx="{cx}" cy="{cy}"/></a:xfrm><a:prstGeom prst="roundRect"><a:avLst><a:gd name="adj" fmla="val 4000"/></a:avLst></a:prstGeom>{fill_and_ln}</p:spPr>
  <p:txBody><a:bodyPr wrap="square" lIns="160000" tIns="120000" rIns="160000" bIns="120000"/><a:lstStyle/>{paras}</p:txBody>
</p:sp>"#
                    ));
                }
                SlideBlockContent::Callout { title, body, tone } => {
                    let (bg_hex, border_hex, title_hex) = match tone.as_str() {
                        "cobalt" => ("EAF1FC", "365899", "1F3D7A"),
                        "emerald" => ("E9F7EF", "2E8B57", "185A37"),
                        "rose" => ("FDECEF", "D6455D", "8F1D32"),
                        _ => ("FDF5E6", "D99B26", "805700"),
                    };
                    let mut paras = format!(
                        r#"<a:p><a:pPr spcAft="120000"/><a:r><a:rPr lang="zh-CN" sz="1800" b="1"><a:solidFill><a:srgbClr val="{title_hex}"/></a:solidFill></a:rPr><a:t>{}</a:t></a:r></a:p>"#,
                        xml_escape(title)
                    );
                    paras.push_str(&render_pptx_paragraphs(body, 0.95));
                    shapes_xml.push_str(&format!(
                        r#"<p:sp>
  <p:nvSpPr><p:cNvPr id="{sid}" name="Callout {sid}"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr>
  <p:spPr>
    <a:xfrm><a:off x="{x}" y="{y}"/><a:ext cx="{cx}" cy="{cy}"/></a:xfrm>
    <a:prstGeom prst="roundRect"><a:avLst><a:gd name="adj" fmla="val 5000"/></a:avLst></a:prstGeom>
    <a:solidFill><a:srgbClr val="{bg_hex}"/></a:solidFill>
    <a:ln w="19050"><a:solidFill><a:srgbClr val="{border_hex}"/></a:solidFill></a:ln>
  </p:spPr>
  <p:txBody><a:bodyPr wrap="square" lIns="180000" tIns="140000" rIns="180000" bIns="140000"/><a:lstStyle/>{paras}</p:txBody>
</p:sp>"#
                    ));
                }
                SlideBlockContent::Table { headers, rows } => {
                    let cols = headers.len().max(1);
                    let col_w = cx / (cols as i64);
                    let mut grid_cols = String::new();
                    for _ in 0..cols {
                        grid_cols.push_str(&format!(r#"<a:gridCol w="{col_w}"/>"#));
                    }
                    let mut rows_xml = String::new();
                    rows_xml.push_str(r#"<a:tr h="440000">"#);
                    for h in headers {
                        rows_xml.push_str(&format!(
                            r#"<a:tc><a:txBody><a:bodyPr anchor="ctr"/><a:lstStyle/><a:p><a:r><a:rPr lang="zh-CN" sz="1400" b="1"><a:solidFill><a:srgbClr val="FFFFFF"/></a:solidFill></a:rPr><a:t>{}</a:t></a:r></a:p></a:txBody><a:tcPr><a:solidFill><a:srgbClr val="365899"/></a:solidFill></a:tcPr></a:tc>"#,
                            xml_escape(h)
                        ));
                    }
                    rows_xml.push_str("</a:tr>");
                    for (ri, r) in rows.iter().enumerate() {
                        let row_bg = if ri % 2 == 0 { "FFFFFF" } else { "F3F6FB" };
                        rows_xml.push_str(r#"<a:tr h="400000">"#);
                        for ci in 0..cols {
                            let cell = r.get(ci).map(String::as_str).unwrap_or("");
                            rows_xml.push_str(&format!(
                                r#"<a:tc><a:txBody><a:bodyPr anchor="ctr"/><a:lstStyle/><a:p><a:r><a:rPr lang="zh-CN" sz="1300"><a:solidFill><a:srgbClr val="1C1B1F"/></a:solidFill></a:rPr><a:t>{}</a:t></a:r></a:p></a:txBody><a:tcPr><a:solidFill><a:srgbClr val="{row_bg}"/></a:solidFill></a:tcPr></a:tc>"#,
                                xml_escape(cell)
                            ));
                        }
                        rows_xml.push_str("</a:tr>");
                    }
                    shapes_xml.push_str(&format!(
                        r#"<p:graphicFrame>
  <p:nvGraphicFramePr><p:cNvPr id="{sid}" name="Table {sid}"/><p:cNvGraphicFramePr><a:graphicFrameLocks noGrp="1"/></p:cNvGraphicFramePr><p:nvPr/></p:nvGraphicFramePr>
  <p:xfrm><a:off x="{x}" y="{y}"/><a:ext cx="{cx}" cy="{cy}"/></p:xfrm>
  <a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/table"><a:tbl><a:tblPr firstRow="1" bandRow="1"/><a:tblGrid>{grid_cols}</a:tblGrid>{rows_xml}</a:tbl></a:graphicData></a:graphic>
</p:graphicFrame>"#
                    ));
                }
                SlideBlockContent::Image { src, caption } => {
                    if let Some((ext, img_bytes)) = resolve_embeddable_image(src, workspace_root) {
                        media_counter += 1;
                        let media_name = format!("image{media_counter}.{ext}");
                        zip.start_file(format!("ppt/media/{media_name}"), opts)?;
                        zip.write_all(&img_bytes)?;
                        let rel_id = format!("rId{next_rel_id}");
                        next_rel_id += 1;
                        slide_rels_xml.push_str(&format!(
                            r#"<Relationship Id="{rel_id}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/{media_name}"/>"#
                        ));
                        let img_h = if caption.is_some() { (cy as f64 * 0.86) as i64 } else { cy };
                        let descr = xml_escape(caption.as_deref().unwrap_or("Slide Image"));
                        shapes_xml.push_str(&format!(
                            r#"<p:pic>
  <p:nvPicPr><p:cNvPr id="{sid}" name="Picture {sid}" descr="{descr}"/><p:cNvPicPr><a:picLocks noChangeAspect="1"/></p:cNvPicPr><p:nvPr/></p:nvPicPr>
  <p:blipFill><a:blip r:embed="{rel_id}"/><a:stretch><a:fillRect/></a:stretch></p:blipFill>
  <p:spPr><a:xfrm><a:off x="{x}" y="{y}"/><a:ext cx="{cx}" cy="{img_h}"/></a:xfrm><a:prstGeom prst="roundRect"><a:avLst><a:gd name="adj" fmla="val 3500"/></a:avLst></a:prstGeom></p:spPr>
</p:pic>"#
                        ));
                        if let Some(cap) = caption {
                            let cap_id = next_shape_id;
                            next_shape_id += 1;
                            let cap_y = y + img_h + 40_000;
                            let cap_h = (cy - img_h).max(260_000);
                            shapes_xml.push_str(&format!(
                                r#"<p:sp>
  <p:nvSpPr><p:cNvPr id="{cap_id}" name="Caption {cap_id}"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr>
  <p:spPr><a:xfrm><a:off x="{x}" y="{cap_y}"/><a:ext cx="{cx}" cy="{cap_h}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:noFill/></p:spPr>
  <p:txBody><a:bodyPr wrap="square"/><a:lstStyle/><a:p><a:pPr algn="ctr"/><a:r><a:rPr lang="zh-CN" sz="1200"><a:solidFill><a:srgbClr val="575F72"/></a:solidFill></a:rPr><a:t>{}</a:t></a:r></a:p></p:txBody>
</p:sp>"#,
                                xml_escape(cap)
                            ));
                        }
                    } else {
                        let label = caption.as_deref().unwrap_or(src);
                        let paras = render_pptx_paragraphs(&format!("[图片] {label}"), 1.0);
                        shapes_xml.push_str(&format!(
                            r#"<p:sp>
  <p:nvSpPr><p:cNvPr id="{sid}" name="Image {sid}"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr>
  <p:spPr>
    <a:xfrm><a:off x="{x}" y="{y}"/><a:ext cx="{cx}" cy="{cy}"/></a:xfrm>
    <a:prstGeom prst="roundRect"><a:avLst/></a:prstGeom>
    <a:solidFill><a:srgbClr val="EEF2F9"/></a:solidFill>
  </p:spPr>
  <p:txBody><a:bodyPr wrap="square"/><a:lstStyle/>{paras}</p:txBody>
</p:sp>"#
                        ));
                    }
                }
            }
        }

        // Slide Footer (Deck title + Page number)
        let footer_id = next_shape_id;
        shapes_xml.push_str(&format!(
            r#"<p:sp>
  <p:nvSpPr><p:cNvPr id="{footer_id}" name="Footer"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr>
  <p:spPr><a:xfrm><a:off x="457200" y="6477000"/><a:ext cx="11277600" cy="280000"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:noFill/></p:spPr>
  <p:txBody><a:bodyPr/><a:lstStyle/><a:p><a:r><a:rPr lang="zh-CN" sz="1050"><a:solidFill><a:srgbClr val="7A8294"/></a:solidFill></a:rPr><a:t>{}    ·    {:02} / {:02}</a:t></a:r></a:p></p:txBody>
</p:sp>"#,
            xml_escape(&deck.title),
            slide_num,
            total_slides
        ));

        // Optional real OOXML Speaker Notes (`ppt/notesSlides/notesSlideN.xml`)
        if let Some(notes_txt) = frame.notes.as_deref().filter(|s| !s.trim().is_empty()) {
            let notes_rel_id = format!("rId{next_rel_id}");
            slide_rels_xml.push_str(&format!(
                r#"<Relationship Id="{notes_rel_id}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/notesSlide" Target="../notesSlides/notesSlide{slide_num}.xml"/>"#
            ));
            let notes_xml = format!(
                r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:notes xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">
  <p:cSld><p:spTree>
    <p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>
    <p:grpSpPr/>
    <p:sp>
      <p:nvSpPr><p:cNvPr id="2" name="Notes Placeholder"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr><p:ph type="body" idx="1"/></p:nvPr></p:nvSpPr>
      <p:spPr><a:xfrm><a:off x="685800" y="1143000"/><a:ext cx="5486400" cy="5029200"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr>
      <p:txBody><a:bodyPr/><a:lstStyle/><a:p><a:r><a:rPr lang="zh-CN" sz="1200"/><a:t>{}</a:t></a:r></a:p></p:txBody>
    </p:sp>
  </p:spTree></p:cSld>
</p:notes>"#,
                xml_escape(notes_txt)
            );
            zip.start_file(format!("ppt/notesSlides/notesSlide{slide_num}.xml"), opts)?;
            zip.write_all(notes_xml.as_bytes())?;
            zip.start_file(format!("ppt/notesSlides/_rels/notesSlide{slide_num}.xml.rels"), opts)?;
            zip.write_all(
                format!(
                    r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="../slides/slide{slide_num}.xml"/>
</Relationships>"#
                )
                .as_bytes(),
            )?;
        }

        let slide_xml = format!(
            r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:sld xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">
  <p:cSld>
    <p:bg><p:bgPr><a:solidFill><a:srgbClr val="FAF9F6"/></a:solidFill><a:effectLst/></p:bgPr></p:bg>
    <p:spTree>
      <p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>
      <p:grpSpPr/>
      {shapes_xml}
    </p:spTree>
  </p:cSld>
</p:sld>"#
        );
        zip.start_file(format!("ppt/slides/slide{slide_num}.xml"), opts)?;
        zip.write_all(slide_xml.as_bytes())?;

        zip.start_file(format!("ppt/slides/_rels/slide{slide_num}.xml.rels"), opts)?;
        zip.write_all(
            format!(
                r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  {slide_rels_xml}
</Relationships>"#
            )
            .as_bytes(),
        )?;
    }

    zip.finish()?;
    Ok(buf.into_inner())
}

fn resolve_embeddable_image(
    src: &str,
    workspace_root: Option<&Path>,
) -> Option<(&'static str, Vec<u8>)> {
    let trimmed = src.trim();
    if let Some(rest) = trimmed.strip_prefix("data:image/") {
        let (mime_part, b64) = rest.split_once(";base64,")?;
        let ext = match mime_part.to_ascii_lowercase().as_str() {
            "jpeg" | "jpg" => "jpg",
            "gif" => "gif",
            _ => "png",
        };
        let bytes = base64::engine::general_purpose::STANDARD.decode(b64.trim()).ok()?;
        return Some((ext, bytes));
    }
    // No workspace root means no local filesystem access at all (only inline data URLs).
    let root = workspace_root?.canonicalize().ok()?;
    let resolved = kernel_vault::paths::confine_existing_file(&root, trimmed)?;
    let ext = match resolved
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or("")
        .to_ascii_lowercase()
        .as_str()
    {
        "jpg" | "jpeg" => "jpg",
        "gif" => "gif",
        "png" => "png",
        _ => return None,
    };
    let bytes = std::fs::read(&resolved).ok()?;
    Some((ext, bytes))
}

fn render_pptx_paragraphs(md: &str, font_scale: f32) -> String {
    let scale = font_scale.clamp(0.7, 1.5);
    let mut out = String::new();
    for line in md.lines() {
        let trimmed = line.trim();
        if trimmed.is_empty() {
            continue;
        }
        let (base_size, bold, bullet, text) = if let Some(rest) = trimmed.strip_prefix("# ") {
            (2800.0, true, false, rest)
        } else if let Some(rest) = trimmed.strip_prefix("## ") {
            (2200.0, true, false, rest)
        } else if let Some(rest) = trimmed.strip_prefix("### ") {
            (1800.0, true, false, rest)
        } else if let Some(rest) = trimmed.strip_prefix("- ") {
            (1500.0, false, true, rest)
        } else {
            (1500.0, false, false, trimmed)
        };
        let size = (base_size * scale).round() as i32;
        let clean_text = text.replace("**", "");
        let b_attr = if bold { r#" b="1""# } else { "" };
        let prefix = if bullet { "• " } else { "" };
        out.push_str(&format!(
            r#"<a:p><a:pPr spcAft="90000"/><a:r><a:rPr lang="zh-CN" sz="{size}"{b_attr}><a:solidFill><a:srgbClr val="1C1B1F"/></a:solidFill></a:rPr><a:t>{prefix}{}</a:t></a:r></a:p>"#,
            xml_escape(&clean_text)
        ));
    }
    if out.is_empty() {
        out.push_str("<a:p/>");
    }
    out
}

/// Pure-Rust standard `.xmind` ZIP exporter (`content.json` + `metadata.json` + `manifest.json`).
pub fn export_mindmap_xmind(doc: &MindmapDoc) -> Result<Vec<u8>, ExportError> {
    fn to_xmind_topic(node: &MindmapNode) -> Value {
        let mut obj = json!({
            "id": node.id,
            "title": node.text
        });
        if let Some(note) = &node.note {
            obj["notes"] = json!({ "plain": { "content": note } });
        }
        if !node.children.is_empty() {
            obj["children"] = json!({
                "attached": node.children.iter().map(to_xmind_topic).collect::<Vec<_>>()
            });
        }
        obj
    }

    let content = json!([{
        "id": doc.id,
        "class": "sheet",
        "title": doc.title,
        "rootTopic": to_xmind_topic(&doc.root)
    }]);
    let metadata = json!({
        "creator": { "name": "鲸鲸大学堂", "version": "0.1.0" }
    });
    let manifest = json!({
        "file-entries": {
            "content.json": {},
            "metadata.json": {}
        }
    });

    let mut buf = Cursor::new(Vec::new());
    let mut zip = ZipWriter::new(&mut buf);
    let opts = SimpleFileOptions::default().compression_method(zip::CompressionMethod::Deflated);

    zip.start_file("content.json", opts)?;
    zip.write_all(serde_json::to_string_pretty(&content)?.as_bytes())?;
    zip.start_file("metadata.json", opts)?;
    zip.write_all(serde_json::to_string_pretty(&metadata)?.as_bytes())?;
    zip.start_file("manifest.json", opts)?;
    zip.write_all(serde_json::to_string_pretty(&manifest)?.as_bytes())?;

    zip.finish()?;
    Ok(buf.into_inner())
}

/// Pure-Rust FreeMind `.mm` XML exporter.
pub fn export_mindmap_freemind(doc: &MindmapDoc) -> String {
    fn render_node(node: &MindmapNode, depth: usize, out: &mut String) {
        let indent = "  ".repeat(depth);
        out.push_str(&format!(
            "{indent}<node ID=\"{}\" TEXT=\"{}\">\n",
            xml_escape(&node.id),
            xml_escape(&node.text)
        ));
        if let Some(note) = &node.note {
            out.push_str(&format!(
                "{indent}  <richcontent TYPE=\"NOTE\"><html><body><p>{}</p></body></html></richcontent>\n",
                xml_escape(note)
            ));
        }
        for c in &node.children {
            render_node(c, depth + 1, out);
        }
        out.push_str(&format!("{indent}</node>\n"));
    }

    let mut out = String::from("<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n<map version=\"1.0.1\">\n");
    render_node(&doc.root, 1, &mut out);
    out.push_str("</map>\n");
    out
}

/// Pure-Rust `.excalidraw` v2 JSON exporter for the spatial canvas & flowchart.
pub fn export_canvas_excalidraw(doc: &CanvasDocument) -> Result<String, ExportError> {
    let mut elements: Vec<Value> = Vec::new();
    for card in &doc.cards {
        let rect_id = format!("rect-{}", card.id);
        let text_id = format!("text-{}", card.id);
        let stroke = match card.digestion {
            DigestionState::Internalized => "#3D7A5A",
            DigestionState::AiDraft => "#D99B26",
        };
        elements.push(json!({
            "id": rect_id,
            "type": "rectangle",
            "x": card.x,
            "y": card.y,
            "width": card.width,
            "height": card.height,
            "strokeColor": stroke,
            "backgroundColor": "#ffffff",
            "fillStyle": "solid",
            "strokeWidth": 2,
            "roundness": { "type": 3 },
            "boundElements": [{ "id": text_id, "type": "text" }]
        }));
        elements.push(json!({
            "id": text_id,
            "type": "text",
            "x": card.x + 16.0,
            "y": card.y + 16.0,
            "width": card.width - 32.0,
            "height": card.height - 32.0,
            "text": format!("{}\n\n{}", card.title, card.markdown),
            "fontSize": 16,
            "fontFamily": 1,
            "strokeColor": "#1e1e1e",
            "containerId": rect_id
        }));
    }

    for edge in &doc.edges {
        if let (Some(src), Some(dst)) = (
            doc.cards.iter().find(|c| c.id == edge.source),
            doc.cards.iter().find(|c| c.id == edge.target),
        ) {
            let sx = src.x + src.width;
            let sy = src.y + src.height / 2.0;
            let dx = dst.x - sx;
            let dy = (dst.y + dst.height / 2.0) - sy;
            elements.push(json!({
                "id": edge.id,
                "type": "arrow",
                "x": sx,
                "y": sy,
                "width": dx.abs(),
                "height": dy.abs(),
                "strokeColor": "#365899",
                "strokeWidth": 2,
                "points": [[0, 0], [dx, dy]],
                "endArrowhead": "arrow"
            }));
        }
    }

    let payload = json!({
        "type": "excalidraw",
        "version": 2,
        "source": "https://jingjing-academy.local",
        "elements": elements,
        "appState": { "viewBackgroundColor": "#faf9f6" }
    });
    Ok(serde_json::to_string_pretty(&payload)?)
}

/// Pure-Rust standalone `.svg` exporter for the spatial canvas.
pub fn export_canvas_svg(doc: &CanvasDocument) -> String {
    let max_x = doc
        .cards
        .iter()
        .map(|c| c.x + c.width + 80.0)
        .fold(1200.0_f64, f64::max);
    let max_y = doc
        .cards
        .iter()
        .map(|c| c.y + c.height + 80.0)
        .fold(800.0_f64, f64::max);

    let mut svg = format!(
        r##"<svg xmlns="http://www.w3.org/2000/svg" width="{max_x}" height="{max_y}" viewBox="0 0 {max_x} {max_y}">
  <rect width="100%" height="100%" fill="#FAF9F6"/>
  <defs><marker id="arrow" markerWidth="10" markerHeight="10" refX="8" refY="3" orient="auto"><path d="M0,0 L0,6 L9,3 z" fill="#365899"/></marker></defs>
"##
    );

    for edge in &doc.edges {
        if let (Some(s), Some(t)) = (
            doc.cards.iter().find(|c| c.id == edge.source),
            doc.cards.iter().find(|c| c.id == edge.target),
        ) {
            let x1 = s.x + s.width;
            let y1 = s.y + s.height / 2.0;
            let x2 = t.x;
            let y2 = t.y + t.height / 2.0;
            svg.push_str(&format!(
                r##"  <line x1="{x1}" y1="{y1}" x2="{x2}" y2="{y2}" stroke="#365899" stroke-width="2" marker-end="url(#arrow)"/>
"##
            ));
        }
    }

    for c in &doc.cards {
        let accent = match c.digestion {
            DigestionState::Internalized => "#3D7A5A",
            DigestionState::AiDraft => "#D99B26",
        };
        svg.push_str(&format!(
            r##"  <g transform="translate({}, {})">
    <rect width="{}" height="{}" rx="16" fill="#FFFFFF" stroke="#E0E0DC" stroke-width="1.5"/>
    <rect x="0" y="12" width="4" height="{}" rx="2" fill="{accent}"/>
    <text x="20" y="34" font-family="sans-serif" font-size="16" font-weight="600" fill="#1C1B1F">{}</text>
  </g>
"##,
            c.x,
            c.y,
            c.width,
            c.height,
            (c.height - 24.0).max(20.0),
            xml_escape(&c.title)
        ));
    }

    svg.push_str("</svg>\n");
    svg
}

/// Pure-Rust Mermaid `.mmd` flowchart + mindmap exporter.
pub fn export_canvas_mermaid(doc: &CanvasDocument) -> String {
    let mut out = String::from("flowchart LR\n");
    fn safe_mermaid_id(raw: &str) -> String {
        let cleaned: String = raw
            .chars()
            .map(|c| if c.is_ascii_alphanumeric() || c == '_' { c } else { '_' })
            .collect();
        format!("n_{cleaned}")
    }
    fn safe_mermaid_label(raw: &str) -> String {
        raw.replace(['\r', '\n', '\t'], " ")
            .replace('&', "&amp;")
            .replace('"', "&quot;")
            .replace('\'', "&#39;")
            .replace('<', "&lt;")
            .replace('>', "&gt;")
            .replace('[', "&#91;")
            .replace(']', "&#93;")
            .replace(['`', '|'], " ")
            .split_whitespace()
            .collect::<Vec<_>>()
            .join(" ")
    }
    for c in &doc.cards {
        let safe_id = safe_mermaid_id(&c.id);
        let safe_title = safe_mermaid_label(&c.title);
        out.push_str(&format!("  {safe_id}[\"{safe_title}\"]\n"));
    }
    for e in &doc.edges {
        let s = safe_mermaid_id(&e.source);
        let t = safe_mermaid_id(&e.target);
        if let Some(lbl) = &e.label {
            out.push_str(&format!("  {s} -->|\"{}\"| {t}\n", safe_mermaid_label(lbl)));
        } else {
            out.push_str(&format!("  {s} --> {t}\n"));
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Read;

    #[test]
    fn exports_valid_pptx_xmind_mm_excalidraw_svg_mmd() {
        let doc = build_sample_transformer_notebook();

        // PPTX zip integrity check
        let pptx_bytes = export_slide_deck_pptx(&doc.slide_deck).unwrap();
        let mut archive = zip::ZipArchive::new(Cursor::new(pptx_bytes)).unwrap();
        assert!(archive.by_name("[Content_Types].xml").is_ok());
        let mut slide1 = String::new();
        archive
            .by_name("ppt/slides/slide1.xml")
            .unwrap()
            .read_to_string(&mut slide1)
            .unwrap();
        assert!(slide1.contains("多头注意力"));
        assert!(slide1.contains("<a:tbl>"));

        // XMind zip integrity check
        let xmind_bytes = export_mindmap_xmind(&doc.mindmap).unwrap();
        let mut xarchive = zip::ZipArchive::new(Cursor::new(xmind_bytes)).unwrap();
        let mut xcontent = String::new();
        xarchive
            .by_name("content.json")
            .unwrap()
            .read_to_string(&mut xcontent)
            .unwrap();
        assert!(xcontent.contains("Transformer"));

        // FreeMind XML
        let mm = export_mindmap_freemind(&doc.mindmap);
        assert!(mm.contains("<map version=\"1.0.1\">"));

        // Excalidraw JSON
        let exc = export_canvas_excalidraw(&doc).unwrap();
        assert!(exc.contains("\"type\": \"excalidraw\""));

        // SVG & Mermaid
        assert!(export_canvas_svg(&doc).contains("<svg"));
        assert!(export_canvas_mermaid(&doc).contains("flowchart LR"));
    }

    #[test]
    fn pptx_only_embeds_images_confined_to_the_notebook_workspace() {
        let stamp = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let root = std::env::temp_dir().join(format!(
            "jj-export-confine-{}-{stamp}",
            std::process::id()
        ));
        let workspace = root.join("vault").join("notebooks").join("nb-test");
        std::fs::create_dir_all(workspace.join("pics")).unwrap();
        let inside = workspace.join("inside.png");
        std::fs::write(&inside, b"INSIDE-PNG").unwrap();
        let relative = workspace.join("pics").join("rel.png");
        std::fs::write(&relative, b"RELATIVE-PNG").unwrap();
        let outside_abs = root.join("host-secret.png");
        std::fs::write(&outside_abs, b"TOP-SECRET-ABS").unwrap();
        let outside_parent = workspace.parent().unwrap().join("secret.png");
        std::fs::write(&outside_parent, b"TOP-SECRET-REL").unwrap();

        let block = |id: &str, src: String| SlideBlock {
            id: id.into(),
            x: 0.0,
            y: 0.0,
            width: 100.0,
            height: 100.0,
            reveal_order: 0,
            reveal_effect: None,
            font_scale: None,
            content: SlideBlockContent::Image {
                src,
                caption: Some(id.into()),
            },
        };
        let deck = SlideDeck {
            id: "deck-confine".into(),
            title: "confine".into(),
            frames: vec![SlideFrame {
                id: "frame-confine".into(),
                title: "confine".into(),
                blocks: vec![
                    block("inside", inside.to_string_lossy().into_owned()),
                    block("relative", "pics/rel.png".into()),
                    block("outside-abs", outside_abs.to_string_lossy().into_owned()),
                    block("outside-rel", "../secret.png".into()),
                ],
                notes: None,
            }],
        };

        let bytes = export_slide_deck_pptx_within(&deck, Some(&workspace)).unwrap();
        let mut archive = zip::ZipArchive::new(Cursor::new(bytes)).unwrap();
        let media: Vec<String> = archive
            .file_names()
            .filter(|name| name.starts_with("ppt/media/"))
            .map(String::from)
            .collect();
        assert_eq!(media.len(), 2, "only workspace images may be embedded: {media:?}");
        let mut first = Vec::new();
        archive
            .by_name("ppt/media/image1.png")
            .unwrap()
            .read_to_end(&mut first)
            .unwrap();
        let mut second = Vec::new();
        archive
            .by_name("ppt/media/image2.png")
            .unwrap()
            .read_to_end(&mut second)
            .unwrap();
        assert_eq!(first, b"INSIDE-PNG");
        assert_eq!(second, b"RELATIVE-PNG");

        // Without a workspace root there is no local-file access at all.
        let bytes = export_slide_deck_pptx(&deck).unwrap();
        let archive = zip::ZipArchive::new(Cursor::new(bytes)).unwrap();
        assert_eq!(
            archive
                .file_names()
                .filter(|name| name.starts_with("ppt/media/"))
                .count(),
            0
        );
        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn xml_escape_strips_illegal_controls_and_mermaid_labels_cannot_inject_lines() {
        let escaped = xml_escape("合法\t换行\n回车\r坏\u{000b}\u{000c}\u{0000}\u{0001}结束");
        assert_eq!(escaped, "合法\t换行\n回车\r坏结束");
        assert!(!escaped.chars().any(|c| (c as u32) < 0x20 && !matches!(c, '\t' | '\n' | '\r')));
        assert_eq!(xml_escape("a < b & c > \"d\""), "a &lt; b &amp; c &gt; &quot;d&quot;");

        let mut doc = build_sample_transformer_notebook();
        doc.cards[0].id = "end-->click evil\n".into();
        doc.cards[0].title = "恶意]\nclick A \"http://evil\"\n<style>bad</style>".into();
        let mmd = export_canvas_mermaid(&doc);
        assert!(mmd.lines().all(|line| line == "flowchart LR"
            || line.starts_with("  n_")
            || !line.trim().is_empty()));
        assert!(mmd.contains("n_end___click_evil_"));
        assert!(!mmd.contains("\nclick "));
        assert!(!mmd.contains("<style>"));
        assert!(mmd.contains("&lt;style&gt;"));
    }
}
