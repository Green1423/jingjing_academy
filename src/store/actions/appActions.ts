/** 应用外壳动作：bootstrap、布局/弹层开关、主题与 Toast。（自 useAcademyStore.ts 原样拆分，动作体保持原逻辑） */
import type { RuntimeConfig } from '@/types/models';
import { applyM3Theme } from '@/theme/m3Theme';
import { applyMotionPreference, switchThemeWithReveal } from '@/utils/motion';
import * as api from '@/api/kernel';
import { resolveEffortForModel } from '@/components/ReasoningEffortSlider';
import { withModelBudget } from './configActions';
import { normalizeDoc } from '../documentHelpers';
import {
  LAST_NOTEBOOK_KEY,
  THEME_MODE_KEY,
  THEME_SEED_KEY,
  MOTION_PREF_KEY,
  forgetLastNotebookId,
  readStoredSetting,
  writeStoredSetting,
} from '../storeSettings';
import type { AcademyStore } from '../types';
import type { StoreActionContext } from '../actionContext';

export const createAppActions = ({ set, get }: StoreActionContext): Pick<
  AcademyStore,
  | 'bootstrap'
  | 'setSidebarOpen'
  | 'setChatDrawerOpen'
  | 'setSettingsOpen'
  | 'setActiveTab'
  | 'setMarqueeMode'
  | 'setEditingCardId'
  | 'setSelectedCardId'
  | 'setSelectedMindmapNodeId'
  | 'setSelectedSlideBlockId'
  | 'setZoomPct'
  | 'setTheme'
  | 'setMotionPreference'
  | 'setPaperBackground'
  | 'showToast'
> => ({
  bootstrap: async () => {
    const { seedColor, uiMode } = get();
    applyM3Theme(seedColor, uiMode);
    applyMotionPreference(get().motionPreference);

    try {
      const [
        auth,
        customProviders,
        models,
        config,
        speechConfig,
        speechCacheStats,
        savedTelemetry,
        vaultPath,
        skills,
        nbs,
      ] = await Promise.all([
        api.getAuthStatus(),
        api.listCustomProviders(),
        api.listModels(),
        api.getRuntimeConfig(),
        api.getSpeechConfig(),
        api.getSpeechCacheStats(),
        api.getTelemetry(),
        api.getVaultPath(),
        api.listSkills(),
        api.listNotebooks(),
      ]);

      const matchedModel = models.find(
        (m) => m.provider === config.provider && m.id === config.model,
      );
      const budgetConfig = withModelBudget(config, matchedModel);
      const effectiveEffort = matchedModel
        ? resolveEffortForModel(matchedModel, budgetConfig.reasoningEffort)
        : budgetConfig.reasoningEffort;
      const configChanged = budgetConfig !== config;
      const effortChanged = effectiveEffort !== budgetConfig.reasoningEffort;
      const normalizedConfig: RuntimeConfig =
        effortChanged
          ? { ...budgetConfig, reasoningEffort: effectiveEffort }
          : budgetConfig;
      // Always-on safe speculation: the result stays hidden until Next with the exact
      // same prompt/doc revision; see sendPromptAction turn-finished and runtime prefetch.
      const prefetchNeedsEnable = normalizedConfig.prefetchNextStep !== true;
      const effectiveConfig: RuntimeConfig =
        prefetchNeedsEnable
          ? { ...normalizedConfig, prefetchNextStep: true }
          : normalizedConfig;
      if (configChanged || effortChanged || prefetchNeedsEnable) {
        void api.updateRuntimeConfig(effectiveConfig);
      }

      set({
        auth,
        customProviders,
        models,
        config: effectiveConfig,
        speechConfig,
        speechCacheStats,
        vaultPath,
        skills,
        telemetry: {
          ...savedTelemetry,
          provider: effectiveConfig.provider,
          model: effectiveConfig.model,
          reasoningEffort: effectiveConfig.reasoningEffort,
        },
      });

      if (nbs.length > 0) {
        // Restore the notebook the learner last worked in (survives Android Back/relaunch);
        // fall back to the first notebook when the remembered one was deleted or missing.
        const rememberedId = readStoredSetting(LAST_NOTEBOOK_KEY);
        const target = nbs.find((n) => n.id === rememberedId) ?? nbs[0];
        const loaded = normalizeDoc(await api.loadNotebook(target.id));
        writeStoredSetting(LAST_NOTEBOOK_KEY, target.id);
        set({
          notebooks: nbs,
          doc: { ...loaded, activeConciergeSessionId: null },
          viewMode: 'hub',
          activeSessionId: null,
        });
      } else {
        forgetLastNotebookId();
        set({
          notebooks: [],
          viewMode: 'new-notebook',
          activeSessionId: null,
        });
      }
    } catch (err) {
      console.warn('Bootstrap running in preview fallback:', err);
    }
  },

  setSidebarOpen: (sidebarOpen) => set({ sidebarOpen }),

  setChatDrawerOpen: (chatDrawerOpen) => set({ chatDrawerOpen }),

  setSettingsOpen: (settingsOpen) => set({ settingsOpen }),

  setActiveTab: (activeTab) => set({ activeTab }),

  setMarqueeMode: (marqueeMode) => set({ marqueeMode }),

  setEditingCardId: (editingCardId) => set({ editingCardId }),

  setSelectedCardId: (selectedCardId) => set({ selectedCardId }),

  setSelectedMindmapNodeId: (selectedMindmapNodeId) => set({ selectedMindmapNodeId }),

  setSelectedSlideBlockId: (selectedSlideBlockId) => set({ selectedSlideBlockId }),

  setZoomPct: (zoomPct) => set({ zoomPct }),

  setTheme: (seedColor, uiMode, origin) => {
    switchThemeWithReveal(() => {
      applyM3Theme(seedColor, uiMode);
      writeStoredSetting(THEME_MODE_KEY, uiMode);
      writeStoredSetting(THEME_SEED_KEY, seedColor);
      set({ seedColor, uiMode });
    }, origin);
  },

  setMotionPreference: (preference) => {
    applyMotionPreference(preference);
    writeStoredSetting(MOTION_PREF_KEY, preference);
    set({ motionPreference: preference });
  },

  setPaperBackground: (paperTheme, paperPattern) => {
    get().mutateDocument((d) => ({
      ...d,
      paperTheme,
      paperPattern,
    }));
  },

  showToast: (msg) => {
    set({ toastMessage: msg });
    window.setTimeout(() => {
      if (get().toastMessage === msg) {
        set({ toastMessage: null });
      }
    }, 3200);
  },
});
