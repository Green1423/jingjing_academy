//! Fast, seek-based PDF page counter supporting PDF 1.0–2.0 without loading
//! large files into memory:
//! 1. Exact `startxref` -> classic `xref` table, hybrid `/XRefStm`, or PDF 1.5+
//!    `/Type /XRef` streams (including Flate + PNG/TIFF predictors) -> `/Root`
//!    Catalog -> `/Pages` root (including compressed `/Type /ObjStm`) -> `/Count`.
//! 2. Linearized PDF header `/Linearized ... /N <pages>` fallback.
//! 3. Bounded streaming fallback scanning `/Type /Pages` (`/Count`) or `/Type /Page`.

use flate2::read::{DeflateDecoder, ZlibDecoder};
use std::collections::{HashMap, HashSet};
use std::fs::File;
use std::io::{Read, Seek, SeekFrom};
use std::path::Path;

const TAIL_READ_BYTES: u64 = 64 * 1024;
const HEADER_READ_BYTES: usize = 4 * 1024;
const MAX_XREF_CHAIN: usize = 32;
const MAX_XREF_ENTRIES: usize = 2_000_000;
const MAX_STREAM_READ_BYTES: usize = 16 * 1024 * 1024;
const MAX_OBJECT_READ_BYTES: usize = 32 * 1024;
const FALLBACK_SCAN_CAP_BYTES: u64 = 32 * 1024 * 1024;

