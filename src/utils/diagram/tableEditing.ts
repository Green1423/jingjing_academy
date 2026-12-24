/**
 * Splits a GFM pipe table row on top-level `|` characters only, ignoring `|` inside
 * inline/display math (`$...$`, `$$...$$`, `\(...\)`, `\[...\]`), inline code (`` `...` ``),
 * or escaped `\|`.
 */
export function splitTableRow(rowLine: string): string[] {
  const cells: string[] = [];
  let cur = '';
  let inCode = false;
  let inSingleDollar = false;
  let inDoubleDollar = false;
  let inParenMath = false;
  let inBracketMath = false;

  const s = rowLine.trim();
  let start = 0;
  let end = s.length;
  if (s.startsWith('|')) start += 1;
  if (end > start && s.endsWith('|') && s[end - 2] !== '\\') {
    end -= 1;
  }

  for (let i = start; i < end; i++) {
    const ch = s[i];
    const next = i + 1 < end ? s[i + 1] : '';

    if (ch === '\\' && i + 1 < end) {
      if (!inCode) {
        if (next === '(' && !inSingleDollar && !inDoubleDollar && !inBracketMath) {
          inParenMath = true;
          cur += '\\(';
          i += 1;
          continue;
        }
        if (next === ')' && inParenMath) {
          inParenMath = false;
          cur += '\\)';
          i += 1;
          continue;
        }
        if (next === '[' && !inSingleDollar && !inDoubleDollar && !inParenMath) {
          inBracketMath = true;
          cur += '\\[';
          i += 1;
          continue;
        }
        if (next === ']' && inBracketMath) {
          inBracketMath = false;
          cur += '\\]';
          i += 1;
          continue;
        }
      }
      // Escaped char (including \|, \$)
      cur += ch + next;
      i += 1;
      continue;
    }

    if (ch === '`' && !inSingleDollar && !inDoubleDollar && !inParenMath && !inBracketMath) {
      inCode = !inCode;
      cur += ch;
      continue;
    }

    if (!inCode && !inParenMath && !inBracketMath) {
      if (ch === '$' && next === '$' && !inSingleDollar) {
        inDoubleDollar = !inDoubleDollar;
        cur += '$$';
        i += 1;
        continue;
      }
      if (ch === '$' && !inDoubleDollar) {
        inSingleDollar = !inSingleDollar;
        cur += ch;
        continue;
      }
    }

    const insideAny = inCode || inSingleDollar || inDoubleDollar || inParenMath || inBracketMath;
    if (ch === '|' && !insideAny) {
      cells.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  cells.push(cur.trim());
  return cells;
}

export function isTableSeparatorLine(line: string): boolean {
  const t = line.trim();
  return t.includes('|') && /^\|?(\s*:?-{2,}:?\s*\|)+\s*(:?-{2,}:?)?\s*\|?$/.test(t);
}

export interface TableData {
  headers: string[];
  rows: string[][];
  separators?: string[];
}

export function rectangular(rows: string[][]) {
  const width = rows.reduce((n, row) => Math.max(n, row.length), 1);
  return rows.map(row => row.concat(Array<string>(width - row.length).fill('')));
}

export function pasteCells(rows: string[][], row: number, col: number, value: string) {
  const next = rows.map(r => [...r]);
  const data = value.replace(/\r\n?/g, '\n').replace(/\n$/, '').split('\n');
  data.forEach((line, i) => {
    const target = next[row + i] ??= [];
    while (target.length < col) target.push('');
    line.split('\t').forEach((cell, j) => { target[col + j] = cell; });
  });
  return rectangular(next);
}

export function parseTable(body: string): TableData {
  const [headers, separators, ...rows] = body.split(/\r\n?|\n/).map(line =>
    splitTableRow(line).map(cell => cell.replace(/\\\|/g, '|')));
  return { headers, separators, rows };
}

export function tableMarkdown({ headers, rows, separators }: TableData) {
  const line = (cells: string[]) => '| ' + cells.map(s => s.replace(/\|/g, '\\|').replace(/\r\n?|\n/g, ' ')).join(' | ') + ' |';
  return [line(headers), line(headers.map((_, i) => separators?.[i] || '---')), ...rows.map(line)].join('\n');
}
