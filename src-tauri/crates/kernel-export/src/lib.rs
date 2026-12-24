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
            hidden: false,
            animations: None,
            transition: None,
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
  <Default Extension="webp" ContentType="image/webp"/>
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
    let dark = deck.theme.as_deref() == Some("dark");
    let paper = match deck.theme.as_deref() {
        Some("dark") => "131722",
        Some("academic") => "F4F7FC",
        _ => "FAF9F6",
    };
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
            let hidden = if block.hidden { r#" hidden="1""# } else { "" };
            let x = px_to_emu_x(block.x);
            let y = px_to_emu_y(block.y);
            let cx = px_to_emu_x(block.width).max(914_400);
            let cy = px_to_emu_y(block.height).max(457_200);
            let sid = next_shape_id;
            next_shape_id += 1;

            match &block.content {
                SlideBlockContent::Text { markdown } => {
                    let is_header = markdown.trim_start().starts_with("# ") && markdown.lines().count() <= 3;
                    let default_style = SlideBlockStyle::default();
                    let style = block.style.as_ref().unwrap_or(&default_style);
                    let number;
                    let markdown = if style.page_number == Some(true) {
                        number = slide_num.to_string();
                        &number
                    } else { markdown };
                    let paras = styled_paragraphs(markdown, block.font_scale.unwrap_or(1.0), style, dark);
                    let (geom, fill_and_ln) = pptx_box(style, dark, is_header && block.style.is_none());
                    let direction = if style.vertical == Some(true) { "eaVert" } else { "horz" };
                    shapes_xml.push_str(&format!(
                        r#"<p:sp>
  <p:nvSpPr><p:cNvPr id="{sid}"{hidden} name="Text {sid}"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr>
  <p:spPr><a:xfrm><a:off x="{x}" y="{y}"/><a:ext cx="{cx}" cy="{cy}"/></a:xfrm><a:prstGeom prst="{geom}"><a:avLst/></a:prstGeom>{fill_and_ln}</p:spPr>
  <p:txBody><a:bodyPr vert="{direction}" wrap="square" lIns="160000" tIns="120000" rIns="160000" bIns="120000"/><a:lstStyle/>{paras}</p:txBody>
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
  <p:nvSpPr><p:cNvPr id="{sid}"{hidden} name="Callout {sid}"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr>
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
                    // OOXML tables require every row (including the header
                    // row) to have exactly one <a:tc> per grid column. Empty
                    // headers used to emit <a:tr></a:tr>, which PowerPoint
                    // reports as corrupt. Keep an empty styled header cell.
                    for hi in 0..cols {
                        let h = headers.get(hi).map(String::as_str).unwrap_or("");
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
  <p:nvGraphicFramePr><p:cNvPr id="{sid}"{hidden} name="Table {sid}"/><p:cNvGraphicFramePr><a:graphicFrameLocks noGrp="1"/></p:cNvGraphicFramePr><p:nvPr/></p:nvGraphicFramePr>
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
  <p:nvPicPr><p:cNvPr id="{sid}"{hidden} name="Picture {sid}" descr="{descr}"/><p:cNvPicPr><a:picLocks noChangeAspect="1"/></p:cNvPicPr><p:nvPr/></p:nvPicPr>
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
  <p:nvSpPr><p:cNvPr id="{cap_id}"{hidden} name="Caption {cap_id}"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr>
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
  <p:nvSpPr><p:cNvPr id="{sid}"{hidden} name="Image {sid}"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr>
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

        let visibility = if frame.hidden { r#" show="0""# } else { "" };
        let slide_xml = format!(
            r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:sld{visibility} xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">
  <p:cSld>
    <p:bg><p:bgPr><a:solidFill><a:srgbClr val="{paper}"/></a:solidFill><a:effectLst/></p:bgPr></p:bg>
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
            "png" => "png",
            "webp" => "webp",
            // Never label arbitrary SVG/other image bytes as PNG. Unsupported
            // inline images fall back to the text placeholder path instead.
            _ => return None,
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
        "webp" => "webp",
        _ => return None,
    };
    let bytes = std::fs::read(&resolved).ok()?;
    Some((ext, bytes))
}

// Only literal DrawingML presets and colors can enter the exported XML.
fn slide_colors(tone: Option<&str>, dark: bool) -> (&'static str, &'static str, &'static str) {
    match (tone, dark) {
        (Some("amber"), false) => ("FDF5E6", "D99B26", "805700"),
        (Some("cobalt"), false) => ("EAF1FC", "365899", "1F3D7A"),
        (Some("emerald"), false) => ("E9F7EF", "2E8B57", "185A37"),
        (Some("rose"), false) => ("FDECEF", "D6455D", "8F1D32"),
        (Some("amber"), true) => ("302922", "D99B26", "F6C76B"),
        (Some("cobalt"), true) => ("1E2941", "80ADFF", "9BC0FF"),
        (Some("emerald"), true) => ("18312E", "34D399", "6EE7B7"),
        (Some("rose"), true) => ("35202C", "FB7185", "FDA4AF"),
        (_, true) => ("1C2130", "9BA6BC", "EEF2FA"),
        (_, false) => ("FFFFFF", "5D6475", "1C1B1F"),
    }
}

fn pptx_box(style: &SlideBlockStyle, dark: bool, header: bool) -> (&'static str, String) {
    let geom = match style.shape.as_deref() {
        Some("rect") => "rect",
        Some("ellipse") => "ellipse",
        Some("triangle") => "triangle",
        Some("diamond") => "diamond",
        Some("rightArrow") => "rightArrow",
        Some("line" | "arrow") => "line",
        Some("bentConnector3") => "bentConnector3",
        Some("arc") => "arc",
        Some("wave") => "wave",
        Some("bracePair") => "bracePair",
        _ if style.rounded == Some(false) => "rect",
        _ => "roundRect",
    };
    let (bg, border, _) = slide_colors(style.tone.as_deref(), dark);
    let stroke = matches!(geom, "line" | "bentConnector3" | "arc" | "wave" | "bracePair");
    let paint = |show: bool, color: &str| if show {
        format!(r#"<a:solidFill><a:srgbClr val="{color}"/></a:solidFill>"#)
    } else {
        "<a:noFill/>".into()
    };
    let fill = paint(!stroke && style.fill.unwrap_or(!header), bg);
    let line = paint(stroke || style.border.unwrap_or(!header),
        if !dark && style.border.is_none() && style.tone.is_none() { "E2E6EE" } else { border });
    let end = if style.shape.as_deref() == Some("arrow") { r#"<a:tailEnd type="triangle"/>"# } else { "" };
    (geom, format!(r#"{fill}<a:ln w="19050">{line}{end}</a:ln>"#))
}

fn render_pptx_paragraphs(md: &str, font_scale: f32) -> String {
    styled_paragraphs(md, font_scale, &SlideBlockStyle::default(), false)
}

fn push_slide_run(out: &mut String, shown: &str, size: i32, style: &SlideBlockStyle, dark: bool) {
    let b_attr = if style.bold == Some(true) { r#" b="1""# } else { "" };
    let (_, _, ink) = slide_colors(style.ink.as_deref(), dark);
    let mut attrs = String::new();
    if style.italic == Some(true) { attrs.push_str(r#" i="1""#); }
    if style.underline == Some(true) { attrs.push_str(r#" u="sng""#); }
    if style.strike == Some(true) { attrs.push_str(r#" strike="sngStrike""#); }
    let mut extras = String::new();
    if style.shadow == Some(true) {
        extras.push_str(r#"<a:effectLst><a:outerShdw blurRad="22000" dist="21000" dir="2700000"><a:srgbClr val="000000"><a:alpha val="35000"/></a:srgbClr></a:outerShdw></a:effectLst>"#);
    }
    if let Some(tone) = style.highlight.as_deref() {
        let (highlight, _, _) = slide_colors(Some(tone), dark);
        extras.push_str(&format!(r#"<a:highlight><a:srgbClr val="{highlight}"/></a:highlight>"#));
    }
    if let Some(font) = style.font.as_deref() {
        let face = match font { "kai" => "KaiTi", "serif" => "SimSun", "mono" => "Consolas", _ => "Microsoft YaHei" };
        extras.push_str(&format!(r#"<a:latin typeface="{face}"/><a:ea typeface="{face}"/>"#));
    }
    out.push_str(&format!(
        r#"<a:r><a:rPr lang="zh-CN" sz="{size}"{b_attr}{attrs}><a:solidFill><a:srgbClr val="{ink}"/></a:solidFill>{extras}</a:rPr><a:t>{shown}</a:t></a:r>"#,
    ));
}

// Split only paired, known inline markers. Preserve code, formulas, and x**2 powers.
fn slide_runs<'a>(text: &'a str, style: &SlideBlockStyle, depth: usize, size: Option<u16>, out: &mut Vec<(&'a str, SlideBlockStyle, Option<u16>)>) {
    if depth >= 8 {
        out.push((text, style.clone(), size));
        return;
    }
    let mut start = 0;
    let mut skip = 0;
    for (pos, ch) in text.char_indices() {
        if pos < skip { continue; }
        let rest = &text[pos..];
        if matches!(ch, '$' | '\u{60}') {
            if let Some(end) = rest[1..].find(ch) { skip = pos + end + 2; }
            continue;
        }
        if !matches!(ch, '*' | '+' | '~' | '=' | '[') { continue; }
        let mut next = style.clone();
        let mut inner_size = size;
        let (open, close) = if rest.starts_with("**") {
            skip = pos + 2;
            if text[..pos].ends_with(|c: char| c.is_alphanumeric())
                && rest[2..].starts_with(|c: char| c.is_ascii()) { continue; }
            next.bold = Some(true);
            ("**", "**")
        } else if ch == '*' && !text[..pos].ends_with(|c: char| c.is_ascii_alphanumeric()) {
            next.italic = Some(true);
            ("*", "*")
        } else if rest.starts_with("++") {
            next.underline = Some(true);
            ("++", "++")
        } else if rest.starts_with("~~") {
            next.strike = Some(true);
            ("~~", "~~")
        } else if rest.starts_with("==") {
            next.highlight = Some("amber".into());
            ("==", "==")
        } else if rest.starts_with("[font=") || rest.starts_with("[size=") {
            let Some((prefix, _)) = rest.split_once(']') else { continue };
            let value = &prefix[6..];
            let close = if rest.starts_with("[font=") {
                if !matches!(value, "sans" | "serif" | "kai" | "mono") { continue; }
                next.font = Some(value.to_owned());
                "[/font]"
            } else {
                let Ok(n @ 8..=200) = value.parse::<u16>() else { continue };
                inner_size = Some(n);
                "[/size]"
            };
            (&rest[..prefix.len()+1], close)
        } else if rest.starts_with("[ink=") || rest.starts_with("[highlight=") {
            let Some((prefix, _)) = rest.split_once(']') else { continue };
            let tone = prefix.split_once('=').unwrap().1;
            if !matches!(tone, "amber" | "cobalt" | "emerald" | "rose") { continue; }
            let close = if rest.starts_with("[ink=") {
                next.ink = Some(tone.to_string());
                "[/ink]"
            } else {
                next.highlight = Some(tone.to_string());
                "[/highlight]"
            };
            (&rest[..prefix.len()+1], close)
        } else {
            continue;
        };
        let body = &rest[open.len()..];
        let Some(end) = body.find(close) else { continue };
        let inner = &body[..end];
        if inner.trim().is_empty() || (!open.starts_with('[') && inner.trim() != inner) { continue; }
        if start < pos { out.push((&text[start..pos], style.clone(), size)); }
        slide_runs(inner, &next, depth + 1, inner_size, out);
        start = pos + open.len() + end + close.len();
        skip = start;
    }
    if start < text.len() { out.push((&text[start..], style.clone(), size)); }
}

fn styled_paragraphs(md: &str, font_scale: f32, style: &SlideBlockStyle, dark: bool) -> String {
    let scale = font_scale.clamp(0.32, 8.0);
    let mut out = String::new();
    let mut base = style.clone();
    let ranges = base.runs.take().unwrap_or_default();
    let mut offset = 0;
    let mut index = 0;
    for raw in md.split_inclusive('\n') {
        let line = raw.trim_end_matches(['\r', '\n']);
        let line_start = offset;
        offset += raw.encode_utf16().count();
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
        let paragraph = ranges.iter().skip(index).find(|r| r.start < offset && r.end > line_start);
        let align = match paragraph.and_then(|r| r.align.as_deref()).or(style.align.as_deref()) {
            Some("center") => "ctr",
            Some("right") => "r",
            Some("justify") => "just",
            Some("distribute") => "dist",
            _ => "l",
        };
        let margin = u32::from(paragraph.and_then(|r| r.indent).or(style.indent).unwrap_or(0).min(8)) * 190_500;
        let size = (base_size * scale).round() as i32;
        let prefix = if bullet { "• " } else { "" };
        out.push_str(&format!(r#"<a:p><a:pPr algn="{align}" marL="{margin}"/>"#));
        let mut line_style = base.clone();
        line_style.bold = Some(bold || style.bold == Some(true));
        let mut runs = Vec::new();
        slide_runs(text, &line_style, 0, None, &mut runs);
        // Markdown parsing returns slices of this line. Count skipped markup in
        // UTF-16 too, so an emoji or ** before a selection does not shift it.
        let mut previous = 0;
        let mut position = line_start;
        let mut bullet_prefix = prefix;
        for (run_text, run_style, tag_size) in runs {
            let byte = run_text.as_ptr() as usize - line.as_ptr() as usize;
            position += line[previous..byte].encode_utf16().count();
            previous = byte + run_text.len();
            let mut part = 0;
            for (i, ch) in run_text.char_indices() {
                while index < ranges.len() && ranges[index].end <= position { index += 1; }
                let next = ranges.get(index);
                let active = next.filter(|r| r.start <= position);
                position += ch.len_utf16();
                let end = i + ch.len_utf8();
                if end < run_text.len() && next.is_none_or(|r| position < if active.is_some() { r.end } else { r.start }) {
                    continue;
                }
                let mut format = run_style.clone();
                let mut local_size = tag_size.map_or(size, |n| (base_size * f32::from(n) / 25.0).round() as i32);
                if let Some(r) = active {
                    if let Some(n) = r.size { local_size = (base_size * f32::from(n.clamp(8, 200)) / 25.0).round() as i32; }
                    if r.font.is_some() { format.font.clone_from(&r.font); }
                    if r.ink.is_some() { format.ink.clone_from(&r.ink); }
                    if r.highlight.is_some() { format.highlight.clone_from(&r.highlight); }
                    format.bold = r.bold.or(format.bold);
                    format.italic = r.italic.or(format.italic);
                    format.underline = r.underline.or(format.underline);
                    format.strike = r.strike.or(format.strike);
                    format.shadow = r.shadow.or(format.shadow);
                }
                let shown = format!("{}{}", bullet_prefix, xml_escape(&run_text[part..end]));
                push_slide_run(&mut out, &shown, local_size, &format, dark);
                bullet_prefix = "";
                part = end;
            }
        }
        out.push_str("</a:p>");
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
    // Preserve the historical positive-canvas minimum, but also include cards
    // placed on negative world coordinates. A 0..max viewBox used to clip every
    // negative-x/y card (and edges to it) out of the exported file.
    let mut min_x = 0.0_f64;
    let mut min_y = 0.0_f64;
    let mut max_x = 1200.0_f64;
    let mut max_y = 800.0_f64;
    for c in &doc.cards {
        min_x = min_x.min(c.x - 80.0);
        min_y = min_y.min(c.y - 80.0);
        max_x = max_x.max(c.x + c.width + 80.0);
        max_y = max_y.max(c.y + c.height + 80.0);
    }
    let width = (max_x - min_x).max(1.0);
    let height = (max_y - min_y).max(1.0);

    let mut svg = format!(
        r##"<svg xmlns="http://www.w3.org/2000/svg" width="{width}" height="{height}" viewBox="{min_x} {min_y} {width} {height}">
  <rect x="{min_x}" y="{min_y}" width="{width}" height="{height}" fill="#FAF9F6"/>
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
"##,
            c.x,
            c.y,
            c.width,
            c.height,
            (c.height - 24.0).max(20.0),
            xml_escape(&c.title)
        ));
        // Keep a readable, bounded plain-text preview of the card body. The
        // old exporter emitted only the title, so concept/formula content was
        // completely absent from standalone SVG exports.
        let max_chars = (((c.width - 40.0) / 13.0).floor() as isize).clamp(6, 80) as usize;
        let max_lines = (((c.height - 56.0) / 19.0).floor() as isize).max(0) as usize;
        let mut body_lines: Vec<String> = Vec::new();
        for raw in c.markdown.lines() {
            let trimmed = raw.trim();
            if trimmed.is_empty() || trimmed.starts_with("```") || trimmed.starts_with("~~~") {
                continue;
            }
            let unheaded = trimmed.trim_start_matches('#').trim_start_matches('>').trim();
            let plain = unheaded.strip_prefix("- ").map(str::trim).unwrap_or(unheaded);
            let chars: Vec<char> = plain.chars().collect();
            if chars.is_empty() {
                continue;
            }
            for chunk in chars.chunks(max_chars) {
                body_lines.push(chunk.iter().collect());
            }
        }
        if body_lines.len() > max_lines {
            body_lines.truncate(max_lines);
            if let Some(last) = body_lines.last_mut() {
                last.push('…');
            }
        }
        for (line_index, line) in body_lines.iter().enumerate() {
            let y = 59.0 + (line_index as f64) * 19.0;
            svg.push_str(&format!(
                r##"    <text x="20" y="{y}" font-family="sans-serif" font-size="13" fill="#3F4552">{}</text>
"##,
                xml_escape(line)
            ));
        }
        svg.push_str("  </g>\n");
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
        // IDs already in the Mermaid alphabet are injective after prefixing.
        // Anything rewritten (notably every non-ASCII/Chinese card id) gets a
        // stable raw-byte fingerprint too; otherwise 卡片甲 and 卡片乙 both
        // collapsed to n____ and merged/collided in the exported diagram.
        if !raw.is_empty() && raw.chars().all(|c| c.is_ascii_alphanumeric() || c == '_') {
            return format!("n_{raw}");
        }
        let mut hash = 0xcbf29ce484222325_u64;
        for byte in raw.as_bytes() {
            hash ^= u64::from(*byte);
            hash = hash.wrapping_mul(0x100000001b3);
        }
        format!("n_{cleaned}_{hash:016x}")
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
            hidden: false,
            locked: false,
            group_id: None,
            style: None,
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
            theme: None,
            id: "deck-confine".into(),
            title: "confine".into(),
            frames: vec![SlideFrame {
                hidden: false,
                animations: None,
                transition: None,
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

    #[test]
    fn slide_number_and_selection_survive_storage_and_pptx_export() {
        let deck: SlideDeck = serde_json::from_value(json!({
            "id":"d","title":"D","frames":[{"id":"f","title":"p","blocks":[
              {"id":"a","x":0,"y":0,"width":400,"height":100,
               "style":{"runs":[{"start":4,"end":6,"font":"kai","size":36,"ink":"rose","align":"right"}]},
               "content":{"kind":"text","markdown":"😀**重点**普通"}},
              {"id":"b","x":0,"y":500,"width":180,"height":100,
               "style":{"pageNumber":true},"content":{"kind":"text","markdown":"999"}}
            ]}]
        })).unwrap();
        let saved = serde_json::to_value(&deck).unwrap();
        assert_eq!(saved["frames"][0]["blocks"][0]["style"]["runs"][0]["end"], 6);
        let bytes = export_slide_deck_pptx(&deck).unwrap();
        let mut zip = zip::ZipArchive::new(Cursor::new(bytes)).unwrap();
        let mut xml = String::new();
        zip.by_name("ppt/slides/slide1.xml").unwrap().read_to_string(&mut xml).unwrap();
        assert!(xml.contains("KaiTi") && xml.contains(r#"sz="2160""#) && xml.contains(r#"algn="r""#));
        assert!(xml.contains("<a:t>重点</a:t>") && xml.contains("<a:t>普通</a:t>"));
        assert!(xml.contains("<a:t>1</a:t>") && !xml.contains("<a:t>999</a:t>"));
    }

    #[test]
    fn inline_font_and_size_export_as_text_runs() {
        let result = styled_paragraphs("[font=kai][size=30]重点[/size][/font] 正文", 1.0, &Default::default(), false);
        assert!(result.contains("重点") && result.contains("正文") && result.contains("1800"));
        assert!(result.contains("KaiTi") && !result.contains("[font") && !result.contains("[size"), "{result}");
    }

    #[test]
    fn text_frame_style_roundtrips_and_exports_with_theme() {
        let deck: SlideDeck = serde_json::from_value(json!({
            "id": "d", "theme": "dark", "title": "示例",
            "frames": [{"id":"f","title":"p","blocks":[{
                "id":"a","x":40,"y":60,"width":400,"height":200,"fontScale":2.0,
                "style":{"shape":"ellipse","tone":"amber","bold":true,"italic":true,
                    "vertical":true,"align":"center","fill":false,"font":"serif"},
                "content":{"kind":"text","markdown":"轨道"}
            }]}]
        })).unwrap();
        let runs = render_pptx_paragraphs("[ink=rose]**重点**[/ink] ++线++ ~~旧~~ $x**2 + y**2$", 1.0);
        assert!(runs.contains("8F1D32") && runs.contains(r#"b="1""#));
        assert!(runs.contains(r#"u="sng""#) && runs.contains(r#"strike="sngStrike""#));
        assert!(runs.contains("$x**2 + y**2$") && !runs.contains("[ink="));
        let saved = serde_json::to_value(&deck).unwrap();
        assert_eq!(saved["frames"][0]["blocks"][0]["style"]["tone"], "amber");
        let bytes = export_slide_deck_pptx(&deck).unwrap();
        let mut zip = zip::ZipArchive::new(Cursor::new(bytes)).unwrap();
        let mut slide = String::new();
        zip.by_name("ppt/slides/slide1.xml").unwrap().read_to_string(&mut slide).unwrap();
        for part in [r#"prst="ellipse""#, r#"algn="ctr""#, r#"vert="eaVert""#, "SimSun",
            r#"sz="3000" b="1" i="1""#, "131722", "EEF2FA", "轨道"] {
            assert!(slide.contains(part), "missing {part}");
        }
    }

    #[test]
    fn slide_layer_flags_roundtrip_and_pptx_keeps_hidden_content() {
        let raw = serde_json::json!({"id":"d","title":"deck","frames":[
            {"id":"f","title":"hidden","hidden":true,"blocks":[
                {"id":"b","x":10,"y":20,"width":200,"height":90,"hidden":true,"locked":true,
                 "groupId":"g","content":{"kind":"text","markdown":"kept"}}]},
            {"id":"old","title":"legacy","blocks":[]}
        ]});
        let deck: SlideDeck = serde_json::from_value(raw).unwrap();
        let saved = serde_json::to_value(&deck).unwrap();
        let layer = &saved["frames"][0]["blocks"][0];
        assert_eq!(layer["groupId"], "g");
        assert_eq!(layer["locked"], true);
        assert!(saved["frames"][1].get("hidden").is_none());
        let mut archive = zip::ZipArchive::new(Cursor::new(export_slide_deck_pptx(&deck).unwrap())).unwrap();
        let mut slide = String::new();
        archive.by_name("ppt/slides/slide1.xml").unwrap().read_to_string(&mut slide).unwrap();
        assert!(slide.contains(r#"<p:sld show="0""#));
        assert!(slide.contains(r#"hidden="1""#));
        assert!(slide.contains("kept"));
    }

    #[test]
    fn pptx_empty_table_headers_emit_cells_and_math_powers_are_not_eaten() {
        let block = |id: &str, content: SlideBlockContent| SlideBlock {
            hidden: false,
            locked: false,
            group_id: None,
            style: None,
            id: id.into(), x: 10.0, y: 10.0, width: 600.0, height: 300.0,
            reveal_order: 0, reveal_effect: None, font_scale: None, content,
        };
        let deck = SlideDeck {
            theme: None,
            id: "deck-edge".into(), title: "edge".into(),
            frames: vec![SlideFrame {
                hidden: false,
                animations: None,
                transition: None,
                id: "frame-edge".into(), title: "edge".into(),
                blocks: vec![
                    block("empty-header", SlideBlockContent::Table {
                        headers: vec![], rows: vec![vec!["甲".into()]],
                    }),
                    block("power", SlideBlockContent::Text {
                        markdown: "面积 = x**2 + y**(n+1) + 2**x\n**重点**：x**2 保持幂".into(),
                    }),
                ],
                notes: None,
            }],
        };
        let bytes = export_slide_deck_pptx(&deck).unwrap();
        let mut archive = zip::ZipArchive::new(Cursor::new(bytes)).unwrap();
        let mut slide = String::new();
        archive.by_name("ppt/slides/slide1.xml").unwrap().read_to_string(&mut slide).unwrap();
        let start = slide.find("<a:tbl>").unwrap();
        let end = start + slide[start..].find("</a:tbl>").unwrap() + "</a:tbl>".len();
        let table = &slide[start..end];
        assert_eq!(table.matches("<a:tr ").count(), 2);
        assert_eq!(table.matches("<a:tc>").count(), 2, "one header cell + one data cell");
        assert!(table.contains(r#"<a:tr h="440000"><a:tc>"#));
        assert!(slide.contains("面积 = x**2 + y**(n+1) + 2**x"));
        assert!(slide.contains(r#"<a:rPr lang="zh-CN" sz="1500" b="1"><a:solidFill><a:srgbClr val="1C1B1F"/></a:solidFill></a:rPr><a:t>重点</a:t>"#));
        assert!(slide.contains("：x**2 保持幂"));
        assert!(!slide.contains(">**重点**"));
    }

    #[test]
    fn pptx_embeds_webp_but_never_mislabels_svg_as_png() {
        use base64::Engine as _;
        let block = |id: &str, src: String, caption: &str| SlideBlock {
            hidden: false,
            locked: false,
            group_id: None,
            style: None,
            id: id.into(), x: 10.0, y: 10.0, width: 400.0, height: 200.0,
            reveal_order: 0, reveal_effect: None, font_scale: None,
            content: SlideBlockContent::Image { src, caption: Some(caption.into()) },
        };
        let webp = format!("data:image/webp;base64,{}", base64::engine::general_purpose::STANDARD.encode(b"RIFF-WEBP"));
        let svg = format!("data:image/svg+xml;base64,{}", base64::engine::general_purpose::STANDARD.encode(b"<svg/>"));
        let deck = SlideDeck {
            theme: None,
            id: "deck-media".into(), title: "media".into(),
            frames: vec![SlideFrame {
                hidden: false,
                animations: None,
                transition: None,
                id: "frame-media".into(), title: "media".into(),
                blocks: vec![block("webp", webp, "webp caption"), block("svg", svg, "svg caption")],
                notes: None,
            }],
        };
        let bytes = export_slide_deck_pptx(&deck).unwrap();
        let mut archive = zip::ZipArchive::new(Cursor::new(bytes)).unwrap();
        let media: Vec<String> = archive.file_names().filter(|n| n.starts_with("ppt/media/")).map(String::from).collect();
        assert_eq!(media, vec!["ppt/media/image1.webp"]);
        let mut payload = Vec::new();
        archive.by_name("ppt/media/image1.webp").unwrap().read_to_end(&mut payload).unwrap();
        assert_eq!(payload, b"RIFF-WEBP");
        let mut types = String::new();
        archive.by_name("[Content_Types].xml").unwrap().read_to_string(&mut types).unwrap();
        assert!(types.contains(r#"<Default Extension="webp" ContentType="image/webp"/>"#));
        let mut slide = String::new();
        archive.by_name("ppt/slides/slide1.xml").unwrap().read_to_string(&mut slide).unwrap();
        assert!(slide.contains("svg caption"));
        assert!(!slide.contains("image2.png"));
    }

    #[test]
    fn canvas_svg_includes_negative_cards_and_body_while_mermaid_ids_do_not_collide() {
        let mut doc = build_sample_transformer_notebook();
        assert!(doc.cards.len() >= 3);
        doc.cards[0].x = -320.0;
        doc.cards[0].y = -140.0;
        doc.cards[0].width = 360.0;
        doc.cards[0].height = 240.0;
        doc.cards[0].title = "负坐标 & <卡>".into();
        doc.cards[0].markdown = "第一行**粗体** & <tag>\n第二行内容\n".into();
        doc.cards[1].id = "卡片甲".into();
        doc.cards[2].id = "卡片乙".into();
        let svg = export_canvas_svg(&doc);
        assert!(svg.contains(r#"viewBox="-400 -220 "#), "negative world bounds must be in the viewBox");
        assert!(svg.contains(r#"<rect x="-400" y="-220""#));
        assert!(svg.contains("负坐标 &amp; &lt;卡&gt;"));
        assert!(svg.contains("第一行**粗体** &amp; &lt;tag&gt;"));
        assert!(svg.contains("第二行内容"));
        assert!(svg.contains(r#"<text x="20" y="59""#));

        let mmd = export_canvas_mermaid(&doc);
        let ids: std::collections::HashSet<&str> = mmd
            .lines()
            .filter(|line| line.starts_with("  n_") && line.contains("["))
            .filter_map(|line| line.trim().strip_suffix(']').and_then(|s| s.split_once("[\"").map(|(id, _)| id)))
            .collect();
        assert_eq!(ids.len(), doc.cards.len(), "one unique Mermaid node per card: {mmd}");
        assert!(!mmd.contains("n____["), "Chinese ids must not all collapse to n____");
    }
}
