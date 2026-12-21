import React from 'react';
import { useShallow } from 'zustand/react/shallow';
import { Bot, Cpu, FilePenLine, GraduationCap } from 'lucide-react';
import { useAcademyStore } from '@/store/useAcademyStore';
import { InlineMath } from '@/components/MathMarkdown';
import { formatShortTime } from '@/utils/format';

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
  const { docId,
    docTitle,
    conciergeSessions,
    activeCid,
    conciergeRunning,
    runningTurns,
    sendConciergePrompt,
    openConciergeSession, } = useAcademyStore(
    useShallow((s) => ({ docId: s.doc.id, docTitle: s.doc.title, conciergeSessions: s.doc.conciergeSessions, activeCid: s.doc.activeConciergeSessionId, conciergeRunning: s.conciergeRunning, runningTurns: s.runningTurns, sendConciergePrompt: s.sendConciergePrompt, openConciergeSession: s.openConciergeSession })),
  );

  const sysSession =
    (conciergeSessions ?? []).find((c) => c.id === 'concierge-system' || c.isSystem) ?? {
      id: 'concierge-system',
      title: '系统',
      isSystem: true,
      messages: [],
      updatedAt: new Date().toISOString(),
    };
  const academicSession =
    (conciergeSessions ?? []).find((c) => c.id === 'concierge-academic') ?? {
      id: 'concierge-academic',
      title: '教务处',
      isSystem: false,
      messages: [],
      updatedAt: new Date().toISOString(),
    };
  const examTeacherSession =
    (conciergeSessions ?? []).find((c) => c.id === 'concierge-exam') ?? {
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
    subtitle: '首页与进度同步',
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
        </div>
      </div>

      {/* Quick One-Tap Academic Concierge Intents */}
      <div className="flex flex-wrap gap-1.5">
        {[
          { label: '规划课程', prompt: `请帮我梳理并更新《${docTitle}》的首页进度模块与重点课程。` },
          { label: '安排抽查', prompt: `请为《${docTitle}》安排一条 60 分钟后的核心概念定时抽查学习任务。` },
          { label: '布置测试卷', prompt: `请命题老师为《${docTitle}》出一套随堂小测卷，直接收入笔记本的「试题集」，不要新建学习会话。` },
          { label: '布置词卡', prompt: `请为我布置一个知识词卡会话（targetStage: flashcard），制作《${docTitle}》百词斩风格知识小卡与复习计划。` },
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
          const isCsRunning = Boolean(runningTurns[`concierge:${docId}:${cs.id}`]);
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
              className={`group p-2.5 rounded-2xl border cursor-pointer transition space-y-1 ${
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
                      className="w-1.5 h-1.5 rounded-full bg-[var(--md-sys-color-mastery)] jj-live-pulse shrink-0"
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
