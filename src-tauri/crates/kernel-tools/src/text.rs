//! Shared text normalization helpers.

pub(crate) fn strip_html_tags(input: &str) -> String {
    let mut out = String::with_capacity(input.len().min(32_000));
    let mut in_tag = false;
    for ch in input.chars() {
        match ch {
            '<' => in_tag = true,
            '>' => {
                in_tag = false;
                out.push(' ');
            }
            _ if !in_tag => out.push(ch),
            _ => {}
        }
    }
    out.split_whitespace().collect::<Vec<_>>().join(" ")
}