#[derive(Debug, Clone, Copy)]
enum XRefEntry {
    Offset(u64),
    Compressed { obj_stm: u32, index: u32 },
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
struct ObjRef {
    num: u32,
    gen: u16,
}

#[derive(Debug, Default)]
struct XRefTable {
    entries: HashMap<u32, XRefEntry>,
    root: Option<ObjRef>,
}

/// Returns the total number of pages in a PDF file, or `None` if the file is
/// unreadable or not a valid PDF. Uses seek-based reads so multi-hundred-MB
/// textbooks resolve in milliseconds with minimal memory.
pub fn pdf_page_count(path: &Path) -> Option<u32> {
    let mut file = File::open(path).ok()?;
    let file_len = file.metadata().ok()?.len();
    if file_len < 16 {
        return None;
    }

    let mut header = vec![0u8; HEADER_READ_BYTES.min(file_len as usize)];
    file.read_exact(&mut header).ok()?;
    let pdf_offset = find_subslice(&header, b"%PDF-", 0)? as u64;

    if let Some(count) = count_via_xref(&mut file, file_len, pdf_offset) {
        if count > 0 {
            return Some(count);
        }
    }

    if let Some(count) = count_via_linearization(&header) {
        if count > 0 {
            return Some(count);
        }
    }

    count_via_streaming_fallback(&mut file, file_len)
}

fn count_via_xref(file: &mut File, file_len: u64, pdf_offset: u64) -> Option<u32> {
    let start_xref = find_last_startxref(file, file_len)?;
    let mut table = XRefTable::default();
    let mut queue = vec![start_xref];
    let mut visited = HashSet::new();

    while let Some(raw_offset) = queue.pop() {
        if visited.len() >= MAX_XREF_CHAIN {
            break;
        }
        let offset = raw_offset.checked_add(pdf_offset)?;
        if offset >= file_len || !visited.insert(offset) {
            continue;
        }
        if let Some(next_offsets) = parse_xref_at(file, file_len, offset, &mut table) {
            // Process newest updates first so older `/Prev` entries never overwrite newer ones.
            for next in next_offsets.into_iter().rev() {
                queue.push(next);
            }
        }
    }

    let root = table.root?;
    let mut obj_stm_cache: HashMap<u32, Vec<u8>> = HashMap::new();
    let catalog_dict = resolve_object_dict(
        file,
        file_len,
        pdf_offset,
        &table,
        root.num,
        &mut obj_stm_cache,
    )?;

    let pages_dict = if let Some(pages_ref) = dict_get_ref(&catalog_dict, b"Pages") {
        resolve_object_dict(
            file,
            file_len,
            pdf_offset,
            &table,
            pages_ref.num,
            &mut obj_stm_cache,
        )?
    } else {
        dict_get_inline_dict(&catalog_dict, b"Pages")?
    };

    if let Some(count) = dict_get_u64(&pages_dict, b"Count") {
        return u32::try_from(count).ok().filter(|&n| n > 0);
    }
    if let Some(count_ref) = dict_get_ref(&pages_dict, b"Count") {
        let count = resolve_object_u64(
            file,
            file_len,
            pdf_offset,
            &table,
            count_ref.num,
            &mut obj_stm_cache,
        )?;
        return u32::try_from(count).ok().filter(|&n| n > 0);
    }
    None
}

fn find_last_startxref(file: &mut File, file_len: u64) -> Option<u64> {
    let tail_start = file_len.saturating_sub(TAIL_READ_BYTES);
    let tail_len = (file_len - tail_start) as usize;
    let mut tail = vec![0u8; tail_len];
    file.seek(SeekFrom::Start(tail_start)).ok()?;
    file.read_exact(&mut tail).ok()?;

    let pos = rfind_subslice(&tail, b"startxref")?;
    let mut cursor = pos + b"startxref".len();
    cursor = skip_ws_and_comments(&tail, cursor);
    let (offset, _) = parse_u64_at(&tail, cursor)?;
    Some(offset)
}

fn parse_xref_at(
    file: &mut File,
    file_len: u64,
    offset: u64,
    table: &mut XRefTable,
) -> Option<Vec<u64>> {
    let probe = read_slice(file, file_len, offset, 64)?;
    let start = skip_ws_and_comments(&probe, 0);
    if probe.get(start..)?.starts_with(b"xref")
        && probe
            .get(start + 4)
            .is_none_or(|&b| is_ws(b) || is_delimiter(b))
    {
        parse_classic_xref(file, file_len, offset + start as u64, table)
    } else {
        parse_xref_stream(file, file_len, offset + start as u64, table)
    }
}

fn parse_classic_xref(
    file: &mut File,
    file_len: u64,
    offset: u64,
    table: &mut XRefTable,
) -> Option<Vec<u64>> {
    // Classic xref tables can span several megabytes on huge textbooks; grow
    // incrementally until `trailer` + its balanced dictionary are read.
    let mut window = 64 * 1024usize;
    let buf = loop {
        let chunk = read_slice(file, file_len, offset, window)?;
        if let Some(tr_pos) = find_keyword(&chunk, b"trailer", 0) {
            if let Some(dict_start) = find_subslice(&chunk, b"<<", tr_pos + b"trailer".len()) {
                if extract_balanced_dict(&chunk, dict_start).is_some() {
                    break chunk;
                }
            }
        }
        if offset + (chunk.len() as u64) >= file_len || window >= MAX_STREAM_READ_BYTES {
            break chunk;
        }
        window = (window * 2).min(MAX_STREAM_READ_BYTES);
    };

    let mut cursor = skip_ws_and_comments(&buf, 4); // after "xref"
    while cursor < buf.len() {
        cursor = skip_ws_and_comments(&buf, cursor);
        if buf.get(cursor..).is_some_and(|s| s.starts_with(b"trailer")) {
            break;
        }
        let Some((first_obj, next)) = parse_u64_at(&buf, cursor) else {
            break;
        };
        let next = skip_ws_and_comments(&buf, next);
        let Some((count, mut entry_cur)) = parse_u64_at(&buf, next) else {
            break;
        };
        let count = count.min((MAX_XREF_ENTRIES.saturating_sub(table.entries.len())) as u64);
        for i in 0..count {
            entry_cur = skip_ws_and_comments(&buf, entry_cur);
            let Some((entry_off, c1)) = parse_u64_at(&buf, entry_cur) else {
                break;
            };
            let c1 = skip_ws_and_comments(&buf, c1);
            let Some((_gen, c2)) = parse_u64_at(&buf, c1) else {
                break;
            };
            let c2 = skip_ws_and_comments(&buf, c2);
            let Some(&kind) = buf.get(c2) else {
                break;
            };
            entry_cur = c2 + 1;
            if kind == b'n' {
                if let Ok(obj_num) = u32::try_from(first_obj + i) {
                    table.entries.entry(obj_num).or_insert(XRefEntry::Offset(entry_off));
                }
            }
        }
        cursor = entry_cur;
    }

    let tr_pos = find_keyword(&buf, b"trailer", cursor.saturating_sub(8))?;
    let dict_start = find_subslice(&buf, b"<<", tr_pos + b"trailer".len())?;
    let (trailer_dict, _) = extract_balanced_dict(&buf, dict_start)?;
    if table.root.is_none() {
        table.root = dict_get_ref(&trailer_dict, b"Root");
    }
    let mut next_offsets = Vec::new();
    // Hybrid-reference PDFs store compressed object entries in `/XRefStm` alongside `/Prev`.
    if let Some(xref_stm) = dict_get_u64(&trailer_dict, b"XRefStm") {
        next_offsets.push(xref_stm);
    }
    if let Some(prev) = dict_get_u64(&trailer_dict, b"Prev") {
        next_offsets.push(prev);
    }
    Some(next_offsets)
}

fn parse_xref_stream(
    file: &mut File,
    file_len: u64,
    offset: u64,
    table: &mut XRefTable,
) -> Option<Vec<u64>> {
    let head = read_slice(file, file_len, offset, MAX_OBJECT_READ_BYTES)?;
    let dict_start = find_subslice(&head, b"<<", 0)?;
    let (dict, dict_end) = extract_balanced_dict(&head, dict_start)?;
    if !dict_has_name(&dict, b"Type", b"XRef") {
        return None;
    }
    if table.root.is_none() {
        table.root = dict_get_ref(&dict, b"Root");
    }

    let w = dict_get_u64_array(&dict, b"W")?;
    if w.len() != 3 {
        return None;
    }
    let (w1, w2, w3) = (w[0] as usize, w[1] as usize, w[2] as usize);
    let entry_size = w1.checked_add(w2)?.checked_add(w3)?;
    if entry_size == 0 || entry_size > 32 {
        return None;
    }

    let size = dict_get_u64(&dict, b"Size").unwrap_or(0);
    let index_pairs = dict_get_u64_array(&dict, b"Index").unwrap_or_else(|| vec![0, size]);

    let raw_stream = read_object_stream_bytes(file, file_len, offset, &head, dict_end, &dict)?;
    let decoded = decode_pdf_stream(&raw_stream, &dict)?;

    let mut pos = 0usize;
    let mut pair_idx = 0usize;
    while pair_idx + 1 < index_pairs.len() {
        let first_obj = index_pairs[pair_idx];
        let count = index_pairs[pair_idx + 1];
        pair_idx += 2;
        for i in 0..count {
            if table.entries.len() >= MAX_XREF_ENTRIES || pos + entry_size > decoded.len() {
                break;
            }
            let f1 = if w1 == 0 { 1 } else { read_be_u64(&decoded[pos..pos + w1]) };
            let f2 = read_be_u64(&decoded[pos + w1..pos + w1 + w2]);
            let f3 = read_be_u64(&decoded[pos + w1 + w2..pos + entry_size]);
            pos += entry_size;

            if let Ok(obj_num) = u32::try_from(first_obj + i) {
                match f1 {
                    1 => {
                        table.entries.entry(obj_num).or_insert(XRefEntry::Offset(f2));
                    }
                    2 => {
                        if let (Ok(stm), Ok(idx)) = (u32::try_from(f2), u32::try_from(f3)) {
                            table
                                .entries
                                .entry(obj_num)
                                .or_insert(XRefEntry::Compressed { obj_stm: stm, index: idx });
                        }
                    }
                    _ => {}
                }
            }
        }
    }

    let mut next_offsets = Vec::new();
    if let Some(prev) = dict_get_u64(&dict, b"Prev") {
        next_offsets.push(prev);
    }
    Some(next_offsets)
}

fn resolve_object_raw(
    file: &mut File,
    file_len: u64,
    pdf_offset: u64,
    table: &XRefTable,
    obj_num: u32,
    obj_stm_cache: &mut HashMap<u32, Vec<u8>>,
) -> Option<Vec<u8>> {
    match *table.entries.get(&obj_num)? {
        XRefEntry::Offset(raw_off) => {
            let abs = raw_off.checked_add(pdf_offset)?;
            let buf = read_slice(file, file_len, abs, MAX_OBJECT_READ_BYTES)?;
            let obj_kw = find_keyword(&buf, b"obj", 0)?;
            let body_start = skip_ws_and_comments(&buf, obj_kw + 3);
            let body_end = find_keyword(&buf, b"endobj", body_start).unwrap_or(buf.len());
            Some(buf[body_start..body_end].to_vec())
        }
        XRefEntry::Compressed { obj_stm, index } => {
            if !obj_stm_cache.contains_key(&obj_stm) {
                let XRefEntry::Offset(stm_raw_off) = *table.entries.get(&obj_stm)? else {
                    return None;
                };
                let abs = stm_raw_off.checked_add(pdf_offset)?;
                let head = read_slice(file, file_len, abs, MAX_OBJECT_READ_BYTES)?;
                let dict_start = find_subslice(&head, b"<<", 0)?;
                let (dict, dict_end) = extract_balanced_dict(&head, dict_start)?;
                let n = dict_get_u64(&dict, b"N")? as usize;
                let first = dict_get_u64(&dict, b"First")? as usize;
                let raw_stream = read_object_stream_bytes(file, file_len, abs, &head, dict_end, &dict)?;
                let decoded = decode_pdf_stream(&raw_stream, &dict)?;
                if first > decoded.len() || n > 100_000 {
                    return None;
                }
                // Pack `(n, first)` in a tiny prefix header so cached bytes stay self-contained.
                let mut packed = Vec::with_capacity(16 + decoded.len());
                packed.extend_from_slice(&(n as u64).to_le_bytes());
                packed.extend_from_slice(&(first as u64).to_le_bytes());
                packed.extend_from_slice(&decoded);
                obj_stm_cache.insert(obj_stm, packed);
            }
            let packed = obj_stm_cache.get(&obj_stm)?;
            if packed.len() < 16 {
                return None;
            }
            let n = u64::from_le_bytes(packed[0..8].try_into().ok()?) as usize;
            let first = u64::from_le_bytes(packed[8..16].try_into().ok()?) as usize;
            let stream = &packed[16..];
            if first > stream.len() {
                return None;
            }
            let mut pairs = Vec::with_capacity(n.min(1024));
            let mut cur = 0usize;
            for _ in 0..n {
                cur = skip_ws_and_comments(stream, cur);
                if cur >= first {
                    break;
                }
                let Some((num, c1)) = parse_u64_at(stream, cur) else {
                    break;
                };
                let c1 = skip_ws_and_comments(stream, c1);
                let Some((rel_off, c2)) = parse_u64_at(stream, c1) else {
                    break;
                };
                pairs.push((num as u32, rel_off as usize));
                cur = c2;
            }
            let pos = pairs
                .get(index as usize)
                .filter(|(num, _)| *num == obj_num)
                .map(|_| index as usize)
                .or_else(|| pairs.iter().position(|(num, _)| *num == obj_num))?;
            let start = first.checked_add(pairs[pos].1)?;
            let end = pairs
                .get(pos + 1)
                .and_then(|(_, next_off)| first.checked_add(*next_off))
                .unwrap_or(stream.len())
                .min(stream.len());
            if start >= end {
                return None;
            }
            Some(stream[start..end].to_vec())
        }
    }
}

fn resolve_object_dict(
    file: &mut File,
    file_len: u64,
    pdf_offset: u64,
    table: &XRefTable,
    obj_num: u32,
    obj_stm_cache: &mut HashMap<u32, Vec<u8>>,
) -> Option<Vec<u8>> {
    let raw = resolve_object_raw(file, file_len, pdf_offset, table, obj_num, obj_stm_cache)?;
    let dict_start = find_subslice(&raw, b"<<", 0)?;
    let (dict, _) = extract_balanced_dict(&raw, dict_start)?;
    Some(dict)
}

fn resolve_object_u64(
    file: &mut File,
    file_len: u64,
    pdf_offset: u64,
    table: &XRefTable,
    obj_num: u32,
    obj_stm_cache: &mut HashMap<u32, Vec<u8>>,
) -> Option<u64> {
    let raw = resolve_object_raw(file, file_len, pdf_offset, table, obj_num, obj_stm_cache)?;
    let start = skip_ws_and_comments(&raw, 0);
    let (val, _) = parse_u64_at(&raw, start)?;
    Some(val)
}

fn read_object_stream_bytes(
    file: &mut File,
    file_len: u64,
    obj_offset: u64,
    head: &[u8],
    dict_end: usize,
    dict: &[u8],
) -> Option<Vec<u8>> {
    let kw_pos = find_keyword(head, b"stream", dict_end)?;
    let mut payload_rel = kw_pos + b"stream".len();
    if head.get(payload_rel) == Some(&b'\r') {
        payload_rel += 1;
        if head.get(payload_rel) == Some(&b'\n') {
            payload_rel += 1;
        }
    } else if head.get(payload_rel) == Some(&b'\n') {
        payload_rel += 1;
    } else {
        return None;
    }

    let payload_abs = obj_offset.checked_add(payload_rel as u64)?;
    if let Some(len) = dict_get_u64(dict, b"Length") {
        let len_usize = usize::try_from(len).ok()?;
        if len_usize <= MAX_STREAM_READ_BYTES && payload_abs.saturating_add(len) <= file_len {
            return read_slice(file, file_len, payload_abs, len_usize);
        }
    }

    // Fallback when `/Length` is an indirect ref: locate `endstream` within cap.
    let mut window = 64 * 1024usize;
    loop {
        let chunk = read_slice(file, file_len, payload_abs, window)?;
        if let Some(end_pos) = find_subslice(&chunk, b"endstream", 0) {
            let mut end = end_pos;
            if end > 0 && chunk[end - 1] == b'\n' {
                end -= 1;
                if end > 0 && chunk[end - 1] == b'\r' {
                    end -= 1;
                }
            } else if end > 0 && chunk[end - 1] == b'\r' {
                end -= 1;
            }
            return Some(chunk[..end].to_vec());
        }
        if payload_abs + (chunk.len() as u64) >= file_len || window >= MAX_STREAM_READ_BYTES {
            return None;
        }
        window = (window * 2).min(MAX_STREAM_READ_BYTES);
    }
}

fn decode_pdf_stream(raw: &[u8], dict: &[u8]) -> Option<Vec<u8>> {
    let filter = dict_get_filter_name(dict);
    let inflated = match filter.as_deref() {
        None => raw.to_vec(),
        Some(b"FlateDecode") | Some(b"Fl") => inflate_bounded(raw)?,
        Some(_) => return None,
    };

    if let Some(parms) = dict_get_inline_dict(dict, b"DecodeParms") {
        let predictor = dict_get_u64(&parms, b"Predictor").unwrap_or(1);
        if predictor > 1 {
            let columns = dict_get_u64(&parms, b"Columns").unwrap_or(1) as usize;
            let colors = dict_get_u64(&parms, b"Colors").unwrap_or(1) as usize;
            let bpc = dict_get_u64(&parms, b"BitsPerComponent").unwrap_or(8) as usize;
            return apply_predictor(&inflated, predictor, columns, colors, bpc);
        }
    }
    Some(inflated)
}

fn inflate_bounded(compressed: &[u8]) -> Option<Vec<u8>> {
    let mut out = Vec::new();
    let mut zlib = ZlibDecoder::new(compressed).take(MAX_STREAM_READ_BYTES as u64 + 1);
    if zlib.read_to_end(&mut out).is_ok() && out.len() <= MAX_STREAM_READ_BYTES {
        return Some(out);
    }
    out.clear();
    let mut deflate = DeflateDecoder::new(compressed).take(MAX_STREAM_READ_BYTES as u64 + 1);
    if deflate.read_to_end(&mut out).is_ok() && out.len() <= MAX_STREAM_READ_BYTES {
        Some(out)
    } else {
        None
    }
}

fn apply_predictor(
    data: &[u8],
    predictor: u64,
    columns: usize,
    colors: usize,
    bpc: usize,
) -> Option<Vec<u8>> {
    if columns == 0 || colors == 0 || bpc == 0 {
        return None;
    }
    let row_bytes = columns.checked_mul(colors)?.checked_mul(bpc)?.div_ceil(8);
    let bpp = colors.checked_mul(bpc)?.div_ceil(8).max(1);
    if row_bytes == 0 || row_bytes > 65_536 {
        return None;
    }

    if predictor == 2 {
        // TIFF Predictor 2 (horizontal differencing, 8-bit components)
        if bpc != 8 {
            return None;
        }
        let mut out = Vec::with_capacity(data.len());
        for row in data.chunks(row_bytes) {
            let mut decoded = row.to_vec();
            for i in bpp..decoded.len() {
                decoded[i] = decoded[i].wrapping_add(decoded[i - bpp]);
            }
            out.extend_from_slice(&decoded);
        }
        return Some(out);
    }

    if (10..=15).contains(&predictor) {
        // PNG predictors (ISO 32000-1 7.4.4.4)
        let stride = row_bytes + 1;
        let mut out = Vec::with_capacity(data.len());
        let mut prev = vec![0u8; row_bytes];
        let mut cur = vec![0u8; row_bytes];
        for chunk in data.chunks(stride) {
            if chunk.len() < 2 {
                break;
            }
            let filter = chunk[0];
            let src = &chunk[1..];
            let len = src.len().min(row_bytes);
            cur[..len].fill(0);
            for i in 0..len {
                let raw = src[i];
                let left = if i >= bpp { cur[i - bpp] } else { 0 };
                let up = prev[i];
                let up_left = if i >= bpp { prev[i - bpp] } else { 0 };
                cur[i] = match filter {
                    0 => raw,
                    1 => raw.wrapping_add(left),
                    2 => raw.wrapping_add(up),
                    3 => raw.wrapping_add(((left as u16 + up as u16) / 2) as u8),
                    4 => raw.wrapping_add(paeth(left, up, up_left)),
                    _ => return None,
                };
            }
            out.extend_from_slice(&cur[..len]);
            prev[..len].copy_from_slice(&cur[..len]);
        }
        return Some(out);
    }

    None
}

fn paeth(a: u8, b: u8, c: u8) -> u8 {
    let (a, b, c) = (a as i32, b as i32, c as i32);
    let p = a + b - c;
    let pa = (p - a).abs();
    let pb = (p - b).abs();
    let pc = (p - c).abs();
    if pa <= pb && pa <= pc {
        a as u8
    } else if pb <= pc {
        b as u8
    } else {
        c as u8
    }
}

fn count_via_linearization(header: &[u8]) -> Option<u32> {
    let dict_start = find_subslice(header, b"<<", 0)?;
    let (dict, _) = extract_balanced_dict(header, dict_start)?;
    if find_dict_key_value(&dict, b"Linearized").is_none() {
        return None;
    }
    let count = dict_get_u64(&dict, b"N")?;
    u32::try_from(count).ok().filter(|&n| n > 0)
}

fn count_via_streaming_fallback(file: &mut File, file_len: u64) -> Option<u32> {
    file.seek(SeekFrom::Start(0)).ok()?;
    let limit = file_len.min(FALLBACK_SCAN_CAP_BYTES);
    let chunk_size = 256 * 1024usize;
    let overlap = 4 * 1024usize;
    let mut buf = Vec::with_capacity(chunk_size + overlap);
    let mut read_total = 0u64;
    let mut root_pages_count: Option<u32> = None;
    let mut max_pages_count: Option<u32> = None;
    let mut leaf_page_count: u32 = 0;

    while read_total < limit {
        let keep = buf.len().min(overlap);
        if keep > 0 && buf.len() > keep {
            let start = buf.len() - keep;
            buf.copy_within(start.., 0);
            buf.truncate(keep);
        } else if read_total > 0 {
            buf.clear();
        }
        let to_read = (limit - read_total).min(chunk_size as u64) as usize;
        let old_len = buf.len();
        buf.resize(old_len + to_read, 0);
        let n = file.read(&mut buf[old_len..]).ok()?;
        buf.truncate(old_len + n);
        if n == 0 {
            break;
        }
        read_total += n as u64;

        // Scan only dictionaries starting inside the newly read span (or near start)
        // so overlapped regions are not double-counted.
        let scan_start = if old_len > 0 { old_len.saturating_sub(32) } else { 0 };
        let mut cursor = scan_start;
        while let Some(dict_start) = find_subslice(&buf, b"<<", cursor) {
            if let Some((dict, dict_end)) = extract_balanced_dict(&buf, dict_start) {
                if dict_has_name(&dict, b"Type", b"Pages") {
                    if let Some(c) = dict_get_u64(&dict, b"Count").and_then(|v| u32::try_from(v).ok())
                    {
                        if c > 0 {
                            max_pages_count = Some(max_pages_count.map_or(c, |m| m.max(c)));
                            if find_dict_key_value(&dict, b"Parent").is_none() {
                                root_pages_count = Some(root_pages_count.map_or(c, |m| m.max(c)));
                            }
                        }
                    }
                } else if dict_has_name(&dict, b"Type", b"Page") && dict_start >= old_len {
                    leaf_page_count = leaf_page_count.saturating_add(1);
                }
                cursor = dict_end;
            } else {
                cursor = dict_start + 2;
            }
        }
    }

    root_pages_count
        .or(max_pages_count)
        .or((leaf_page_count > 0).then_some(leaf_page_count))
}

fn read_slice(file: &mut File, file_len: u64, offset: u64, max_len: usize) -> Option<Vec<u8>> {
    if offset >= file_len {
        return None;
    }
    let len = (file_len - offset).min(max_len as u64) as usize;
    let mut buf = vec![0u8; len];
    file.seek(SeekFrom::Start(offset)).ok()?;
    file.read_exact(&mut buf).ok()?;
    Some(buf)
}

fn is_ws(b: u8) -> bool {
    matches!(b, 0x00 | b'\t' | b'\n' | 0x0C | b'\r' | b' ')
}

fn is_delimiter(b: u8) -> bool {
    matches!(b, b'(' | b')' | b'<' | b'>' | b'[' | b']' | b'{' | b'}' | b'/' | b'%')
}

fn skip_ws_and_comments(data: &[u8], mut i: usize) -> usize {
    while i < data.len() {
        if is_ws(data[i]) {
            i += 1;
        } else if data[i] == b'%' {
            i += 1;
            while i < data.len() && data[i] != b'\n' && data[i] != b'\r' {
                i += 1;
            }
        } else {
            break;
        }
    }
    i
}

fn skip_literal_string(data: &[u8], mut i: usize) -> usize {
    // Assumes `data[i] == b'('`
    i += 1;
    let mut depth = 1usize;
    while i < data.len() && depth > 0 {
        match data[i] {
            b'\\' => i = (i + 2).min(data.len()),
            b'(' => {
                depth += 1;
                i += 1;
            }
            b')' => {
                depth -= 1;
                i += 1;
            }
            _ => i += 1,
        }
    }
    i
}

fn extract_balanced_dict(data: &[u8], start: usize) -> Option<(Vec<u8>, usize)> {
    if !data.get(start..)?.starts_with(b"<<") {
        return None;
    }
    let mut i = start + 2;
    let mut depth = 1usize;
    while i < data.len() && depth > 0 {
        match data[i] {
            b'%' => {
                i += 1;
                while i < data.len() && data[i] != b'\n' && data[i] != b'\r' {
                    i += 1;
                }
            }
            b'(' => {
                i = skip_literal_string(data, i);
            }
            b'<' if data.get(i + 1) == Some(&b'<') => {
                depth += 1;
                i += 2;
            }
            b'>' if data.get(i + 1) == Some(&b'>') => {
                depth -= 1;
                i += 2;
            }
            _ => i += 1,
        }
    }
    if depth == 0 {
        Some((data[start..i].to_vec(), i))
    } else {
        None
    }
}

/// Finds the start index of the value token for a top-level `/Key` inside a
/// balanced `<< ... >>` dictionary slice.
fn find_dict_key_value(dict: &[u8], key: &[u8]) -> Option<usize> {
    if !dict.starts_with(b"<<") || dict.len() < 4 {
        return None;
    }
    let mut i = 2usize;
    let mut dict_depth = 1usize;
    let mut arr_depth = 0usize;
    while i < dict.len() {
        match dict[i] {
            b'%' => {
                i += 1;
                while i < dict.len() && dict[i] != b'\n' && dict[i] != b'\r' {
                    i += 1;
                }
            }
            b'(' => i = skip_literal_string(dict, i),
            b'<' if dict.get(i + 1) == Some(&b'<') => {
                dict_depth += 1;
                i += 2;
            }
            b'>' if dict.get(i + 1) == Some(&b'>') => {
                dict_depth -= 1;
                i += 2;
                if dict_depth == 0 {
                    break;
                }
            }
            b'[' => {
                arr_depth += 1;
                i += 1;
            }
            b']' => {
                arr_depth = arr_depth.saturating_sub(1);
                i += 1;
            }
            b'/' if dict_depth == 1 && arr_depth == 0 => {
                let name_start = i + 1;
                let mut name_end = name_start;
                while name_end < dict.len()
                    && !is_ws(dict[name_end])
                    && !is_delimiter(dict[name_end])
                {
                    name_end += 1;
                }
                if &dict[name_start..name_end] == key {
                    return Some(skip_ws_and_comments(dict, name_end));
                }
                i = name_end;
            }
            _ => i += 1,
        }
    }
    None
}

fn dict_get_u64(dict: &[u8], key: &[u8]) -> Option<u64> {
    let pos = find_dict_key_value(dict, key)?;
    let (val, next) = parse_u64_at(dict, pos)?;
    // Reject indirect object reference `<num> <gen> R` here.
    let next = skip_ws_and_comments(dict, next);
    if let Some((_, c2)) = parse_u64_at(dict, next) {
        let c2 = skip_ws_and_comments(dict, c2);
        if dict.get(c2) == Some(&b'R')
            && dict.get(c2 + 1).is_none_or(|&b| is_ws(b) || is_delimiter(b))
        {
            return None;
        }
    }
    Some(val)
}

fn dict_get_ref(dict: &[u8], key: &[u8]) -> Option<ObjRef> {
    let pos = find_dict_key_value(dict, key)?;
    let (num, c1) = parse_u64_at(dict, pos)?;
    let c1 = skip_ws_and_comments(dict, c1);
    let (gen, c2) = parse_u64_at(dict, c1)?;
    let c2 = skip_ws_and_comments(dict, c2);
    if dict.get(c2) == Some(&b'R')
        && dict.get(c2 + 1).is_none_or(|&b| is_ws(b) || is_delimiter(b))
    {
        return Some(ObjRef {
            num: u32::try_from(num).ok()?,
            gen: u16::try_from(gen).ok()?,
        });
    }
    None
}

fn dict_has_name(dict: &[u8], key: &[u8], expected: &[u8]) -> bool {
    let Some(pos) = find_dict_key_value(dict, key) else {
        return false;
    };
    if dict.get(pos) != Some(&b'/') {
        return false;
    }
    let name_start = pos + 1;
    let mut name_end = name_start;
    while name_end < dict.len() && !is_ws(dict[name_end]) && !is_delimiter(dict[name_end]) {
        name_end += 1;
    }
    &dict[name_start..name_end] == expected
}

fn dict_get_filter_name(dict: &[u8]) -> Option<Vec<u8>> {
    let mut pos = find_dict_key_value(dict, b"Filter")?;
    if dict.get(pos) == Some(&b'[') {
        pos = skip_ws_and_comments(dict, pos + 1);
    }
    if dict.get(pos) != Some(&b'/') {
        return None;
    }
    let start = pos + 1;
    let mut end = start;
    while end < dict.len() && !is_ws(dict[end]) && !is_delimiter(dict[end]) {
        end += 1;
    }
    Some(dict[start..end].to_vec())
}

fn dict_get_inline_dict(dict: &[u8], key: &[u8]) -> Option<Vec<u8>> {
    let mut pos = find_dict_key_value(dict, key)?;
    if dict.get(pos) == Some(&b'[') {
        pos = skip_ws_and_comments(dict, pos + 1);
    }
    let (inner, _) = extract_balanced_dict(dict, pos)?;
    Some(inner)
}

fn dict_get_u64_array(dict: &[u8], key: &[u8]) -> Option<Vec<u64>> {
    let pos = find_dict_key_value(dict, key)?;
    if dict.get(pos) != Some(&b'[') {
        return None;
    }
    let mut cur = pos + 1;
    let mut out = Vec::new();
    while cur < dict.len() {
        cur = skip_ws_and_comments(dict, cur);
        if dict.get(cur) == Some(&b']') {
            return Some(out);
        }
        let (n, next) = parse_u64_at(dict, cur)?;
        out.push(n);
        cur = next;
    }
    None
}

fn parse_u64_at(data: &[u8], start: usize) -> Option<(u64, usize)> {
    let mut i = start;
    let mut val: u64 = 0;
    let mut digits = 0usize;
    while i < data.len() && data[i].is_ascii_digit() {
        val = val.checked_mul(10)?.checked_add((data[i] - b'0') as u64)?;
        i += 1;
        digits += 1;
    }
    if digits == 0 {
        None
    } else {
        Some((val, i))
    }
}

fn read_be_u64(bytes: &[u8]) -> u64 {
    let mut val = 0u64;
    for &b in bytes {
        val = (val << 8) | (b as u64);
    }
    val
}

fn find_subslice(haystack: &[u8], needle: &[u8], from: usize) -> Option<usize> {
    if needle.is_empty() || from + needle.len() > haystack.len() {
        return None;
    }
    haystack[from..]
        .windows(needle.len())
        .position(|w| w == needle)
        .map(|off| from + off)
}

fn rfind_subslice(haystack: &[u8], needle: &[u8]) -> Option<usize> {
    if needle.is_empty() || needle.len() > haystack.len() {
        return None;
    }
    haystack
        .windows(needle.len())
        .rposition(|w| w == needle)
}

fn find_keyword(haystack: &[u8], kw: &[u8], from: usize) -> Option<usize> {
    let mut cursor = from;
    while let Some(pos) = find_subslice(haystack, kw, cursor) {
        let before_ok = pos == 0 || is_ws(haystack[pos - 1]) || is_delimiter(haystack[pos - 1]);
        let after_idx = pos + kw.len();
        let after_ok = after_idx == haystack.len()
            || is_ws(haystack[after_idx])
            || is_delimiter(haystack[after_idx]);
        if before_ok && after_ok {
            return Some(pos);
        }
        cursor = pos + 1;
    }
    None
}

#[cfg(test)]
mod tests {
    use super::pdf_page_count;
    use flate2::write::ZlibEncoder;
    use flate2::Compression;
    use std::io::Write;
    use std::path::PathBuf;

