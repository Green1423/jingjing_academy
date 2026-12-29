import type {
  CanvasDocument,
  ConciergeSession,
  ExamPaper,
  MarkdownNote,
  SessionStageData,
  StageKind,
} from '@/types/models';
import { createEmptyMathBoard, normalizeMathBoard } from '@/utils/mathboard/spec';
import { repairDuplicateMindmapIds } from '@/utils/mindmapIds';
import { bindStepHistory, migrateLegacyStepHistories } from '@/utils/stepHistories';
import { ensureStageFileRegistry } from '@/utils/stageFiles';
import { effectiveTeachingBranchProduction } from '@/utils/sessionBranches';
import { repairEarlyFinalTeachingBranchSteps } from '@/utils/teachingBranchSteps';

// Kept as a stable import path for older callers; the implementation now lives
// in utils/narration and only accepts tool-provided bubbles (never assistant prose).
export { pickToolNarration as pickStableNarration } from '@/utils/narration';

export function createEmptySessionStageData(sessionId: string, title: string): SessionStageData {
  const cleanTitle = title.trim() || '新主题';
  return {
    cards: [],
    edges: [],
    mindmap: {
      id: `mm-${sessionId}`,
      title: cleanTitle,
      root: {
        id: 'mm-root',
        text: cleanTitle,
        note: '核心主题根节点',
        mastery: 'ai-draft',
        collapsed: false,
        children: [],
      },
    },
    slideDeck: {
      id: `sl-${sessionId}`,
      title: `${cleanTitle} · 分镜卡`,
      frames: [
        {
          id: 'frame-1',
          title: cleanTitle,
          blocks: [
            {
              id: 'blk-1',
              x: 96,
              y: 120,
              width: 1728,
              height: 240,
              revealOrder: 0,
              content: {
                kind: 'text',
                markdown: `# ${cleanTitle}\n\n等待 AI 分步生成本页内容，或手动添加元素块。`,
              },
            },
          ],
        },
      ],
    },
    examPaper: null,
    flashcardDeck: null,
    notes: [],
    activeNoteId: null,
    mathBoard: createEmptyMathBoard(cleanTitle),
    steps: [],
    stepHistories: {},
    stageFiles: [],
    stageFileActiveIds: {},
    stageFileActiveNames: {},
    branches: [],
    pinTags: [],
    inkStrokes: [],
  };
}

function extractStageData(doc: CanvasDocument): SessionStageData {
  return {
    cards: doc.cards ?? [],
    edges: doc.edges ?? [],
    mindmap: doc.mindmap,
    slideDeck: doc.slideDeck,
    examPaper: doc.examPaper ?? null,
    flashcardDeck: doc.flashcardDeck ?? null,
    notes: doc.notes ?? [],
    activeNoteId: doc.activeNoteId ?? null,
    mathBoard: normalizeMathBoard(doc.mathBoard, doc.title),
    steps: doc.steps ?? [],
    stepHistories: doc.stepHistories ?? {},
    stageFiles: doc.stageFiles ?? [],
    stageFileActiveIds: doc.stageFileActiveIds ?? {},
    stageFileActiveNames: doc.stageFileActiveNames ?? {},
    branches: doc.branches ?? [],
    pinTags: doc.pinTags ?? [],
    inkStrokes: doc.inkStrokes ?? [],
  };
}

export function syncWorkingStageIntoSession(
  doc: CanvasDocument,
  sessionId: string | null,
): CanvasDocument {
  if (!sessionId) {
    return doc.activeSessionId === null ? doc : { ...doc, activeSessionId: null };
  }
  const hasSession = (doc.sessions ?? []).some((s) => s.id === sessionId);
  if (!hasSession) {
    return doc;
  }
  const activeSession = (doc.sessions ?? []).find((s) => s.id === sessionId);
  const activeKind = activeSession?.activeStage;
  const activeFileId =
    activeKind &&
    !['none', 'exam', 'note'].includes(activeKind)
      ? doc.stageFileActiveIds?.[activeKind as keyof typeof doc.stageFileActiveIds] ??
        activeSession?.stageData?.stageFileActiveIds?.[activeKind as keyof typeof doc.stageFileActiveIds]
      : null;
  // The archive is keyed by file id for every file, including a session's
  // only active file. Never leave Steps attached to a session without owner.
  const stepHistories = activeFileId
    ? bindStepHistory(doc.stepHistories, activeFileId, doc.steps ?? [])
    : doc.stepHistories;
  const withOwnedSteps = stepHistories === doc.stepHistories ? doc : { ...doc, stepHistories };
  const stageData = extractStageData(withOwnedSteps);
  return {
    ...withOwnedSteps,
    activeSessionId: sessionId,
    sessions: (doc.sessions ?? []).map((s) =>
      s.id === sessionId ? { ...s, stageData } : s,
    ),
  };
}

