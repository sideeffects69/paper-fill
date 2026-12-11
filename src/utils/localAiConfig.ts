/**
 * Persistent configuration, auto-detection, connection helpers for Local/LAN AI servers
 * (llama.cpp, Ollama, LM Studio, LAN IPs) AND Custom OpenAI-compatible Cloud AI APIs
 * (OpenRouter, Groq, OpenAI, DeepSeek, custom HTTPS endpoints), plus Online Store preferences.
 */

export type AiProviderMode = 'auto' | 'local' | 'custom' | 'gemini';
export type AiProviderChoice = 'auto' | 'gemini' | 'lmstudio' | 'ollama' | 'llamacpp' | 'custom_local';
export type LocalServerPreset =
  | 'llamacpp'
  | 'ollama'
  | 'lmstudio'
  | 'openrouter'
  | 'groq'
  | 'openai'
  | 'deepseek'
  | 'custom';
export type ConnectionRoute = 'auto' | 'proxy' | 'direct';

export interface ClientAiConfig {
  providerMode: AiProviderMode;
  preset: LocalServerPreset;
  baseUrl: string;
  model: string;
  apiKey: string;
  connectionRoute: ConnectionRoute;
  temperature: number;
  maxTokens: number;
  customSystemPrompt?: string;

  // Derived / legacy-compatible fields used across backend routes
  provider: AiProviderChoice;
  lmStudioUrl: string;
  lmStudioModel: string;
  ollamaUrl: string;
  ollamaModel: string;
  customLocalUrl: string;
  customLocalModel: string;
}

export interface DetectedPcServer {
  preset: LocalServerPreset;
  provider: 'ollama' | 'lmstudio' | 'llamacpp' | 'custom_local';
  label: string;
  baseUrl: string;
  apiBaseUrl: string;
  models: string[];
  activeModel: string;
  via: 'proxy' | 'direct';
}

export interface PresetDescriptor {
  label: string;
  category: 'local' | 'cloud';
  defaultUrl: string;
  defaultModel: string;
  needsApiKey: boolean;
  hint: string;
}

export const LOCAL_AI_PRESETS: Record<LocalServerPreset, PresetDescriptor> = {
  llamacpp: {
    label: 'llama.cpp / LAN',
    category: 'local',
    defaultUrl: 'http://127.0.0.1:8080',
    defaultModel: 'local-model',
    needsApiKey: false,
    hint: 'Works with llama-server (--port 8080) on 127.0.0.1 or your LAN IP (e.g. http://10.105.195.89:8080).',
  },
  ollama: {
    label: 'Ollama',
    category: 'local',
    defaultUrl: 'http://127.0.0.1:11434',
    defaultModel: 'qwen2.5:7b',
    needsApiKey: false,
    hint: 'Runs locally on :11434. Studio proxy handles CORS automatically.',
  },
  lmstudio: {
    label: 'LM Studio',
    category: 'local',
    defaultUrl: 'http://127.0.0.1:1234',
    defaultModel: 'local-model',
    needsApiKey: false,
    hint: 'In LM Studio → Developer → Start Server (enable "Serve on Local Network" for LAN IP).',
  },
  openrouter: {
    label: 'OpenRouter',
    category: 'cloud',
    defaultUrl: 'https://openrouter.ai/api/v1',
    defaultModel: 'anthropic/claude-3.5-sonnet',
    needsApiKey: true,
    hint: 'Access 200+ models via OpenRouter. Paste your sk-or-... API key (kept in session memory only).',
  },
  groq: {
    label: 'Groq',
    category: 'cloud',
    defaultUrl: 'https://api.groq.com/openai/v1',
    defaultModel: 'llama-3.3-70b-versatile',
    needsApiKey: true,
    hint: 'Ultra-fast Llama/Qwen inference on Groq. Paste your gsk_... API key.',
  },
  openai: {
    label: 'OpenAI',
    category: 'cloud',
    defaultUrl: 'https://api.openai.com/v1',
    defaultModel: 'gpt-4o-mini',
    needsApiKey: true,
    hint: 'Direct OpenAI Chat Completions API. Paste your sk-... API key.',
  },
  deepseek: {
    label: 'DeepSeek',
    category: 'cloud',
    defaultUrl: 'https://api.deepseek.com/v1',
    defaultModel: 'deepseek-chat',
    needsApiKey: true,
    hint: 'DeepSeek V3 / R1 OpenAI-compatible API. Paste your DeepSeek API key.',
  },
  custom: {
    label: 'Custom URL',
    category: 'cloud',
    defaultUrl: 'http://127.0.0.1:8000/v1',
    defaultModel: 'local-model',
    needsApiKey: false,
    hint: 'Any LAN IP (10.x / 192.168.x) or public HTTPS OpenAI-compatible /v1 endpoint.',
  },
};

