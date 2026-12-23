import { useState, type KeyboardEvent } from 'react';

/** Manual activation keeps arrow navigation from editing a document or toggling a panel. */
export function useBoardTabs<T extends string>(selected: T, vertical = false) {
  const [focused, setFocused] = useState<T | null>(null);
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    const tabs = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]:enabled'));
    const index = tabs.findIndex(tab => tab === event.target);
    if (index < 0) return;
    let next: number;
    switch (event.key) {
      case 'Home': next = 0; break;
      case 'End': next = tabs.length - 1; break;
      case vertical ? 'ArrowUp' : 'ArrowLeft': next = (index + tabs.length - 1) % tabs.length; break;
      case vertical ? 'ArrowDown' : 'ArrowRight': next = (index + 1) % tabs.length; break;
      default: return;
    }
    event.preventDefault();
    event.stopPropagation();
    tabs[next].focus();
  };
  const tabProps = (value: T) => ({
    tabIndex: (focused ?? selected) === value ? 0 : -1,
    onFocus: () => setFocused(value),
    onBlur: () => setFocused(null),
  });
  return { onKeyDown, tabProps };
}
