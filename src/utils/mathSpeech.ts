// Pure deterministic math-aware speech fallback (TTS-only; never shown in UI).
import { transformFencedBlocks } from './markdownFences.ts';
const LATEX_SPEECH_WORDS: Record<string, string> = {
  alpha: '阿尔法', beta: '贝塔', gamma: '伽马', delta: '德尔塔', epsilon: '艾普西龙',
  theta: '西塔', lambda: '兰姆达', mu: '缪', pi: '派', rho: '柔', sigma: '西格玛',
  tau: '陶', phi: '斐', omega: '欧米伽', Gamma: '大写伽马', Delta: '大写德尔塔',
  Sigma: '大写西格玛', Omega: '大写欧米伽', infty: '无穷', partial: '偏',
  nabla: '纳布拉', times: '乘', cdot: '乘', div: '除以', pm: '正负', mp: '负正',
  le: '小于等于', leq: '小于等于', ge: '大于等于', geq: '大于等于',
  ne: '不等于', neq: '不等于', approx: '约等于', equiv: '恒等于', propto: '正比于',
  to: '趋近于', rightarrow: '趋近于', longrightarrow: '推出', Rightarrow: '推出',
  leftrightarrow: '等价于', iff: '等价于', in: '属于', notin: '不属于',
  subset: '包含于', subseteq: '包含于或等于', cup: '并', cap: '交', emptyset: '空集',
  forall: '对任意', exists: '存在', sin: '正弦', cos: '余弦', tan: '正切',
  log: '对数', ln: '自然对数', lim: '极限', max: '最大值', min: '最小值',
  det: '行列式', degree: '度', plusmn: '正负',
};

const OPERATOR_SPEECH: Record<string, string> = {
  sgn: '符号函数', det: '行列式', sin: '正弦', cos: '余弦', tan: '正切',
  log: '对数', ln: '自然对数', lim: '极限', max: '最大值', min: '最小值',
};

function wrapGroup(expr: string): string {
  const t = expr.trim();
  return /[+\-−]|加|减/.test(t) && !/^[a-zA-Z]{1,2}$/.test(t) ? `括号${t}括号` : t;
}

/**
 * Deterministic spoken form for the offline/retry fallback only. The primary
 * path is the isolated read-script model. This fallback must never replace a
 * formula with a placeholder such as “公式”: it verbalizes the actual math.
 */
export function latexMathToSpeech(latex: string): string {
  let s = latex
    .replace(/\\(?:left|right|displaystyle|textstyle|scriptstyle|limits|nolimits)\b/g, '')
    .replace(/\\(?:mathrm|mathit|mathbf|mathsf|mathcal)\{([^{}]*)\}/g, '$1')
    .replace(/\\(?:text|textbf|textrm|mbox)\{([^{}]*)\}/g, '$1')
    .replace(/\\[,;:!q ]/g, ' ')
    .replace(/\\%/g, '百分之')
    .replace(/\\\{/g, '左花括号')
    .replace(/\\\}/g, '右花括号');

  // Recursive-looking structural rewrites, innermost first.
  for (let pass = 0; pass < 12; pass += 1) {
    const before = s;
    s = s.replace(/\\(?:dfrac|tfrac|frac)\s*\{([^{}]+)\}\s*\{([^{}]+)\}/g, (_, num, den) =>
      `${latexMathToSpeech(den)}分之${wrapGroup(latexMathToSpeech(num))}`,
    );
    s = s.replace(/\\sqrt\s*\[([^\]]+)\]\s*\{([^{}]+)\}/g, (_, n, body) =>
      `${latexMathToSpeech(n)}次根号${latexMathToSpeech(body)}`,
    );
    s = s.replace(/\\sqrt\s*\{([^{}]+)\}/g, (_, body) => `根号${latexMathToSpeech(body)}`);
    if (before === s) break;
  }

  s = s
    .replace(/\\(?:operatorname\*?|mathrm)\{([^{}]*)\}/g, (_, name) => OPERATOR_SPEECH[name] ?? name)
    .replace(/\\sum(?:_\s*\{([^{}]*)\})?(?:\^\s*\{([^{}]*)\})?/g, (_, lower, upper) =>
      `西格玛求和${lower ? `，对${latexMathToSpeech(lower)}` : ''}${upper ? `，到${latexMathToSpeech(upper)}` : ''}`,
    )
    .replace(/\\prod(?:_\s*\{([^{}]*)\})?(?:\^\s*\{([^{}]*)\})?/g, (_, lower, upper) =>
      `连乘${lower ? `，对${latexMathToSpeech(lower)}` : ''}${upper ? `，到${latexMathToSpeech(upper)}` : ''}`,
    )
    .replace(/\\int(?:_\s*\{([^{}]*)\})?(?:\^\s*\{([^{}]*)\})?/g, (_, lower, upper) =>
      `积分${lower ? `，从${latexMathToSpeech(lower)}` : ''}${upper ? `，到${latexMathToSpeech(upper)}` : ''}`,
    );

  for (const [from, to] of Object.entries(LATEX_SPEECH_WORDS)) {
    s = s.replace(new RegExp(`\\\\${from}(?![A-Za-z])`, 'g'), to);
  }
  s = s
    .replace(/\^\s*(?:\{([^{}]+)\}|([A-Za-z0-9+\-]))/g, (_, group, single) => {
      const power = latexMathToSpeech(group ?? single ?? '');
      const clean = power.trim();
      if (clean === '2' || clean === '二') return '的平方';
      if (clean === '3' || clean === '三') return '的立方';
      if (/^[Tt]$|^转置$/.test(clean)) return '的转置';
      return `的${wrapGroup(clean)}次方`;
    })
    .replace(/_\s*(?:\{([^{}]+)\}|([A-Za-z0-9]))/g, (_, group, single) =>
      `下标${latexMathToSpeech(group ?? single ?? '')}`,
    )
    .replace(/\\(?:begin|end)\s*\{([^{}]+)\}/g, (_, env) => {
      if (String(env).includes('matrix')) return '矩阵，';
      return '';
    })
    .replace(/\\begin\s*\{([^{}]+)\}|\\end\s*\{([^{}]+)\}/g, '')
    .replace(/\\\\/g, '；')
    .replace(/\\([A-Za-z]+)/g, (_, command) => LATEX_SPEECH_WORDS[command] ?? command)
    .replace(/[{}]/g, '')
    .replace(/&/g, '，');

  s = s
    .replace(/[（(]/g, '，左括号')
    .replace(/[）)]/g, '右括号，')
    .replace(/[【\[]/g, '，左方括号')
    .replace(/[】\]]/g, '右方括号，')
    .replace(/[+＋]/g, '加')
    .replace(/-|−/g, '减')
    .replace(/[=＝]/g, '等于')
    .replace(/×|∗|\*/g, '乘')
    .replace(/·/g, '乘')
    .replace(/÷|\//g, '除以')
    .replace(/√/g, '根号')
    .replace(/±/g, '正负')
    .replace(/≤|≦/g, '小于等于')
    .replace(/≥|≧/g, '大于等于')
    .replace(/≠/g, '不等于')
    .replace(/≈/g, '约等于')
    .replace(/>/g, '大于')
    .replace(/</g, '小于')
    .replace(/∞/g, '无穷')
    .replace(/∈/g, '属于')
    .replace(/[→⇒]/g, '推出')
    .replace(/[，,]\s*/g, '，')
    .replace(/[；;]\s*/g, '；')
    .replace(/\s+/g, ' ')
    .replace(/，{2,}/g, '，')
    .replace(/；{2,}/g, '；')
    .trim();
  return s;
}