export function isCloudPreset(preset: LocalServerPreset): boolean {
  return LOCAL_AI_PRESETS[preset]?.category === 'cloud';
}

const STORAGE_KEY = 'ff_studio_local_ai_v2';
const STORE_SETTINGS_KEY = 'ff_studio_store_settings_v1';

type Listener = (cfg: ClientAiConfig) => void;
const listeners = new Set<Listener>();

export function normalizeServerBaseUrl(rawUrl: string): string {
  let clean = String(rawUrl || '').trim();
  if (!clean) return '';
  if (!/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(clean)) {
    const looksLocal = /^(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[0-1])\.|\[::1\])/i.test(clean);
    clean = `${looksLocal ? 'http' : 'https'}://${clean}`;
  }
  clean = clean.replace(/\/+$/, '');
  // For standard local servers strip trailing /v1 for clean display; keep full path for cloud APIs like /api/v1 or /openai/v1
  if (/^http:\/\/(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[0-1])\.)/i.test(clean)) {
    return clean.replace(/\/v1$/i, '');
  }
  return clean;
}

export function ensureV1Endpoint(rawUrl: string): string {
  const clean = normalizeServerBaseUrl(rawUrl);
  if (!clean) return '';
  try {
    const u = new URL(clean);
    const p = u.pathname.replace(/\/+$/, '');
    if (!p || p === '/') return `${u.origin}/v1`;
    return `${u.origin}${p}`;
  } catch {
    return clean.endsWith('/v1') ? clean : `${clean}/v1`;
  }
}

export function deriveProviderChoice(
  providerMode: AiProviderMode,
  preset: LocalServerPreset
): AiProviderChoice {
  if (providerMode === 'gemini') return 'gemini';
  if (providerMode === 'auto') return 'auto';
  if (providerMode === 'custom') return 'custom_local';
  if (preset === 'ollama') return 'ollama';
  if (preset === 'lmstudio') return 'lmstudio';
  if (preset === 'llamacpp') return 'llamacpp';
  return 'custom_local';
}

const VALID_PRESETS: LocalServerPreset[] = [
  'llamacpp',
  'ollama',
  'lmstudio',
  'openrouter',
  'groq',
  'openai',
  'deepseek',
  'custom',
];

