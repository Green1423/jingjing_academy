/** 画布内容动作：卡片/导图节点/快捷笔记、自动布局、卡片消化与图钉。（自 useAcademyStore.ts 原样拆分，动作体保持原逻辑） */
import type { MindmapNode, PinTag } from '@/types/models';
import { autoLayoutCards, hasCardOverlaps } from '@/utils/canvasLayout';
import { canvasFileKey, createCanvasCard, noteCardContent } from '@/utils/canvasCards';
import {
  appendMindmapChild,
  detachMindmapChild,
  findMindmapNode as findNode,
  findMindmapParentId as findParentId,
} from '@/utils/mindmapTree';
import * as api from '@/api/kernel';
import { syncWorkingStageIntoSession } from '../documentHelpers';
import type { AcademyStore } from '../types';
import type { StoreActionContext } from '../actionContext';

/** Skip stale actions and let mutateDocument enforce the live mainline lock. */
function commitMindmapRoot(get: StoreActionContext['get'], root: MindmapNode): boolean {
  if (get().doc.mindmap.root === root) return false;
  return get().mutateDocument(d => ({ ...d, mindmap: { ...d.mindmap, root } }));
}

function createToggleCardDigestion({ set, get }: StoreActionContext): AcademyStore['toggleCardDigestion'] {
  let timer: number | undefined;
  return cardId => {
    const card = get().doc.cards.find(c => c.id === cardId);
    if (!card) return;
    const learned = card.digestion !== 'internalized';
    const accepted = get().mutateDocument(d => ({
      ...d,
      cards: d.cards.map(c => c === card ? { ...c, digestion: learned ? 'internalized' : 'ai-draft' } : c),
    }));
    if (!accepted) return;

    window.clearTimeout(timer);
    const origin = canvasFileKey(get().doc);
    const focusBubble = learned ? '太棒啦！又内化了一张核心卡片！' : '卡片已标为待内化';
    const focusPose = learned ? 'celebrating' : 'idle';
    set({ focusPose, focusBubble });
    timer = window.setTimeout(() => {
      timer = undefined;
      const current = get();
      if (current.isRunning || current.stepMode || canvasFileKey(current.doc) !== origin) return;
      if (current.focusPose === focusPose && current.focusBubble === focusBubble) {
        set({ focusPose: 'idle', focusBubble: null });
      }
    }, 2800);
  };
}

export const createCanvasActions = ({ set, get }: StoreActionContext): Pick<
  AcademyStore,
  | 'deleteCanvasCard'
  | 'addMindmapChild'
  | 'deleteMindmapNode'
  | 'moveMindmapNode'
  | 'autoLayoutCanvas'
  | 'addQuickNoteCard'
  | 'toggleCardDigestion'
  | 'askRegionAndPin'
  | 'deletePinTag'
  | 'convertPinToNoteCard'
