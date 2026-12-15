import type { Dispatch, SetStateAction } from 'react';
import type { SlideBlock } from '@/types/models';

/** Applies a transform to the block list of the frame currently being edited. */
export type UpdateActiveFrameBlocks = (fn: (blocks: SlideBlock[]) => SlideBlock[]) => void;

/** React state setter that also accepts an updater function. */
export type StateSetter<T> = Dispatch<SetStateAction<T>>;