export function normalizeClientAiConfig(raw?: Partial<ClientAiConfig> | null): ClientAiConfig {
  const preset: LocalServerPreset =
    raw?.preset && VALID_PRESETS.includes(raw.preset)
      ? raw.preset
      : raw?.provider === 'lmstudio'
      ? 'lmstudio'
      : raw?.provider === 'llamacpp'
      ? 'llamacpp'
      : raw?.provider === 'custom_local'
      ? 'custom'
      : 'ollama';

  const providerMode: AiProviderMode =
    raw?.providerMode === 'auto' ||
    raw?.providerMode === 'local' ||
    raw?.providerMode === 'custom' ||
    raw?.providerMode === 'gemini'
      ? raw.providerMode
      : raw?.provider === 'gemini'
      ? 'gemini'
      : raw?.provider === 'lmstudio' ||
        raw?.provider === 'ollama' ||
        raw?.provider === 'llamacpp' ||
        raw?.provider === 'custom_local'
      ? isCloudPreset(preset)
        ? 'custom'
        : 'local'
      : 'auto';

  const fallbackUrl = LOCAL_AI_PRESETS[preset].defaultUrl;
  const rawBaseUrl =
    raw?.baseUrl ||
    (preset === 'lmstudio'
      ? raw?.lmStudioUrl
      : preset === 'ollama'
      ? raw?.ollamaUrl
      : raw?.customLocalUrl) ||
    fallbackUrl;

  const baseUrl = normalizeServerBaseUrl(rawBaseUrl) || fallbackUrl;
  const model = String(
    raw?.model ??
      (preset === 'lmstudio'
        ? raw?.lmStudioModel
        : preset === 'ollama'
        ? raw?.ollamaModel
        : raw?.customLocalModel) ??
      ''
  ).trim();

  const connectionRoute: ConnectionRoute =
    raw?.connectionRoute === 'direct' || raw?.connectionRoute === 'proxy' || raw?.connectionRoute === 'auto'
      ? raw.connectionRoute
      : 'auto';

  const temperature =
    typeof raw?.temperature === 'number' && Number.isFinite(raw.temperature)
      ? Math.max(0, Math.min(1.5, raw.temperature))
      : 0.35;

  const maxTokens =
    typeof raw?.maxTokens === 'number' && Number.isFinite(raw.maxTokens)
      ? Math.max(512, Math.min(16384, raw.maxTokens))
      : 4096;

  const provider = deriveProviderChoice(providerMode, preset);

  const lmStudioUrl =
    preset === 'lmstudio'
      ? ensureV1Endpoint(baseUrl)
      : ensureV1Endpoint(raw?.lmStudioUrl || LOCAL_AI_PRESETS.lmstudio.defaultUrl);
  const ollamaUrl =
    preset === 'ollama'
      ? ensureV1Endpoint(baseUrl)
      : ensureV1Endpoint(raw?.ollamaUrl || LOCAL_AI_PRESETS.ollama.defaultUrl);
  const customLocalUrl =
    preset !== 'lmstudio' && preset !== 'ollama'
      ? ensureV1Endpoint(baseUrl)
      : ensureV1Endpoint(raw?.customLocalUrl || LOCAL_AI_PRESETS.llamacpp.defaultUrl);

  return {
    providerMode,
    preset,
    baseUrl,
    model,
    apiKey: typeof raw?.apiKey === 'string' && raw.apiKey.trim() ? raw.apiKey.trim() : 'local',
    connectionRoute,
    temperature,
    maxTokens,
    customSystemPrompt: typeof raw?.customSystemPrompt === 'string' ? raw.customSystemPrompt : '',
    provider,
    lmStudioUrl,
    lmStudioModel: preset === 'lmstudio' ? model : String(raw?.lmStudioModel || ''),
    ollamaUrl,
    ollamaModel: preset === 'ollama' ? model : String(raw?.ollamaModel || ''),
    customLocalUrl,
    customLocalModel: preset !== 'lmstudio' && preset !== 'ollama' ? model : String(raw?.customLocalModel || ''),
  };
}

export const DEFAULT_LOCAL_AI_CONFIG: ClientAiConfig = normalizeClientAiConfig({
  providerMode: 'auto',
  preset: 'llamacpp',
  baseUrl: 'http://127.0.0.1:8080',
  model: '',
  apiKey: 'local',
  connectionRoute: 'auto',
  temperature: 0.35,
  maxTokens: 4096,
  customSystemPrompt: '',
});

export function loadLocalAiConfig(): ClientAiConfig {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_LOCAL_AI_CONFIG };
    const parsed = JSON.parse(raw) as Partial<ClientAiConfig>;
    return normalizeClientAiConfig(parsed);
  } catch {
    return { ...DEFAULT_LOCAL_AI_CONFIG };
  }
}

export function saveLocalAiConfig(next: Partial<ClientAiConfig>, syncDisk = true): ClientAiConfig {
  const normalized = normalizeClientAiConfig(next);
  try {
    // Security: NEVER write real cloud API keys to localStorage
    const toStore = { ...normalized, apiKey: 'local' };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(toStore));
  } catch {
    // Ignore storage quota / private mode restrictions
  }
  listeners.forEach((fn) => fn(normalized));

  if (syncDisk && typeof fetch === 'function') {
    fetch('/api/ai/config', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        config: {
          providerMode: normalized.providerMode,
          provider: normalized.provider,
          preset: normalized.preset,
          baseUrl: normalized.baseUrl,
          model: normalized.model,
          connectionRoute: normalized.connectionRoute,
          temperature: normalized.temperature,
          maxTokens: normalized.maxTokens,
          customSystemPrompt: normalized.customSystemPrompt || '',
          lmStudioUrl: normalized.lmStudioUrl,
          lmStudioModel: normalized.lmStudioModel,
          ollamaUrl: normalized.ollamaUrl,
          ollamaModel: normalized.ollamaModel,
          customLocalUrl: normalized.customLocalUrl,
          customLocalModel: normalized.customLocalModel,
        },
      }),
    }).catch(() => {
      // Offline / browser-only fallback already persisted in localStorage
    });
  }

  return normalized;
}

