/**
 * Small syntax helpers shared by the 2D algebra parser and the 3D algebra
 * input. They only inspect parentheses/commas/identifiers; mathjs remains the
 * parser and evaluator for actual expressions.
 */

export function parenthesesBalanced(text: string): boolean {
  let depth = 0;
  for (const ch of text) {
    if (ch === '(') depth += 1;
    else if (ch === ')') {
      depth -= 1;
      if (depth < 0) return false;
    }
  }
  return depth === 0;
}

export function containsIdentifier(text: string, identifier: string): boolean {
  const tokens: string[] = text.match(/[A-Za-z_][A-Za-z0-9_]*/g) ?? [];
  return tokens.includes(identifier);
}

/**
 * Split comma-separated arguments at top level. Function-call arguments such as
 * `sin(a, b)` stay inside the same part. Returns null for unbalanced brackets.
 */
export function splitTopLevelList(inner: string): string[] | null {
  const parts: string[] = [];
  let depth = 0;
  let start = 0;
  for (let index = 0; index < inner.length; index += 1) {
    const ch = inner[index];
    if (ch === '(' || ch === '[' || ch === '{') depth += 1;
    else if (ch === ')' || ch === ']' || ch === '}') depth -= 1;
    else if (ch === ',' && depth === 0) {
      parts.push(inner.slice(start, index).trim());
      start = index + 1;
    }
    if (depth < 0) return null;
  }
  if (depth !== 0) return null;
  parts.push(inner.slice(start).trim());
  return parts;
}

/** Return the inside of a fully wrapping `( ... )` group, else null. */
export function outerParenthesesInner(text: string): string | null {
  const trimmed = text.trim();
  if (!trimmed.startsWith('(') || !trimmed.endsWith(')')) return null;
  let depth = 0;
  for (let index = 0; index < trimmed.length; index += 1) {
    if (trimmed[index] === '(') depth += 1;
    else if (trimmed[index] === ')') {
      depth -= 1;
      if (depth < 0) return null;
      if (depth === 0 && index < trimmed.length - 1) return null;
    }
  }
  return depth === 0 ? trimmed.slice(1, -1) : null;
}

/** Find the innermost command, retaining the source offsets for replacement.
 * A caller chooses which command names have special argument syntax. */
export function lastBoardCall(text: string, pattern: RegExp) {
  const call = [...text.matchAll(pattern)].at(-1);
  if (!call) return null;
  const start = call.index! + call[0].length;
  let depth = 1, end = start;
  for (; end < text.length; end++) {
    if (text[end] === '(') depth++;
    if (text[end] === ')' && --depth === 0) break;
  }
  const args = splitTopLevelList(text.slice(start,end));
  if (depth || !args || args.some(arg => !arg)) return null;
  return { name:call[1].toLowerCase(), index:call.index!, end, args };
}
