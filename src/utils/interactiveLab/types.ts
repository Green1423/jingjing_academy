export interface LabManifest {
  labId: string;
  title: string;
  description: string;
  updatedAt: string;
}
export interface Lab {
  manifest: LabManifest;
  script: string;
  style: string;
  tests: string;
}
export interface LabTheme {
  isDark: boolean;
  vars: Record<string, string>;
}
export interface LabLog { level: 'log' | 'warn' | 'error'; message: string }
export interface LabCheck { ok: boolean; message: string }
export interface LabResult {
  ok: boolean;
  passed: number;
  failed: number;
  assertions: LabCheck[];
  runtimeErrors: string[];
  consoleLogs: LabLog[];
  layoutIssues: string[];
  canvasChecks: LabCheck[];
  durationMs: number;
}
export interface LabTestRequest {
  requestId: string;
  notebookId: string;
  lab: Lab;
}