export async function loadDiskAiConfigIfAvailable(): Promise<{
  config: ClientAiConfig | null;
  machineLanIps: string[];
}> {
  try {
    const res = await fetch('/api/ai/config');
    if (!res.ok) return { config: null, machineLanIps: [] };
    const data = await res.json();
    const machineLanIps: string[] = Array.isArray(data?.machineLanIps) ? data.machineLanIps : [];
    if (data?.config && typeof data.config === 'object') {
      return { config: normalizeClientAiConfig(data.config), machineLanIps };
    }
    return { config: null, machineLanIps };
  } catch {
    return { config: null, machineLanIps: [] };
  }
}

export function subscribeLocalAiConfig(fn: Listener): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

export function formatActiveAiLabel(cfg: ClientAiConfig): string {
  if (cfg.providerMode === 'gemini' || cfg.provider === 'gemini') return 'Gemini Cloud';
  const presetLabel = LOCAL_AI_PRESETS[cfg.preset]?.label ?? 'Custom AI';
  const cleanModel = cfg.model ? cfg.model.split(/[\\/]/).pop()?.slice(0, 22) : '';
  const suffix = cleanModel || presetLabel;
  if (cfg.providerMode === 'custom') return `${presetLabel} · ${cleanModel || 'Custom'}`;
  return cfg.providerMode === 'local' ? `Local · ${suffix}` : `Auto · ${suffix}`;
}

/**
 * Converts ClientAiConfig into the exact payload accepted by all /api/* routes.
 */
export function toServerAiPayload(cfg: ClientAiConfig) {
  const normalized = normalizeClientAiConfig(cfg);
  return {
    providerMode: normalized.providerMode,
    provider: normalized.provider,
    preset: normalized.preset,
    baseUrl: normalized.baseUrl,
    model: normalized.model,
    apiKey: normalized.apiKey,
    temperature: normalized.temperature,
    maxTokens: normalized.maxTokens,
    customSystemPrompt: normalized.customSystemPrompt || '',
    lmStudioUrl: normalized.lmStudioUrl,
    lmStudioModel: normalized.lmStudioModel,
    ollamaUrl: normalized.ollamaUrl,
    ollamaModel: normalized.ollamaModel,
    customLocalUrl: normalized.customLocalUrl,
    customLocalModel: normalized.customLocalModel,
  };
}

function inferPresetFromOrigin(origin: string, hint?: LocalServerPreset): {
  preset: LocalServerPreset;
  provider: 'ollama' | 'lmstudio' | 'llamacpp' | 'custom_local';
  label: string;
} {
  if (hint && LOCAL_AI_PRESETS[hint]) {
    const provider =
      hint === 'ollama' ? 'ollama' : hint === 'lmstudio' ? 'lmstudio' : hint === 'llamacpp' ? 'llamacpp' : 'custom_local';
    return { preset: hint, provider, label: LOCAL_AI_PRESETS[hint].label };
  }
  if (origin.includes(':11434')) return { preset: 'ollama', provider: 'ollama', label: 'Ollama' };
  if (origin.includes(':1234')) return { preset: 'lmstudio', provider: 'lmstudio', label: 'LM Studio' };
  if (origin.includes(':8080')) return { preset: 'llamacpp', provider: 'llamacpp', label: 'llama.cpp / LAN' };
  return { preset: 'custom', provider: 'custom_local', label: 'Custom AI Server' };
}

/**
 * Direct browser-side probe fallback (works when CORS is enabled on the local server).
 */
