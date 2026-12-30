/** 应用外壳动作：bootstrap、布局/弹层开关、主题。 */
import type { RuntimeConfig } from '@/types/models';
import { getViewportProfile } from '@/hooks/useViewportProfile';
import { applyM3Theme } from '@/theme/m3Theme';
import { applyMotionPreference, switchThemeWithReveal } from '@/utils/motion';
import * as api from '@/api/kernel';
import { resolveEffortForModel } from '@/components/ReasoningEffortSlider';
import { withModelBudget } from './configActions';
import { emptyNotebookDocument, normalizeDoc, sessionTurnKey } from '../documentHelpers';
import { hasEarlyFinalTeachingBranchSteps } from '@/utils/teachingBranchSteps';
import { syncNotebookTitleInList } from '@/utils/overviewMerge';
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
  | 'refreshSessionTelemetry'
  | 'applyTelemetryEvent'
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
      // Legacy configs default to enabled in Rust. Preserve explicit opt-outs.
      const effectiveConfig = normalizedConfig;
      if (configChanged || effortChanged) {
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
        // Legacy global totals are not attributable to a session. Start at a
        // zero projection; opening/starting a session loads its own counters.
        telemetryBySession: {},
        telemetry: {
          turnCount: 0,
          stepCount: 0,
          tokensPerSec: 0,
          totalTokens: 0,
          cacheHitPct: 0,
          contextUsagePct: 0,
          provider: effectiveConfig.provider,
          model: effectiveConfig.model,
          reasoningEffort: effectiveConfig.reasoningEffort,
          notebookId: null,
          sessionId: null,
        },
      });

      if (nbs.length > 0) {
        // Restore the notebook the learner last worked in (survives Android Back/relaunch);
        // fall back to the first notebook when the remembered one was deleted or missing.
        const rememberedId = readStoredSetting(LAST_NOTEBOOK_KEY);
        const target = nbs.find((n) => n.id === rememberedId) ?? nbs[0];
        const rawLoaded = await api.loadNotebook(target.id);
        const loaded = normalizeDoc(rawLoaded);
        if (hasEarlyFinalTeachingBranchSteps(rawLoaded)) void api.saveDocument(loaded);
        writeStoredSetting(LAST_NOTEBOOK_KEY, target.id);
        set({
          notebooks: syncNotebookTitleInList(nbs, loaded.id, loaded.title) ?? nbs,
          doc: { ...loaded, activeConciergeSessionId: null },
          viewMode: 'hub',
          activeSessionId: null,
        });
      } else {
        forgetLastNotebookId();
        set({
          notebooks: [],
          // Browser previews intentionally keep their in-memory sample.
          ...(api.isTauriRuntime() ? { doc: emptyNotebookDocument() } : {}),
          viewMode: 'new-notebook',
          activeSessionId: null,
        });
      }
    } catch (err) {
      console.warn('Bootstrap running in preview fallback:', err);
    }
  },

  refreshSessionTelemetry: async (sessionId, notebookId) => {
    const id = notebookId ?? get().doc.id;
    const key = sessionTurnKey(id, sessionId);
    const previous = get().telemetryBySession[key];
    try {
      const stats = await api.getSessionTelemetry(id, sessionId);
      // A live event received during the read supersedes the older snapshot.
      if (get().telemetryBySession[key] !== previous) return;
      if ((stats.sessionId && stats.sessionId !== sessionId) || (stats.notebookId && stats.notebookId !== id)) return;
      get().applyTelemetryEvent({ ...stats, notebookId: id, sessionId });
    } catch (err) {
      console.warn('session telemetry unavailable:', err);
    }
  },

  applyTelemetryEvent: (stats) => {
    if (!stats.sessionId) return;
    const nb = stats.notebookId ?? get().doc.id;
    const key = sessionTurnKey(nb, stats.sessionId);
    set((s) => ({
      telemetryBySession: { ...s.telemetryBySession, [key]: stats },
      ...(s.doc.id === nb && s.activeSessionId === stats.sessionId
        ? { telemetry: { ...stats, provider: s.config.provider, model: s.config.model, reasoningEffort: s.config.reasoningEffort } }
        : {}),
    }));
  },

  setSidebarOpen: (sidebarOpen) => set({ sidebarOpen }),

  // Companion and context-menu requests must reach the visible chat surface.
  setChatDrawerOpen: (chatDrawerOpen) => {
    if (getViewportProfile().isNarrow) {
      set({ mobileSessionPane: chatDrawerOpen ? 'chat' : 'stage' });
    } else {
      set({ chatDrawerOpen });
    }
  },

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
});
