import type { VisualInspectResult } from '@/types/models';
import type { MathBoardSpec } from '@/types/mathboard';
import { normalizeMathBoard, summarizeMathBoard, validateMathBoard } from '@/utils/mathboard/spec';
import { domToCanvas } from 'modern-screenshot';

function splitDataUrl(dataUrl: string): string {
  return dataUrl.replace(/^data:image\/[a-z0-9.+-]+;base64,/i, '');
}

function describeIssues(spec: MathBoardSpec): string {
  const issues = validateMathBoard(spec);
  if (issues.length === 0) return '结构校验：通过（未发现无效引用/循环依赖）。';
  return `结构校验发现 ${issues.length} 条提示：\n${issues
    .slice(0, 12)
    .map((issue) => `- ${issue.message}`)
    .join('\n')}`;
}

/**
 * Render a MathBoardSpec into the actual PNG the model sees as visual feedback.
 * Mirrors the browser-rendered result (active 2D board, or the 3D scene when the
 * board has no editable 2D objects). Everything heavy is dynamically imported so
 * the main bundle never pulls JSXGraph/mathjs.
 */
export async function renderMathBoardForInspect(input: unknown): Promise<VisualInspectResult> {
  let spec: MathBoardSpec;
  try {
    spec = normalizeMathBoard(input);
  } catch (error) {
    return {
      mediaType: 'image/png',
      imageBase64: '',
      diagnostics: `数学画板数据无法解析，无法返图：${String(error)}`,
    };
  }

  const scene3d = spec.scene3d;
  const use3D = spec.objects.length === 0 && Boolean(scene3d && scene3d.objects.length > 0);
  try {
    if (use3D && scene3d) {
      const { normalizeMathBoard3DScene, describeMathBoard3DObject } = await import(
        '@/utils/mathboard3d/scene'
      );
      const { renderMathBoard3DPng } = await import('@/utils/mathboard3d/export');
      const scene = normalizeMathBoard3DScene(scene3d);
      const dataUrl = await renderMathBoard3DPng(scene, {
        width: 1000,
        height: 700,
        scale: 1.25,
        host: document.body,
      });
      const summary = scene.objects
        .filter((o) => !o.hidden)
        .slice(0, 24)
        .map((o) => `- ${describeMathBoard3DObject(o, scene)}`)
        .join('\n');
      return {
        mediaType: 'image/png',
        imageBase64: splitDataUrl(dataUrl),
        diagnostics: `【数学画板 · 3D 实际渲染图】共 ${scene.objects.length} 个对象（${scene.objects.filter((o) => o.hidden).length} 个隐藏）。\n${summary}\n视角 yaw=${scene.view.yaw.toFixed(3)}, pitch=${scene.view.pitch.toFixed(3)}, zoom=${scene.view.zoom.toFixed(2)}。\n注意：AI 编辑工具当前只编辑 2D 对象（mathBoard.objects）；若需修改 3D，请先告知用户手动编辑或在后续版本处理。`,
      };
    }

    const { mountMathBoard } = await import('@/utils/mathboard/engine');
    const host = document.createElement('div');
    host.setAttribute('data-mathboard-inspect-host', 'true');
    host.style.position = 'fixed';
    host.style.left = '-10000px';
    host.style.top = '0';
    host.style.width = '1024px';
    host.style.height = '720px';
    host.style.pointerEvents = 'none';
    host.style.zIndex = '-1';
    host.style.background = 'var(--md-sys-color-surface-container-lowest)';
    document.body.appendChild(host);

    let handle: ReturnType<typeof mountMathBoard> | null = null;
    try {
      await new Promise<void>((resolve) => {
        let settled = false;
        const done = () => {
          if (settled) return;
          settled = true;
          resolve();
        };
        const timer = window.setTimeout(done, 1600);
        handle = mountMathBoard(host, {
          spec,
          interactive: false,
          selectedId: null,
          onReady: () => {
            window.clearTimeout(timer);
            done();
          },
        });
        // Some builds become ready before onReady is attached; two frames are
        // enough for JSXGraph to finish its first paint either way.
        window.requestAnimationFrame(() => window.requestAnimationFrame(done));
      });
      await new Promise<void>((resolve) => window.setTimeout(resolve, 60));
      const renderer = handle as ReturnType<typeof mountMathBoard> | null;
      if (!renderer) throw new Error('数学画板渲染器未就绪');
      // JSXGraph labels are HTML overlays (display:'html'), so the SVG-only
      // export omits point/function labels. Capture the whole offscreen board
      // DOM instead to give the model the same picture (including labels) the
      // learner sees. Fall back to the SVG export if DOM capture fails.
      let dataUrl: string;
      try {
        const background = getComputedStyle(document.documentElement)
          .getPropertyValue('--md-sys-color-surface-container-lowest')
          .trim();
        const canvas = await domToCanvas(host, {
          scale: 1.5,
          ...(background ? { backgroundColor: background } : {}),
          timeout: 20000,
        });
        dataUrl = canvas.toDataURL('image/png');
      } catch {
        dataUrl = await renderer.exportPng(1.5);
      }
      const viewport = spec.viewport;
      return {
        mediaType: 'image/png',
        imageBase64: splitDataUrl(dataUrl),
        diagnostics: `【数学画板 · 2D 实际渲染图】\n对象摘要：\n${summarizeMathBoard(spec)}\n视口：x∈[${viewport.xMin}, ${viewport.xMax}]，y∈[${viewport.yMin}, ${viewport.yMax}]；网格 ${viewport.showGrid ? '开' : '关'}。\n${describeIssues(spec)}`,
      };
    } finally {
      const cleanup = handle as ReturnType<typeof mountMathBoard> | null;
      try {
        cleanup?.destroy();
      } catch {
        // ignore cleanup failure
      }
      host.remove();
    }
  } catch (error) {
    return {
      mediaType: 'image/png',
      imageBase64: '',
      diagnostics: `数学画板返图渲染失败：${error instanceof Error ? error.message : String(error)}`,
    };
  }
}
