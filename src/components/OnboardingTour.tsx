import React, { useCallback, useEffect, useRef, useState } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Check,
  FolderOpen,
  GitFork,
  Layers,
  MessageSquare,
  Plus,
  Sparkles,
  Volume2,
  X,
} from 'lucide-react';

export const ONBOARDING_STORAGE_KEY = 'jj_onboarding_complete_v1';
export const ONBOARDING_OPEN_EVENT = 'jj:open-onboarding';

export function hasCompletedOnboarding(): boolean {
  try {
    return typeof window !== 'undefined' && window.localStorage.getItem(ONBOARDING_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

export function markOnboardingComplete(): void {
  try {
    if (typeof window !== 'undefined') window.localStorage.setItem(ONBOARDING_STORAGE_KEY, '1');
  } catch {
    // Hardened WebViews may disable localStorage; the tour still works in memory.
  }
}

export function requestOpenOnboarding(): void {
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(ONBOARDING_OPEN_EVENT));
}

interface TourStep {
  pose: 'idle' | 'explaining' | 'curious' | 'celebrating';
  eyebrow: string;
  title: string;
  body: string;
  highlights: { icon: React.ReactNode; title: string; copy: string }[];
  tip?: string;
}

const TOUR_STEPS: TourStep[] = [
  {
    pose: 'idle',
    eyebrow: '欢迎来到鲸鲸大学堂',
    title: '嗨，我是鲸鱼娘！第一次来，我带你逛一圈',
    body: '这里不是只给答案的聊天框，而是一间会一步步讲透知识、陪你画出来再练会的伴学空间。只需一小会儿，我们就知道从哪里开始。',
    highlights: [
      { icon: <BookOpen className="h-4 w-4" />, title: '一个笔记本，一座知识库', copy: '每门课或每个长期主题建一个笔记本，会话、文件与学习进度都收在里面。' },
      { icon: <Sparkles className="h-4 w-4" />, title: '可以随时重看', copy: '以后想复习这套介绍，到「设置 → 关于」就能重新请我出来。' },
    ],
    tip: '不用先配置好全部功能，跟我点几下就懂了。',
  },
  {
    pose: 'explaining',
    eyebrow: '左侧导航',
    title: '左边是笔记本和会话，绿点表示后台还在忙',
    body: '左侧「笔记本」按学习主题分组，展开后能看到这门的全部主线会话。点击任意一行即可切换；不用担心切换会丢掉正在后台进行的讲解。',
    highlights: [
      { icon: <Plus className="h-4 w-4" />, title: '新建或导入', copy: '从一个新笔记本开始，或导入已有资料。开始后完成按钮会替你记住上次的位置。' },
      { icon: <span className="block h-2 w-2 rounded-full bg-[var(--md-sys-color-mastery)]" />, title: '小绿点正在运行', copy: '分支或对话在后台制作时，左侧笔记本那栏会亮起小绿点；切换页面也不会打断它。' },
    ],
    tip: '手机和平板上，左侧栏会收成抽屉，用左上角按钮打开。',
  },
  {
    pose: 'curious',
    eyebrow: '主线大厅与学习文件',
    title: '一个大主题，可以有对话、文件和多个分支',
    body: '有教学分支的主线会打开三栏大厅：左边继续和主线讨论，右上汇总这个主题的全部学习文件，右下查看每条分支的独立进度。',
    highlights: [
      { icon: <FolderOpen className="h-4 w-4" />, title: '文件各归其位', copy: '画布、导图、数学画板、幻灯片、知识小卡和 Markdown 笔记按文件独立保存，各自拥有自己的 Step。' },
      { icon: <GitFork className="h-4 w-4" />, title: '分支按需制作', copy: '分支需要你点进去才开始制作；其他分支保持待制作，不会偷偷消耗调用额度。' },
    ],
    tip: '右上「新建文件」会先请你给新文件起名，四类文件一眼就能选。',
  },
  {
    pose: 'explaining',
    eyebrow: '单步讲解',
    title: '一次只迈一小步，鲸鱼娘会指着重点讲给你听',
    body: '进入画布、导图或数学画板的 Step 讲解后，我会把注意力停在正在讲的对象上。底部是讲稿，可以朗读、翻页或继续下一步；右侧的卡片与图形不会盖住我。',
    highlights: [
      { icon: <MessageSquare className="h-4 w-4" />, title: '按卡逐段讲清楚', copy: '同一 Step 新增多张卡片时，每张都有自己的焦点与讲稿，不会再全挤在第一张上。' },
      { icon: <Volume2 className="h-4 w-4" />, title: '想自己读也可以', copy: '点朗读由语音服务读出，或者直接看底部原文；翻到哪一段，我就会移到对应对象旁边。' },
    ],
    tip: '学完最后的 Step，可以选一个「继续延伸」主题，再深入探索。',
  },
  {
    pose: 'celebrating',
    eyebrow: '准备好了',
    title: '把问题交给我，现在就开始第一次学习吧',
    body: '在底部输入框说出你想学的主题，或者先让 AI 帮你规划；也可以新建一个空画布或 Markdown 笔记自己整理。每完成一小步，学习进度都会保存在本机。',
    highlights: [
      { icon: <Layers className="h-4 w-4" />, title: '你可以这样开始', copy: '试试输入：「零基础带我学矩阵，每讲一步就停下来问我。」' },
      { icon: <Check className="h-4 w-4" />, title: '这些都可以改', copy: '模型、语音、外观、伴学方式都在左下角「设置」里；不清楚时随时回来重看。' },
    ],
  },
];

/**
 * First-launch global welcome tour narrated by the whale-girl companion. It is
 * intentionally mounted outside the routed views so every entry state (Hub,
 * new notebook, restored session) receives the same introduction. Completion
 * is a local UI preference, not learner content, so it never enters backups.
 */
export const OnboardingTour: React.FC = () => {
  const [open, setOpen] = useState<boolean>(() => !hasCompletedOnboarding());
  const [index, setIndex] = useState(0);
  const nextRef = useRef<HTMLButtonElement>(null);
  const step = TOUR_STEPS[index];
  const isLast = index === TOUR_STEPS.length - 1;

  useEffect(() => {
    const show = () => {
      setIndex(0);
      setOpen(true);
    };
    window.addEventListener(ONBOARDING_OPEN_EVENT, show);
    return () => window.removeEventListener(ONBOARDING_OPEN_EVENT, show);
  }, []);

  const finish = useCallback((completed: boolean) => {
    markOnboardingComplete();
    setOpen(false);
    if (completed) setIndex(0);
  }, []);

  useEffect(() => {
    if (!open) return;
    const root = document.getElementById('root');
    if (!root) return;
    const wasInert = root.inert;
    root.inert = true;
    return () => { root.inert = wasInert; };
  }, [open]);

  useEffect(() => {
    if (open) nextRef.current?.focus();
  }, [index, open]);

  if (!open) return null;

  const tour = (
    <Dialog.Content
      onOpenAutoFocus={(event) => {
        event.preventDefault();
        nextRef.current?.focus();
      }}
      onCloseAutoFocus={(event) => {
        event.preventDefault();
        // First launch has no trigger. The replay button leaves with Settings.
        const buttons = document.querySelectorAll<HTMLButtonElement>('#root button:enabled');
        const target = Array.from(buttons).find(button =>
          !button.closest('[inert], [aria-hidden="true"]') && button.getClientRects().length > 0
        );
        target?.focus({ preventScroll: true });
      }}
      onKeyDown={(event) => {
        if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
          event.preventDefault();
          event.stopPropagation();
          const delta = event.key === 'ArrowRight' ? 1 : -1;
          setIndex(value => Math.max(0, Math.min(TOUR_STEPS.length - 1, value + delta)));
        }
      }}
      data-testid="onboarding-tour"
      data-onboarding-step={index}
      aria-modal="true"
      className="no-print fixed inset-0 z-[100] flex items-center justify-center overflow-y-auto bg-[var(--md-sys-color-scrim)]/70 p-2.5 md:p-3 lg:p-6"
    >
      <section className="jj-modal-pop relative my-auto max-h-[calc(100dvh-1.5rem)] w-full max-w-[900px] overflow-y-auto overscroll-contain jj-dialog-surface">
        <button
          type="button"
          data-testid="onboarding-skip-icon"
          onClick={() => finish(false)}
          aria-label="关闭新手引导"
          title="关闭（Esc）"
          className="absolute right-3 top-3 z-10 rounded-full p-2 text-[var(--md-sys-color-on-surface-variant)] transition-colors hover:bg-[var(--md-sys-color-surface-container-high)] hover:text-[var(--md-sys-color-on-surface)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)]"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>

        <div className="grid md:grid-cols-[240px_minmax(0,1fr)] lg:grid-cols-[260px_minmax(0,1fr)]">
          <div className="relative flex min-h-[160px] flex-col items-center justify-center overflow-hidden bg-[var(--md-sys-color-primary-container)] px-4 py-4 text-[var(--md-sys-color-on-primary-container)] md:min-h-[300px] lg:min-h-[480px] lg:px-5 lg:py-7">
            <div aria-hidden="true" className="pointer-events-none absolute -left-16 -top-16 h-48 w-48 rounded-full bg-[var(--md-sys-color-primary)]/10" />
            <div aria-hidden="true" className="pointer-events-none absolute -bottom-20 -right-12 h-52 w-52 rounded-full bg-[var(--md-sys-color-tertiary)]/15" />
            <div className="relative flex flex-col items-center text-center">
              <div className="relative flex h-[120px] w-[120px] sm:h-[148px] sm:w-[148px] items-center justify-center rounded-[44px] border border-[var(--md-sys-color-primary)]/20 bg-[var(--md-sys-color-surface)]/75 shadow-xl md:h-[168px] md:w-[168px]">
                <span className="absolute -right-1 top-2 flex h-7 w-7 items-center justify-center rounded-full bg-[var(--md-sys-color-tertiary-container)] text-[var(--md-sys-color-on-tertiary-container)] shadow-sm" aria-hidden="true">
                  <Sparkles className="h-3.5 w-3.5" />
                </span>
                <img
                  data-testid="onboarding-whale"
                  src={`/sprites/${step.pose}.webp`}
                  alt="引导员鲸鱼娘"
                  className="h-[104px] w-[104px] sm:h-[118px] sm:w-[118px] animate-companion-float object-contain drop-shadow-lg md:h-[134px] md:w-[134px]"
                />
              </div>
              <div className="mt-4 rounded-full bg-[var(--md-sys-color-surface)]/65 px-3 py-1 text-jj-10-5 font-medium">
                鲸鱼娘 · 你的伴学伙伴
              </div>
            </div>
          </div>

          <div className="flex min-w-0 flex-col p-4 pt-5 md:p-5 md:pt-6 lg:p-8">
            <div className="flex items-center gap-2 pr-8">
              <span className="rounded-full bg-[var(--md-sys-color-secondary-container)] px-2.5 py-1 text-jj-10 font-medium text-[var(--md-sys-color-on-secondary-container)]">
                {step.eyebrow}
              </span>
              <span data-testid="onboarding-step-count" className="text-jj-10-5 tabular-nums text-[var(--md-sys-color-on-surface-variant)]">
                {index + 1} / {TOUR_STEPS.length}
              </span>
            </div>
            <Dialog.Title className="mt-3 text-jj-title-large font-normal text-[var(--md-sys-color-on-surface)]">
              {step.title}
            </Dialog.Title>
            <Dialog.Description className="mt-3 text-jj-12-5 leading-relaxed text-[var(--md-sys-color-on-surface-variant)]">{step.body}</Dialog.Description>

            <div className="mt-5 grid gap-2.5 sm:grid-cols-2">
              {step.highlights.map((item) => (
                <div key={item.title} className="rounded-2xl border border-[var(--md-sys-color-outline-variant)]/80 bg-[var(--md-sys-color-surface-container)] p-3">
                  <div className="flex items-center gap-2 text-[var(--md-sys-color-primary)]">
                    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-xl bg-[var(--md-sys-color-primary-container)]">{item.icon}</span>
                    <span className="text-jj-11-5 font-semibold text-[var(--md-sys-color-on-surface)]">{item.title}</span>
                  </div>
                  <p className="mt-2 text-jj-11 leading-relaxed text-[var(--md-sys-color-on-surface-variant)]">{item.copy}</p>
                </div>
              ))}
            </div>
            {step.tip && (
              <p className="mt-4 flex items-start gap-2 rounded-2xl bg-[var(--md-sys-color-tertiary-container)]/55 px-3 py-2.5 text-jj-11 leading-relaxed text-[var(--md-sys-color-on-tertiary-container)]">
                <Sparkles className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>{step.tip}</span>
              </p>
            )}

            <div className="mt-4 md:mt-5 flex flex-wrap items-center gap-1 sm:gap-2 border-t border-[var(--md-sys-color-outline-variant)]/70 pt-3 md:pt-4">
              <div className="flex items-center" role="group" aria-label="引导进度">
                {TOUR_STEPS.map((item, dotIndex) => (
                  <button
                    key={item.eyebrow}
                    type="button"
                    aria-current={dotIndex === index ? 'step' : undefined}
                    aria-label={`第 ${dotIndex + 1} 步：${item.eyebrow}`}
                    data-testid={`onboarding-dot-${dotIndex}`}
                    onClick={() => setIndex(dotIndex)}
                    className="inline-flex h-8 w-6 items-center justify-center rounded-full"
                  >
                    <span
                      aria-hidden="true"
                      className={dotIndex === index
                        ? 'h-1.5 w-6 rounded-full bg-[var(--md-sys-color-primary)]'
                        : 'h-1.5 w-2 rounded-full bg-[var(--md-sys-color-outline)]'}
                    />
                  </button>
                ))}
              </div>
              <span className="flex-1" />
              {!isLast && (
                <button type="button" data-testid="onboarding-skip" onClick={() => finish(false)} className="jj-btn-md rounded-full px-2 sm:px-3 text-jj-11-5 font-medium text-[var(--md-sys-color-on-surface-variant)] transition-colors hover:bg-[var(--md-sys-color-surface-container-high)] hover:text-[var(--md-sys-color-on-surface)]">
                  跳过引导
                </button>
              )}
              {index > 0 && (
                <button type="button" data-testid="onboarding-back" onClick={() => setIndex((value) => Math.max(0, value - 1))} className="jj-btn-md inline-flex items-center gap-1 rounded-full border border-[var(--md-sys-color-outline-variant)] px-3 text-jj-11-5 font-medium text-[var(--md-sys-color-on-surface-variant)] transition-colors hover:bg-[var(--md-sys-color-surface-container-high)]">
                  <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                  上一步
                </button>
              )}
              {isLast ? (
                <button ref={nextRef} type="button" data-testid="onboarding-finish" onClick={() => finish(true)} className="jj-btn-md inline-flex items-center gap-1.5 rounded-full bg-[var(--md-sys-color-primary)] px-4 text-jj-11-5 font-semibold text-[var(--md-sys-color-on-primary)] shadow-sm transition-transform hover:scale-[1.02] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--md-sys-color-surface-container-low)]">
                  开始学习
                  <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              ) : (
                <button ref={nextRef} type="button" data-testid="onboarding-next" onClick={() => setIndex((value) => Math.min(TOUR_STEPS.length - 1, value + 1))} className="jj-btn-md inline-flex items-center gap-1.5 rounded-full bg-[var(--md-sys-color-primary)] px-4 text-jj-11-5 font-semibold text-[var(--md-sys-color-on-primary)] shadow-sm transition-transform hover:scale-[1.02] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--md-sys-color-surface-container-low)]">
                  下一步
                  <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              )}
            </div>
          </div>
        </div>
      </section>
    </Dialog.Content>
  );

  return (
    <Dialog.Root open={open} onOpenChange={(next) => { if (!next) finish(false); }}>
      <Dialog.Portal>{tour}</Dialog.Portal>
    </Dialog.Root>
  );
};