    fn temp_pdf(name: &str, bytes: &[u8]) -> PathBuf {
        let dir = std::env::temp_dir().join(format!(
            "jj-pdf-pages-{}-{}",
            std::process::id(),
            uuid::Uuid::new_v4().simple()
        ));
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join(name);
        std::fs::write(&path, bytes).unwrap();
        path
    }

    fn build_classic_pdf(objects: &[(u32, &str)], root_obj: u32) -> Vec<u8> {
        let mut out = Vec::new();
        out.extend_from_slice(b"%PDF-1.4\n");
        let max_num = objects.iter().map(|(n, _)| *n).max().unwrap_or(0);
        let mut offsets = vec![0usize; (max_num + 1) as usize];
        for (num, body) in objects {
            offsets[*num as usize] = out.len();
            write!(&mut out, "{num} 0 obj\n{body}\nendobj\n").unwrap();
        }
        let xref_offset = out.len();
        writeln!(&mut out, "xref").unwrap();
        writeln!(&mut out, "0 {}", max_num + 1).unwrap();
        writeln!(&mut out, "0000000000 65535 f ").unwrap();
        for off in offsets.iter().skip(1) {
            if *off > 0 {
                writeln!(&mut out, "{off:010} 00000 n ").unwrap();
            } else {
                writeln!(&mut out, "0000000000 65535 f ").unwrap();
            }
        }
        writeln!(
            &mut out,
            "trailer\n<< /Size {} /Root {root_obj} 0 R >>\nstartxref\n{xref_offset}\n%%EOF",
            max_num + 1
        )
        .unwrap();
        out
    }