async function probeServerDirectFromBrowser(
  rawUrl: string,
  preferredPreset?: LocalServerPreset
): Promise<DetectedPcServer | null> {
  const origin = normalizeServerBaseUrl(rawUrl);
  if (!origin) return null;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 1600);

  try {
    const apiBase = ensureV1Endpoint(origin);
    try {
      const res = await fetch(`${apiBase}/models`, {
        headers: { Accept: 'application/json' },
        signal: controller.signal,
      });
      if (res.ok) {
        const data = await res.json().catch(() => ({}));
        const list = Array.isArray(data?.data) ? data.data : [];
        const models: string[] = list
          .map((m: any) => String(m?.id || m?.name || '').trim())
          .filter(Boolean);
        const meta = inferPresetFromOrigin(origin, preferredPreset);
        return {
          ...meta,
          baseUrl: origin,
          apiBaseUrl: apiBase,
          models,
          activeModel: models[0] || 'local-model',
          via: 'direct',
        };
      }
    } catch {
      // try next path
    }

    if (preferredPreset === 'ollama' || origin.includes(':11434')) {
      try {
        const res = await fetch(`${origin}/api/tags`, {
          headers: { Accept: 'application/json' },
          signal: controller.signal,
        });
        if (res.ok) {
          const data = await res.json().catch(() => ({}));
          const list = Array.isArray(data?.models) ? data.models : [];
          const models: string[] = list
            .map((m: any) => String(m?.name || m?.model || '').trim())
            .filter(Boolean);
          return {
            preset: 'ollama',
            provider: 'ollama',
            label: 'Ollama',
            baseUrl: origin,
            apiBaseUrl: `${origin}/v1`,
            models,
            activeModel: models[0] || '',
            via: 'direct',
          };
        }
      } catch {
        // ignore
      }
    }

    return null;
  } finally {
    clearTimeout(timer);
  }
}

export async function autoDetectPcAiServers(extraUrls: string[] = []): Promise<{
  servers: DetectedPcServer[];
  machineLanIps: string[];
  geminiConfigured: boolean;
  webSurferBackends: string[];
}> {
  const cleanExtras = Array.from(
    new Set(extraUrls.map((u) => normalizeServerBaseUrl(u)).filter(Boolean))
  );

  let proxyServers: DetectedPcServer[] = [];
  let machineLanIps: string[] = [];
  let geminiConfigured = false;
  let webSurferBackends: string[] = ['DuckDuckGo', 'Wikipedia'];

  try {
    const res = await fetch('/api/ai/auto-detect', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ extraUrls: cleanExtras }),
    });
    if (res.ok) {
      const data = await res.json();
      if (Array.isArray(data?.servers)) proxyServers = data.servers;
      if (Array.isArray(data?.machineLanIps)) machineLanIps = data.machineLanIps;
      geminiConfigured = Boolean(data?.gemini?.configured);
      if (Array.isArray(data?.webSurfer?.searchBackends)) {
        webSurferBackends = data.webSurfer.searchBackends;
      }
    }
  } catch {
    // Proxy unreachable; fall through to direct browser scan
  }

  if (proxyServers.length === 0) {
    const directCandidates: Array<{ url: string; preset?: LocalServerPreset }> = [
      ...cleanExtras.map((url) => ({ url })),
      { url: 'http://127.0.0.1:8080', preset: 'llamacpp' },
      { url: 'http://127.0.0.1:1234', preset: 'lmstudio' },
      { url: 'http://127.0.0.1:11434', preset: 'ollama' },
      { url: 'http://127.0.0.1:8000', preset: 'custom' },
    ];
    const directFound = (
      await Promise.all(
        directCandidates.map((c) => probeServerDirectFromBrowser(c.url, c.preset))
      )
    ).filter((s): s is DetectedPcServer => Boolean(s));

    const seen = new Set<string>();
    const uniqueDirect: DetectedPcServer[] = [];
    for (const s of directFound) {
      if (!seen.has(s.baseUrl)) {
        seen.add(s.baseUrl);
        uniqueDirect.push(s);
      }
    }
    return {
      servers: uniqueDirect,
      machineLanIps,
      geminiConfigured,
      webSurferBackends,
    };
  }

  return {
    servers: proxyServers,
    machineLanIps,
    geminiConfigured,
    webSurferBackends,
  };
}

