import { useEffect, useState, type FC } from 'react';
import {
  BookOpen,
  Cpu,
  Database,
  GraduationCap,
  Heart,
  Palette,
  Sparkles,
  ShieldCheck,
  Volume2,
} from 'lucide-react';
import * as api from '@/api/kernel';
import { APP_VERSION } from '@/constants/version';
import { useAcademyStore } from '@/store/useAcademyStore';
import { requestOpenOnboarding } from '@/components/OnboardingTour';

export interface AboutTabProps {
  vaultPath: string;
}

/**
 * Product identity and local-data overview. Version comes from Tauri's package
 * metadata at runtime (browser preview uses the shared fallback constant).
 */
export const AboutTab: FC<AboutTabProps> = ({ vaultPath }) => {
  const [version, setVersion] = useState(APP_VERSION);
  useEffect(() => {
    let alive = true;
    void api.getAppVersion()
      .then((value) => {
        if (alive && value.trim()) setVersion(value.trim());
      })
      .catch(() => undefined);
    return () => { alive = false; };
  }, []);

  const highlights = [
    { icon: <GraduationCap className="w-4 h-4" />, title: '单步推演', body: '一个知识组一个 Step：先讲清一个最小认知增量，再把控制权交还给学习者。' },
    { icon: <BookOpen className="w-4 h-4" />, title: '多种讲解形态', body: '自由画布、思维导图、数学画板、Slide、知识小卡与试题集共用同一份学习笔记。' },
    { icon: <Volume2 className="w-4 h-4" />, title: '口语读稿与语音', body: '展示讲稿原文保持不变；朗读前由独立的一次性后台模型改写为适合语音合成的口语稿，失败自动降级。' },
    { icon: <Palette className="w-4 h-4" />, title: 'Material You', body: '深浅外观与主题种子色可随学习环境调整，让注意力留在讲解本身。' },
  ];

  return (
    <div data-testid="about-tab" className="p-4 md:p-5 rounded-2xl bg-[var(--md-sys-color-surface-container-low)] border border-[var(--md-sys-color-outline-variant)] space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center gap-4">
        <img
          src="/sprites/idle.webp"
          alt="鲸鲸大学堂小鲸鱼"
          className="w-20 h-20 rounded-3xl object-contain shrink-0 bg-[var(--md-sys-color-primary-container)] p-2"
        />
        <div className="min-w-0">
          <p className="text-jj-11 uppercase tracking-wider text-[var(--md-sys-color-primary)] font-medium">About · 关于</p>
          <h3 className="text-xl font-semibold mt-0.5">鲸鲸大学堂</h3>
          <div className="flex items-center gap-2 mt-1.5 flex-wrap">
            <span data-testid="about-version" className="px-2.5 py-0.5 rounded-full text-xs font-mono bg-[var(--md-sys-color-primary-container)] text-[var(--md-sys-color-on-primary-container)]">
              v{version}
            </span>
            <span className="text-jj-11 text-[var(--md-sys-color-on-surface-variant)]">Jingjing Academy · 本地优先的 AI 伴学空间</span>
          </div>
          <p className="text-xs leading-relaxed text-[var(--md-sys-color-on-surface-variant)] mt-2">
            不只是给出答案，而是陪你把一个知识点一步步讲透、画出来、练会，再走向下一程。
          </p>
        </div>
      </div>

      <div className="grid sm:grid-cols-2 gap-2.5">
        {highlights.map((item) => (
          <div key={item.title} className="p-3 rounded-xl bg-[var(--md-sys-color-surface-container)] flex items-start gap-2.5">
            <span className="mt-0.5 text-[var(--md-sys-color-primary)] shrink-0">{item.icon}</span>
            <div className="min-w-0">
              <div className="text-xs font-medium">{item.title}</div>
              <p className="text-jj-11 leading-relaxed text-[var(--md-sys-color-on-surface-variant)] mt-0.5">{item.body}</p>
            </div>
          </div>
        ))}
      </div>

      <div className="flex flex-col gap-2 rounded-2xl border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container)] p-3 sm:flex-row sm:items-center">
        <div className="min-w-0 flex-1">
          <div className="text-xs font-medium">第一次来，或者想再听一遍？</div>
          <p className="mt-0.5 text-jj-11 leading-relaxed text-[var(--md-sys-color-on-surface-variant)]">
            鲸鱼娘会用五小步介绍笔记本、分支、学习文件与单步讲解。教程只在首次打开时自动出现。
          </p>
        </div>
        <button
          type="button"
          data-testid="about-replay-onboarding"
          onClick={() => {
            requestOpenOnboarding();
            useAcademyStore.getState().setSettingsOpen(false);
          }}
          className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-full bg-[var(--md-sys-color-primary-container)] px-3.5 py-2 text-jj-11-5 font-medium text-[var(--md-sys-color-on-primary-container)] transition-colors hover:bg-[var(--md-sys-color-primary)] hover:text-[var(--md-sys-color-on-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--md-sys-color-primary)]/55"
        >
          <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
          重新观看新手引导
        </button>
      </div>

      <div className="pt-4 border-t border-[var(--md-sys-color-outline-variant)]/60 space-y-3">
        <div className="flex items-start gap-2.5">
          <Database className="w-4 h-4 mt-0.5 text-[var(--md-sys-color-tertiary)] shrink-0" />
          <div className="min-w-0 text-xs">
            <div className="font-medium">你的学习数据</div>
            <p className="text-jj-11 leading-relaxed text-[var(--md-sys-color-on-surface-variant)] mt-0.5 break-words">
              笔记本、消息、讲稿与文件保存在本机工作区：<code className="break-all">{vaultPath || '浏览器预览（未连接本地 Vault）'}</code>。
            </p>
          </div>
        </div>
        <div className="flex items-start gap-2.5">
          <ShieldCheck className="w-4 h-4 mt-0.5 text-[var(--md-sys-color-tertiary)] shrink-0" />
          <div className="min-w-0 text-xs">
            <div className="font-medium">AI 与读稿边界</div>
            <p className="text-jj-11 leading-relaxed text-[var(--md-sys-color-on-surface-variant)] mt-0.5">
              教学对话发往你在设置中选择的模型服务商；TTS 读稿转换使用单独的模型选择，仅发送当前讲稿与固定改写规则，不附带教学会话历史，结果不写入任何聊天记录。语音识别、合成与检索只在你配置或触发时使用相应服务。
            </p>
          </div>
        </div>
        <div className="flex items-start gap-2.5">
          <Cpu className="w-4 h-4 mt-0.5 text-[var(--md-sys-color-tertiary)] shrink-0" />
          <div className="min-w-0 text-xs">
            <div className="font-medium">技术与开源致谢</div>
            <p className="text-jj-11 leading-relaxed text-[var(--md-sys-color-on-surface-variant)] mt-0.5">
              使用 Tauri v2、Rust、React、TypeScript 与 Material Design 3 构建；数学绘图与排版、图表和流程图分别得到 JSXGraph、mathjs、KaTeX、Mermaid 与 ECharts 等开源项目的支持。感谢所有维护者与贡献者。
            </p>
          </div>
        </div>
        <div className="flex items-center gap-1.5 text-jj-11 text-[var(--md-sys-color-on-surface-variant)] pt-1">
          <Heart className="w-3.5 h-3.5 text-[var(--md-sys-color-primary)]" />
          <span>为认真理解而做 · 鲸鲸大学堂</span>
        </div>
      </div>
    </div>
  );
};
