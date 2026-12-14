export const DEFAULT_AGENT_PROVIDER = 'SiliconFlow';
export const DEFAULT_AGENT_URL = 'https://api.siliconflow.cn';
export const DEFAULT_AGENT_MODEL = 'Qwen/Qwen3.5-9B';

export function getAgentProvider(baseUrl = DEFAULT_AGENT_URL) {
  try {
    const host = new URL(baseUrl).hostname.toLowerCase();
    return host === 'api.siliconflow.cn' || host.endsWith('.siliconflow.cn')
      ? DEFAULT_AGENT_PROVIDER
      : host;
  } catch {
    return DEFAULT_AGENT_PROVIDER;
  }
}
