import {
  Copy,
  Eye,
  EyeOff,
  Palette,
  SlidersHorizontal,
  Sparkles,
  Trash2,
} from 'lucide-react';
import {
  ContextMenuHeader,
  ContextMenuItem,
  ContextMenuSeparator,
} from '../ContextMenuPrimitives';
import { dispatchStageMenuAction } from '../stageMenuBus';
import type { MathBoard3DObjectTarget } from '../types';
import { copyTextToClipboard } from '@/utils/clipboard';

interface MathBoard3DObjectMenuItemsProps {
  target: MathBoard3DObjectTarget;
  onClose: () => void;
  showToast: (message: string) => void;
  askTutor: (prompt: string) => void;
}

const KIND_LABELS: Record<string, string> = {
  point3d: '空间点',
  segment3d: '线段',
  vector3d: '向量',
  slider3d: '滑动条',
  polygon3d: '多边形',
  box3d: '长方体',
  sphere3d: '球体',
  cylinder3d: '圆柱',
  cone3d: '圆锥',
  surface3d: '曲面',
};

export function MathBoard3DObjectMenuItems({
  target,
  onClose,
  showToast,
  askTutor,
}: MathBoard3DObjectMenuItemsProps) {
  const kindLabel = KIND_LABELS[target.objectKind] ?? '3D 对象';
  return (
    <>
      <ContextMenuHeader label={`3D ${kindLabel}`} subtitle={target.name} />
      <ContextMenuItem
        icon={<SlidersHorizontal className="w-3.5 h-3.5 text-[var(--md-sys-color-primary)] shrink-0" />}
        onClick={() => {
          dispatchStageMenuAction({ type: 'mb3d:select-object', id: target.objectId });
          onClose();
        }}
      >
        选中并编辑属性
      </ContextMenuItem>
      <ContextMenuItem
        icon={<Palette className="w-3.5 h-3.5 opacity-80 shrink-0" />}
        onClick={() => {
          dispatchStageMenuAction({ type: 'mb3d:cycle-color', id: target.objectId });
          onClose();
        }}
      >
        切换对象颜色
      </ContextMenuItem>
      <ContextMenuItem
        icon={
          target.hidden
            ? <Eye className="w-3.5 h-3.5 text-[var(--md-sys-color-primary)] shrink-0" />
            : <EyeOff className="w-3.5 h-3.5 opacity-80 shrink-0" />
        }
        onClick={() => {
          dispatchStageMenuAction({ type: 'mb3d:toggle-hidden', id: target.objectId });
          onClose();
        }}
      >
        {target.hidden ? '显示此对象' : '隐藏此对象'}
      </ContextMenuItem>
      <ContextMenuItem
        icon={<Copy className="w-3.5 h-3.5 opacity-80 shrink-0" />}
        onClick={() => {
          void copyTextToClipboard(`${target.name}: ${target.summary}`).then((ok) =>
            showToast(ok ? '已复制 3D 对象定义' : '复制失败，请重试'),
          );
          onClose();
        }}
      >
        复制定义 / 坐标
      </ContextMenuItem>
      <ContextMenuItem
        icon={<Sparkles className="w-3.5 h-3.5 text-[var(--md-sys-color-tertiary)] shrink-0" />}
        onClick={() => {
          askTutor(`请结合当前 3D 数学画板中的「${target.name}」（${kindLabel}，${target.summary}），帮我讲清它的几何意义与变化规律。`);
          onClose();
        }}
      >
        让小鲸鱼讲解此对象
      </ContextMenuItem>
      <ContextMenuSeparator />
      <ContextMenuItem
        icon={<Trash2 className="w-3.5 h-3.5 shrink-0" />}
        tone="danger"
        onClick={() => {
          dispatchStageMenuAction({ type: 'mb3d:delete-object', id: target.objectId });
          showToast(`已删除 3D 对象「${target.name}」`);
          onClose();
        }}
      >
        删除此对象（含依赖）
      </ContextMenuItem>
    </>
  );
}
