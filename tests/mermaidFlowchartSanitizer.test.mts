import assert from 'node:assert/strict';
import test from 'node:test';
import {
  isFlowchartMermaidSource,
  sanitizeMermaidFlowchart,
} from '../src/utils/diagram/flowchartSource.ts';

test('non-flowchart Mermaid directives and labels are returned byte-for-byte unchanged', () => {
  const cases = [
    'sequenceDiagram\n  participant A as Alice\n  participant B as Bob\n  A->>B: calls foo(bar)\n  Note right of B: result[0]',
    'classDiagram\n  class Foo {\n    +bar(baz)\n  }',
    'stateDiagram-v2\n  [*] --> Idle\n  Idle --> Busy: start(x)\n  Busy --> [*]',
    'erDiagram\n  CUSTOMER ||--o{ ORDER : places(paid)',
    '---\ntitle: x\n---\nsequenceDiagram\n  A->>B: hello(world)',
    '%% comment\npie title Pets\n  "Dogs": 40',
  ];
  for (const source of cases) {
    assert.equal(isFlowchartMermaidSource(source), false);
    assert.equal(sanitizeMermaidFlowchart(source), source);
  }
});

test('flowchart type detection handles comments/frontmatter and does not match a graph-prefixed word', () => {
  assert.equal(isFlowchartMermaidSource('flowchart TD\nA-->B'), true);
  assert.equal(isFlowchartMermaidSource('graph LR; A-->B'), true);
  assert.equal(isFlowchartMermaidSource('%% pending render\n\nflowchart-elk LR\nA-->B'), true);
  assert.equal(isFlowchartMermaidSource('%%{init: {"theme":"dark"}}%%\n---\ntitle: demo\n---\ngraph TD\nA-->B'), true);
  assert.equal(isFlowchartMermaidSource('graphical diagram'), false);
  assert.equal(isFlowchartMermaidSource(''), false);
  assert.equal(isFlowchartMermaidSource('---\ntitle: unclosed'), false);
});

test('flowchart unquoted labels are repaired while already quoted labels stay intact', () => {
  const source = 'flowchart TD\n  A[计算 f(x)] --> B{"已引用"}\n';
  const repaired = sanitizeMermaidFlowchart(source);
  assert.match(repaired, /A\["计算 f\(x\)"\]/);
  assert.match(repaired, /B\{"已引用"\}/);
  assert.equal(sanitizeMermaidFlowchart(repaired), repaired);
});
