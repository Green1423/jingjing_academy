import { useLayoutEffect, useState, type ComponentProps } from 'react';
import * as Popover from '@radix-ui/react-popover';
import * as DropdownMenu from '@radix-ui/react-dropdown-menu';

// Body portals escape the shell padding. Read the actual CSS insets so
// native WebViews that consume them already do not get double padding.
function menuInsets(margin: number) {
  const shell = document.querySelector('.jj-safe-area-frame');
  const style = shell && getComputedStyle(shell);
  return {
    top: margin + (parseFloat(style?.paddingTop ?? '') || 0),
    right: margin + (parseFloat(style?.paddingRight ?? '') || 0),
    bottom: margin + (parseFloat(style?.paddingBottom ?? '') || 0),
    left: margin + (parseFloat(style?.paddingLeft ?? '') || 0),
  };
}

export function placeContextMenu(el: HTMLElement, x: number, y: number) {
  const pad = menuInsets(10);
  const right = window.innerWidth - pad.right;
  const bottom = window.innerHeight - pad.bottom;
  el.style.maxWidth = Math.max(0, right - pad.left) + 'px';
  el.style.maxHeight = Math.max(0, bottom - pad.top) + 'px';
  // Initial pop animation scales getBoundingClientRect, but not offsetWidth.
  const maxX = right - el.offsetWidth;
  const maxY = bottom - el.offsetHeight;
  return {
    left: Math.max(pad.left, Math.min(x, maxX)),
    top: Math.max(pad.top, Math.min(y, maxY)),
    origin: [y > maxY ? 'bottom' : 'top', x > maxX ? 'right' : 'left'].join(' '),
  };
}

function useMenuInsets() {
  const [padding, setPadding] = useState(() => menuInsets(8));
  useLayoutEffect(() => {
    const update = () => setPadding(menuInsets(8));
    window.addEventListener('resize', update);
    return () => window.removeEventListener('resize', update);
  }, []);
  return padding;
}

// Mount inside Portal so closed tools do not subscribe to viewport changes.
export function SafePopoverContent(props: ComponentProps<typeof Popover.Content>) {
  const padding = useMenuInsets();
  return <Popover.Content {...props} collisionPadding={padding}
    style={{ ...props.style, maxWidth: 'var(--radix-popover-content-available-width)' }} />;
}

export function SafeDropdownContent(props: ComponentProps<typeof DropdownMenu.Content>) {
  const padding = useMenuInsets();
  return <DropdownMenu.Content {...props} collisionPadding={padding}
    style={{ ...props.style, maxWidth: 'var(--radix-dropdown-menu-content-available-width)',
      maxHeight: 'var(--radix-dropdown-menu-content-available-height)', overflowY: 'auto', overscrollBehavior: 'contain' }} />;
}
