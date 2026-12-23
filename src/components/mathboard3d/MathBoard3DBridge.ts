import { createContext, useContext } from 'react';

/**
 * Imperative 3D operations the shared MathBoardView header needs while the
 * 3D workspace is rendered through its `threeDView` slot (export, zoom, reset,
 * clear). MathBoardView provides a registrar through this context;
 * MathBoard3DView registers its stable controller on mount and unregisters on
 * unmount. Standalone MathBoard3DView usage without the provider still works.
 */
export interface MathBoard3DController {
  exportSvg: () => string;
  exportPng: (scale?: number) => Promise<string>;
  zoomBy: (factor: number) => void;
  resetView: () => void;
  clearObjects: () => void;
  getObjectCount: () => number;
  openSheet?: (tab?: 'algebra' | 'tools' | 'sliders') => void;
}

export type MathBoard3DRegistrar = (controller: MathBoard3DController | null) => void;

export const MathBoard3DBridgeContext = createContext<MathBoard3DRegistrar | null>(null);

export function useMathBoard3DBridge(): MathBoard3DRegistrar | null {
  return useContext(MathBoard3DBridgeContext);
}