// Mirrors VaultStore::empty_placeholder_document. This identity is never a saved notebook.
export function emptyNotebookDocument(): CanvasDocument {
  return {
    id: '__empty__', title: '新建笔记本', revision: 0,
    paperTheme: 'dark', paperPattern: 'dot', cards: [], edges: [],
    mindmap: {
      id: 'mm-empty', title: '思维导图',
      root: { id: 'mm-root', text: '核心主题', collapsed: false, children: [] },
    },
    slideDeck: { id: 'deck-empty', title: '演示文稿', frames: [] },
    examPapers: [], notes: [], steps: [], stepHistories: {}, branches: [],
    pinTags: [], inkStrokes: [], topics: [], teachingRequirements: null, focusLessons: [], sources: [],
    sessions: [], conciergeSessions: [], conciergeMessages: [], schedules: [],
    activeSessionId: null, activeNoteId: null, activeConciergeSessionId: null,
  };
}

export function buildFallbackSampleDoc(): CanvasDocument {
  return {
    id: 'nb-ai-transformer',
    title: '人工智能',
    revision: 1,
    paperTheme: 'dark',
    paperPattern: 'dot',
    cards: [
      {
        id: 'card-note-attn',
        kind: 'note',
        title: 'Scaled Dot-Product Attention',
        x: 80,
        y: 70,
        width: 390,
        height: 225,
        markdown:
          '$$\\text{Attention}(Q,K,V) = \\text{softmax}\\left(\\frac{QK^T}{\\sqrt{d_k}}\\right)V$$\n\n通过除以 $\\sqrt{d_k}$ 防止点积方差过大导致 Softmax 进入饱和区、梯度消失。',
        digestion: 'internalized',
        stepBadge: 1,
        revealed: true,
        lockedPreview: false,
      },
      {
        id: 'card-clip-paper',
        kind: 'clip',
        title: 'Attention Is All You Need',
        x: 560,
        y: 70,
        width: 370,
        height: 225,
        markdown:
          '> "We suspect that for large values of $d_k$, the dot products grow large in magnitude, pushing the softmax function into regions where it has extremely small gradients."',
        digestion: 'internalized',
        sourceAnchor: '论文 P.4 · Section 3.2.1',
        stepBadge: 2,
        revealed: true,
        lockedPreview: false,
      },
      {
        id: 'card-mindmap-dep',
        kind: 'mindmap',
        title: '核心依赖图',
        x: 80,
        y: 365,
        width: 390,
        height: 215,
        markdown:
          '- **Transformer**\n  - 自注意力机制 (Self-Attention)\n  - 位置编码 (Positional Encoding)\n  - 残差连接与 LayerNorm',
        digestion: 'internalized',
        stepBadge: 3,
        revealed: true,
        lockedPreview: false,
        refDocId: 'mm-transformer',
      },
      {
        id: 'card-slide-mha',
        kind: 'slide-stage',
        title: '多头注意力拆解',
        x: 560,
        y: 365,
        width: 370,
        height: 215,
        markdown:
          '将 $Q,K,V$ 并行投影至 $h$ 个低维子空间，分别计算注意力后再拼接融合 `Concat(head_1, ..., head_h) W^O`。',
        digestion: 'ai-draft',
        sourceAnchor: 'Slide 01 / 02',
        stepBadge: 4,
        revealed: true,
        lockedPreview: false,
        refDocId: 'sl-transformer',
      },
    ],
    edges: [
      {
        id: 'edge-1',
        source: 'card-note-attn',
        target: 'card-clip-paper',
        label: '方差缩放依据',
        highlighted: true,
        animated: true,
      },
      {
        id: 'edge-2',
        source: 'card-mindmap-dep',
        target: 'card-slide-mha',
        label: '并行扩展',
        highlighted: false,
        animated: false,
      },
    ],
    mindmap: {
      id: 'mm-transformer',
      title: 'Transformer 架构核心依赖图',
      root: {
        id: 'n-root',
        text: 'Transformer 架构',
        note: '抛弃 RNN 递推，纯注意力并行建模长距离依赖',
        mastery: 'internalized',
        collapsed: false,
        children: [
          {
            id: 'n-attn',
            text: '自注意力机制 (Self-Attention)',
            note: '核心是 Q/K 点积相似度与 √d_k 缩放',
            mastery: 'internalized',
            collapsed: false,
            children: [
              {
                id: 'n-scale',
                text: '除以 √d_k 稳定方差',
                note: 'Var(q·k) = d_k → 除以 √d_k 后方差归 1',
                mastery: 'internalized',
                collapsed: false,
                children: [],
              },
              {
                id: 'n-mha',
                text: '多头注意力 Multi-Head',
                note: '多子空间并行捕获句法与语义特征',
                mastery: 'ai-draft',
                collapsed: false,
                children: [],
              },
            ],
          },
          {
            id: 'n-pos',
            text: '位置编码 (Positional Encoding)',
            note: '正余弦或 RoPE 注入序列顺序信息',
            mastery: 'ai-draft',
            collapsed: false,
            children: [],
          },
          {
            id: 'n-norm',
            text: '残差连接与 LayerNorm',
            note: '缓解深层梯度消失，Pre-LN 训练更稳',
            mastery: 'internalized',
            collapsed: false,
            children: [],
          },
        ],
      },
    },
    slideDeck: {
      id: 'sl-transformer',
      title: '多头注意力机制拆解 · 分镜卡',
      frames: [
        {
          id: 'frame-1',
          title: '多头并行投影',
          blocks: [
            {
              id: 'blk-title',
              x: 80,
              y: 60,
              width: 1760,
              height: 110,
              revealOrder: 0,
              content: { kind: 'text', markdown: '# 多头注意力：并行捕获不同子空间特征' },
            },
            {
              id: 'blk-formula',
              x: 80,
              y: 210,
              width: 840,
              height: 760,
              revealOrder: 1,
              content: {
                kind: 'text',
                markdown:
                  '### 核心数学表达\n\n$$\\text{MultiHead}(Q,K,V) = \\text{Concat}(\\text{head}_1, \\dots, \\text{head}_h)W^O$$\n\n- 每个头独立投影到低维空间 $d_k = d_{\\text{model}} / h$\n- 并行计算 Scaled Dot-Product Attention\n- 保留局部句法与全局语义的互补表征',
              },
            },
            {
              id: 'blk-table',
              x: 980,
              y: 210,
              width: 860,
              height: 360,
              revealOrder: 2,
              content: {
                kind: 'table',
                headers: ['维度', '单头注意力', '多头注意力 (h=8)'],
                rows: [
                  ['关注焦点', '单一平均权重', '多子空间并行'],
                  ['表达能力', '易受长距稀释', '句法/语义解耦'],
                  ['计算开销', 'O(n²·d)', '同量级（维度均分）'],
                ],
              },
            },
            {
              id: 'blk-callout',
              x: 980,
              y: 610,
              width: 860,
              height: 360,
              revealOrder: 3,
              content: {
                kind: 'callout',
                title: '为什么需要最后的 W^O 矩阵？',
                body: 'Concat 只是把各头结果并排拼起来，彼此还没交换信息；乘上可学习矩阵 W^O 才能跨头融合特征。',
                tone: 'amber',
              },
            },
          ],
        },
        {
          id: 'frame-2',
          title: '为什么除以 √d_k',
          blocks: [
            {
              id: 'blk-f2-1',
              x: 80,
              y: 80,
              width: 1760,
              height: 400,
              revealOrder: 1,
              content: {
                kind: 'text',
                markdown:
                  '# 为什么是 $\\sqrt{d_k}$ 而不是 $d_k$？\n\n假设 $q_i, k_i$ 独立且均值 0、方差 1，则点积方差为：\n\n$$\\text{Var}(q \\cdot k) = \\sum_{i=1}^{d_k} \\text{Var}(q_i k_i) = d_k$$\n\n因为 $\\text{Var}(X/c) = \\text{Var}(X)/c^2$，令 $c = \\sqrt{d_k}$ 恰好把方差拉回 $1$！',
              },
            },
          ],
        },
      ],
    },
    steps: [],
    branches: [],
    pinTags: [
      {
        id: 'pin-demo-1',
        x: 315,
        y: 22,
        title: '为什么除以 √d_k？',
        question: '框选公式里的 √d_k 为什么不是 d_k？',
        answer:
          '因为 $\\text{Var}(X/c) = \\text{Var}(X)/c^2$，点积方差是 $d_k$，所以必须除以 $\\sqrt{d_k}$ 才能让方差恰好归一化为 $1$！',
        askMode: 'text',
        createdAt: new Date().toISOString(),
      },
    ],
    inkStrokes: [],
    topics: [
      { id: 'ai-t1', title: 'Prerequisites', completed: 2, total: 2, status: 'strong' },
      { id: 'ai-t2', title: '面向 AI 的 Python 库', completed: 0, total: 3, status: 'not-started' },
      { id: 'ai-t3', title: 'AI 核心概念初探', completed: 0, total: 2, status: 'not-started' },
    ],
    focusLessons: [
      {
        id: 'ai-l1',
        category: '面向 AI 的 Python 库',
        title: 'NumPy 简介',
        prompt: '请带我学习 NumPy 数组与广播机制，先聊直觉，需要时再帮我拉起合适的讲解板块一步步演示。',
      },
      {
        id: 'ai-l2',
        category: '面向 AI 的 Python 库',
        title: 'Pandas 简介',
        prompt: '请一步步带我入门 Pandas DataFrame 的核心思维与高频操作。',
      },
      {
        id: 'ai-l3',
        category: 'AI 核心概念初探',
        title: 'Transformer 自注意力',
        prompt: '请用自由画布帮我一步步推导 Transformer 的 Scaled Dot-Product Attention，每轮只推一步。',
      },
    ],
    sources: [
      {
        id: 'src-attn-paper',
        title: 'Attention Is All You Need (Section 3.2)',
        kind: 'note',
        content: 'Scaled Dot-Product Attention computes softmax(QK^T / sqrt(d_k)) V.',
        addedAt: new Date().toISOString(),
      },
    ],
    sessions: [
      {
        id: 'sess-ai-attn',
        title: 'Transformer 自注意力推导',
        teachingMode: 'canvas-step',
        activeStage: 'canvas',
        messages: [
          {
            id: 'm-1',
            role: 'user',
            text: '用自由画布帮我一步步讲明白 Transformer 的自注意力公式。',
            createdAt: new Date().toISOString(),
          },
          {
            id: 'm-2',
            role: 'assistant',
            text: '没问题！我为你拉起了**自由画布**讲解板块，先从 `Scaled Dot-Product Attention` 和为什么要除以 $\\sqrt{d_k}$ 开始。你可以直接框选画布上的公式问我，或者点「下一步」继续推演！',
            launchedStage: 'canvas',
            createdAt: new Date().toISOString(),
          },
        ],
        stageData: null,
        updatedAt: new Date().toISOString(),
      },
      {
        id: 'sess-ai-numpy',
        title: 'NumPy 广播机制速通',
        teachingMode: 'canvas-step',
        activeStage: 'none',
        messages: [
          {
            id: 'm-np-1',
            role: 'assistant',
            text: '欢迎来到新会话！你想先从 NumPy 的向量化直觉聊起，还是直接让我拉起画布或导图带你推演广播规则？',
            createdAt: new Date().toISOString(),
          },
        ],
        stageData: createEmptySessionStageData('sess-ai-numpy', 'NumPy 广播机制速通'),
        updatedAt: new Date().toISOString(),
      },
    ],
    activeSessionId: null,
  };
}

