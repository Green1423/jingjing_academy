import { buildChartBlock } from '@/utils/chartTemplates';
import { buildFlowchartBlock } from '@/utils/flowchartCatalog';

/**
 * Static, dependency-free code hints for the Markdown note editor.
 *
 * The note editor stays a plain <textarea>: every function here only reads the
 * current text plus caret offset and returns the items to render, the exact
 * range they replace and, optionally, a selection inside the inserted text.
 * That keeps autosave / external-sync logic in NoteEditorView untouched.
 */

export type CompletionContextKind = 'markdown' | 'mermaid' | 'chart' | 'code';

export interface MarkdownCompletionItem {
  id: string;
  label: string;
  detail: string;
  insertText: string;
  /** Selection relative to the start of insertText after accepting. */
  selectStart?: number;
  selectEnd?: number;
}

export interface MarkdownCompletionResult {
  context: CompletionContextKind;
  scopeLabel: string;
  items: MarkdownCompletionItem[];
  /** Half-open range replaced on accept (absolute offsets in the Markdown). */
  replaceStart: number;
  replaceEnd: number;
}

export interface CompletionRequestOptions {
  /** Ctrl+Space: fall back to the full catalog when no typed trigger matches. */
  manual?: boolean;
}

const SCOPE_MARKDOWN = 'Markdown 语法';
const SCOPE_MERMAID = 'Mermaid 流程图';
const SCOPE_CHART = 'Chart JSON';

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

function countOccurrences(haystack: string, needle: string): number {
  if (!needle) return 0;
  let count = 0;
  let from = 0;
  for (;;) {
    const found = haystack.indexOf(needle, from);
    if (found < 0) return count;
    count += 1;
    from = found + needle.length;
  }
}

function countChar(text: string, char: string): number {
  let count = 0;
  for (const ch of text) if (ch === char) count += 1;
  return count;
}

function isEscaped(text: string, index: number): boolean {
  let backslashes = 0;
  for (let i = index - 1; i >= 0 && text[i] === '\\'; i -= 1) backslashes += 1;
  return backslashes % 2 === 1;
}

/** Prefix every non-empty continuation line with the current line's indent. */
function indentContinuation(text: string, indent: string): string {
  if (!indent) return text;
  return text
    .split('\n')
    .map((line, index) => (index === 0 || line.length === 0 ? line : indent + line))
    .join('\n');
}

function makeItem(
  id: string,
  label: string,
  detail: string,
  insertText: string,
  placeholder?: string,
): MarkdownCompletionItem {
  if (!placeholder) return { id, label, detail, insertText };
  const start = insertText.indexOf(placeholder);
  if (start < 0) return { id, label, detail, insertText };
  return {
    id,
    label,
    detail,
    insertText,
    selectStart: start,
    selectEnd: start + placeholder.length,
  };
}

/* -------------------------------------------------------------------------- */
/* Fence context                                                               */
/* -------------------------------------------------------------------------- */

export interface FenceContextInfo {
  kind: 'mermaid' | 'chart' | 'code';
  contentStart: number;
  contentEnd: number;
}

function fenceLanguageKind(info: string): FenceContextInfo['kind'] {
  const language = info.trim().split(/\s+/)[0]?.toLowerCase() ?? '';
  if (language === 'flowchart' || language === 'mermaid') return 'mermaid';
  if (language === 'chart' || language === 'echarts') return 'chart';
  return 'code';
}

