import type { StoreApi } from 'zustand';
import type { AcademyStore } from './types';

/** Zustand 为 AcademyStore 提供的 setState / getState 类型。 */
export type StoreSet = StoreApi<AcademyStore>['setState'];
export type StoreGet = StoreApi<AcademyStore>['getState'];

/** 拆分后的动作工厂统一接收的上下文（即 create<AcademyStore> 回调的 set/get）。 */
export interface StoreActionContext {
  set: StoreSet;
  get: StoreGet;
}

/** AcademyStore 中所有动作字段（函数）的键。 */
export type StoreActionKeys = {
  [K in keyof AcademyStore]: AcademyStore[K] extends (...args: never[]) => unknown ? K : never;
}[keyof AcademyStore];

/** Store 的状态字段（不含动作），用于 initialState.ts 的返回类型。 */
export type AcademyStoreState = Omit<AcademyStore, StoreActionKeys>;