    fn zlib_compress(raw: &[u8]) -> Vec<u8> {
        let mut enc = ZlibEncoder::new(Vec::new(), Compression::default());
        enc.write_all(raw).unwrap();
        enc.finish().unwrap()
    }

    #[test]
    fn counts_classic_xref_pdf_including_nested_pages_and_indirect_count() {
        let bytes = build_classic_pdf(
            &[
                (1, "<< /Type /Catalog /Pages 2 0 R >>"),
                (2, "<< /Type /Pages /Kids [3 0 R 4 0 R] /Count 12 >>"),
                (3, "<< /Type /Pages /Parent 2 0 R /Count 5 >>"),
                (4, "<< /Type /Pages /Parent 2 0 R /Count 7 >>"),
            ],
            1,
        );
        let p = temp_pdf("classic.pdf", &bytes);
        assert_eq!(pdf_page_count(&p), Some(12));
        let _ = std::fs::remove_dir_all(p.parent().unwrap());

        let indirect = build_classic_pdf(
            &[
                (1, "<< /Type /Catalog /Pages 2 0 R >>"),
                (2, "<< /Type /Pages /Count 3 0 R >>"),
                (3, "47"),
            ],
            1,
        );
        let p2 = temp_pdf("indirect.pdf", &indirect);
        assert_eq!(pdf_page_count(&p2), Some(47));
        let _ = std::fs::remove_dir_all(p2.parent().unwrap());
    }