/** Find the fenced block that contains the caret (any language, so non-diagram fences suppress Markdown hints). */
export function detectFenceContext(markdown: string, caret: number): FenceContextInfo | null {
  const lines = markdown.split('\n');
  let offset = 0;
  let fence: {
    char: string;
    length: number;
    kind: FenceContextInfo['kind'];
    contentStart: number;
  } | null = null;

  for (const line of lines) {
    const lineStart = offset;
    const lineEnd = lineStart + line.length;
    if (fence) {
      const closing = /^ {0,3}(`{3,}|~{3,})[ \t]*$/.exec(line);
      if (closing && closing[1][0] === fence.char && closing[1].length >= fence.length) {
        if (caret >= fence.contentStart && caret < lineStart) {
          return { kind: fence.kind, contentStart: fence.contentStart, contentEnd: lineStart };
        }
        fence = null;
      }
    } else {
      const opening = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line);
      // CommonMark: a backtick fence's info string cannot contain a backtick.
      if (opening && !(opening[1][0] === '`' && opening[2].includes('`'))) {
        const marker = opening[1];
        fence = {
          char: marker[0],
          length: marker.length,
          kind: fenceLanguageKind(opening[2]),
          // No trailing newline yet means the block has no content line to stand on.
          contentStart: lineEnd < markdown.length ? lineEnd + 1 : markdown.length + 1,
        };
      }
    }
    offset = lineEnd + 1;
  }

  if (fence && caret >= fence.contentStart && caret <= markdown.length) {
    return { kind: fence.kind, contentStart: fence.contentStart, contentEnd: markdown.length };
  }
  return null;
}

/** True when the caret sits on a fence line that closes a block opened above it. */
function isClosingFenceLine(markdown: string, caret: number): boolean {
  const lines = markdown.split('\n');
  let offset = 0;
  let open: { char: string; length: number } | null = null;
  for (const line of lines) {
    const lineStart = offset;
    const lineEnd = lineStart + line.length;
    if (caret >= lineStart && caret <= lineEnd) {
      if (!open) return false;
      const closing = /^ {0,3}(`{3,}|~{3,})[ \t]*$/.exec(line);
      return !!closing && closing[1][0] === open.char && closing[1].length >= open.length;
    }
    if (open) {
      const closing = /^ {0,3}(`{3,}|~{3,})[ \t]*$/.exec(line);
      if (closing && closing[1][0] === open.char && closing[1].length >= open.length) open = null;
    } else {
      const opening = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line);
      if (opening && !(opening[1][0] === '`' && opening[2].includes('`'))) {
        open = { char: opening[1][0], length: opening[1].length };
      }
    }
    offset = lineEnd + 1;
  }
  return false;
}

/* -------------------------------------------------------------------------- */
/* Markdown snippets                                                           */
/* -------------------------------------------------------------------------- */

const HEADING_NAMES = ['一级标题', '二级标题', '三级标题', '四级标题', '五级标题', '六级标题'];
const TABLE_THREE =
  '| 列 1 | 列 2 | 列 3 |\n| --- | --- | --- |\n| 内容 | 公式 $x^2$ | 内容 |';
const TABLE_TWO = '| 项目 | 说明 |\n| --- | --- |\n| 内容 | 内容 |';

interface FenceBlockSeed {
  keys: string[];
  item: MarkdownCompletionItem;
}

const FENCE_BLOCK_SEEDS: FenceBlockSeed[] = [
  {
    keys: ['code', 'text', 'plain'],
    item: {
      id: 'fence-code',
      label: '代码块',
      detail: '``` 通用代码围栏',
      insertText: '```\n\n```',
      selectStart: 4,
      selectEnd: 4,
    },
  },
  {
    keys: ['ts', 'typescript'],
    item: {
      id: 'fence-ts',
      label: 'TypeScript 代码块',
      detail: '```ts 带语言标注',
      insertText: '```ts\n\n```',
      selectStart: 6,
      selectEnd: 6,
    },
  },
  {
    keys: ['js', 'javascript', 'jsx'],
    item: {
      id: 'fence-js',
      label: 'JavaScript 代码块',
      detail: '```js 带语言标注',
      insertText: '```js\n\n```',
      selectStart: 6,
      selectEnd: 6,
    },
  },
  {
    keys: ['py', 'python'],
    item: {
      id: 'fence-py',
      label: 'Python 代码块',
      detail: '```python 带语言标注',
      insertText: '```python\n\n```',
      selectStart: 10,
      selectEnd: 10,
    },
  },
  {
    keys: ['rs', 'rust'],
    item: {
      id: 'fence-rust',
      label: 'Rust 代码块',
      detail: '```rust 带语言标注',
      insertText: '```rust\n\n```',
      selectStart: 8,
      selectEnd: 8,
    },
  },
  {
    keys: ['json'],
    item: {
      id: 'fence-json',
      label: 'JSON 代码块',
      detail: '```json 带语言标注',
      insertText: '```json\n{\n  "key": "value"\n}\n```',
      selectStart: 13,
      selectEnd: 16,
    },
  },
  {
    keys: ['html', 'xml'],
    item: {
      id: 'fence-html',
      label: 'HTML 代码块',
      detail: '```html 带语言标注',
      insertText: '```html\n\n```',
      selectStart: 8,
      selectEnd: 8,
    },
  },
  {
    keys: ['css'],
    item: {
      id: 'fence-css',
      label: 'CSS 代码块',
      detail: '```css 带语言标注',
      insertText: '```css\n\n```',
      selectStart: 7,
      selectEnd: 7,
    },
  },
  {
    keys: ['sql'],
    item: {
      id: 'fence-sql',
      label: 'SQL 代码块',
      detail: '```sql 带语言标注',
      insertText: '```sql\nSELECT * FROM table_name;\n```',
      selectStart: 21,
      selectEnd: 31,
    },
  },
  {
    keys: ['sh', 'bash', 'shell', 'ps1'],
    item: {
      id: 'fence-bash',
      label: 'Shell 代码块',
      detail: '```bash 带语言标注',
      insertText: '```bash\n\n```',
      selectStart: 8,
      selectEnd: 8,
    },
  },
  {
    keys: ['c', 'cpp', 'cc', 'c++'],
    item: {
      id: 'fence-cpp',
      label: 'C/C++ 代码块',
      detail: '```cpp 带语言标注',
      insertText: '```cpp\n\n```',
      selectStart: 7,
      selectEnd: 7,
    },
  },
  {
    keys: ['flowchart', 'mermaid'],
    item: {
      id: 'fence-flowchart',
      label: '流程图 · flowchart',
      detail: '插入 Mermaid 起始代码块',
      insertText: buildFlowchartBlock('start-end'),
    },
  },
  {
    keys: ['chart', 'echarts'],
    item: {
      id: 'fence-chart',
      label: '图表 · chart',
      detail: '插入 ECharts JSON 起始代码块',
      insertText: buildChartBlock('bar-score'),
    },
  },
];

function matchMarkdownTrigger(
  caret: number,
  lineStart: number,
  lineBeforeCaret: string,
): MarkdownCompletionResult | null {
  const indent = /^[ \t]*/.exec(lineBeforeCaret)?.[0] ?? '';

  // ``` / ~~~ fenced blocks, optionally narrowed by a partial language name.
  const fenceMatch = /^ {0,3}(`{3,}|~{3,})([A-Za-z0-9_+.-]*)$/.exec(lineBeforeCaret);
  if (fenceMatch) {
    const typedLanguage = fenceMatch[2].toLowerCase();
    const seeds = typedLanguage
      ? FENCE_BLOCK_SEEDS.filter((seed) => seed.keys.some((key) => key.startsWith(typedLanguage)))
      : FENCE_BLOCK_SEEDS;
    if (seeds.length === 0) return null;
    return {
      context: 'markdown',
      scopeLabel: SCOPE_MARKDOWN,
      items: seeds.map((seed) => ({
        ...seed.item,
        insertText: indentContinuation(seed.item.insertText, indent),
      })),
      replaceStart: caret - fenceMatch[1].length - fenceMatch[2].length,
      replaceEnd: caret,
    };
  }

  // Headings: show the typed level first, then the remaining levels.
  const headingMatch = /^( {0,3})(#{1,6})$/.exec(lineBeforeCaret);
  if (headingMatch) {
    const typedLevel = headingMatch[2].length;
    const levels = [1, 2, 3, 4, 5, 6].sort((a, b) => {
      if (a === typedLevel) return -1;
      if (b === typedLevel) return 1;
      return a - b;
    });
    return {
      context: 'markdown',
      scopeLabel: SCOPE_MARKDOWN,
      items: levels.map((level) => {
        const hashes = '#'.repeat(level);
        return makeItem(
          `heading-${level}`,
          `${hashes} ${HEADING_NAMES[level - 1]}`,
          `Markdown 标题 · ${hashes} 标题`,
          `${hashes} 标题`,
          '标题',
        );
      }),
      replaceStart: caret - headingMatch[2].length,
      replaceEnd: caret,
    };
  }

  // Task list: "- [", "- [ ", "- [ ]", "* []" …
  const taskMatch = /^([ \t]*)([-*+])([ \t]+)\[[ \t]*\]?$/.exec(lineBeforeCaret);
  if (taskMatch) {
    const marker = taskMatch[2];
    return {
      context: 'markdown',
      scopeLabel: SCOPE_MARKDOWN,
      items: [makeItem('task-item', '任务列表项', `${marker} [ ] 待办事项`, `${marker} [ ] 任务`, '任务')],
      replaceStart: lineStart + taskMatch[1].length,
      replaceEnd: caret,
    };
  }

  const bulletMatch = /^([ \t]*)([-*+])([ \t]?)$/.exec(lineBeforeCaret);
  if (bulletMatch) {
    const marker = bulletMatch[2];
    return {
      context: 'markdown',
      scopeLabel: SCOPE_MARKDOWN,
      items: [
        makeItem('bullet-item', '无序列表项', `${marker} 列表项`, `${marker} 列表项`, '列表项'),
        makeItem('task-item', '任务列表项', '- [ ] 待办事项', `${marker} [ ] 任务`, '任务'),
      ],
      replaceStart: lineStart + bulletMatch[1].length,
      replaceEnd: caret,
    };
  }

  const orderedMatch = /^([ \t]*)(\d+)([.)])([ \t]?)$/.exec(lineBeforeCaret);
  if (orderedMatch) {
    const head = `${orderedMatch[2]}${orderedMatch[3]}`;
    return {
      context: 'markdown',
      scopeLabel: SCOPE_MARKDOWN,
      items: [makeItem('ordered-item', '有序列表项', `${head} 自动编号`, `${head} 列表项`, '列表项')],
      replaceStart: lineStart + orderedMatch[1].length,
      replaceEnd: caret,
    };
  }

  const quoteMatch = /^([ \t]*)(>+)[ \t]?$/.exec(lineBeforeCaret);
  if (quoteMatch) {
    const prefix = quoteMatch[2];
    return {
      context: 'markdown',
      scopeLabel: SCOPE_MARKDOWN,
      items: [makeItem('quote', '引用', '> 引用段落', `${prefix} 引用内容`, '引用内容')],
      replaceStart: lineStart + quoteMatch[1].length,
      replaceEnd: caret,
    };
  }

  // Table start: a lone pipe at the beginning of a line.
  if (/^[ \t]*\|$/.test(lineBeforeCaret)) {
    return {
      context: 'markdown',
      scopeLabel: SCOPE_MARKDOWN,
      items: [
        makeItem('table-3', '三列表格', '表头 + 分隔线 + 示例行', indentContinuation(TABLE_THREE, indent)),
        makeItem('table-2', '两列表格', '表头 + 分隔线 + 示例行', indentContinuation(TABLE_TWO, indent)),
      ],
      replaceStart: caret - 1,
      replaceEnd: caret,
    };
  }

  // Inline emphasis: only when the trailing marker is still unpaired on this line.
  if (
    lineBeforeCaret.endsWith('**') &&
    !lineBeforeCaret.endsWith('***') &&
    countOccurrences(lineBeforeCaret, '**') % 2 === 1
  ) {
    return {
      context: 'markdown',
      scopeLabel: SCOPE_MARKDOWN,
      items: [makeItem('bold', '粗体', '**粗体文本** · 行内', '**粗体文本**', '粗体文本')],
      replaceStart: caret - 2,
      replaceEnd: caret,
    };
  }
  if (
    lineBeforeCaret.endsWith('~~') &&
    !lineBeforeCaret.endsWith('~~~') &&
    countOccurrences(lineBeforeCaret, '~~') % 2 === 1
  ) {
    return {
      context: 'markdown',
      scopeLabel: SCOPE_MARKDOWN,
      items: [makeItem('strike', '删除线', '~~删除文本~~ · 行内', '~~删除文本~~', '删除文本')],
      replaceStart: caret - 2,
      replaceEnd: caret,
    };
  }

  // Inline code: an unpaired single backtick.
  if (
    lineBeforeCaret.endsWith('`') &&
    !lineBeforeCaret.endsWith('``') &&
    !isEscaped(lineBeforeCaret, lineBeforeCaret.length - 1) &&
    countChar(lineBeforeCaret, '`') % 2 === 1
  ) {
    return {
      context: 'markdown',
      scopeLabel: SCOPE_MARKDOWN,
      items: [makeItem('inline-code', '行内代码', '`code` · 行内', '`code`', 'code')],
      replaceStart: caret - 1,
      replaceEnd: caret,
    };
  }

  // Math: $$ opens a display formula, $ opens an inline formula.
  if (
    lineBeforeCaret.endsWith('$$') &&
    !isEscaped(lineBeforeCaret, lineBeforeCaret.length - 2) &&
    countOccurrences(lineBeforeCaret, '$$') % 2 === 1
  ) {
    return {
      context: 'markdown',
      scopeLabel: SCOPE_MARKDOWN,
      items: [
        makeItem(
          'math-block',
          '块级公式',
          '$$ … $$ 独占一段',
          indentContinuation('$$\nE = mc^2\n$$', indent),
          'E = mc^2',
        ),
      ],
      replaceStart: caret - 2,
      replaceEnd: caret,
    };
  }
  if (
    lineBeforeCaret.endsWith('$') &&
    !lineBeforeCaret.endsWith('$$') &&
    !isEscaped(lineBeforeCaret, lineBeforeCaret.length - 1) &&
    countChar(lineBeforeCaret, '$') % 2 === 1
  ) {
    return {
      context: 'markdown',
      scopeLabel: SCOPE_MARKDOWN,
      items: [makeItem('math-inline', '行内公式', '$ … $ · 行内', '$E = mc^2$', 'E = mc^2')],
      replaceStart: caret - 1,
      replaceEnd: caret,
    };
  }

  // Links and images: "[", "[]", "![", "![]".
  const imageMatch = /!\[(?:\])?$/.exec(lineBeforeCaret);
  if (imageMatch && !isEscaped(lineBeforeCaret, imageMatch.index)) {
    return {
      context: 'markdown',
      scopeLabel: SCOPE_MARKDOWN,
      items: [makeItem('image', '图片', '![alt](url) · 行内图片', '![图片描述](https://)', '图片描述')],
      replaceStart: caret - imageMatch[0].length,
      replaceEnd: caret,
    };
  }
  const linkMatch = /\[(?:\])?$/.exec(lineBeforeCaret);
  if (linkMatch && lineBeforeCaret[linkMatch.index - 1] !== '!' && !isEscaped(lineBeforeCaret, linkMatch.index)) {
    return {
      context: 'markdown',
      scopeLabel: SCOPE_MARKDOWN,
      items: [
        makeItem('link', '链接', '[文字](url) · Ctrl+K 快捷键', '[链接文字](https://)', '链接文字'),
      ],
      replaceStart: caret - linkMatch[0].length,
      replaceEnd: caret,
    };
  }

  return null;
}

function buildManualMarkdown(caret: number, lineBeforeCaret: string): MarkdownCompletionResult {
  const indent = /^[ \t]*/.exec(lineBeforeCaret)?.[0] ?? '';
  const atBlankLine = lineBeforeCaret.trim().length === 0;
  const items: MarkdownCompletionItem[] = [];

  if (atBlankLine) {
    for (const level of [1, 2, 3]) {
      const hashes = '#'.repeat(level);
      items.push(
        makeItem(
          `manual-heading-${level}`,
          `${hashes} ${HEADING_NAMES[level - 1]}`,
          `Markdown 标题 · ${hashes} 标题`,
          `${hashes} 标题`,
          '标题',
        ),
      );
    }
    items.push(
      makeItem('manual-bullet', '无序列表项', '- 列表项', '- 列表项', '列表项'),
      makeItem('manual-ordered', '有序列表项', '1. 自动编号', '1. 列表项', '列表项'),
      makeItem('manual-task', '任务列表项', '- [ ] 待办事项', '- [ ] 任务', '任务'),
      makeItem('manual-quote', '引用', '> 引用段落', '> 引用内容', '引用内容'),
    );
  }

  items.push(
    makeItem('manual-bold', '粗体', '**粗体文本** · 行内', '**粗体文本**', '粗体文本'),
    makeItem('manual-strike', '删除线', '~~删除文本~~ · 行内', '~~删除文本~~', '删除文本'),
    makeItem('manual-inline-code', '行内代码', '`code` · 行内', '`code`', 'code'),
    makeItem('manual-inline-math', '行内公式', '$ … $', '$E = mc^2$', 'E = mc^2'),
    makeItem('manual-link', '链接', '[文字](url)', '[链接文字](https://)', '链接文字'),
    makeItem('manual-image', '图片', '![alt](url)', '![图片描述](https://)', '图片描述'),
  );

  if (atBlankLine) {
    items.push(
      makeItem('manual-table-3', '三列表格', '表头 + 分隔线 + 示例行', indentContinuation(TABLE_THREE, indent)),
      makeItem('manual-table-2', '两列表格', '表头 + 分隔线 + 示例行', indentContinuation(TABLE_TWO, indent)),
      {
        id: 'manual-code-fence',
        label: '代码块',
        detail: '``` 围栏代码',
        insertText: indentContinuation('```\n\n```', indent),
        selectStart: 4,
        selectEnd: 4,
      },
      makeItem(
        'manual-flowchart',
        '流程图代码块',
        'Mermaid flowchart 起始模板',
        indentContinuation(buildFlowchartBlock('start-end'), indent),
      ),
      makeItem(
        'manual-chart',
        '图表代码块',
        'ECharts chart JSON 起始模板',
        indentContinuation(buildChartBlock('bar-score'), indent),
      ),
      makeItem(
        'manual-block-math',
        '块级公式',
        '$$ … $$ 独占一段',
        indentContinuation('$$\nE = mc^2\n$$', indent),
        'E = mc^2',
      ),
    );
  }

  return {
    context: 'markdown',
    scopeLabel: SCOPE_MARKDOWN,
    items,
    replaceStart: caret,
    replaceEnd: caret,
  };
}

/* -------------------------------------------------------------------------- */
/* Mermaid (```flowchart / ```mermaid)                                         */
/* -------------------------------------------------------------------------- */

interface MermaidShape {
  id: string;
  label: string;
  detail: string;
  defaultId: string;
  placeholder: string;
  format: (id: string, label: string) => string;
}

const MERMAID_SHAPES: MermaidShape[] = [
  {
    id: 'start-end',
    label: '开始 / 结束',
    detail: '([开始/结束]) · 胶囊节点',
    defaultId: 'S',
    placeholder: '开始',
    format: (id, label) => `${id}([${label}])`,
  },
  {
    id: 'process',
    label: '处理节点',
    detail: '[节点] · 矩形处理步骤',
    defaultId: 'P',
    placeholder: '处理步骤',
    format: (id, label) => `${id}[${label}]`,
  },
  {
    id: 'decision',
    label: '判定',
    detail: '{判定} · 菱形条件分支',
    defaultId: 'D',
    placeholder: '条件判断?',
    format: (id, label) => `${id}{${label}}`,
  },
  {
    id: 'subprocess',
    label: '子流程',
    detail: '[[子流程]] · 内部子流程',
    defaultId: 'SP',
    placeholder: '子流程',
    format: (id, label) => `${id}[[${label}]]`,
  },
  {
    id: 'input-output',
    label: '输入 / 输出',
    detail: '[/输入输出/] · 平行四边形',
    defaultId: 'IO',
    placeholder: '输入输出',
    format: (id, label) => `${id}[/${label}/]`,
  },
  {
    id: 'connector',
    label: '连接点',
    detail: '((连接点)) · 圆形连接',
    defaultId: 'C',
    placeholder: '连接点',
    format: (id, label) => `${id}((${label}))`,
  },
];

function buildMermaidShapeItems(typedId: string | null): MarkdownCompletionItem[] {
  return MERMAID_SHAPES.map((shape) => {
    const id = typedId ?? shape.defaultId;
    const placeholder =
      shape.id === 'start-end' && /^e(?:nd)?$/i.test(id) ? '结束' : shape.placeholder;
    const insertText = shape.format(id, placeholder);
    const start = insertText.indexOf(placeholder);
    return {
      id: `mermaid-shape-${shape.id}`,
      label: shape.label,
      detail: shape.detail,
      insertText,
      ...(start >= 0 ? { selectStart: start, selectEnd: start + placeholder.length } : {}),
    };
  });
}

const MERMAID_ARROWS: MarkdownCompletionItem[] = [
  { id: 'mermaid-arrow-solid', label: '箭头 -->', detail: '指向下一个节点', insertText: '--> ' },
  {
    id: 'mermaid-arrow-label',
    label: '带标签箭头',
    detail: '-->|标签| 条件分支，如 -->|是|',
    insertText: '-->|是| ',
  },
  { id: 'mermaid-arrow-line', label: '无箭头连线', detail: '--- 无方向连接', insertText: '--- ' },
  { id: 'mermaid-arrow-dotted', label: '虚线箭头', detail: '-.-> 虚线连接', insertText: '-.-> ' },
  { id: 'mermaid-arrow-thick', label: '粗箭头', detail: '==> 加粗连接', insertText: '==> ' },
];

function buildMermaidDirectionItems(
  keyword: 'flowchart' | 'graph',
  indent: string,
  filter = '',
): MarkdownCompletionItem[] {
  const wanted = filter.toUpperCase();
  return [
    { dir: 'TD', hint: '从上到下' },
    { dir: 'LR', hint: '从左到右' },
    { dir: 'BT', hint: '从下到上' },
    { dir: 'RL', hint: '从右到左' },
  ]
    .filter((entry) => entry.dir.startsWith(wanted))
    .map((entry) => ({
      id: `mermaid-direction-${keyword}-${entry.dir}`,
      label: `${keyword} ${entry.dir}`,
      detail: `方向 · ${entry.hint}`,
      insertText: `${keyword} ${entry.dir}\n${indent}    `,
    }));
}

function mermaidSubgraphItem(indent: string): MarkdownCompletionItem {
  const insertText = indentContinuation('subgraph 子图名称\n    A[步骤] --> B[步骤]\nend', indent);
  return makeItem('mermaid-subgraph', 'subgraph … end', '子图 · 可嵌套分组', insertText, '子图名称');
}

function resolveMermaidAuto(doc: string, caret: number): MarkdownCompletionResult | null {
  const lineStart = doc.lastIndexOf('\n', caret - 1) + 1;
  const line = doc.slice(lineStart, caret);
  const indent = /^[ \t]*/.exec(line)?.[0] ?? '';
  const trimmed = line.slice(indent.length);

  // A single identifier at the start of the line: direction / subgraph keyword or a node id.
  if (/^[A-Za-z_][A-Za-z0-9_]*$/.test(trimmed)) {
    const lower = trimmed.toLowerCase();
    const isLower = trimmed === lower;
    if (isLower && ('flowchart'.startsWith(lower) || 'graph'.startsWith(lower))) {
      const keyword = 'flowchart'.startsWith(lower) ? 'flowchart' : 'graph';
      return {
        context: 'mermaid',
        scopeLabel: SCOPE_MERMAID,
        items: buildMermaidDirectionItems(keyword, indent),
        replaceStart: lineStart + indent.length,
        replaceEnd: caret,
      };
    }
    if (isLower && 'subgraph'.startsWith(lower)) {
      return {
        context: 'mermaid',
        scopeLabel: SCOPE_MERMAID,
        items: [mermaidSubgraphItem(indent)],
        replaceStart: lineStart + indent.length,
        replaceEnd: caret,
      };
    }
    return {
      context: 'mermaid',
      scopeLabel: SCOPE_MERMAID,
      items: buildMermaidShapeItems(trimmed),
      replaceStart: caret - trimmed.length,
      replaceEnd: caret,
    };
  }

  // "flowchart T" / "graph L" → narrow the direction choices.
  const direction = /^([ \t]*)(flowchart|graph)[ \t]+([A-Za-z]*)$/i.exec(line);
  if (direction) {
    const keyword = direction[2].toLowerCase() === 'graph' ? 'graph' : 'flowchart';
    const items = buildMermaidDirectionItems(keyword, direction[1], direction[3]);
    if (items.length > 0) {
      return {
        context: 'mermaid',
        scopeLabel: SCOPE_MERMAID,
        items,
        replaceStart: lineStart + direction[1].length,
        replaceEnd: caret,
      };
    }
  }

  // A node id right after an arrow: "A --> B", "A -->|是| B".
  const afterArrow = /(?:-->|---|-\.->|==>)(?:\|[^|]*\|)?[ \t]*([A-Za-z_][A-Za-z0-9_]*)$/.exec(
    trimmed,
  );
  if (afterArrow) {
    const id = afterArrow[1];
    return {
      context: 'mermaid',
      scopeLabel: SCOPE_MERMAID,
      items: buildMermaidShapeItems(id),
      replaceStart: caret - id.length,
      replaceEnd: caret,
    };
  }

  // Typing the start of an arrow after a node: "-" / "--".
  const hyphenRun = /-+$/.exec(trimmed);
  if (hyphenRun && trimmed.slice(0, trimmed.length - hyphenRun[0].length).trim().length > 0) {
    return {
      context: 'mermaid',
      scopeLabel: SCOPE_MERMAID,
      items: MERMAID_ARROWS,
      replaceStart: caret - hyphenRun[0].length,
      replaceEnd: caret,
    };
  }

  return null;
}

function buildManualMermaid(doc: string, caret: number): MarkdownCompletionResult | null {
  const lineStart = doc.lastIndexOf('\n', caret - 1) + 1;
  const line = doc.slice(lineStart, caret);
  const indent = /^[ \t]*/.exec(line)?.[0] ?? '';
  const blank = line.trim().length === 0;
  const items: MarkdownCompletionItem[] = [];

  if (blank) {
    items.push(...buildMermaidDirectionItems('flowchart', indent).slice(0, 2));
    items.push(mermaidSubgraphItem(indent));
    items.push(...buildMermaidShapeItems(null));
    items.push(...MERMAID_ARROWS);
  } else {
    items.push(...buildMermaidShapeItems(null));
    items.push(...MERMAID_ARROWS);
  }

  if (items.length === 0) return null;
  return {
    context: 'mermaid',
    scopeLabel: SCOPE_MERMAID,
    items,
    replaceStart: caret,
    replaceEnd: caret,
  };
}

/* -------------------------------------------------------------------------- */
/* Chart JSON (```chart / ```echarts)                                          */
/* -------------------------------------------------------------------------- */

interface ChartKeyDef {
  key: string;
  label: string;
  detail: string;
  valueText: string;
  placeholder?: string;
}

const CHART_TOP_LEVEL_KEYS: ChartKeyDef[] = [
  {
    key: 'type',
    label: '"type"',
    detail: '图表类型 · bar / line / pie / scatter / radar / gauge / funnel / heatmap / treemap / sunburst / themeRiver / candlestick / boxplot / graph / sankey / tree / parallel / calendar / pictorialBar / lines / map / custom',
    valueText: '"bar"',
    placeholder: 'bar',
  },
  {
    key: 'variant',
    label: '"variant"',
    detail: '同一图表大类下的样式变体（可选）',
    valueText: '"basic"',
    placeholder: 'basic',
  },
  {
    key: 'title',
    label: '"title"',
    detail: '图表标题（字符串）',
    valueText: '"图表标题"',
    placeholder: '图表标题',
  },
  {
    key: 'labels',
    label: '"labels"',
    detail: '分类标签（字符串数组）',
    valueText: '["类别 1", "类别 2"]',
    placeholder: '"类别 1", "类别 2"',
  },
  {
    key: 'series',
    label: '"series"',
    detail: '数据系列 · name + data',
    valueText: '[{ "name": "数据", "data": [10, 20] }]',
    placeholder: '数据',
  },
];

const CHART_SERIES_KEYS: ChartKeyDef[] = [
  { key: 'name', label: '"name"', detail: '系列名称（字符串）', valueText: '"数据系列"', placeholder: '数据系列' },
  { key: 'data', label: '"data"', detail: '系列数据（数值数组）', valueText: '[10, 20, 30]', placeholder: '10, 20, 30' },
];

interface ChartValueDef {
  value: string;
  label: string;
  detail: string;
  /** Text compared with what the user typed inside a string (type / label values). */
  match?: string;
  placeholder?: string;
}

const CHART_TYPE_VALUES: ChartValueDef[] = [
  { value: '"bar"', label: 'bar', detail: '柱状图', match: 'bar', placeholder: 'bar' },
  { value: '"line"', label: 'line', detail: '折线图', match: 'line', placeholder: 'line' },
  { value: '"area"', label: 'area', detail: '面积图', match: 'area', placeholder: 'area' },
  { value: '"pie"', label: 'pie', detail: '饼图', match: 'pie', placeholder: 'pie' },
  { value: '"scatter"', label: 'scatter', detail: '散点图', match: 'scatter', placeholder: 'scatter' },
  { value: '"radar"', label: 'radar', detail: '雷达图', match: 'radar', placeholder: 'radar' },
  { value: '"gauge"', label: 'gauge', detail: '仪表盘', match: 'gauge', placeholder: 'gauge' },
  { value: '"funnel"', label: 'funnel', detail: '漏斗图', match: 'funnel', placeholder: 'funnel' },
  { value: '"heatmap"', label: 'heatmap', detail: '热力图', match: 'heatmap', placeholder: 'heatmap' },
  { value: '"treemap"', label: 'treemap', detail: '矩形树图', match: 'treemap', placeholder: 'treemap' },
  { value: '"sunburst"', label: 'sunburst', detail: '旭日图', match: 'sunburst', placeholder: 'sunburst' },
  { value: '"themeRiver"', label: 'themeRiver', detail: '主题河流图', match: 'themeRiver', placeholder: 'themeRiver' },
  { value: '"candlestick"', label: 'candlestick', detail: 'K线图（OHLC）', match: 'candlestick', placeholder: 'candlestick' },
  { value: '"boxplot"', label: 'boxplot', detail: '箱线图', match: 'boxplot', placeholder: 'boxplot' },
  { value: '"graph"', label: 'graph', detail: '关系图（节点与链接）', match: 'graph', placeholder: 'graph' },
  { value: '"sankey"', label: 'sankey', detail: '桑基图（流向与权重）', match: 'sankey', placeholder: 'sankey' },
  { value: '"tree"', label: 'tree', detail: '树图', match: 'tree', placeholder: 'tree' },
  { value: '"parallel"', label: 'parallel', detail: '平行坐标图', match: 'parallel', placeholder: 'parallel' },
  { value: '"calendar"', label: 'calendar', detail: '日历热力图', match: 'calendar', placeholder: 'calendar' },
  { value: '"pictorialBar"', label: 'pictorialBar', detail: '象形柱图', match: 'pictorial', placeholder: 'pictorialBar' },
  { value: '"lines"', label: 'lines', detail: '路径图（四元坐标：起点X、起点Y、终点X、终点Y）', match: 'lines', placeholder: 'lines' },
  { value: '"map"', label: 'map', detail: '世界地图（英文区域名 + 数值）', match: 'map', placeholder: 'map' },
  { value: '"custom"', label: 'custom', detail: '自定义系列（直方图 / 甘特图）', match: 'custom', placeholder: 'custom' },
];

const CHART_VARIANT_VALUES: ChartValueDef[] = [
  { value: '"basic"', label: 'basic', detail: '基础样式（可省略）', match: 'basic', placeholder: 'basic' },
  { value: '"horizontal"', label: 'horizontal', detail: '横向条形 / 横向箱线图', match: 'horizontal', placeholder: 'horizontal' },
  { value: '"stacked"', label: 'stacked', detail: '堆叠柱状图 / 堆叠象形柱图', match: 'stacked', placeholder: 'stacked' },
  { value: '"horizontalStacked"', label: 'horizontalStacked', detail: '横向堆叠条形图', match: 'horizontal', placeholder: 'horizontal' },
  { value: '"rounded"', label: 'rounded', detail: '圆角柱状图 / 圆角热力图 / 圆角环形图 / 圆角矩形树图 / 圆角旭日图', match: 'rounded', placeholder: 'rounded' },
  { value: '"smooth"', label: 'smooth', detail: '平滑折线', match: 'smooth', placeholder: 'smooth' },
  { value: '"step"', label: 'step', detail: '阶梯折线', match: 'step', placeholder: 'step' },
  { value: '"area"', label: 'area', detail: '面积图 / 面积雷达图', match: 'area', placeholder: 'area' },
  { value: '"stackedArea"', label: 'stackedArea', detail: '堆叠面积图', match: 'stacked', placeholder: 'stacked' },
  { value: '"donut"', label: 'donut', detail: '环形图', match: 'donut', placeholder: 'donut' },
  { value: '"rose"', label: 'rose', detail: '南丁格尔玫瑰图', match: 'rose', placeholder: 'rose' },
  { value: '"labeled"', label: 'labeled', detail: '外侧标签饼图', match: 'labeled', placeholder: 'labeled' },
  { value: '"bubble"', label: 'bubble', detail: '气泡图', match: 'bubble', placeholder: 'bubble' },
  { value: '"effect"', label: 'effect', detail: '涟漪散点图 / 流动箭头路径图', match: 'effect', placeholder: 'effect' },
  { value: '"polar"', label: 'polar', detail: '极坐标柱状图 / 极坐标折线图 / 极坐标散点图', match: 'polar', placeholder: 'polar' },
  { value: '"polarStacked"', label: 'polarStacked', detail: '极坐标堆叠柱状图', match: 'polar', placeholder: 'polarStacked' },
  { value: '"waterfall"', label: 'waterfall', detail: '瀑布图', match: 'waterfall', placeholder: 'waterfall' },
  { value: '"sorted"', label: 'sorted', detail: '排序柱状图（渲染时降序）', match: 'sorted', placeholder: 'sorted' },
  { value: '"background"', label: 'background', detail: '带背景轨道柱状图', match: 'background', placeholder: 'background' },
  { value: '"positiveNegative"', label: 'positiveNegative', detail: '正负柱状图（正负异色）', match: 'positive', placeholder: 'positiveNegative' },
  { value: '"rotateLabels"', label: 'rotateLabels', detail: '斜排标签柱状图', match: 'rotate', placeholder: 'rotateLabels' },
  { value: '"gradientArea"', label: 'gradientArea', detail: '渐变面积折线图', match: 'gradient', placeholder: 'gradientArea' },
  { value: '"gradientStackedArea"', label: 'gradientStackedArea', detail: '渐变堆叠面积图', match: 'gradient', placeholder: 'gradientStackedArea' },
  { value: '"markPoint"', label: 'markPoint', detail: '带最值标注与均值线的折线图', match: 'mark', placeholder: 'markPoint' },
  { value: '"dualAxis"', label: 'dualAxis', detail: '双纵轴折线图（至少 2 个系列）', match: 'dual', placeholder: 'dualAxis' },
  { value: '"dial"', label: 'dial', detail: '经典指针仪表盘', match: 'dial', placeholder: 'dial' },
  { value: '"grade"', label: 'grade', detail: '等级仪表盘（三段色带）', match: 'grade', placeholder: 'grade' },
  { value: '"speedometer"', label: 'speedometer', detail: '速度表仪表盘', match: 'speed', placeholder: 'speedometer' },
  { value: '"pyramid"', label: 'pyramid', detail: '金字塔漏斗图', match: 'pyramid', placeholder: 'pyramid' },
  { value: '"left"', label: 'left', detail: '左对齐漏斗图', match: 'left', placeholder: 'left' },
  { value: '"circle"', label: 'circle', detail: '圆形雷达图 / 圆点象形柱图', match: 'circle', placeholder: 'circle' },
  { value: '"diamond"', label: 'diamond', detail: '菱形象形柱图', match: 'diamond', placeholder: 'diamond' },
  { value: '"circular"', label: 'circular', detail: '环形关系图', match: 'circular', placeholder: 'circular' },
  { value: '"vertical"', label: 'vertical', detail: '纵向桑基图 / 纵向树图 / 纵向日历图', match: 'vertical', placeholder: 'vertical' },
  { value: '"radial"', label: 'radial', detail: '径向树图', match: 'radial', placeholder: 'radial' },
  { value: '"bottomUp"', label: 'bottomUp', detail: '自底向上树图', match: 'bottom', placeholder: 'bottomUp' },
  { value: '"rightAligned"', label: 'rightAligned', detail: '右对齐桑基图', match: 'right', placeholder: 'rightAligned' },
  { value: '"ma"', label: 'ma', detail: 'K线均线图（MA5 / MA10 / MA20）', match: 'ma', placeholder: 'ma' },
  { value: '"hollow"', label: 'hollow', detail: '空心K线图', match: 'hollow', placeholder: 'hollow' },
  { value: '"scatter"', label: 'scatter', detail: '日历散点图（仅用于 calendar）', match: 'scatter', placeholder: 'scatter' },
  { value: '"stack"', label: 'stack', detail: '堆叠折线图', match: 'stack', placeholder: 'stack' },
  { value: '"gradientLine"', label: 'gradientLine', detail: '渐变描边折线图', match: 'gradient', placeholder: 'gradientLine' },
  { value: '"areaPieces"', label: 'areaPieces', detail: '分段着色面积图', match: 'pieces', placeholder: 'areaPieces' },
  { value: '"bump"', label: 'bump', detail: '凹凸排名图（至少 2 个系列）', match: 'bump', placeholder: 'bump' },
  { value: '"log"', label: 'log', detail: '对数轴折线图（数值须 > 0）', match: 'log', placeholder: 'log' },
  { value: '"markLine"', label: 'markLine', detail: '带均值 / 最值参考线的折线图', match: 'mark', placeholder: 'markLine' },
  { value: '"yCategory"', label: 'yCategory', detail: 'Y 轴为类目轴的垂直折线图', match: 'ycategory', placeholder: 'yCategory' },
  { value: '"confidenceBand"', label: 'confidenceBand', detail: '置信带折线图（仅第一个系列）', match: 'confidence', placeholder: 'confidenceBand' },
  { value: '"halfDonut"', label: 'halfDonut', detail: '半环形图', match: 'half', placeholder: 'halfDonut' },
  { value: '"nested"', label: 'nested', detail: '嵌套环形图（至少 2 个系列）', match: 'nested', placeholder: 'nested' },
  { value: '"richText"', label: 'richText', detail: '富文本标签饼图 / 富文本标签柱状图', match: 'rich', placeholder: 'richText' },
  { value: '"labelAlign"', label: 'labelAlign', detail: '边缘对齐标签饼图', match: 'align', placeholder: 'labelAlign' },
  { value: '"scrollLegend"', label: 'scrollLegend', detail: '滚动图例饼图', match: 'legend', placeholder: 'scrollLegend' },
  { value: '"regression"', label: 'regression', detail: '线性回归散点图', match: 'regression', placeholder: 'regression' },
  { value: '"labelTop"', label: 'labelTop', detail: '顶部坐标标签散点图', match: 'labeltop', placeholder: 'labelTop' },
  { value: '"bubbleGradient"', label: 'bubbleGradient', detail: '径向渐变气泡图', match: 'gradient', placeholder: 'bubbleGradient' },
  { value: '"styled"', label: 'styled', detail: '自定义样式雷达图', match: 'styled', placeholder: 'styled' },
  { value: '"multiple"', label: 'multiple', detail: '多雷达图（至少 2 个系列）', match: 'multiple', placeholder: 'multiple' },
  { value: '"temperature"', label: 'temperature', detail: '温度仪表盘（°C）', match: 'temperature', placeholder: 'temperature' },
  { value: '"ring"', label: 'ring', detail: '得分环仪表盘', match: 'ring', placeholder: 'ring' },
  { value: '"barometer"', label: 'barometer', detail: '半圆气压表仪表盘', match: 'barometer', placeholder: 'barometer' },
  { value: '"car"', label: 'car', detail: '汽车速度表仪表盘', match: 'car', placeholder: 'car' },
  { value: '"compare"', label: 'compare', detail: '并排对比漏斗图（至少 2 个系列）', match: 'compare', placeholder: 'compare' },
  { value: '"gradient"', label: 'gradient', detail: '渐变柱状图 / 渐变漏斗图', match: 'gradient', placeholder: 'gradient' },
  { value: '"right"', label: 'right', detail: '右对齐漏斗图', match: 'right', placeholder: 'right' },
  { value: '"piecewise"', label: 'piecewise', detail: '分段色阶热力图', match: 'piecewise', placeholder: 'piecewise' },
  { value: '"dense"', label: 'dense', detail: '密集热力图（隐藏数值）', match: 'dense', placeholder: 'dense' },
  { value: '"parentLabels"', label: 'parentLabels', detail: '父级标签矩形树图', match: 'parent', placeholder: 'parentLabels' },
  { value: '"mapped"', label: 'mapped', detail: '视觉映射矩形树图', match: 'mapped', placeholder: 'mapped' },
  { value: '"rotateLabels"', label: 'rotateLabels', detail: '标签旋转旭日图', match: 'rotate', placeholder: 'rotateLabels' },
  { value: '"monochrome"', label: 'monochrome', detail: '单色旭日图', match: 'mono', placeholder: 'monochrome' },
  { value: '"large"', label: 'large', detail: '密集K线图 / 大规模散点图', match: 'large', placeholder: 'large' },
  { value: '"amplitude"', label: 'amplitude', detail: '振幅副图K线（最高−最低派生）', match: 'amplitude', placeholder: 'amplitude' },
  { value: '"directed"', label: 'directed', detail: '有向箭头关系图', match: 'directed', placeholder: 'directed' },
  { value: '"leftAligned"', label: 'leftAligned', detail: '左对齐桑基图', match: 'leftaligned', placeholder: 'leftAligned' },
  { value: '"levels"', label: 'levels', detail: '层级配色桑基图', match: 'levels', placeholder: 'levels' },
  { value: '"flowLabels"', label: 'flowLabels', detail: '带流量标签的桑基图', match: 'flow', placeholder: 'flowLabels' },
  { value: '"rtl"', label: 'rtl', detail: '从右到左树图', match: 'rtl', placeholder: 'rtl' },
  { value: '"polyline"', label: 'polyline', detail: '折线边树图', match: 'polyline', placeholder: 'polyline' },
  { value: '"visualMap"', label: 'visualMap', detail: '视觉映射平行坐标图', match: 'visual', placeholder: 'visualMap' },
  { value: '"stackNormalization"', label: 'stackNormalization', detail: '百分比堆叠柱状图', match: 'normal', placeholder: 'stackNormalization' },
  { value: '"stackRounded"', label: 'stackRounded', detail: '圆角堆叠柱状图', match: 'rounded', placeholder: 'stackRounded' },
  { value: '"staggerNegative"', label: 'staggerNegative', detail: '正负交错标签柱状图（仅第一个系列）', match: 'stagger', placeholder: 'staggerNegative' },
  { value: '"mixedLineBar"', label: 'mixedLineBar', detail: '折柱混合图（至少 2 个系列）', match: 'mixed', placeholder: 'mixedLineBar' },
  { value: '"multipleYAxes"', label: 'multipleYAxes', detail: '多纵轴柱状图（至少 2 个系列）', match: 'multiy', placeholder: 'multipleYAxes' },
  { value: '"polarRounded"', label: 'polarRounded', detail: '圆角极坐标柱状图', match: 'polar', placeholder: 'polarRounded' },
  { value: '"dotted"', label: 'dotted', detail: '虚线象形柱图', match: 'dotted', placeholder: 'dotted' },
  { value: '"triangle"', label: 'triangle', detail: '三角象形柱图', match: 'tri', placeholder: 'triangle' },
  { value: '"arrow"', label: 'arrow', detail: '箭头象形柱图', match: 'arrow', placeholder: 'arrow' },
  { value: '"pin"', label: 'pin', detail: '水滴象形柱图', match: 'pin', placeholder: 'pin' },
  { value: '"simple"', label: 'simple', detail: '简洁日历图（仅小圆点）', match: 'simple', placeholder: 'simple' },
  { value: '"labels"', label: 'labels', detail: '世界地图标签图（有数据的区域显示英文名）', match: 'labels', placeholder: 'labels' },
  { value: '"histogram"', label: 'histogram', detail: '直方图（自动分箱统计频数）', match: 'histogram', placeholder: 'histogram' },
  { value: '"gantt"', label: 'gantt', detail: '甘特图（开始时间 + 持续时长，至少 2 个系列）', match: 'gantt', placeholder: 'gantt' },
];

const CHART_VALUE_DEFS: Record<string, ChartValueDef[]> = {
  type: CHART_TYPE_VALUES,
  variant: CHART_VARIANT_VALUES,
  title: [
    { value: '"图表标题"', label: '标题示例', detail: '字符串 · "图表标题"', placeholder: '图表标题' },
  ],
  name: [
    { value: '"数据系列"', label: '名称示例', detail: '字符串 · "数据系列"', placeholder: '数据系列' },
  ],
  labels: [
    {
      value: '["类别 1", "类别 2"]',
      label: '标签数组',
      detail: '字符串数组示例',
      placeholder: '"类别 1", "类别 2"',
    },
  ],
  data: [
    { value: '[10, 20, 30]', label: '数据数组', detail: '数值数组示例', placeholder: '10, 20, 30' },
  ],
  series: [
    {
      value: '[{ "name": "数据", "data": [10, 20] }]',
      label: '系列数组',
      detail: '一个系列对象示例',
      placeholder: '数据',
    },
  ],
};

const CHART_LABEL_VALUES: ChartValueDef[] = [
  { value: '"类别 1"', label: '"类别 1"', detail: '标签元素', match: '类别 1', placeholder: '类别 1' },
  { value: '"类别 2"', label: '"类别 2"', detail: '标签元素', match: '类别 2', placeholder: '类别 2' },
  { value: '"类别 3"', label: '"类别 3"', detail: '标签元素', match: '类别 3', placeholder: '类别 3' },
];

function buildChartKeyItems(
  defs: ChartKeyDef[],
  existingKeys: string[],
  typedPrefix: string,
  comma: boolean,
): MarkdownCompletionItem[] {
  const prefix = typedPrefix.toLowerCase();
  return defs
    .filter((def) => !existingKeys.includes(def.key))
    .filter((def) => !prefix || def.key.toLowerCase().startsWith(prefix))
    .map((def) => {
      const fragment = `"${def.key}": ${def.valueText}`;
      const start = def.placeholder ? fragment.indexOf(def.placeholder) : -1;
      return {
        id: `chart-key-${def.key}`,
        label: def.label,
        detail: def.detail,
        insertText: fragment + (comma ? ',' : ''),
        ...(start >= 0 && def.placeholder
          ? { selectStart: start, selectEnd: start + def.placeholder.length }
          : {}),
      };
    });
}

function chartValueItems(
  key: string,
  defs: ChartValueDef[],
  comma: boolean,
): MarkdownCompletionItem[] {
  return defs.map((def, index) => {
    const start = def.placeholder ? def.value.indexOf(def.placeholder) : -1;
    return {
      id: `chart-value-${key}-${index}`,
      label: def.label,
      detail: def.detail,
      insertText: def.value + (comma ? ',' : ''),
      ...(start >= 0 && def.placeholder
        ? { selectStart: start, selectEnd: start + def.placeholder.length }
        : {}),
    };
  });
}

function chartStringValueItems(key: string, typedPrefix: string, comma: boolean): MarkdownCompletionItem[] {
  if (key === 'type') {
    const prefix = typedPrefix.toLowerCase();
    const matches = CHART_TYPE_VALUES.filter((def) => (def.match ?? '').toLowerCase().startsWith(prefix));
    return chartValueItems(key, matches, comma);
  }
  if (typedPrefix.length > 0) return [];
  return chartValueItems(key, CHART_VALUE_DEFS[key] ?? [], comma);
}

function chartLabelItems(typedPrefix: string, comma: boolean): MarkdownCompletionItem[] {
  const prefix = typedPrefix.toLowerCase();
  const matches = CHART_LABEL_VALUES.filter((def) => (def.match ?? '').toLowerCase().startsWith(prefix));
  return chartValueItems('label', matches, comma);
}

interface JsonContainerState {
  kind: '{' | '[';
  /** Property key that owns this container (array items inherit it). */
  ownerKey: string | null;
  /** Keys already completed before the caret inside this object. */
  keys: string[];
  /** Most recently completed property key (used while reading its value). */
  lastKey: string | null;
}

interface JsonPrefixScan {
  stack: JsonContainerState[];
  inString: boolean;
  stringStart: number;
}

function scanJsonPrefix(source: string, end: number): JsonPrefixScan {
  const stack: JsonContainerState[] = [];
  let inString = false;
  let stringStart = -1;
  let escaped = false;

  for (let i = 0; i < end && i < source.length; i += 1) {
    const ch = source[i];
    if (inString) {
      if (escaped) {
        escaped = false;
        continue;
      }
      if (ch === '\\') {
        escaped = true;
        continue;
      }
      if (ch === '"') {
        inString = false;
        let j = i + 1;
        while (j < source.length && /\s/.test(source[j])) j += 1;
        const top = stack[stack.length - 1];
        if (top && top.kind === '{' && source[j] === ':') {
          const key = source.slice(stringStart + 1, i);
          top.keys.push(key);
          top.lastKey = key;
        }
      }
      continue;
    }
    if (ch === '"') {
      inString = true;
      stringStart = i;
      continue;
    }
    if (ch === '{' || ch === '[') {
      const parent = stack[stack.length - 1];
      const ownerKey = parent
        ? parent.kind === '{'
          ? parent.lastKey
          : parent.ownerKey
        : null;
      stack.push({ kind: ch, ownerKey, keys: [], lastKey: null });
      continue;
    }
    if (ch === '}' || ch === ']') {
      stack.pop();
    }
  }

  return { stack, inString, stringStart };
}

function hasClosingQuoteOnLine(source: string, from: number): boolean {
  let escaped = false;
  for (let i = from; i < source.length; i += 1) {
    const ch = source[i];
    if (ch === '\n' || ch === '\r') return false;
    if (escaped) {
      escaped = false;
      continue;
    }
    if (ch === '\\') {
      escaped = true;
      continue;
    }
    if (ch === '"') return true;
  }
  return false;
}

/** Comma after the inserted fragment only when another sibling token follows. */
function chartNeedsComma(source: string, from: number): boolean {
  for (let i = from; i < source.length; i += 1) {
    const ch = source[i];
    if (ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r') continue;
    return ch !== '}' && ch !== ']' && ch !== ',';
  }
  return false;
}

function previousNonWhitespace(source: string, index: number): string {
  for (let i = index - 1; i >= 0; i -= 1) {
    if (!/\s/.test(source[i])) return source[i];
  }
  return '';
}

function chartSkeleton(indent: string): string {
  const child = `${indent}  `;
  return [
    '{',
    `${child}"type": "bar",`,
    `${child}"title": "图表标题",`,
    `${child}"labels": ["类别 1", "类别 2"],`,
    `${child}"series": [{ "name": "数据", "data": [10, 20] }]`,
    `${indent}}`,
  ].join('\n');
}

function resolveChart(
  caret: number,
  body: string,
  contentStart: number,
  manual: boolean,
): MarkdownCompletionResult | null {
  const rel = caret - contentStart;
  const scan = scanJsonPrefix(body, rel);
  const comma = chartNeedsComma(body, rel);

  if (scan.inString) {
    // Closed strings are someone else's token: only offer hints while a new string is being typed.
    if (hasClosingQuoteOnLine(body, rel)) return null;
    const top = scan.stack[scan.stack.length - 1];
    if (!top || scan.stringStart < 0) return null;
    const prev = previousNonWhitespace(body, scan.stringStart);
    const typedPrefix = body.slice(scan.stringStart + 1, rel);
    let items: MarkdownCompletionItem[] = [];

    if (top.kind === '{') {
      if (prev === ':' && top.lastKey) {
        items = chartStringValueItems(top.lastKey, typedPrefix, comma);
      } else if (prev === '{' || prev === ',') {
        const defs =
          top.ownerKey === null
            ? CHART_TOP_LEVEL_KEYS
            : top.ownerKey === 'series'
              ? CHART_SERIES_KEYS
              : [];
        items = buildChartKeyItems(defs, top.keys, typedPrefix, comma);
      }
    } else if (top.ownerKey === 'labels' && (prev === '[' || prev === ',')) {
      items = chartLabelItems(typedPrefix, comma);
    }

    if (items.length === 0) return null;
    return {
      context: 'chart',
      scopeLabel: SCOPE_CHART,
      items,
      replaceStart: contentStart + scan.stringStart,
      replaceEnd: caret,
    };
  }

  // Contextual trigger after a colon: `"type": ` / `"labels": `.
  const linePrefix = body.slice(body.lastIndexOf('\n', rel - 1) + 1, rel);
  const valueTrigger = /^[ \t]*"([A-Za-z_][A-Za-z0-9_]*)"[ \t]*:[ \t]*$/.exec(linePrefix);
  if (valueTrigger) {
    const defs = CHART_VALUE_DEFS[valueTrigger[1]] ?? [];
    const items = chartValueItems(valueTrigger[1], defs, comma);
    if (items.length > 0) {
      return { context: 'chart', scopeLabel: SCOPE_CHART, items, replaceStart: caret, replaceEnd: caret };
    }
  }

  if (!manual) return null;

  const top = scan.stack[scan.stack.length - 1];
  if (!top) {
    return {
      context: 'chart',
      scopeLabel: SCOPE_CHART,
      items: [
        {
          id: 'chart-template',
          label: '完整图表 JSON',
          detail: 'type / title / labels / series 示例',
          insertText: chartSkeleton(/^[ \t]*/.exec(linePrefix)?.[0] ?? ''),
        },
      ],
      replaceStart: caret,
      replaceEnd: caret,
    };
  }

  const prev = previousNonWhitespace(body, rel);
  let items: MarkdownCompletionItem[] = [];
  if (top.kind === '{') {
    if (prev === ':' && top.lastKey) {
      items = chartValueItems(top.lastKey, CHART_VALUE_DEFS[top.lastKey] ?? [], comma);
    } else {
      const defs =
        top.ownerKey === null
          ? CHART_TOP_LEVEL_KEYS
          : top.ownerKey === 'series'
            ? CHART_SERIES_KEYS
            : [];
      items = buildChartKeyItems(defs, top.keys, '', comma);
    }
  } else if (top.ownerKey === 'labels') {
    items = chartValueItems('label', CHART_LABEL_VALUES, comma);
  } else if (top.ownerKey === 'series') {
    items = [
      makeItem(
        'chart-series-object',
        '系列对象',
        'name + data 示例',
        `{ "name": "数据", "data": [10, 20] }${comma ? ',' : ''}`,
        '数据',
      ),
    ];
  }

  if (items.length === 0) return null;
  return { context: 'chart', scopeLabel: SCOPE_CHART, items, replaceStart: caret, replaceEnd: caret };
}

/* -------------------------------------------------------------------------- */
/* Public entry                                                                */
/* -------------------------------------------------------------------------- */

/**
 * Derive completion items for the given Markdown value and caret offset.
 * Returns null when nothing should be shown. With `manual: true` (Ctrl+Space)
 * a full catalog is returned when no typed trigger matches.
 */
export function getMarkdownCompletions(
  markdown: string,
  caret: number,
  options: CompletionRequestOptions = {},
): MarkdownCompletionResult | null {
  const doc = typeof markdown === 'string' ? markdown : '';
  const pos = clamp(Number.isFinite(caret) ? Math.trunc(caret) : doc.length, 0, doc.length);
  const manual = options.manual === true;
  const fence = detectFenceContext(doc, pos);

  if (fence) {
    if (fence.kind === 'code') {
      const lineStart = doc.lastIndexOf('\n', pos - 1) + 1;
      const lineBefore = doc.slice(lineStart, pos);
      const tokenMatch = /([A-Za-z_][A-Za-z0-9_]*)$/.exec(lineBefore);
      const prefix = tokenMatch?.[1] ?? '';
      if (!manual && prefix.length < 2) return null;
      const pool: MarkdownCompletionItem[] = [
        makeItem('code-fn', 'function', '函数声明', 'function name(args) {\n  \n}', 'name'),
        makeItem('code-const', 'const', '常量声明', 'const name = value;', 'name'),
        makeItem('code-let', 'let', '变量声明', 'let name = value;', 'name'),
        makeItem('code-ret', 'return', '返回值', 'return value;', 'value'),
        makeItem('code-if', 'if', '条件分支', 'if (cond) {\n  \n}', 'cond'),
        makeItem('code-for', 'for', '循环', 'for (let i = 0; i < n; i++) {\n  \n}', 'n'),
        makeItem('code-log', 'console.log', '控制台输出', 'console.log(value);', 'value'),
        makeItem('code-def', 'def (Python)', 'Python 函数', 'def name(args):\n    pass', 'name'),
        makeItem('code-print', 'print (Python)', 'Python 输出', 'print(value)', 'value'),
        makeItem('code-rust-fn', 'fn (Rust)', 'Rust 函数', 'fn name() -> () {\n    \n}', 'name'),
        makeItem('code-import', 'import', '模块导入', 'import { item } from "module";', 'item'),
      ];
      const items = prefix
        ? pool.filter((item) => item.label.toLowerCase().startsWith(prefix.toLowerCase()))
        : pool;
      if (items.length === 0) return null;
      return {
        context: 'code',
        scopeLabel: '代码片段',
        items,
        replaceStart: pos - prefix.length,
        replaceEnd: pos,
      };
    }
    if (fence.kind === 'mermaid') {
      const auto = resolveMermaidAuto(doc, pos);
      if (auto) return auto;
      return manual ? buildManualMermaid(doc, pos) : null;
    }
    return resolveChart(pos, doc.slice(fence.contentStart, fence.contentEnd), fence.contentStart, manual);
  }

  const lineStart = doc.lastIndexOf('\n', pos - 1) + 1;
  const lineBeforeCaret = doc.slice(lineStart, pos);
  const auto = matchMarkdownTrigger(pos, lineStart, lineBeforeCaret);
  if (auto) return manual || !isClosingFenceLine(doc, pos) ? auto : null;
  if (!manual) return null;
  return buildManualMarkdown(pos, lineBeforeCaret);
}