> => ({
  deleteCanvasCard: (cardId) => {
    if (!get().doc.cards.some(card => card.id === cardId)) return;
    const accepted = get().mutateDocument((d) => ({
      ...d,
      cards: d.cards.filter((c) => c.id !== cardId),
      edges: d.edges.filter((e) => e.source !== cardId && e.target !== cardId),
    }));
    if (accepted) get().showToast('已删除卡片');
  },

  addMindmapChild: (parentId) => {
    const id = `mm-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
    const next = appendMindmapChild(get().doc.mindmap.root, parentId, {
      id, text: '新概念节点', note: '', mastery: 'ai-draft', collapsed: false, children: [],
    });
    return commitMindmapRoot(get, next) ? id : null;
  },

  deleteMindmapNode: (nodeId) => {
    const next = detachMindmapChild(get().doc.mindmap.root, nodeId);
    if (commitMindmapRoot(get, next)) get().showToast('已删除导图节点');
  },

  moveMindmapNode: (nodeId, newParentId) => {
    const root = get().doc.mindmap.root;
    if (nodeId === root.id) {
      get().showToast('根节点不能移动');
      return false;
    }
    const node = findNode(root, nodeId);
    if (!node) {
      get().showToast('没有找到要移动的节点');
      return false;
    }
    if (!findNode(root, newParentId) || newParentId === nodeId || findNode(node, newParentId)) {
      get().showToast('不能把节点移到自身或它的后代下面');
      return false;
    }
    const parentId = findParentId(root, nodeId);
    if (parentId === null) return false;
    if (parentId === newParentId) {
      get().showToast('节点已经在这个父节点下');
      return false;
    }
    const stripped = detachMindmapChild(root, nodeId, parentId);
    const next = appendMindmapChild(stripped, newParentId, node);
    if (next === stripped || !commitMindmapRoot(get, next)) return false;
    get().showToast(`已把「${node.text}」移到新的父节点下`);
    return true;
  },

  autoLayoutCanvas: (measuredHeights, notify = false) => {
    if (!notify && !hasCardOverlaps(get().doc.cards, measuredHeights)) return;
    const accepted = get().mutateDocument((d) => ({
      ...d,
      cards: autoLayoutCards(d.cards, d.edges, measuredHeights),
    }));
    if (accepted && notify) {
      get().showToast('已按推导顺序自动整理画布排版');
    }
  },

  addQuickNoteCard: () => {
    const n = get().doc.cards.length;
    const card = createCanvasCard(n, 'card', { ...noteCardContent(n), width: 380, height: 200 });
    if (get().mutateDocument(d => ({ ...d, cards: [...d.cards, card] }))) {
      set({ editingCardId: card.id });
    }
  },

  toggleCardDigestion: createToggleCardDigestion({ set, get }),

  askRegionAndPin: async (args) => {
    // The popover owns pending feedback. A Pin must never clear another turn's
    // thinking state, focus pose or a newer selection after navigation.
    const pinNotebookId = get().doc.id;
    const pinSessionId = get().activeSessionId;
    const viewingOrigin = () => get().doc.id === pinNotebookId && get().activeSessionId === pinSessionId;
    try {
      if (!api.isTauriRuntime()) {
        const pin: PinTag = {
          id: `pin-${Date.now().toString(36)}`,
          x: args.x,
          y: args.y,
          title: args.question.slice(0, 14) || '区域批注',
          question: args.question,
          answer:
            args.askMode === 'image'
              ? '（预览模式）已捕获框选区域截图！在桌面端连接 DeepSeek / opencode-go 后，这里将显示多模态视觉模型的精准解析。'
              : `（预览模式）已提取框选文字上下文（${args.selectedText?.length ?? 0} 字）。桌面端将调用模型在此位置插上实时解答标签。`,
          askMode: args.askMode,
          thumbnailDataUrl: args.imageBase64 ?? null,
          createdAt: new Date().toISOString(),
        };
        const accepted = get().mutateDocument((d) => ({ ...d, pinTags: [...(d.pinTags ?? []), pin] }));
        return accepted ? pin : null;
      }

      const res = await api.askRegionPin({
        ...args,
        notebookId: pinNotebookId,
        sessionId: pinSessionId,
      });
      set((s) => {
        if (s.doc.id !== pinNotebookId || res.document.id !== pinNotebookId) return s;
        const revision = Math.max(s.doc.revision, res.document.revision);
        const append = (tags: PinTag[] = []) =>
          tags.some(tag => tag.id === res.pin.id) ? tags : [...tags, res.pin];
        if (s.activeSessionId === pinSessionId) {
          const doc = { ...s.doc, revision, pinTags: append(s.doc.pinTags) };
          return { doc: syncWorkingStageIntoSession(doc, pinSessionId) };
        }
        const target = s.doc.sessions?.find(session => session.id === pinSessionId);
        if (!target?.stageData) return s;
        const stageData = { ...target.stageData, pinTags: append(target.stageData.pinTags) };
        return { doc: {
          ...s.doc, revision,
          sessions: s.doc.sessions.map(session => session === target ? { ...target, stageData } : session),
        } };
      });
      if (!viewingOrigin()) return null;
      get().showToast(`已插入批注「${res.pin.title}」`);
      return res.pin;
    } catch (err) {
      if (viewingOrigin()) get().showToast(`框选提问失败：${String(err)}`);
      return null;
    }
  },

  deletePinTag: (pinId) => {
    if (!get().doc.pinTags?.some(pin => pin.id === pinId)) return;
    get().mutateDocument((d) => ({
      ...d,
      pinTags: (d.pinTags ?? []).filter((p) => p.id !== pinId),
    }));
  },

  convertPinToNoteCard: (pinId) => {
    const pin = (get().doc.pinTags ?? []).find((p) => p.id === pinId);
    if (!pin) return;
    const card = createCanvasCard(get().doc.cards.length, 'card-pin', {
      kind: 'note', title: pin.title, width: 370, height: 210,
      markdown: `> 问：${pin.question}\n\n${pin.answer}`, digestion: 'ai-draft',
    }, { x: pin.x + 24, y: pin.y + 24 });
    const accepted = get().mutateDocument((d) => ({
      ...d,
      cards: [...d.cards, card],
      pinTags: (d.pinTags ?? []).filter((p) => p.id !== pinId),
    }));
    if (accepted) get().showToast('已将小标签转为正式笔记卡');
  },
});