export function normalizeDoc(input: CanvasDocument): CanvasDocument {
  // Legacy paper/mindmap repair must not mutate the caller's live store state:
  // React/Zustand snapshots may still be retained by undo or concurrent reads.
  const doc = structuredClone(input);
  const normalizeNotes = (notes: MarkdownNote[] | null | undefined): MarkdownNote[] => {
    const seen = new Set<string>();
    const clean: MarkdownNote[] = [];
    for (const [idx, note] of (notes ?? []).entries()) {
      if (!note) continue;
      const id = note.id?.trim() || `note-${Date.now().toString(36)}-${idx}`;
      if (seen.has(id)) continue;
      seen.add(id);
      const rawName = (note.fileName ?? '').trim() || `笔记 ${idx + 1}.md`;
      const fileName = /\.md$/i.test(rawName) ? rawName : `${rawName}.md`;
      clean.push({
        id,
        fileName,
        markdown: note.markdown ?? '',
        updatedAt: note.updatedAt || new Date().toISOString(),
      });
    }
    return clean;
  };
  const baseSessions = doc.sessions ?? [];
  const anyAlreadyHasStage = baseSessions.some((s) => Boolean(s.stageData));
  const legacyOwnerIdx = anyAlreadyHasStage
    ? -1
    : baseSessions.findIndex((s) => s.activeStage !== 'none');

  const sessions = baseSessions.map((s, idx) => {
    if (s.stageData) return s;
    if (
      idx === legacyOwnerIdx ||
      (legacyOwnerIdx === -1 && !anyAlreadyHasStage && idx === 0 && (doc.cards?.length ?? 0) > 0)
    ) {
      return { ...s, stageData: extractStageData(doc) };
    }
    return { ...s, stageData: createEmptySessionStageData(s.id, s.title) };
  });
  // 1.1.2-alpha could persist a child with the root's `mm-root` id. Repair the
  // active working copy and every snapshot before the next tool/model reads it.
  if (doc.mindmap) repairDuplicateMindmapIds(doc.mindmap);
  for (const sess of sessions) {
    if (sess.stageData?.mindmap) repairDuplicateMindmapIds(sess.stageData.mindmap);
    for (const file of sess.stageData?.stageFiles ?? []) {
      if (file.kind === 'mindmap' && file.mindmap) repairDuplicateMindmapIds(file.mindmap);
    }
  }

  // Migrate the old single exam paper (top-level working copy + session stage
  // snapshots) into the per-notebook exam collection. The collection is the
  // only place papers live now; legacy stages must stop rendering ExamStageView.
  const examPapers = [...(doc.examPapers ?? [])];
  const mergeLegacyExam = (
    legacy: ExamPaper | null | undefined,
    sourceSessionId: string | null,
  ) => {
    if (!legacy) return;
    const existing = examPapers.find((paper) => paper.id === legacy.id);
    if (existing) {
      if (!existing.sourceSessionId && sourceSessionId) {
        existing.sourceSessionId = sourceSessionId;
      }
      return;
    }
    examPapers.push({
      ...legacy,
      sourceSessionId: legacy.sourceSessionId ?? sourceSessionId ?? null,
    });
  };
  mergeLegacyExam(doc.examPaper, doc.activeSessionId ?? null);
  for (const sess of sessions) {
    mergeLegacyExam(sess.stageData?.examPaper, sess.id);
  }
  const reopenedTeachingBranchIds = new Set<string>();
  const normalizedSessions = sessions.map((sess) => {
    const notes = normalizeNotes(sess.stageData?.notes);
    const activeNoteId =
      sess.stageData?.activeNoteId && notes.some((n) => n.id === sess.stageData?.activeNoteId)
        ? sess.stageData.activeNoteId
        : notes[0]?.id ?? null;
    const normalizedActiveStage = (sess.activeStage === 'exam' ? 'none' : sess.activeStage) as StageKind;
    const legacySteps = sess.stageData
      ? migrateLegacyStepHistories(
          sess.stageData.steps ?? [],
          sess.stageData.stepHistories,
          normalizedActiveStage,
        )
      : null;
    const movedLegacySteps =
      Boolean(sess.stageData) &&
      sess.stageData?.stepHistories == null &&
      normalizedActiveStage !== 'canvas' &&
      (sess.stageData?.steps?.length ?? 0) > 0;
    const stepsAfterMigration = legacySteps?.steps ?? sess.stageData?.steps ?? [];
    const staleStepView =
      Boolean(sess.viewState?.stepMode) &&
      (sess.viewState?.activeStepIndex ?? 0) > 0 &&
      !stepsAfterMigration.some((step) => step.stepIndex === sess.viewState?.activeStepIndex);
    const clearStepView = movedLegacySteps || staleStepView;
    const isTeachingTask = sess.viewState?.branchKind === 'teaching-task';
    const repairedSteps = isTeachingTask && sess.stageData
      ? repairEarlyFinalTeachingBranchSteps(stepsAfterMigration)
      : null;
    const reopenedEarlyFinal =
      Boolean(repairedSteps) &&
      repairedSteps !== stepsAfterMigration &&
      repairedSteps?.[0] !== stepsAfterMigration[0];
    if (reopenedEarlyFinal) reopenedTeachingBranchIds.add(sess.id);
    return {
      ...sess,
      activeStage: normalizedActiveStage,
      ...(sess.stageData
        ? {
            stageData: {
              ...sess.stageData,
              ...legacySteps,
              ...(reopenedEarlyFinal && repairedSteps ? { steps: repairedSteps } : {}),
              examPaper: null,
              notes,
              activeNoteId,
              mathBoard: normalizeMathBoard(sess.stageData.mathBoard, sess.title),
            },
          }
        : {}),
      ...(clearStepView && sess.viewState
        ? {
            viewState: {
              ...sess.viewState,
              stepMode: false,
              activeStepIndex: 0,
              focusTargetCardId: null,
              focusPose: 'idle' as const,
              focusBubble: null,
              lessonCompleted: false,
              lessonNextSuggestions: [],
            },
          }
        : {}),
    };
  }).map((sess) => {
    const ensured = ensureStageFileRegistry(sess);
    const viewState = ensured.viewState;
    if (viewState?.branchKind !== 'teaching-task') return ensured;
    const effective = effectiveTeachingBranchProduction(ensured);
    // Production branches are never a Step classroom. Older builds could
    // persist stepMode/handover/focus from the mainline snapshot; scrub those
    // view-only flags on load while preserving committed history for reading.
    const hadLiveStepView =
      Boolean(viewState.stepMode) ||
      viewState.activeStepIndex !== 0 ||
      Boolean(viewState.handoverActive) ||
      Boolean(viewState.handoverTitle) ||
      (viewState.handoverQuestions?.length ?? 0) > 0;
    const reopenedEarlyFinal = reopenedTeachingBranchIds.has(sess.id);
    if (effective === viewState.branchProduction && !hadLiveStepView && !reopenedEarlyFinal) return ensured;
    return {
      ...ensured,
      viewState: {
        ...viewState,
        branchProduction: effective,
        stepMode: false,
        activeStepIndex: 0,
        focusTargetCardId: null,
        focusPose: 'idle' as const,
        focusBubble: null,
        lessonCompleted: false,
        lessonNextSuggestions: [],
        handoverActive: false,
        handoverTitle: null,
        handoverQuestions: [],
      },
    };
  });
  const notes = normalizeNotes(doc.notes);
  const activeNoteId =
    doc.activeNoteId && notes.some((n) => n.id === doc.activeNoteId)
      ? doc.activeNoteId
      : notes[0]?.id ?? null;
  const activeSessionForSteps = normalizedSessions.find((sess) => sess.id === doc.activeSessionId);
  const topLevelStepHistory = migrateLegacyStepHistories(
    doc.steps ?? [],
    doc.stepHistories,
    activeSessionForSteps?.activeStage ?? 'none',
  );
  const topLevelSteps =
    activeSessionForSteps?.viewState?.branchKind === 'teaching-task'
      ? repairEarlyFinalTeachingBranchSteps(topLevelStepHistory.steps)
      : topLevelStepHistory.steps;

  const nowIso = new Date().toISOString();
  const existingConcierge = doc.conciergeSessions ?? [];

  // Strictly enforce ONLY two fixed Study Concierges per notebook:
  // 1. 「系统」(concierge-system): initialization & post-lesson progress sync
  // 2. 「教务处」(concierge-academic): ALL interactive Hub planning, scheduling & task dispatch
  const sysExisting = existingConcierge.find((c) => c.id === 'concierge-system' || c.isSystem);
  const systemConcierge: ConciergeSession = {
    id: 'concierge-system',
    title: '系统',
    isSystem: true,
    messages: sysExisting?.messages ?? [],
    updatedAt: sysExisting?.updatedAt ?? nowIso,
  };

  const academicExisting = existingConcierge.find((c) => c.id === 'concierge-academic');
  const examTeacherExisting = existingConcierge.find((c) => c.id === 'concierge-exam');
  const legacyUserSessions = existingConcierge.filter(
    (c) =>
      !c.isSystem &&
      c.id !== 'concierge-system' &&
      c.id !== 'concierge-academic' &&
      c.id !== 'concierge-exam',
  );
  const mergedAcademicMsgs = [
    ...(doc.conciergeMessages ?? []),
    ...legacyUserSessions.flatMap((c) => c.messages ?? []),
    ...(academicExisting?.messages ?? []),
  ];
  // Deduplicate by message id while preserving chronological order
  const seenMsgIds = new Set<string>();
  const uniqueAcademicMsgs = mergedAcademicMsgs.filter((m) => {
    if (seenMsgIds.has(m.id)) return false;
    seenMsgIds.add(m.id);
    return true;
  });
  const academicConcierge: ConciergeSession = {
    id: 'concierge-academic',
    title: '教务处',
    isSystem: false,
    messages: uniqueAcademicMsgs,
    updatedAt: academicExisting?.updatedAt ?? legacyUserSessions[0]?.updatedAt ?? nowIso,
  };
  const examTeacher: ConciergeSession = {
    id: 'concierge-exam',
    title: '命题老师',
    isSystem: false,
    messages: examTeacherExisting?.messages ?? [],
    updatedAt: examTeacherExisting?.updatedAt ?? nowIso,
  };

  const fixedConcierges: ConciergeSession[] = [systemConcierge, academicConcierge, examTeacher];
  const validActiveCid =
    doc.activeConciergeSessionId === 'concierge-system' ||
    doc.activeConciergeSessionId === 'concierge-academic' ||
    doc.activeConciergeSessionId === 'concierge-exam'
      ? doc.activeConciergeSessionId
      : null;

  return {
    ...doc,
    pinTags: doc.pinTags ?? [],
    inkStrokes: doc.inkStrokes ?? [],
    topics: doc.topics ?? [],
    teachingRequirements: doc.teachingRequirements ?? null,
    focusLessons: doc.focusLessons ?? [],
    sources: doc.sources ?? [],
    examPaper: null,
    examPapers,
    notes,
    activeNoteId,
    ...topLevelStepHistory,
    steps: topLevelSteps,
    mathBoard: normalizeMathBoard(doc.mathBoard, doc.title),
    sessions: normalizedSessions,
    conciergeMessages: [],
    conciergeSessions: fixedConcierges,
    activeConciergeSessionId: validActiveCid,
    schedules: doc.schedules ?? [],
    activeSessionId: doc.activeSessionId ?? null,
    stageFiles: activeSessionForSteps?.stageData?.stageFiles ?? doc.stageFiles ?? [],
    stageFileActiveIds: activeSessionForSteps?.stageData?.stageFileActiveIds ?? doc.stageFileActiveIds ?? {},
    stageFileActiveNames: activeSessionForSteps?.stageData?.stageFileActiveNames ?? doc.stageFileActiveNames ?? {},
  };
}

