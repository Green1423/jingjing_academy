import { useLayoutEffect, useRef, useState, type FC, type ReactNode } from 'react';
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

export const SettingsNav: FC<SettingsNavProps> = ({ tab, onSelectTab }) => {
  const navRef = useRef<HTMLElement>(null);
  const itemRefs = useRef<Partial<Record<SettingsTab, HTMLButtonElement | null>>>({});
  const [indicator, setIndicator] = useState({ x: 0, y: 0, width: 0, height: 0, ready: false });

  useLayoutEffect(() => {
    const measure = () => {
      const nav = navRef.current;
      const active = itemRefs.current[tab];
      if (!nav || !active) return;
      const next = {
        x: active.offsetLeft,
        y: active.offsetTop,
        width: active.offsetWidth,
        height: active.offsetHeight,
        ready: true,
      };
      setIndicator(previous => previous.ready && previous.x === next.x && previous.y === next.y &&
        previous.width === next.width && previous.height === next.height ? previous : next);
    };
    measure();
    const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measure) : null;
    if (navRef.current) observer?.observe(navRef.current);
    const item = itemRefs.current[tab];
    if (item) observer?.observe(item);
    if (!observer) window.addEventListener('resize', measure);
    return () => {
      observer?.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, [tab]);

  return (
    <nav
      ref={navRef}
      className="jj-settings-nav no-print relative flex max-sm:grid max-sm:grid-cols-3 md:flex-col w-full md:w-48 shrink-0 p-2 md:p-3 gap-1 overflow-x-auto md:overflow-x-hidden md:overflow-y-auto border-b md:border-b-0 md:border-r border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-low)]/40"
    >
      <span
        aria-hidden="true"
        data-testid="settings-nav-indicator"
        className="pointer-events-none absolute left-0 top-0 rounded-xl bg-[var(--md-sys-color-surface-container-high)]"
        style={{
          width: indicator.width,
          height: indicator.height,
          transform: `translate(${indicator.x}px, ${indicator.y}px)`,
          opacity: indicator.ready ? 1 : 0,
        }}
      />
      {NAV_ITEMS.map((item) => {
        const active = tab === item.id;
        return (
          <button
            key={item.id}
            ref={(node) => { itemRefs.current[item.id] = node; }}
            type="button"
            aria-current={active ? 'page' : undefined}
            onClick={() => onSelectTab(item.id)}
            className={`relative z-10 flex items-center gap-2 max-sm:gap-1 max-sm:justify-center max-sm:px-0 md:gap-2.5 px-2.5 py-1.5 md:px-3 md:py-2 rounded-xl text-jj-12 md:text-jj-13 whitespace-nowrap shrink-0 transition-colors ${
              active
                ? 'text-[var(--md-sys-color-on-surface)] font-medium'
                : 'text-[var(--md-sys-color-on-surface-variant)] hover:text-[var(--md-sys-color-on-surface)]'
            }`}
          >
            {item.icon}
            <span>{item.label}</span>
          </button>
        );
      })}
    </nav>
  );
};
