import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import {
  buildLessonCompletionSyncSummary,
  coalesceQueuedSystemSyncs,
} from '../src/utils/lessonCompletionSync.ts';

test('buildLessonCompletionSyncSummary covers Lab, Note, Flashcard, Exam grading, Slide, and Step completion', () => {
  // Plain chat with no deliverable returns null
  assert.equal(
    buildLessonCompletionSyncSummary({
      completed: false,
      slideDeckPublished: false,
      sessionTitle: '普通问答',
      activeStage: 'none',
    }),
    null,
  );

  // Interactive Lab created + self-test passed
  const labPrompt = buildLessonCompletionSyncSummary({
    completed: false,
    slideDeckPublished: false,
    labs: [{ labId: 'lab-1', title: '矩阵求逆演示', action: 'created', testPassed: true }],
    sessionTitle: '第2章 矩阵运算',
    activeStage: 'none',
  });
  assert.ok(labPrompt);
  assert.match(labPrompt, /交互实验室 Lab/);
  assert.match(labPrompt, /制作了交互实验「矩阵求逆演示」（自检通过）/);
  assert.match(labPrompt, /请更新首页进度模块掌握状态与推荐课程/);

  // Interactive Lab patched without tests
  const labUpdatedPrompt = buildLessonCompletionSyncSummary({
    completed: false,
    slideDeckPublished: false,
    labs: [{ labId: 'lab-1', title: '特征值动态演示', action: 'updated', testPassed: null }],
    sessionTitle: '特征值专题',
  });
  assert.ok(labUpdatedPrompt);
  assert.match(labUpdatedPrompt, /更新了交互实验「特征值动态演示」/);

  // Markdown note saved (no commit_step in note mode)
  const notePrompt = buildLessonCompletionSyncSummary({
    completed: false,
    slideDeckPublished: false,
    notes: [{ title: '第1章·函数极限连续·知识骨架.md' }, { title: '第1章·函数极限连续·知识骨架.md' }],
    sessionTitle: '第1章',
    activeStage: 'note',
  });
  assert.ok(notePrompt);
  assert.match(notePrompt, /学习笔记《第1章·函数极限连续·知识骨架\.md》/);

  // Flashcard deck generated
  const fcPrompt = buildLessonCompletionSyncSummary({
    completed: false,
    slideDeckPublished: false,
    flashcardDeck: { title: '高等数学核心概念词卡', cardCount: 10 },
    sessionTitle: '概念记忆',
    activeStage: 'flashcard',
  });
  assert.ok(fcPrompt);
  assert.match(fcPrompt, /知识小卡组《高等数学核心概念词卡》（共 10 张词卡，待学习者通关测试）/);

  // AI Exam subjective grading
  const examPrompt = buildLessonCompletionSyncSummary({
    completed: false,
    slideDeckPublished: false,
    gradedExams: [{ title: '线性代数单元测试', totalScore: 92, maxScore: 100 }],
    sessionTitle: '线代测验',
  });
  assert.ok(examPrompt);
  assert.match(examPrompt, /试卷《线性代数单元测试》（最终得分 92\/100）的主观题 AI 批改/);

  // Combined deliverables in a single turn
  const combined = buildLessonCompletionSyncSummary({
    completed: false,
    slideDeckPublished: false,
    labs: [{ labId: 'lab-2', title: '高斯消元器', action: 'created', testPassed: true }],
    notes: [{ title: '消元法要点.md' }],
    sessionTitle: '线性方程组',
  });
  assert.ok(combined);
  assert.match(combined, /高斯消元器/);
  assert.match(combined, /消元法要点\.md/);

  // Suppress redundant system sync if the turn already called notebook_update_overview directly
  assert.equal(
    buildLessonCompletionSyncSummary({
      overviewUpdatedInTurn: true,
      completed: true,
      slideDeckPublished: false,
      labs: [{ labId: 'lab-1', title: '矩阵求逆演示', action: 'created' }],
      sessionTitle: '综合课',
    }),
    null,
  );
});

test('coalesceQueuedSystemSyncs deduplicates and preserves Hub options across concurrent syncs', () => {
  assert.equal(coalesceQueuedSystemSyncs([]), null);

  const single = coalesceQueuedSystemSyncs([
    { summary: '任务 A 完成', sourceSessionId: 'sess-1' },
    { summary: '任务 A 完成', sourceSessionId: 'sess-1' },
  ]);
  assert.deepEqual(single, {
    summary: '任务 A 完成',
    sourceSessionId: 'sess-1',
    openInHub: false,
    userDisplayText: undefined,
    toastOnDone: undefined,
    images: undefined,
  });

  const merged = coalesceQueuedSystemSyncs([
    { summary: 'Lab 制作完成', sourceSessionId: 'sess-lab' },
    {
      summary: 'Slide 课件发布完成',
      sourceSessionId: 'sess-slide',
      openInHub: true,
      userDisplayText: '【系统同步】',
      toastOnDone: '已更新 ✓',
    },
  ]);
  assert.ok(merged);
  assert.match(merged.summary, /1\. Lab 制作完成/);
  assert.match(merged.summary, /2\. Slide 课件发布完成/);
  assert.equal(merged.sourceSessionId, 'sess-slide');
  assert.equal(merged.openInHub, true);
  assert.equal(merged.userDisplayText, '【系统同步】');
  assert.equal(merged.toastOnDone, '已更新 ✓');
});

test('Hub overview sync wiring flushes saves, queues concurrent triggers, protects live overview, and lists Labs', () => {
  const sendPrompt = fs.readFileSync(
    new URL('../src/store/actions/sendPromptAction.ts', import.meta.url),
    'utf8',
  );
  const concierge = fs.readFileSync(
    new URL('../src/store/actions/conciergeActions.ts', import.meta.url),
    'utf8',
  );
  const rustConcierge = fs.readFileSync(
    new URL('../src-tauri/crates/kernel-runtime/src/concierge.rs', import.meta.url),
    'utf8',
  );

  // sendPromptAction tracks Lab (including outside mainline guard), Note, Flashcard, Exam grading, and overview guard
  assert.match(sendPrompt, /recordLabDeliverable\(eff\.labId/);
  assert.match(sendPrompt, /tName === 'lab_upsert' \|\| tName === 'lab_patch'/);
  assert.match(sendPrompt, /tName === 'markdown_note_upsert'/);
  assert.match(sendPrompt, /tName === 'flashcard_create_deck'/);
  assert.match(sendPrompt, /tName === 'exam_grade_submission'/);
  assert.match(sendPrompt, /tName === 'notebook_update_overview'/);
  assert.match(sendPrompt, /mergeTurnOverviewFields\(/);

  // conciergeActions queues busy syncs instead of dropping them & flushes saves before background runConciergeTurn
  assert.match(concierge, /pendingSystemSyncs\.set\(originNotebookId/);
  assert.match(concierge, /coalesceQueuedSystemSyncs\(queued\)/);
  const sysStart = concierge.indexOf('triggerSystemConciergeSync:');
  const flushPos = concierge.indexOf('await api.flushDocumentSaves();', sysStart);
  const runPos = concierge.indexOf('await api.runConciergeTurn(', sysStart);
  assert.ok(flushPos > sysStart && flushPos < runPos, 'background system sync must flush debounced saves before runConciergeTurn');

  // Rust concierge injects notebook Labs into sys_prompt
  assert.match(rustConcierge, /kernel_tools::lab_list\(/);
  assert.match(rustConcierge, /已有交互实验：/);
});
