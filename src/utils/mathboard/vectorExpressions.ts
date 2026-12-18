/**
 * Dimension-agnostic labelled-vector linear combinations shared by the 2D
 * and 3D algebra inputs (`l = 2i + 3j`, `w = 2(l - i)`).
 *
 * mathjs parses the expression and simplifies each final component. This
 * module only dispatches AST vector +/-/scalar-multiple operations to the
 * corresponding component expressions; it is not a general CAS or a custom
 * symbolic engine.
 */
import { parse, simplify } from 'mathjs';
import type { FunctionNode, MathNode, OperatorNode, ParenthesisNode, SymbolNode } from 'mathjs';

export type VectorComponentExpressions = readonly string[];
export type VectorExpressionResult =
  | { ok: true; components: string[] }
  | { ok: false; error: string };

type VectorExpressionValue =
  | { kind: 'scalar'; expr: string }
  | { kind: 'vector'; components: string[] };

class VectorExpressionError extends Error {}

function evaluateVectorNode(
  node: MathNode,
  vectors: Map<string, VectorComponentExpressions>,
): VectorExpressionValue {
  if (node.type === 'ConstantNode') return { kind: 'scalar', expr: node.toString() };
  if (node.type === 'SymbolNode') {
    const name = (node as SymbolNode).name;
    const components = vectors.get(name);
    return components
      ? { kind: 'vector', components: [...components] }
      : { kind: 'scalar', expr: name };
  }
  if (node.type === 'ParenthesisNode') {
    return evaluateVectorNode((node as ParenthesisNode).content, vectors);
  }
  if (node.type === 'FunctionNode') {
    for (const arg of (node as FunctionNode).args ?? []) {
      if (evaluateVectorNode(arg, vectors).kind === 'vector') {
        throw new VectorExpressionError('暂不支持把向量作为函数参数；请分别对各个分量使用函数');
      }
    }
    return { kind: 'scalar', expr: node.toString() };
  }
  if (node.type === 'OperatorNode') {
    const operator = node as OperatorNode;
    const op = operator.op;
    const args = operator.args ?? [];
    const a = args.length > 0 ? evaluateVectorNode(args[0], vectors) : null;
    const b = args.length > 1 ? evaluateVectorNode(args[1], vectors) : null;
    const scalarNode = (): VectorExpressionValue => ({ kind: 'scalar', expr: operator.toString() });
    const matchingVectors = (
      left: Extract<VectorExpressionValue, { kind: 'vector' }>,
      right: Extract<VectorExpressionValue, { kind: 'vector' }>,
    ): void => {
      if (left.components.length !== right.components.length) {
        throw new VectorExpressionError('向量维数不一致，不能进行线性组合');
      }
    };

    if (args.length === 1 && a) {
      if (op === '-' && a.kind === 'vector') {
        return { kind: 'vector', components: a.components.map((component) => `-(${component})`) };
      }
      if (a.kind === 'vector' && op !== '+') {
        throw new VectorExpressionError(`暂不支持对向量使用运算符「${op}」`);
      }
      return a.kind === 'vector' ? a : scalarNode();
    }
    if ((op === '+' || op === '-') && a && b) {
      if (a.kind === 'vector' && b.kind === 'vector') {
        matchingVectors(a, b);
        return {
          kind: 'vector',
          components: a.components.map((component, index) => `(${component}) ${op} (${b.components[index]})`),
        };
      }
      if (a.kind === 'scalar' && b.kind === 'scalar') return scalarNode();
      throw new VectorExpressionError(
        `向量与标量不能直接相${op === '+' ? '加' : '减'}；请使用向量线性组合（如 2i + 3j）`,
      );
    }
    if (op === '*' && a && b) {
      if (a.kind === 'scalar' && b.kind === 'scalar') return scalarNode();
      if (a.kind === 'vector' && b.kind === 'vector') {
        throw new VectorExpressionError('暂不支持向量与向量直接相乘；请使用标量倍（如 2i）或分量表达式');
      }
      const scalar = a.kind === 'scalar' ? a.expr : b.kind === 'scalar' ? b.expr : '';
      const vector = a.kind === 'vector' ? a : b.kind === 'vector' ? b : null;
      if (!vector) return scalarNode();
      return {
        kind: 'vector',
        components: vector.components.map((component) => `(${scalar}) * (${component})`),
      };
    }
    if (op === '/' && a && b) {
      if (a.kind === 'scalar' && b.kind === 'scalar') return scalarNode();
      if (a.kind === 'vector' && b.kind === 'scalar') {
        return {
          kind: 'vector',
          components: a.components.map((component) => `(${component}) / (${b.expr})`),
        };
      }
      throw new VectorExpressionError('向量只能除以标量，不能把标量除以向量或把两个向量相除');
    }
    if (a?.kind === 'vector' || b?.kind === 'vector' || args.some((arg) => evaluateVectorNode(arg, vectors).kind === 'vector')) {
      throw new VectorExpressionError(`暂不支持对向量使用运算符「${op}」`);
    }
    return scalarNode();
  }
  throw new VectorExpressionError('暂不支持这种向量表达式，请使用向量符号、+、-、标量乘除与括号');
}

/**
 * Evaluate a labelled-vector linear combination to simplified component
 * expressions. Returns `{ ok:false, error }` for scalar-only or unsupported
 * vector operations; never throws for malformed user input.
 */
export function evaluateVectorExpression(
  rhs: string,
  vectors: Map<string, VectorComponentExpressions>,
): VectorExpressionResult {
  try {
    const value = evaluateVectorNode(parse(rhs), vectors);
    if (value.kind !== 'vector') {
      return { ok: false, error: '右侧是标量表达式，不是向量；与已有向量组合请写成 2i + 3j 的形式' };
    }
    return {
      ok: true,
      components: value.components.map((component) => simplify(component).toString()),
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof VectorExpressionError
        ? err.message
        : '向量表达式无法解析，请检查括号、运算符与向量名',
    };
  }
}
