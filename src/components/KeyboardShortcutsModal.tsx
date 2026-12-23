import React from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import { Keyboard, X } from 'lucide-react';

interface ShortcutEntry {
  keys: string[];
  label: string;
}

interface ShortcutGroup {
  title: string;
  items: ShortcutEntry[];
}

const SHORTCUT_GROUPS: ShortcutGroup[] = [
  {
    title: '全局工作区',
    items: [
      { keys: ['Ctrl', '?'], label: '打开 / 关闭快捷键速查' },
      { keys: ['Ctrl', 'B'], label: '展开 / 收起左侧栏（非编辑态）' },
      { keys: ['Ctrl', 'J'], label: '展开 / 收起对话抽屉' },
      { keys: ['Ctrl', 'Shift', 'N'], label: '新建画布 / 导图 / 笔记 / 画板' },
      { keys: ['Ctrl', ','], label: '打开设置与模型服务' },
      { keys: ['Alt', '1 / 2 / 3'], label: '切换首页 / 试题集 / 错题本' },
    ],
  },
  {
    title: 'Markdown 笔记编辑器',
    items: [
      { keys: ['Tab'], label: '接受代码补全（仅 Tab，不用 Enter）' },
      { keys: ['Ctrl', 'Space'], label: '手动触发代码提示' },
      { keys: ['Tab', 'Shift+Tab'], label: '缩进 / 反缩进当前行或选区' },
      { keys: ['Alt', '↑ / ↓'], label: '上移 / 下移当前行' },
      { keys: ['Ctrl', 'Shift', 'D'], label: '复制当前行' },
      { keys: ['Ctrl', 'Shift', 'K'], label: '删除当前行' },
      { keys: ['Ctrl', '/'], label: '切换注释（按代码块语言适配）' },
      { keys: ['Ctrl', 'Enter'], label: '在下方插入空行' },
      { keys: ['Ctrl', 'Shift', 'Enter'], label: '在上方插入空行' },
      { keys: ['Ctrl', 'D / L'], label: '选中当前词 / 当前行' },
      { keys: ['Ctrl', 'B / I / K / E'], label: '粗体 / 斜体 / 链接 / 行内代码' },
      { keys: ['Ctrl', '1 / 2 / 3'], label: '设为 1–3 级标题' },
      { keys: ['Ctrl', 'Shift', 'M'], label: '插入块级公式' },
      { keys: ['Ctrl', 'Shift', 'P'], label: '切换编辑 / 分屏 / 预览' },
      { keys: ['Ctrl', 'Shift', 'O'], label: '显示 / 隐藏大纲' },
      { keys: ['Ctrl', 'Shift', 'F'], label: '切换专注写作模式' },
      { keys: ['Ctrl', 'Z / Y'], label: '撤销 / 重做' },
      { keys: ['Ctrl', 'S'], label: '立即保存' },
    ],
  },
  {
    title: '自由画布',
    items: [
      { keys: ['F'], label: '居中适配全部卡片' },
      { keys: ['Ctrl', 'Shift', 'L'], label: '整理画布排版' },
      { keys: ['M'], label: '切换画布小地图' },
      { keys: ['N / T'], label: '新建笔记卡 / 自由文本' },
      { keys: ['Delete'], label: '删除选中卡片' },
      { keys: ['Ctrl', 'Z / Y'], label: '撤销 / 重做' },
    ],
  },
  {
    title: '思维导图',
    items: [
      { keys: ['Tab / Enter'], label: '添加子节点 / 同级节点' },
      { keys: ['Space'], label: '折叠 / 展开选中节点' },
      { keys: ['F / L'], label: '居中适配 / 切换布局方向' },
      { keys: ['M'], label: '切换导图小地图' },
      { keys: ['Delete'], label: '删除选中节点' },
      { keys: ['Ctrl', 'Z / Y'], label: '撤销 / 重做' },
    ],
  },
  {
    title: 'Slide 幻灯片',
    items: [
      { keys: ['F5'], label: '进入演示播放' },
      { keys: ['G'], label: '切换页面总览' },
      { keys: ['Ctrl', 'D / M'], label: '复制当前页 / 新建空白页' },
      { keys: ['← / →'], label: '切换上一页 / 下一页' },
      { keys: ['Home / End'], label: '跳转首页 / 末页' },
      { keys: ['Delete'], label: '删除选中内容块' },
    ],
  },
  {
    title: '数学画板 (2D / 3D)',
    items: [
      { keys: ['2 / 3'], label: '切换 2D / 3D 画板' },
      { keys: ['G'], label: '显示 / 隐藏网格' },
      { keys: ['A / L'], label: '3D 切换坐标轴 / 标签' },
      { keys: ['R / 0'], label: '重置视角' },
      { keys: ['+ / -'], label: '放大 / 缩小视图' },
      { keys: ['S / F'], label: '2D 切换吸附 / 适配视图' },
      { keys: ['T'], label: '3D 打开工具面板' },
      { keys: ['Delete'], label: '删除选中对象' },
    ],
  },
  {
    title: '知识小卡',
    items: [
      { keys: ['Space / Enter'], label: '翻面（翻卡浏览模式）' },
      { keys: ['← / →'], label: '上一张 / 下一张' },
      { keys: ['1 – 4'], label: '选择释义选项' },
      { keys: ['H / R'], label: '显示提示 / 朗读词条' },
      { keys: ['A'], label: '新增词卡' },
    ],
  },
];