export async function discoverLocalModels(cfg: Partial<ClientAiConfig>): Promise<{
  ok: boolean;
  server?: DetectedPcServer;
  models: string[];
  activeModel: string;
  message: string;
}> {
  const normalizedUrl = normalizeServerBaseUrl(cfg.baseUrl || '');
  if (!normalizedUrl) {
    throw new Error('Enter a Server URL (e.g. http://10.105.195.89:8080 or https://openrouter.ai/api/v1).');
  }

  const route = cfg.connectionRoute || 'auto';

  if (route !== 'direct') {
    try {
      const res = await fetch('/api/ai/probe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          baseUrl: normalizedUrl,
          preset: cfg.preset,
          apiKey: cfg.apiKey,
        }),
      });
      const data = await res.json();
      if (res.ok && data.ok) {
        return {
          ok: true,
          server: data.server,
          models: Array.isArray(data.models) ? data.models : [],
          activeModel: String(data.activeModel || data.models?.[0] || ''),
          message: String(data.message || `Connected to ${normalizedUrl}`),
        };
      }
      if (route === 'proxy' || normalizedUrl.startsWith('https://')) {
        throw new Error(data?.error || `Could not connect to ${normalizedUrl}`);
      }
      const direct = await probeServerDirectFromBrowser(normalizedUrl, cfg.preset);
      if (direct) {
        return {
          ok: true,
          server: direct,
          models: direct.models,
          activeModel: direct.activeModel,
          message: `Connected directly to ${direct.label} at ${direct.baseUrl}.`,
        };
      }
      throw new Error(data?.error || `Could not reach ${normalizedUrl}`);
    } catch (err: any) {
      if (route === 'proxy' || normalizedUrl.startsWith('https://')) throw err;
      const direct = await probeServerDirectFromBrowser(normalizedUrl, cfg.preset);
      if (direct) {
        return {
          ok: true,
          server: direct,
          models: direct.models,
          activeModel: direct.activeModel,
          message: `Connected directly to ${direct.label} at ${direct.baseUrl}.`,
        };
      }
      throw err;
    }
  }

  const direct = await probeServerDirectFromBrowser(normalizedUrl, cfg.preset);
  if (!direct) {
    throw new Error(
      `Direct browser connection to ${normalizedUrl} failed. Enable CORS or switch Connection Route to Auto.`
    );
  }
  return {
    ok: true,
    server: direct,
    models: direct.models,
    activeModel: direct.activeModel,
    message: `Connected directly to ${direct.label} at ${direct.baseUrl}.`,
  };
}

export async function testAiRoundTrip(cfg: ClientAiConfig): Promise<{
  ok: boolean;
  provider: string;
  model: string;
  reply: string;
  latencyMs: number;
}> {
  const res = await fetch('/api/ai/test-connection', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ aiConfig: toServerAiPayload(cfg) }),
  });
  const data = await res.json();
  if (!res.ok || !data.ok) {
    throw new Error(data?.error || 'Connection test failed.');
  }
  return {
    ok: true,
    provider: String(data.provider || cfg.provider),
    model: String(data.model || cfg.model || 'local-model'),
    reply: String(data.reply || 'Online and ready.'),
    latencyMs: Number(data.latencyMs) || 0,
  };
}

export interface PingResult {
  reachable: boolean;
  latencyMs: number;
  models?: string[];
  activeModel?: string;
  via?: 'proxy' | 'direct';
  error?: string;
}

