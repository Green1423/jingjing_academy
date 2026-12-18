import type { FC, ReactNode } from 'react';
import {
  AudioLines,
  Cpu,
  GraduationCap,
  Info,
  Palette,
  UserCircle2,
} from 'lucide-react';
import type { SettingsTab } from './types';

const NAV_ITEMS: { id: SettingsTab; label: string; icon: ReactNode }[] = [
  { id: 'account', label: '账号与认证', icon: <UserCircle2 className="w-4 h-4" /> },
  { id: 'model', label: '模型', icon: <Cpu className="w-4 h-4" /> },
  { id: 'speech', label: '语音与缓存', icon: <AudioLines className="w-4 h-4" /> },
  { id: 'appearance', label: '通用与外观', icon: <Palette className="w-4 h-4" /> },
  { id: 'study', label: '伴学与技能', icon: <GraduationCap className="w-4 h-4" /> },
  { id: 'about', label: '关于', icon: <Info className="w-4 h-4" /> },
];

export interface SettingsNavProps {
  tab: SettingsTab;
  onSelectTab: (tab: SettingsTab) => void;
}

export const SettingsNav: FC<SettingsNavProps> = ({ tab, onSelectTab }) => (
  <nav className="no-print flex md:flex-col w-full md:w-48 shrink-0 p-2 md:p-3 gap-1 overflow-x-auto md:overflow-x-hidden md:overflow-y-auto border-b md:border-b-0 md:border-r border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-low)]/40">
    {NAV_ITEMS.map((item) => {
      const active = tab === item.id;
      return (
        <button
          key={item.id}
          type="button"
          onClick={() => onSelectTab(item.id)}
          className={`flex items-center gap-2.5 px-3 py-2 rounded-xl text-jj-13 whitespace-nowrap shrink-0 transition-colors ${
            active
              ? 'bg-[var(--md-sys-color-surface-container-high)] text-[var(--md-sys-color-on-surface)] font-medium'
              : 'text-[var(--md-sys-color-on-surface-variant)] hover:bg-[var(--md-sys-color-surface-container)] hover:text-[var(--md-sys-color-on-surface)]'
          }`}
        >
          {item.icon}
          <span>{item.label}</span>
        </button>
      );
    })}
  </nav>
);
