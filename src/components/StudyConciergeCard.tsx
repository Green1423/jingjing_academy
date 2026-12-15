import React from 'react';
import { Bot, Cpu, FilePenLine, GraduationCap } from 'lucide-react';
import { useAcademyStore } from '@/store/useAcademyStore';
import { InlineMath } from '@/components/MathMarkdown';

function formatShortTime(iso: string): string {
  try {
    const d = new Date(iso);
    return `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  } catch {
    return '';
  }
}

interface StudyConciergeCardProps {
  onSelectSession?: () => void;
}

/**
 * Right-sidebar Study Concierge Card ("学习管家"):
 * Strictly hosts ONLY TWO fixed Study Concierges per notebook:
 * 1. 「系统」(concierge-system): notebook initialization & automatic post-lesson progress sync
 * 2. 「教务处」(concierge-academic): ALL interactive Hub planning, scheduling & teaching task dispatch
 */
export const StudyConciergeCard: React.FC<StudyConciergeCardProps> = ({ onSelectSession }) => {
  const {
    doc,
    conciergeRunning,
    runningTurns,
    sendConciergePrompt,
    openConciergeSession,
  } = useAcademyStore();

  const conciergeSessions = doc.conciergeSessions ?? [];
  const activeCid = doc.activeConciergeSessionId ?? null;

  const sysSession =
    conciergeSessions.find((c) => c.id === 'concierge-system' || c.isSystem) ?? {
      id: 'concierge-system',
      title: '系统',
      isSystem: true,
      messages: [],
      updatedAt: new Date().toISOString(),
    };
  const academicSession =
    conciergeSessions.find((c) => c.id === 'concierge-academic') ?? {
      id: 'concierge-academic',
      title: '教务处',
      isSystem: false,
      messages: [],
      updatedAt: new Date().toISOString(),
    };
  const examTeacherSession =
    conciergeSessions.find((c) => c.id === 'concierge-exam') ?? {
      id: 'concierge-exam',
      title: '命题老师',
      isSystem: false,
      messages: [],
      updatedAt: new Date().toISOString(),
    };

  const fixedPair = [
    {
      ...academicSession,
      id: 'concierge-academic',
      title: '教务处',
      isSystem: false,
      subtitle: '课程规划 · 安排抽查 · 布置讲解与转化任务',
      badge: '教务处',
    },
    {
      ...examTeacherSession,
      id: 'concierge-exam',
      title: '命题老师',
      isSystem: false,
      subtitle: '学习任务 · 定时抽查命题',
      badge: '命题老师',
    },
    {
      ...sysSession,
      id: 'concierge-system',
      title: '系统',
      isSystem: true,
      subtitle: '首页初始化 · 课后自动同步掌握进度',
      badge: '系统',
    },
  ];

  return (
    <div className="rounded-3xl bg-[var(--md-sys-color-surface-container-low)] border border-[var(--md-sys-color-outline-variant)] p-4 flex flex-col gap-3 shadow-sm">
      {/* Header */}
      <div className="flex items-center gap-2 min-w-0">
        <span className="w-7 h-7 rounded-xl bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-primary)] flex items-center justify-center shrink-0">
          <Bot className="w-4 h-4" />
        </span>
        <div className="min-w-0">
          <h2 className="text-jj-13 font-semibold leading-tight truncate">学习管家</h2>
          <p className="text-jj-10-5 text-[var(--md-sys-color-on-surface-variant)] truncate">
            教务处规划 · 命题老师出卷 · 系统同步进度
          </p>
        </div>
      </div>

      {/* Quick One-Tap Academic Concierge Intents */}
      <div className="flex flex-wrap gap-1.5">
        {[
          { label: '规划课程', prompt: `请帮我梳理并更新《${doc.title}》的首页进度模块与重点课程。` },
          { label: '安排抽查', prompt: `请为《${doc.title}》安排一条 60 分钟后的核心概念定时抽查学习任务。` },
          { label: '布置测试卷', prompt: `请命题老师为《${doc.title}》出一套随堂小测卷，直接收入笔记本的「试题集」，不要新建学习会话。` },
          { label: '布置词卡', prompt: `请为我布置一个知识词卡会话（targetStage: flashcard），制作《${doc.title}》百词斩风格知识小卡与复习计划。` },
        ].map((q) => (
          <button
            key={q.label}
            type="button"
            disabled={conciergeRunning}
            onClick={() => {
              onSelectSession?.();
              if (q.label === '布置测试卷') openConciergeSession('concierge-exam');
              void sendConciergePrompt(q.prompt);
            }}
            className="px-2.5 py-1 rounded-full text-jj-10-5 bg-[var(--md-sys-color-surface-container)] hover:bg-[var(--md-sys-color-surface-container-high)] border border-[var(--md-sys-color-outline-variant)]/70 text-[var(--md-sys-color-on-surface-variant)] hover:text-[var(--md-sys-color-on-surface)] transition-colors disabled:opacity-45"
          >
            {q.label}
          </button>
        ))}
      </div>

      {/* Strictly Two Fixed Study Concierges: 教务处 + 系统 */}
      <div className="space-y-1.5">
        {fixedPair.map((cs) => {
          const isActive = cs.id === activeCid;
          const isCsRunning = Boolean(runningTurns[`concierge:${doc.id}:${cs.id}`]);
          const visibleCount = cs.messages.filter((m) => m.role !== 'tool').length;
          const lastText =
            [...cs.messages]
              .reverse()
              .find((m) => m.role !== 'tool' && m.text.trim())?.text ?? '';
          return (
            <div
              key={cs.id}
              onClick={() => {
                openConciergeSession(cs.id);
                onSelectSession?.();
              }}
              className={`group p-2.5 rounded-2xl border cursor-pointer transition-all space-y-1 ${
                isActive
                  ? 'bg-[var(--md-sys-color-primary-container)]/35 border-[var(--md-sys-color-primary)]/55'
                  : 'bg-[var(--md-sys-color-surface-container)] hover:bg-[var(--md-sys-color-surface-container-high)] border-transparent hover:border-[var(--md-sys-color-outline-variant)]'
              }`}
            >
              <div className="flex items-center justify-between gap-1.5">
                <div className="flex items-center gap-1.5 min-w-0">
                  {cs.isSystem ? (
                    <Cpu className="w-3.5 h-3.5 text-[var(--md-sys-color-tertiary)] shrink-0" />
                  ) : cs.id === 'concierge-exam' ? (
                    <FilePenLine className="w-3.5 h-3.5 text-[var(--md-sys-color-tertiary)] shrink-0" />
                  ) : (
                    <GraduationCap className="w-3.5 h-3.5 text-[var(--md-sys-color-primary)] shrink-0" />
                  )}
                  <span className="text-xs font-semibold truncate">
                    <InlineMath text={cs.title} />
                  </span>
                  {isCsRunning && (
                    <span
                      className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse shrink-0"
                      title="正在后台运行中"
                    />
                  )}
                </div>
                <span
                  className={`px-1.5 py-0.2 rounded-full text-jj-9-5 font-medium shrink-0 ${
                    cs.isSystem
                      ? 'bg-[var(--md-sys-color-tertiary-container)] text-[var(--md-sys-color-tertiary)]'
                      : 'bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)]'
                  }`}
                >
                  {cs.badge}
                </span>
              </div>
              <p className="text-jj-11 text-[var(--md-sys-color-on-surface-variant)] line-clamp-1">
                {lastText ? <InlineMath text={lastText} /> : cs.subtitle}
              </p>
              <div className="flex items-center justify-between text-jj-10 text-[var(--md-sys-color-on-surface-variant)]/80">
                <span>{visibleCount > 0 ? `${visibleCount} 条记录` : '待命中'}</span>
                <span className="tabular-nums">{visibleCount > 0 ? formatShortTime(cs.updatedAt) : ''}</span>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
