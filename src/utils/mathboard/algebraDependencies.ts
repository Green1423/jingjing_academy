import { normalizeBoardLatex, renameBoardSymbol } from './latexNotation';
import { containsIdentifier, lastBoardCall } from './expressionSyntax';
import { makeUniqueMathBoardId } from './objectId';
import type { UnresolvedExpression } from '@/types/mathboard';
import { mergeAlgebraObjects, type AlgebraInputResult } from './algebraInputResult';

type Definition = {
  kind: string;
  id: string;
  name?: string;
  label?: string | null;
  algebraInput?: string;
  settings?: UnresolvedExpression['settings'];
};

function definedName(source: string) {
  const match = /^\s*([a-zA-Z_]\w*)\s*(?:\(\s*x\s*(?:,\s*y\s*)?\))?\s*=/.exec(normalizeBoardLatex(source).normalize('NFKC'));
  return match?.[1];
}

function isFunction(obj: Definition) {
  return obj.kind === 'function' || obj.kind === 'surface3d' ||
    obj.settings?.kind === 'function' || obj.settings?.kind === 'surface3d' ||
    obj.kind === 'unresolved' && /^\s*\w+\s*\(\s*x\s*(?:,\s*y\s*)?\)\s*=/.test(normalizeBoardLatex(obj.algebraInput ?? ''));
}

function symbolOf(obj: Definition) {
  switch (obj.kind) {
    case 'unresolved': return obj.label ?? undefined;
    case 'slider': case 'slider3d': return obj.name;
    case 'point': case 'point3d': case 'vector': case 'vector3d': return obj.label?.trim();
    case 'function': case 'surface3d': return obj.label?.split('(')[0].trim();
  }
}

/** Conventional ax and xy in a curve mean products, unless the user has
 * already defined that multi-letter name. Never split the declaration. */