    #[test]
    fn honors_latest_incremental_update_via_prev_chain() {
        let mut bytes = build_classic_pdf(
            &[
                (1, "<< /Type /Catalog /Pages 2 0 R >>"),
                (2, "<< /Type /Pages /Count 3 >>"),
            ],
            1,
        );
        let first_pos_str = String::from_utf8_lossy(&bytes);
        let prev_offset: usize = first_pos_str
            .rsplit("startxref")
            .next()
            .unwrap()
            .split_whitespace()
            .next()
            .unwrap()
            .parse()
            .unwrap();
        let new_obj2_offset = bytes.len();
        writeln!(&mut bytes, "2 0 obj\n<< /Type /Pages /Count 9 >>\nendobj").unwrap();
        let new_xref_offset = bytes.len();
        writeln!(&mut bytes, "xref\n2 1\n{new_obj2_offset:010} 00000 n ").unwrap();
        writeln!(
            &mut bytes,
            "trailer\n<< /Size 3 /Root 1 0 R /Prev {prev_offset} >>\nstartxref\n{new_xref_offset}\n%%EOF"
        )
        .unwrap();

        let p = temp_pdf("incremental.pdf", &bytes);
        assert_eq!(pdf_page_count(&p), Some(9));
        let _ = std::fs::remove_dir_all(p.parent().unwrap());
    }