export async function pingAiServer(
  baseUrl: string,
  timeoutMs = 3500,
  apiKey?: string
): Promise<PingResult> {
  const origin = normalizeServerBaseUrl(baseUrl);
  if (!origin) {
    return { reachable: false, latencyMs: 0, error: 'Invalid URL' };
  }

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
  const started = Date.now();

  try {
    // 1. Server proxy probe first (handles LAN IPs, local servers without CORS, and custom HTTPS APIs)
    try {
      const proxyRes = await fetch('/api/ai/probe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ baseUrl: origin, apiKey }),
        signal: controller.signal,
      });
      if (proxyRes.ok) {
        const data = await proxyRes.json().catch(() => ({}));
        if (data?.ok) {
          return {
            reachable: true,
            latencyMs: typeof data?.latencyMs === 'number' ? data.latencyMs : Date.now() - started,
            models: Array.isArray(data?.models) ? data.models : [],
            activeModel: typeof data?.activeModel === 'string' ? data.activeModel : undefined,
            via: 'proxy',
          };
        }
      }
    } catch {
      // Proxy unavailable or aborted; fall through for local URLs
    }

    if (controller.signal.aborted || origin.startsWith('https://')) {
      return {
        reachable: false,
        latencyMs: Date.now() - started,
        error: controller.signal.aborted ? 'Timed out' : 'Unreachable',
      };
    }

    // 2. Direct lightweight HEAD/GET ping fallback for local servers
    const directRes = await fetch(`${ensureV1Endpoint(origin)}/models`, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal: controller.signal,
    }).catch(async () => {
      return fetch(origin, {
        method: 'HEAD',
        signal: controller.signal,
      });
    });

    const latencyMs = Date.now() - started;
    const reachable = directRes.ok || directRes.status < 500;
    return {
      reachable,
      latencyMs,
      via: 'direct',
    };
  } catch (err: any) {
    return {
      reachable: false,
      latencyMs: Date.now() - started,
      error: err?.name === 'AbortError' ? 'Timed out' : err?.message || 'Unreachable',
    };
  } finally {
    clearTimeout(timeoutId);
  }
}

// =========================================================================
// ONLINE STORE RESEARCH & AFFILIATE TAG PREFERENCES (Amazon, Flipkart, etc.)
// =========================================================================

export type StoreRegion = 'all' | 'in' | 'us';

export interface AffiliateStoreTags {
  amazonInTag?: string;
  amazonComTag?: string;
  flipkartAffId?: string;
}

export interface PinnedStoreProduct {
  id: string;
  storeId: string;
  storeName: string;
  storeDomain: string;
  title: string;
  url: string;
  affiliateUrl: string;
  price?: string;
  currency?: string;
  rating?: string;
  reviewCount?: string;
  brand?: string;
  imageUrl?: string;
  snippet: string;
  availability?: string;
}

export interface StoreResearchSettings {
  region: StoreRegion;
  enableAutoStoreResearch: boolean;
  affiliateTags: AffiliateStoreTags;
}

export const DEFAULT_STORE_SETTINGS: StoreResearchSettings = {
  region: 'all',
  enableAutoStoreResearch: true,
  affiliateTags: {
    amazonInTag: '',
    amazonComTag: '',
    flipkartAffId: '',
  },
};

export function loadStoreSettings(): StoreResearchSettings {
  try {
    const raw = localStorage.getItem(STORE_SETTINGS_KEY);
    if (!raw) return { ...DEFAULT_STORE_SETTINGS };
    const parsed = JSON.parse(raw) as Partial<StoreResearchSettings>;
    return {
      region: parsed.region === 'in' || parsed.region === 'us' || parsed.region === 'all' ? parsed.region : 'all',
      enableAutoStoreResearch: parsed.enableAutoStoreResearch !== false,
      affiliateTags: {
        amazonInTag: String(parsed.affiliateTags?.amazonInTag || '').trim(),
        amazonComTag: String(parsed.affiliateTags?.amazonComTag || '').trim(),
        flipkartAffId: String(parsed.affiliateTags?.flipkartAffId || '').trim(),
      },
    };
  } catch {
    return { ...DEFAULT_STORE_SETTINGS };
  }
}

export function saveStoreSettings(next: StoreResearchSettings): StoreResearchSettings {
  const clean: StoreResearchSettings = {
    region: next.region === 'in' || next.region === 'us' ? next.region : 'all',
    enableAutoStoreResearch: Boolean(next.enableAutoStoreResearch),
    affiliateTags: {
      amazonInTag: String(next.affiliateTags?.amazonInTag || '').trim(),
      amazonComTag: String(next.affiliateTags?.amazonComTag || '').trim(),
      flipkartAffId: String(next.affiliateTags?.flipkartAffId || '').trim(),
    },
  };
  try {
    localStorage.setItem(STORE_SETTINGS_KEY, JSON.stringify(clean));
  } catch {
    // ignore
  }
  return clean;
}