export function axisProducts(source: string, objects: Definition[], dimension: 2 | 3) {
  const eq = source.indexOf('=');
  const product = dimension === 2 ? /^\s*[xy]{2}\s*=/ : /^\s*[xyz]{2}\s*=/;
  const rhs = source.slice(eq + 1);
  const equation = (dimension === 2 ? ['x','y'] : ['x','y','z']).some(axis => containsIdentifier(rhs, axis));
  const prefix = eq >= 0 && !product.test(source) && !equation && /^\s*\w+\s*(?:\(\s*x\s*(?:,\s*y\s*)?\))?\s*$/.test(source.slice(0,eq)) ? eq + 1 : 0;
  return source.slice(0,prefix) + source.slice(prefix).replace(/[A-Za-z_]\w*/g, (word, i, body) => {
    if (!(dimension === 2 ? /^[a-z][xy]$/ : /^[a-z][xyz]$/).test(word) ||
        /^\s*\(/.test(body.slice(i + word.length)) || objects.some(obj => symbolOf(obj) === word)) return word;
    return word[0] + '*' + word[1];
  });
}

/** A bare f in a calculus command and f'(a) are calls for dependency
 * tracking too, including when f has not been defined yet. */
export function calculusCalls(source: string, dimension: 2 | 3, objects: Definition[]) {
  const vars = dimension === 2 ? '(x)' : '(x,y)';
  const functionArg = (name: string) => /^[a-zA-Z_]\w*$/.test(name) &&
    !/^(?:x|y|z|pi|e|tau|phi)$/.test(name) &&
    !objects.some(o => !isFunction(o) && symbolOf(o) === name) ? name + vars : name;
  let text = source.replace(/\bNIntegral\s*\(/gi,'Integral(');
  // IntegralBetween(f,g,a,b) has the sign of f-g, including reversed bounds.
  for (let i = 0; i < 16; i++) {
    const call = lastBoardCall(text,/\b(IntegralBetween)\s*\(/gi);
    if (!call || call.args.length !== 4) break;
    const [f,g,a,b] = call.args;
    text = text.slice(0,call.index) + `Integral((${functionArg(f)})-(${functionArg(g)}),${a},${b})` + text.slice(call.end+1);
  }
  return text.replace(/\b([A-Za-z_]\w*)\s*(['′]+|″)\s*\(/g, (_, name, marks) =>
    'DerivativeAt(' + name + '(x),' + (marks === '″' ? 2 : marks.length) + ',')
    .replace(/\b((?:Derivative|Differential|Integral|Limit(?:Above|Below)?|Tangent|Slope|Root|Extremum)\s*\(\s*)([A-Za-z_]\w*)(?=\s*[,)]|$)/gi,
      (part, prefix, name, index, text) => {
        const next = /^\s*,\s*([A-Za-z_]\w*)\s*[,)]/.exec(text.slice(index + part.length));
        return next?.[1] === name ? part : prefix + functionArg(name);
      });
}

/** Bound parameters in curves, sums and integrals are local. A slider
 * called t can still occur in the bounds of Integral(t,t,0,t). */
function freeVariables(source: string) {
  let text = source;
  for (let pass = 0; pass < 24; pass++) {
    const call = lastBoardCall(text,/\b(N?Integral|Limit(?:Above|Below)?|Sum|Product|Curve|Derivative)\s*\(/gi);
    if (!call) break;
    const { name:op, args } = call;
    const bodyCount = op === 'curve' ? 2 : 1;
    const explicit = op === 'curve' || op === 'sum' || op === 'product' ||
      (op.startsWith('limit') ? args.length === 3 : op.endsWith('integral') ? args.length % 2 === 0 : /^[a-zA-Z_]\w*$/.test(args[1] ?? ''));
    const bound = explicit ? args.splice(bodyCount,1)[0] : 'x';
    for (let i = 0; i < Math.min(bodyCount,args.length); i++)
      args[i] = args[i].replace(/[A-Za-z_]\w*/g, word => word === bound ? '0' : word);
    text = text.slice(0,call.index) + '(' + args.join(',') + text.slice(call.end);
  }
  return text;
}

/** Read the user's source before vector and function expansion loses its names. */
export function algebraDependencies(objects: Definition[]) {
  const symbols = new Map<string, string>();
  for (const obj of objects) {
    const name = symbolOf(obj);
    if (name) symbols.set((isFunction(obj) ? 'call:' : '') + name, obj.id);
  }
  const deps = new Map<string, Set<string>>();
  for (const obj of objects) {
    if (!obj.algebraInput) continue;
    const text = normalizeBoardLatex(obj.algebraInput).replace(/[！-～]/g, ch => String.fromCharCode(ch.charCodeAt(0) - 65248));
    const name = symbolOf(obj);
    const eq = text.indexOf('=');
    const originalBody = eq >= 0 && name && text.slice(0, eq).split('(')[0].trim() === name
      ? text.slice(eq + 1) : text;
    const dimension = obj.kind.endsWith('3d') ? 3 : 2;
    const body = freeVariables(calculusCalls(axisProducts(originalBody,objects,dimension), dimension, objects));
    const ids = new Set<string>();
    for (const match of body.matchAll(/\\[a-zA-Z]+|[a-zA-Z_]\w*/g)) {
      if (match[0].startsWith('\\')) continue;
      const call = /^\s*\(/.test(body.slice(match.index! + match[0].length));
      const id = symbols.get((call ? 'call:' : '') + match[0]);
      if (id) ids.add(id);
    }
    if (ids.size) deps.set(obj.id, ids);
  }
  return deps;
}

type BoardItem = import('@/types/mathboard').MathBoardObject | import('@/types/mathboard3d').MathBoard3DObject;
type Parser<T> = (source: string, objects: T[], id: string | undefined) => AlgebraInputResult<T>;

export function algebraSettings(value: unknown): UnresolvedExpression['settings'] {
  if (!value || typeof value !== 'object') return;
  const raw = value as Record<string, unknown>;
  if (typeof raw.kind !== 'string') return;
  const settings: NonNullable<UnresolvedExpression['settings']> = { kind: raw.kind };
  for (const key of ['xMin', 'xMax', 'yMin', 'yMax', 'zMin', 'zMax'] as const) {
    const v = raw[key];
    if (typeof v === 'number' && Number.isFinite(v) || typeof v === 'string' && v.trim()) settings[key] = v;
  }
  for (const key of ['min', 'max', 'step', 'resolution', 'strokeWidth', 'fillOpacity'] as const) {
    const v = raw[key];
    if (typeof v === 'number' && Number.isFinite(v)) settings[key] = v;
  }
  for (const key of ['xMinOpen', 'xMaxOpen', 'wireframe', 'dashed'] as const) {
    if (typeof raw[key] === 'boolean') settings[key] = raw[key];
  }
  return settings;
}

function unresolved(source: string, error: string, id: string, previous?: BoardItem): UnresolvedExpression {
  return {
    kind: 'unresolved', id, algebraInput: source.trim(), error,
    label: previous && symbolOf(previous),
    settings: previous?.kind === 'unresolved' ? previous.settings : algebraSettings(previous),
    color: previous?.color, hidden: previous?.hidden, labelOffset: previous?.labelOffset,
  };
}

/** Accept any non-empty input. Invalid rows are data, never executable geometry. */
export function submitAlgebra<T extends BoardItem>(
  objects: T[], raw: string, editId: string | undefined, axes: readonly string[], parse: Parser<T>,
): AlgebraInputResult<T> {
  const normalized = normalizeBoardLatex(raw);
  const rhs = freeVariables(normalized.slice(normalized.indexOf('=') + 1));
  const lhs = definedName(raw);
  // The parameter in a=x²-y² is an operand. a=Integral(x,0,1) is a declaration.
  const relation = lhs && (normalized.split('=')[0].includes('(')
    ? containsIdentifier(rhs, axes.at(-1)!) : axes.some(axis => containsIdentifier(rhs, axis)));
  // Coordinate equations may occur any number of times. Only actual declarations
  // update by name, including when the new right-hand side is incomplete.
  const name = lhs && !relation && !axes.includes(lhs) ? lhs : undefined;
  const call = isFunction({ kind: 'unresolved', id: '', algebraInput: raw.normalize('NFKC') });
  const target = editId ? objects.find(o => o.id === editId)
    : name ? objects.find(o => symbolOf(o) === name && isFunction(o) === call) : undefined;
  const result = parse(raw, objects, target?.id);
  if (result.ok && (result.objects.length || !target)) return result;
  const id = target?.id ?? makeUniqueMathBoardId('expr', new Set(objects.map(o => o.id)));
  const error = result.ok ? '此表达式只有计算结果，无法绘制' : result.error;
  const row = unresolved(raw, error, id, target);
  if (name && !objects.some(o => o.id !== target?.id && symbolOf(o) === name && isFunction(o) === call)) {
    row.label = name;
  }
  return { ok: true, primaryId: id, objects: [row as T], message: error };
}

/** Replacing the type of an input also keeps its identity and display preferences. */
export function adoptDefinition<T extends BoardItem>(target: T, result: AlgebraInputResult<T>, current: T[]): AlgebraInputResult<T> {
  if (!result.ok || !result.objects.length) return result;
  if (current.some(o => o.id !== target.id && o.id === result.primaryId)) return {ok:false, error:'此名称已有定义'};
  const restored = result.objects.map(o => {
    if (o.id !== result.primaryId) return o;
    const saved = target.kind === 'unresolved' && target.settings?.kind === o.kind ? target.settings : undefined;
    const next = { ...o, ...saved, id: target.id, labelOffset: target.labelOffset, hidden: target.hidden, color: target.color ?? o.color };
    if (saved && (o.kind === 'slider' || o.kind === 'slider3d')) {
      next.min = Math.min(saved.min ?? o.min, o.value);
      next.max = Math.max(saved.max ?? o.max, o.value);
    }
    if (saved && target.label && isFunction(o) && !definedName(o.algebraInput ?? '')) {
      next.label = target.label + (o.kind === 'surface3d' ? '(x,y)' : '');
    }
    return next;
  });
  return { ...result, primaryId: target.id, objects: restored };
}

/** New definitions also create edges to previously unresolved rows. Visit only
 * the changed branch, keeping the entire edit in one undoable document update. */
export function propagateAlgebraChange<T extends BoardItem>(
  previous: T[], change: AlgebraInputResult<T>, edit: Parser<T>,
): AlgebraInputResult<T> {
  if (!change.ok || !change.objects.length) return change;
  let objects = mergeAlgebraObjects(previous, change.objects);
  const root = change.primaryId;
  const before = previous.find(o => o.id === root);
  const after = objects.find(o => o.id === root);
  if (!after) return { ok: false, error: '找不到修改的对象' };
  const oldName = before && symbolOf(before);
  // Preserve references on a rename. Only rewrite whole identifiers in submitted definitions.
  const newName = symbolOf(after);
  const affected = new Set(change.objects.map(o => o.id));
  if (oldName && oldName !== newName) {
    const oldGraph = algebraDependencies(previous);
    objects = objects.map(obj => {
      if (obj.id === root || !obj.algebraInput || !oldGraph.get(obj.id)?.has(root)) return obj;
      affected.add(obj.id);
      if (!newName) return unresolved(obj.algebraInput, '引用的名称已改变', obj.id, obj) as T;
      const products = before?.kind === 'slider' ? 'xy' : before?.kind === 'slider3d' ? 'xyz' : '';
      const axes = [...products].filter(axis => !previous.some(o => symbolOf(o) === oldName + axis));
      return { ...obj, algebraInput: renameBoardSymbol(obj.algebraInput, oldName, newName, axes) };
    });
  }
  const graph = algebraDependencies(objects);
  const children = new Map<string, string[]>();
  for (const [id, parents] of graph) for (const parent of parents) {
    if (!children.has(parent)) children.set(parent, []);
    children.get(parent)!.push(id);
  }
  for (const id of affected) for (const child of children.get(id) ?? []) affected.add(child);
  const counts = new Map<string, number>();
  const ready: string[] = [];
  for (const id of affected) {
    const count = [...(graph.get(id) ?? [])].filter(parent => affected.has(parent)).length;
    counts.set(id, count);
    if (!count) ready.push(id);
  }
  for (const id of ready) {
    for (const child of children.get(id) ?? []) {
      const count = counts.get(child)! - 1;
      counts.set(child, count);
      if (!count) ready.push(child);
    }
  }
  const invalid = new Set(objects.filter(o => o.kind === 'unresolved' && !affected.has(o.id)).map(o => o.id));
  for (const id of ready) {
    const obj = objects.find(o => o.id === id);
    if (!obj?.algebraInput) continue;
    const blocked = [...(graph.get(id) ?? [])].some(parent => invalid.has(parent));
    if (!blocked && id === root) {
      if (obj.kind === 'unresolved') invalid.add(id);
      continue;
    }
    const result = blocked ? { ok: false as const, error: '上游表达式暂时无法绘制' } : edit(obj.algebraInput, objects, id);
    if (!result.ok || !result.objects.length) {
      invalid.add(id);
      const error = result.ok ? '此表达式无法绘制' : result.error;
      objects = objects.map(o => o.id === id ? unresolved(obj.algebraInput!, error, id, obj) as T : o);
    } else {
      objects = mergeAlgebraObjects(objects, result.objects);
    }
  }
  if (ready.length !== affected.size) {
    objects = objects.map(o => counts.get(o.id) && o.algebraInput
      ? unresolved(o.algebraInput, '表达式存在循环依赖，请检查引用', o.id, o) as T : o);
  }
  return { ...change, objects };
}

/** Substitute already validated function bodies into calls, keeping the displayed source intact. */
export function expandBoardFunctions(source: string, objects: (Definition & { expr?: string })[], dimension: 2 | 3) {
  const functions = new Map<string, string>();
  for (const obj of objects) {
    if (obj.kind !== (dimension === 2 ? 'function' : 'surface3d')) continue;
    const name = symbolOf(obj);
    if (name && obj.expr && !obj.expr.includes('=')) functions.set(name, obj.expr);
  }
  if (!functions.size) return source;
  const eq = source.indexOf('=');
  const start = eq > 0 && !containsIdentifier(source.slice(eq + 1), dimension === 2 ? 'y' : 'z') && /^\s*[a-zA-Z_]\w*\s*\(\s*x\s*(,\s*y\s*)?\)\s*$/.test(source.slice(0, eq)) ? eq + 1 : 0;
  let text = source.slice(start);
  for (let pass = 0; pass < 64; pass++) {
    let replaced = false;
    const calls = [...text.matchAll(/([A-Za-z_]\w*)\s*\(/g)];
    for (const match of calls.reverse()) {
      const expr = functions.get(match[1]);
      if (!expr) continue;
      const args: string[] = [];
      let depth = 0;
      let pos = match.index! + match[0].length;
      let end = pos;
      for (; end < text.length; end++) {
        if (!depth && (text[end] === ',' || text[end] === ')')) {
          args.push(text.slice(pos, end).trim());
          if (text[end] === ')') break;
          pos = end + 1;
        } else if (text[end] === '(') depth++;
        else if (text[end] === ')') depth--;
      }
      if (end === text.length || args.length !== dimension - 1 || args.some(a => !a)) throw new Error('函数参数无效');
      const body = expr.replace(/[A-Za-z_]\w*/g, id => id === 'x' ? '(' + args[0] + ')' :
        dimension === 3 && id === 'y' ? '(' + args[1] + ')' : id);
      text = text.slice(0, match.index) + '(' + body + ')' + text.slice(end + 1);
      if (text.length > 4096) throw new Error('函数嵌套过多');
      replaced = true;
      break;
    }
    if (!replaced) return source.slice(0, start) + text;
  }
  throw new Error('函数嵌套过多');
}