    #[test]
    fn counts_pdf15_xref_stream_with_png_up_predictor_and_compressed_objstm() {
        // Object 1 (Catalog) and Object 2 (Pages, Count 412) live inside ObjStm (object 3).
        let obj1 = b"<< /Type /Catalog /Pages 2 0 R >>";
        let obj2 = b"<< /Type /Pages /Count 412 >>";
        let header = format!("1 0 2 {} ", obj1.len());
        let first = header.len();
        let mut objstm_plain = Vec::new();
        objstm_plain.extend_from_slice(header.as_bytes());
        objstm_plain.extend_from_slice(obj1);
        objstm_plain.extend_from_slice(obj2);
        let objstm_compressed = zlib_compress(&objstm_plain);

        let mut pdf = Vec::new();
        pdf.extend_from_slice(b"%PDF-1.7\n");
        let obj3_offset = pdf.len();
        write!(
            &mut pdf,
            "3 0 obj\n<< /Type /ObjStm /N 2 /First {first} /Filter /FlateDecode /Length {} >>\nstream\n",
            objstm_compressed.len()
        )
        .unwrap();
        pdf.extend_from_slice(&objstm_compressed);
        pdf.extend_from_slice(b"\nendstream\nendobj\n");

        let xref_offset = pdf.len();
        // Entries for objects 0..=4 with W = [1, 4, 1] (6 bytes/row), PNG Up predictor (filter=2)
        let rows: [[u8; 6]; 5] = [
            [0, 0, 0, 0, 0, 0],                                // obj 0: free
            [2, 0, 0, 0, 3, 0],                                // obj 1: in ObjStm 3 index 0
            [2, 0, 0, 0, 3, 1],                                // obj 2: in ObjStm 3 index 1
            [
                1,
                ((obj3_offset >> 24) & 0xff) as u8,
                ((obj3_offset >> 16) & 0xff) as u8,
                ((obj3_offset >> 8) & 0xff) as u8,
                (obj3_offset & 0xff) as u8,
                0,
            ],
            [
                1,
                ((xref_offset >> 24) & 0xff) as u8,
                ((xref_offset >> 16) & 0xff) as u8,
                ((xref_offset >> 8) & 0xff) as u8,
                (xref_offset & 0xff) as u8,
                0,
            ],
        ];
        let mut png_encoded = Vec::new();
        let mut prev = [0u8; 6];
        for row in rows {
            png_encoded.push(2); // PNG Up filter
            for i in 0..6 {
                png_encoded.push(row[i].wrapping_sub(prev[i]));
            }
            prev = row;
        }
        let xref_compressed = zlib_compress(&png_encoded);
        write!(
            &mut pdf,
            "4 0 obj\n<< /Type /XRef /Size 5 /Root 1 0 R /W [1 4 1] /Filter /FlateDecode /DecodeParms << /Predictor 12 /Columns 6 >> /Length {} >>\nstream\n",
            xref_compressed.len()
        )
        .unwrap();
        pdf.extend_from_slice(&xref_compressed);
        write!(
            &mut pdf,
            "\nendstream\nendobj\nstartxref\n{xref_offset}\n%%EOF\n"
        )
        .unwrap();

        let p = temp_pdf("modern_objstm.pdf", &pdf);
        assert_eq!(pdf_page_count(&p), Some(412));
        let _ = std::fs::remove_dir_all(p.parent().unwrap());
    }

    #[test]
    fn falls_back_to_linearization_or_streaming_scan_and_rejects_non_pdf() {
        let lin = b"%PDF-1.6\n1 0 obj\n<< /Linearized 1 /L 1000 /N 88 /T 500 >>\nendobj\n";
        let p1 = temp_pdf("linearized.pdf", lin);
        assert_eq!(pdf_page_count(&p1), Some(88));
        let _ = std::fs::remove_dir_all(p1.parent().unwrap());

        let broken = b"%PDF-1.4\n2 0 obj << /Type /Pages /Count 7 >> endobj\n";
        let p2 = temp_pdf("broken_xref.pdf", broken);
        assert_eq!(pdf_page_count(&p2), Some(7));
        let _ = std::fs::remove_dir_all(p2.parent().unwrap());

        let not_pdf = temp_pdf("notes.txt", b"hello world\n");
        assert_eq!(pdf_page_count(&not_pdf), None);
        let _ = std::fs::remove_dir_all(not_pdf.parent().unwrap());
    }
}
