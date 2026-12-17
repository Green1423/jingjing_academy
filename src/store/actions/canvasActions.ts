/** 画布内容动作：卡片/导图节点/快捷笔记、自动布局、卡片消化与图钉。（自 useAcademyStore.ts 原样拆分，动作体保持原逻辑） */
import type { CanvasDocument, MindmapNode, PinTag } from '@/types/models';
import { autoLayoutCards } from '@/utils/canvasLayout';
import * as api from '@/api/kernel';
import { syncWorkingStageIntoSession } from '../documentHelpers';
import type { AcademyStore } from '../types';
import type { StoreActionContext } from '../actionContext';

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
    get().mutateDocument((d) => ({
      ...d,
      cards: d.cards.filter((c) => c.id !== cardId),
      edges: d.edges.filter((e) => e.source !== cardId && e.target !== cardId),
    }));
    get().showToast('已删除卡片');
  },

  addMindmapChild: (parentId) => {
    const newId = `mm-${Date.now().toString(36)}`;
    const insertChild = (n: CanvasDocument['mindmap']['root']): CanvasDocument['mindmap']['root'] => {
      if (n.id === parentId) {
        return {
          ...n,
          collapsed: false,
          children: [
            ...n.children,
            {
              id: newId,
              text: '新概念节点',
              note: '',
              mastery: 'ai-draft',
              collapsed: false,
              children: [],
            },
          ],
        };
      }
      return { ...n, children: n.children.map(insertChild) };
    };
    get().mutateDocument((d) => ({
      ...d,
      mindmap: { ...d.mindmap, root: insertChild(d.mindmap.root) },
    }));
    return newId;
  },

  deleteMindmapNode: (nodeId) => {
    if (get().doc.mindmap.root.id === nodeId) return;
    const removeNode = (n: CanvasDocument['mindmap']['root']): CanvasDocument['mindmap']['root'] => ({
      ...n,
      children: n.children.filter((c) => c.id !== nodeId).map(removeNode),
    });
    get().mutateDocument((d) => ({
      ...d,
      mindmap: { ...d.mindmap, root: removeNode(d.mindmap.root) },
    }));
    get().showToast('已删除导图节点');
  },

  moveMindmapNode: (nodeId, newParentId) => {
    const root = get().doc.mindmap.root;
    if (nodeId === root.id) {
      get().showToast('根节点不能移动');
      return false;
    }
    const findNode = (node: MindmapNode, targetId: string): MindmapNode | null => {
      if (node.id === targetId) return node;
      for (const child of node.children) {
        const found = findNode(child, targetId);
        if (found) return found;
      }
      return null;
    };
    const findParentId = (node: MindmapNode): string | null => {
      if (node.children.some((child) => child.id === nodeId)) return node.id;
      for (const child of node.children) {
        const found = findParentId(child);
        if (found) return found;
      }
      return null;
    };
    const node = findNode(root, nodeId);
    if (!node) {
      get().showToast('没有找到要移动的节点');
      return false;
    }
    if (!findNode(root, newParentId) || newParentId === nodeId || findNode(node, newParentId)) {
      get().showToast('不能把节点移到自身或它的后代下面');
      return false;
    }
    if (findParentId(root) === newParentId) {
      get().showToast('节点已经在这个父节点下');
      return false;
    }
    let moved: MindmapNode | null = null;
    const detach = (current: MindmapNode): MindmapNode => {
      const index = current.children.findIndex((child) => child.id === nodeId);
      if (index >= 0) {
        const children = [...current.children];
        const [removed] = children.splice(index, 1);
        moved = removed;
        return { ...current, children };
      }
      return { ...current, children: current.children.map(detach) };
    };
    const stripped = detach(root);
    const movedNode = moved;
    if (!movedNode) {
      get().showToast('没有找到要移动的节点');
      return false;
    }
    const insert = (current: MindmapNode): MindmapNode =>
      current.id === newParentId
        ? { ...current, collapsed: false, children: [...current.children, movedNode] }
        : { ...current, children: current.children.map(insert) };
    get().mutateDocument((d) => ({
      ...d,
      mindmap: { ...d.mindmap, root: insert(stripped) },
    }));
    get().showToast(`已把「${node.text}」移到新的父节点下`);
    return true;
  },

  autoLayoutCanvas: (measuredHeights, notify = false) => {
    get().mutateDocument((d) => ({
      ...d,
      cards: autoLayoutCards(d.cards, d.edges, measuredHeights),
    }));
    if (notify) {
      get().showToast('已按推导顺序自动整理画布排版');
    }
  },

  addQuickNoteCard: () => {
    const id = `card-${Date.now().toString(36)}`;
    get().mutateDocument((d) => {
      const n = d.cards.length;
      return {
        ...d,
        cards: [
          ...d.cards,
          {
            id,
            kind: 'note',
            title: `新笔记卡 #${n + 1}`,
            x: 140 + (n % 2) * 440,
            y: 120 + Math.floor(n / 2) * 260,
            width: 380,
            height: 200,
            markdown: '双击卡片进入专注编辑，支持 Markdown 与 $LaTeX$ 公式。',
            digestion: 'internalized',
            revealed: true,
            lockedPreview: false,
          },
        ],
      };
    });
    set({ editingCardId: id });
  },

  toggleCardDigestion: (cardId) => {
    get().mutateDocument((d) => ({
      ...d,
      cards: d.cards.map((c) =>
        c.id === cardId
          ? { ...c, digestion: c.digestion === 'internalized' ? 'ai-draft' : 'internalized' }
          : c,
      ),
    }));
    set({ focusPose: 'celebrating', focusBubble: '太棒啦！又内化了一张核心卡片！' });
    window.setTimeout(() => {
      if (!get().isRunning && !get().stepMode) {
        set({ focusPose: 'idle', focusBubble: null });
      }
    }, 2800);
  },

  askRegionAndPin: async (args) => {
    set({ isThinking: true, focusPose: 'curious' });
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
        get().mutateDocument((d) => ({ ...d, pinTags: [...(d.pinTags ?? []), pin] }));
        set({ isThinking: false, focusPose: 'explaining', marqueeMode: false });
        return pin;
      }

      const pinNotebookId = get().doc.id;
      const pinSessionId = get().activeSessionId;
      const res = await api.askRegionPin({
        ...args,
        notebookId: pinNotebookId,
        sessionId: pinSessionId,
      });
      set((s) => {
        if (s.doc.id !== pinNotebookId) return { isThinking: false, marqueeMode: false };
        if (s.activeSessionId === pinSessionId) {
          const merged = syncWorkingStageIntoSession(
            {
              ...s.doc,
              revision: res.document.revision,
              pinTags: [...(s.doc.pinTags ?? []), res.pin],
            },
            pinSessionId,
          );
          return {
            doc: merged,
            isThinking: false,
            focusPose: 'explaining',
            marqueeMode: false,
          };
        }
        return {
          doc: {
            ...s.doc,
            revision: res.document.revision,
            sessions: (s.doc.sessions ?? []).map((sess) =>
              sess.id === pinSessionId && sess.stageData
                ? {
                    ...sess,
                    stageData: {
                      ...sess.stageData,
                      pinTags: [...(sess.stageData.pinTags ?? []), res.pin],
                    },
                  }
                : sess,
            ),
          },
          isThinking: false,
          marqueeMode: false,
        };
      });
      get().showToast(`已在框选处插入批注标签「${res.pin.title}」`);
      return res.pin;
    } catch (err) {
      set({ isThinking: false, focusPose: 'caution' });
      get().showToast(`框选提问失败：${String(err)}`);
      return null;
    }
  },

  deletePinTag: (pinId) => {
    get().mutateDocument((d) => ({
      ...d,
      pinTags: (d.pinTags ?? []).filter((p) => p.id !== pinId),
    }));
  },

  convertPinToNoteCard: (pinId) => {
    const pin = (get().doc.pinTags ?? []).find((p) => p.id === pinId);
    if (!pin) return;
    get().mutateDocument((d) => ({
      ...d,
      cards: [
        ...d.cards,
        {
          id: `card-pin-${Date.now().toString(36)}`,
          kind: 'note',
          title: pin.title,
          x: pin.x + 24,
          y: pin.y + 24,
          width: 370,
          height: 210,
          markdown: `> 问：${pin.question}\n\n${pin.answer}`,
          digestion: 'ai-draft',
          revealed: true,
          lockedPreview: false,
        },
      ],
      pinTags: (d.pinTags ?? []).filter((p) => p.id !== pinId),
    }));
    get().showToast('已将小标签转为正式笔记卡');
  },
});
