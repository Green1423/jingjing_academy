const MENU_WIDTH = 236;
const MENU_HEIGHT = 290;
const VIEWPORT_MARGIN = 8;

export function clampMenuPosition(clientX: number, clientY: number): { x: number; y: number } {
  return {
    x: Math.max(VIEWPORT_MARGIN, Math.min(clientX, window.innerWidth - MENU_WIDTH - VIEWPORT_MARGIN)),
    y: Math.max(VIEWPORT_MARGIN, Math.min(clientY, window.innerHeight - MENU_HEIGHT - VIEWPORT_MARGIN)),
  };
}