/** Deterministic math-aware speech fallback used only when the converter model fails. */
export function prepareFallbackSpeechText(raw: string): string {
  // Remove visualization/code fence bodies before math scanning and speech:
  // JSON keys, Mermaid arrows and SVG/LaTeX coordinates are not narration.
  const proseOnly = transformFencedBlocks(raw, ({ info, closed }) => {
    if (!closed) return ' 此处有一段尚未完成的图示或代码。 ';
    const language = info.trim().split(/\s+/)[0]?.toLowerCase() ?? '';
    if (language === 'mathboard') return ' 此处是一幅数学画板图示。 ';
    if (language === 'mermaid' || language === 'flowchart') return ' 此处是一幅流程图。 ';
    if (language === 'chart' || language === 'echarts') return ' 此处是一幅数据图表。 ';
    return ' 此处是一段代码示例。 ';
  });
  const display = proseOnly.replace(/\$\$([\s\S]*?)\$\$/g, (_, expr) => ` ${latexMathToSpeech(expr)} `);
  const inline = display.replace(/\$([^$\n]+)\$/g, (_, expr) => ` ${latexMathToSpeech(expr)} `);
  return inline
    .replace(/<\/?[a-zA-Z][^>]*>/g, ' ')
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '和').replace(/&lt;/g, '小于').replace(/&gt;/g, '大于')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/!?\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/^\s{0,3}(#{1,6}|[-+*>])\s+/gm, '')
    .replace(/[*_~#`>]/g, '')
    .replace(/\s+/g, ' ')
    .replace(/\s+([，。；！？、])/g, '$1')
    .trim();
}

/**
 * Last-resort guard around the deterministic speech rewrite. TTS preparation
 * must never leave `isTtsSpeaking` stuck or fail the whole utterance because
 * an unusual Markdown/LaTeX fragment tripped the richer verbalizer.
 */
export function safePrepareFallbackSpeechText(raw: string): string {
  try {
    const spoken = prepareFallbackSpeechText(raw);
    if (spoken) return spoken;
  } catch {
    // Fall through to the deliberately tiny formatter below.
  }
  return raw
    .replace(/\$\$([\s\S]*?)\$\$/g, (_, math) => ` ${String(math).replace(/\\[a-zA-Z]+|[{}^_$\\]/g, ' ')} `)
    .replace(/\$([^$\n]+)\$/g, (_, math) => ` ${String(math).replace(/\\[a-zA-Z]+|[{}^_$\\]/g, ' ')} `)
    .replace(/[`*_#>~]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}