export function inferStageFromTool(toolName: string): StageKind | null {
  switch (toolName) {
    case 'canvas_upsert_card':
    case 'canvas_connect':
    case 'canvas_insert_math_image':
    case 'stage_trace_path':
    case 'stage_focus_camera':
      return 'canvas';
    case 'mindmap_upsert_node':
      return 'mindmap';
    case 'slide_upsert_block':
    case 'slide_update_frame':
    case 'slide_remove_block':
    case 'slide_create_deck':
    case 'slide_prepare_steps':
    case 'slide_set_frame_animations':
    case 'slide_set_frame_notes': // 历史对话中的旧工具，仅用于辨认所属舞台。
      return 'slide';
    case 'markdown_note_upsert':
      return 'note';
    case 'flashcard_create_deck':
    case 'flashcard_upsert_card':
      return 'flashcard';
    case 'mathboard_upsert':
    case 'mathboard_remove':
    case 'mathboard3d_upsert':
    case 'mathboard3d_remove':
    case 'mathboard_complex_upsert':
    case 'mathboard_complex_remove':
    case 'mathboard_set_dimension':
      return 'math';
    default:
      return null;
  }
}

export function isAbortErrorMessage(msg: string): boolean {
  return /\bAborted\b|\bCancelled\b|已由用户中止/i.test(msg);
}

export function sessionTurnKey(notebookId: string, sessionId?: string | null): string {
  return `session:${notebookId}:${sessionId ?? 'default'}`;
}

export function conciergeTurnKey(notebookId: string, conciergeSessionId?: string | null): string {
  return `concierge:${notebookId}:${conciergeSessionId ?? 'default'}`;
}
