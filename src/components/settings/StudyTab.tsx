import type { Dispatch, FC, SetStateAction } from 'react';
import * as Switch from '@radix-ui/react-switch';
import { FolderOpen } from 'lucide-react';
import type { RuntimeConfig, SkillMetadata } from '@/types/models';

export interface StudyTabProps {
  config: RuntimeConfig;
  updateConfigPartial: (patch: Partial<RuntimeConfig>) => Promise<void>;
  busy: string | null;
  onTestWebSearch: () => Promise<void>;
  anysearchKeyInput: string;
  setAnysearchKeyInput: Dispatch<SetStateAction<string>>;
  onSaveKey: (refName: string, val: string) => Promise<void>;
  onClearKey: (refName: string) => Promise<void>;
  vaultPath: string;
  skills: SkillMetadata[];
}

export const StudyTab: FC<StudyTabProps> = ({
  config,
  updateConfigPartial,
  busy,
  onTestWebSearch,
  anysearchKeyInput,
  setAnysearchKeyInput,
  onSaveKey,
  onClearKey,
  vaultPath,
  skills,
}) => {
  return (
    <div className="p-4 md:p-5 rounded-2xl bg-[var(--md-sys-color-surface-container-low)] border border-[var(--md-sys-color-outline-variant)] space-y-4">
      <div className="flex items-center justify-between gap-3">
        <div className="text-xs space-y-0.5">
          <div className="font-semibold text-sm">Step 引擎 · 1 步静默预取</div>
          <div className="text-[var(--md-sys-color-on-surface-variant)]">
            阅读当前 Step 时后台准备下一步；若修改画布或分支追问自动作废重写
          </div>
        </div>
        <Switch.Root
          checked={config.prefetchNextStep}
          onCheckedChange={(checked) =>
            void updateConfigPartial({ prefetchNextStep: checked })
          }
          className="w-10 h-6 rounded-full bg-[var(--md-sys-color-surface-container-highest)] data-[state=checked]:bg-[var(--md-sys-color-primary)] transition-colors relative shrink-0"
        >
          <Switch.Thumb className="block w-4 h-4 rounded-full bg-white translate-x-1 data-[state=checked]:translate-x-5 transition-transform" />
        </Switch.Root>
      </div>

      <div className="flex items-center justify-between flex-wrap gap-2 pt-3 border-t border-[var(--md-sys-color-outline-variant)]">
        <span className="text-xs font-medium">AI 伴学主动度</span>
        <div className="flex items-center gap-1 p-1 rounded-full bg-[var(--md-sys-color-surface-container)]">
          {(
            [
              { id: 'silent', label: '静默专注' },
              { id: 'gentle', label: '温和建议' },
              { id: 'exam', label: '考前督学' },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => void updateConfigPartial({ proactivity: item.id })}
              className={`px-3 py-1 rounded-full text-xs ${
                config.proactivity === item.id
                  ? 'bg-[var(--md-sys-color-primary)] text-[var(--md-sys-color-on-primary)] font-medium'
                  : 'text-[var(--md-sys-color-on-surface-variant)]'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>

      <div className="pt-3 border-t border-[var(--md-sys-color-outline-variant)] space-y-3">
        <div className="flex items-center justify-between flex-wrap gap-2">
          <div className="text-xs space-y-0.5">
            <div className="font-semibold text-sm">联网搜索与网页抓取 (AnySearch / DeepSeek)</div>
            <div className="text-[var(--md-sys-color-on-surface-variant)]">
              支持 AnySearch 免费匿名搜索（无需 API Key），即使使用 OpenCode Go 或自定义模型也可随时联网检索
            </div>
          </div>
          <button
            type="button"
            disabled={busy === 'test-web-search'}
            onClick={() => void onTestWebSearch()}
            className="px-3 py-1.5 rounded-full text-xs border border-[var(--md-sys-color-outline-variant)] hover:bg-[var(--md-sys-color-surface-container-high)] disabled:opacity-50 shrink-0"
          >
            {busy === 'test-web-search' ? '测试中...' : '测试搜索'}
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-1.5 p-1 rounded-2xl bg-[var(--md-sys-color-surface-container)]">
          {(
            [
              { id: 'auto', label: '自动（匿名兜底）' },
              { id: 'anysearch', label: 'AnySearch 匿名' },
              { id: 'deepseek-official', label: 'DeepSeek 官方' },
            ] as const
          ).map((opt) => {
            const active = (config.webSearchProvider ?? 'auto') === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => void updateConfigPartial({ webSearchProvider: opt.id })}
                className={`py-1.5 px-2.5 rounded-xl text-xs transition-colors ${
                  active
                    ? 'bg-[var(--md-sys-color-primary)] text-[var(--md-sys-color-on-primary)] font-medium'
                    : 'text-[var(--md-sys-color-on-surface-variant)] hover:text-[var(--md-sys-color-on-surface)]'
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>

        {(config.webSearchProvider ?? 'auto') !== 'deepseek-official' && (
          <div className="flex gap-2">
            <input
              type="password"
              value={anysearchKeyInput}
              onChange={(e) => setAnysearchKeyInput(e.target.value)}
              placeholder="选填 ANYSEARCH_API_KEY（留空即使用 AnySearch 免费匿名搜索）"
              className="flex-1 min-w-0 px-3 py-1.5 rounded-xl text-xs bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)] outline-none focus:border-[var(--md-sys-color-primary)]"
            />
            <button
              type="button"
              disabled={busy === 'ANYSEARCH_API_KEY' || !anysearchKeyInput.trim()}
              onClick={() => void onSaveKey('ANYSEARCH_API_KEY', anysearchKeyInput)}
              className="px-3 py-1.5 rounded-xl text-xs font-medium bg-[var(--md-sys-color-primary)] text-[var(--md-sys-color-on-primary)] shrink-0 disabled:opacity-40"
            >
              保存
            </button>
            <button
              type="button"
              disabled={busy === 'clear-ANYSEARCH_API_KEY'}
              onClick={() => void onClearKey('ANYSEARCH_API_KEY')}
              className="px-2.5 py-1.5 rounded-xl text-xs border border-[var(--md-sys-color-outline-variant)] hover:bg-[var(--md-sys-color-surface-container-high)] shrink-0"
              title="清除已保存 Key，切回匿名模式"
            >
              恢复匿名
            </button>
          </div>
        )}
      </div>

      <div className="pt-3 border-t border-[var(--md-sys-color-outline-variant)] text-xs space-y-2">
        <div className="flex items-center gap-2 text-[var(--md-sys-color-on-surface-variant)]">
          <FolderOpen className="w-3.5 h-3.5 shrink-0" />
          <span className="shrink-0">本地开放 Vault：</span>
          <code className="truncate text-[var(--md-sys-color-on-surface)]">
            {vaultPath || '浏览器预览模式'}
          </code>
        </div>
        <div>
          <div className="text-[var(--md-sys-color-on-surface-variant)] mb-1.5">
            已加载 Skill 技能（{skills.length} 项）：
          </div>
          {skills.length > 0 ? (
            <div className="flex flex-wrap gap-1.5">
              {skills.map((s) => (
                <span
                  key={s.name}
                  className="px-2.5 py-0.5 rounded-full text-[11px] bg-[var(--md-sys-color-surface-container)] border border-[var(--md-sys-color-outline-variant)]"
                >
                  {s.name}
                </span>
              ))}
            </div>
          ) : (
            <span className="text-[var(--md-sys-color-on-surface-variant)]">
              暂无（可放入 ~/.dsh/skills/ 或 ~/.agents/skills/）
            </span>
          )}
        </div>
      </div>
    </div>
  );
};
