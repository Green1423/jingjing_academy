import { complex, parse, type FunctionNode, type OperatorNode, type SymbolNode } from 'mathjs';
import type { MathBoardObject, MathBoardSpec } from '@/types/mathboard';
import { makeMathBoardId } from './spec';
import { normalizeScalarNotation } from './scalarExpr';
import type { AlgebraInputResult } from './algebraInputResult';

const functions = new Set(['abs', 'arg', 'conj', 're', 'im', 'sqrt', 'exp', 'log', 'sin', 'cos', 'tan']);
const constants = new Set(['i', 'e', 'pi']);
const numberText = (n: number) => String(Number(n.toPrecision(12)));
export function formatComplex(x: number, y: number) {
  return !y ? numberText(x) : (x ? numberText(x) : '') + (y < 0 ? '-' : x ? '+' : '') +
    (Math.abs(y) === 1 ? '' : numberText(Math.abs(y))) + 'i';
}

export function nextComplexName(objects: MathBoardObject[]) {
  const used = new Set(objects.map(o => o.label));
  let index = 1;
  while (used.has('z' + index)) index++;
  return 'z' + index;
}

/** Evaluate a scalar complex AST only. No assignments, member access, arrays or user functions. */
export function parseComplexInput(raw: string, spec: MathBoardSpec, editId?: string): AlgebraInputResult<MathBoardObject> {
  try {
    const text = normalizeScalarNotation(raw);
    const named = /^([A-Za-z_]\w*)\s*=\s*(.*)$/.exec(text);
    const target = spec.objects.find(o => o.id === editId);
    const name = named?.[1] ?? target?.label ?? nextComplexName(spec.objects);
    if (constants.has(name) || functions.has(name)) throw new Error('请换一个复数名，i 表示虚数单位');
    const rhs = (named?.[2] ?? text).replace(/\|([^|]+)\|/g, 'abs($1)');
    const scope = new Map<string, number | ReturnType<typeof complex>>();
    for (const o of spec.objects) {
      if (o.kind === 'slider') scope.set(o.name, o.value);
      if (o.kind !== 'point' || !o.label || o.construct || o.helper) continue;
      const x = Number(o.x), y = Number(o.y);
      if (Number.isFinite(x) && Number.isFinite(y)) scope.set(o.label, complex(x,y));
    }
    const node = parse(rhs);
    let dependent = false;
    node.traverse(part => {
      switch (part.type) {
        case 'ParenthesisNode': case 'ConstantNode': return;
        case 'OperatorNode':
          if (['+', '-', '*', '/', '^'].includes((part as OperatorNode).op)) return;
          break;
        case 'SymbolNode': {
          const symbol = (part as SymbolNode).name;
          if (functions.has(symbol) || constants.has(symbol)) return;
          if (!scope.has(symbol)) throw new Error('未定义的复数或参数 ' + symbol);
          dependent = true;
          return;
        }
        case 'FunctionNode': {
          const fn = part as FunctionNode;
          if (fn.fn.type === 'SymbolNode' && functions.has(fn.fn.name) && fn.args.length === 1) return;
          break;
        }
      }
      throw new Error('请输入复数四则运算、乘方或单参数复函数');
    });
    const value = node.compile().evaluate(scope);
    const x = typeof value === 'number' ? value : value?.re;
    const y = typeof value === 'number' ? 0 : value?.im;
    if (!Number.isFinite(x) || !Number.isFinite(y)) throw new Error('复数结果不是有限值');
    const message = formatComplex(x,y);
    if (!named && !editId && (dependent || /^(abs|arg|re|im)\(/.test(rhs))) {
      return { ok:true, primaryId:'', objects:[], message };
    }
    const existing = spec.objects.find(o => o.kind === 'point' && !o.construct && !o.helper && o.label === name);
    if (editId && existing && existing.id !== editId) throw new Error('该名称已存在');
    const base = target ?? existing;
    const id = base?.id ?? makeMathBoardId('point', new Set(spec.objects.map(o => o.id)));
    const point: MathBoardObject = {
      id, kind:'point', x, y, label:name, fixed:dependent, color:base?.color ?? 'primary',
      labelOffset:base?.labelOffset, hidden:base?.hidden, algebraInput:raw.trim(),
    };
    return {ok:true, primaryId:id, objects:[point], message:name+' = '+message};
  } catch (error) {
    return { ok:false, error:error instanceof Error ? error.message : '复数表达式无效' };
  }
}
