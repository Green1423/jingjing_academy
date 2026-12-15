export const PROVIDER_PRESETS = [
  {
    label: 'OpenAI 兼容',
    name: 'OpenAI Compatible',
    protocol: 'open-ai-completions' as const,
    baseUrl: 'https://api.openai.com/v1',
    models: 'gpt-4o, gpt-4o-mini',
  },
  {
    label: 'Anthropic 兼容',
    name: 'Anthropic Compatible',
    protocol: 'anthropic-messages' as const,
    baseUrl: 'https://api.anthropic.com',
    models: 'claude-sonnet-4-5',
  },
  {
    label: '本地 Ollama / vLLM',
    name: 'Local Ollama',
    protocol: 'open-ai-completions' as const,
    baseUrl: 'http://127.0.0.1:11434/v1',
    models: 'qwen2.5:14b, deepseek-r1:14b',
  },
];

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}