interface KeyboardShortcutsModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export const KeyboardShortcutsModal: React.FC<KeyboardShortcutsModalProps> = ({
  open,
  onOpenChange,
}) => {
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="jj-overlay fixed inset-0 z-[100] bg-[var(--md-sys-color-scrim)]/55" />
        <Dialog.Content
          data-slot="dialog-content" data-shortcuts=""
          className="jj-modal-pop fixed left-1/2 top-1/2 z-[101] flex max-h-[82vh] w-[min(760px,calc(100vw-24px))] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-3xl border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-low)] text-[var(--md-sys-color-on-surface)] shadow-2xl outline-none"
        >
          <div className="flex shrink-0 items-center justify-between gap-3 border-b border-[var(--md-sys-color-outline-variant)] px-5 py-3.5">
            <div className="flex items-center gap-2.5">
              <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-primary)]">
                <Keyboard className="h-4 w-4" />
              </span>
              <div>
                <Dialog.Title className="text-sm font-semibold">快捷键速查</Dialog.Title>
                <Dialog.Description className="text-jj-10-5 text-[var(--md-sys-color-on-surface-variant)]">
                  按 <span className="font-mono">?</span> 或 <span className="font-mono">Ctrl+Shift+/</span>  打开或关闭
                </Dialog.Description>
              </div>
            </div>
            <Dialog.Close asChild>
              <button
                type="button"
                aria-label="关闭快捷键速查"
                className="jj-press-scale grid place-items-center size-10 shrink-0 rounded-full text-[var(--md-sys-color-on-surface-variant)] hover:bg-[var(--md-sys-color-surface-container-high)] hover:text-[var(--md-sys-color-on-surface)]"
              >
                <X className="h-4 w-4" />
              </button>
            </Dialog.Close>
          </div>
          <div className="grid min-h-0 flex-1 grid-cols-1 gap-3 overflow-y-auto overscroll-contain p-3 sm:p-5 md:grid-cols-2">
            {SHORTCUT_GROUPS.map((group) => (
              <section
                key={group.title}
                className="rounded-2xl border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container)] p-3.5 space-y-2"
              >
                <h3 className="text-xs font-semibold text-[var(--md-sys-color-primary)]">
                  {group.title}
                </h3>
                <ul className="space-y-1.5">
                  {group.items.map((item) => (
                    <li
                      key={`${group.title}-${item.label}`}
                      className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 text-xs"
                    >
                      <span className="min-w-0 break-words text-[var(--md-sys-color-on-surface)]">
                        {item.label}
                      </span>
                      <span className="ml-auto flex flex-wrap items-center gap-1">
                        {item.keys.map((k) => (
                          <kbd
                            key={k}
                            className="rounded-md border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-high)] px-1.5 py-0.5 font-mono text-jj-10 text-[var(--md-sys-color-on-surface-variant)]"
                          >
                            {k}
                          </kbd>
                        ))}
                      </span>
                    </li>
                  ))}
                </ul>
              </section>
            ))}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
};
