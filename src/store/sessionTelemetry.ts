import type { TelemetryStats } from '@/types/models';
import { sessionTurnKey } from './documentHelpers';
import type { AcademyStore } from './types';

/** Change the meter in the same update as the classroom, before the IPC read. */
export function sessionTelemetry(
  state: Pick<AcademyStore, 'telemetryBySession' | 'config'>,
  notebookId: string,
  sessionId: string,
): TelemetryStats {
  const cached = state.telemetryBySession?.[sessionTurnKey(notebookId, sessionId)];
  const { provider, model, reasoningEffort } = state.config;
  return {
    ...(cached ?? {
      turnCount: 0, stepCount: 0, totalTokens: 0, tokensPerSec: 0, cacheHitPct: 0, contextUsagePct: 0,
    }),
    provider, model, reasoningEffort, notebookId, sessionId,
  };
}
