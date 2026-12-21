/**
 * MathMarkdown temporarily replaces rendered inline/block HTML with private-use
 * tokens while it finishes Markdown processing. User-authored text is allowed
 * to contain any Unicode code point, including the old fixed E000T…E001 /
 * E000B…E001 markers. Pick a deterministic per-source prefix that cannot occur
 * in that source, so restoration only replaces tokens created by this pass.
 */
export function uniqueMathPlaceholderPrefix(source: string, kind: 'T' | 'B'): string {
  const start = `\uE000\uE003JJ${kind}`;
  let nonce = '';
  for (let attempt = 0; attempt <= source.length; attempt += 1) {
    const prefix = `${start}${nonce}\uE002`;
    if (!source.includes(prefix)) return prefix;
    nonce += '\uE004';
  }
  // Unreachable for finite input: every candidate grows and a source of N
  // UTF-16 units cannot contain all N+1 distinct growing prefixes.
  return `${start}${nonce}\uE002`;
}
