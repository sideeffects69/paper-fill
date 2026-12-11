import os from 'node:os';
import { GoogleGenAI, ThinkingLevel } from '@google/genai';
import { validateCustomAiEndpointUrl, validateLocalAiEndpointUrl } from './urlSafety';

export type AiProviderKind = 'auto' | 'gemini' | 'lmstudio' | 'ollama' | 'llamacpp' | 'custom_local';
export type AiProviderMode = 'auto' | 'local' | 'custom' | 'gemini';
export type LocalServerPreset =
  | 'ollama'
  | 'lmstudio'
  | 'llamacpp'
  | 'openrouter'
  | 'groq'
  | 'openai'
  | 'deepseek'
  | 'custom';

export interface AiRequestOverrides {
  provider?: AiProviderKind;
  providerMode?: AiProviderMode;
  preset?: LocalServerPreset;
  baseUrl?: string;
  model?: string;
  apiKey?: string;
  temperature?: number;
  maxTokens?: number;
  customSystemPrompt?: string;
  lmStudioUrl?: string;
  lmStudioModel?: string;
  ollamaUrl?: string;
  ollamaModel?: string;
  customLocalUrl?: string;
  customLocalModel?: string;
}

export interface AiGenerationResult {
  text: string;
  providerUsed: 'gemini' | 'lmstudio' | 'ollama' | 'llamacpp' | 'custom_local';
  modelUsed: string;
  sources: Array<{ title: string; uri: string }>;
}

export interface LocalRuntimeModelInfo {
  id: string;
  sizeLabel?: string;
  family?: string;
}

export interface LocalRuntimeStatus {
  reachable: boolean;
  baseUrl: string;
  models: string[];
  modelDetails: LocalRuntimeModelInfo[];
  activeModel: string;
  error?: string;
  latencyMs?: number;
}

export interface DiscoveredLocalServer {
  preset: LocalServerPreset;
  provider: 'ollama' | 'lmstudio' | 'llamacpp' | 'custom_local';
  label: string;
  baseUrl: string;
  apiBaseUrl: string;
  models: string[];
  activeModel: string;
  via: 'proxy';
  latencyMs: number;
}

export type LmStudioStatus = LocalRuntimeStatus;

const DEFAULT_LM_STUDIO_URL = 'http://127.0.0.1:1234/v1';
const DEFAULT_OLLAMA_URL = 'http://127.0.0.1:11434/v1';
const DEFAULT_LLAMACPP_URL = 'http://127.0.0.1:8080/v1';

/**
 * Cleans LLM JSON outputs, including stripping DeepSeek/Qwen `<think>...</think>` blocks,
 * markdown fences, and minor trailing commas common in local 7B/8B models.
 */
export function cleanLlmJsonText(rawText: string): string {
  if (!rawText) return '{}';
  let cleaned = String(rawText)
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .trim();

  cleaned = cleaned.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();

  const firstBrace = cleaned.indexOf('{');
  const firstBracket = cleaned.indexOf('[');
  if (firstBrace !== -1 && (firstBracket === -1 || firstBrace < firstBracket)) {
    const lastBrace = cleaned.lastIndexOf('}');
    if (lastBrace !== -1 && lastBrace > firstBrace) {
      cleaned = cleaned.slice(firstBrace, lastBrace + 1);
    }
  } else if (firstBracket !== -1) {
    const lastBracket = cleaned.lastIndexOf(']');
    if (lastBracket !== -1 && lastBracket > firstBracket) {
      cleaned = cleaned.slice(firstBracket, lastBracket + 1);
    }
  }

  cleaned = cleaned.replace(/,\s*([}\]])/g, '$1');
  return cleaned;
}

export function resolveLmStudioBaseUrl(overrideUrl?: string): string {
  if (overrideUrl && overrideUrl.trim()) {
    return validateLocalAiEndpointUrl(overrideUrl.trim(), true);
  }
  const envUrl = process.env.LM_STUDIO_BASE_URL?.trim();
  if (envUrl) {
    return validateLocalAiEndpointUrl(envUrl, true);
  }
  return DEFAULT_LM_STUDIO_URL;
}

export function resolveOllamaBaseUrl(overrideUrl?: string): string {
  if (overrideUrl && overrideUrl.trim()) {
    return validateLocalAiEndpointUrl(overrideUrl.trim(), true);
  }
  const envUrl = process.env.OLLAMA_BASE_URL?.trim();
  if (envUrl) {
    return validateLocalAiEndpointUrl(envUrl, true);
  }
  return DEFAULT_OLLAMA_URL;
}

export function resolveLlamaCppBaseUrl(overrideUrl?: string): string {
  if (overrideUrl && overrideUrl.trim()) {
    return validateLocalAiEndpointUrl(overrideUrl.trim(), true);
  }
  const envUrl = process.env.LLAMACPP_BASE_URL?.trim() || process.env.LOCAL_AI_BASE_URL?.trim();
  if (envUrl) {
    return validateLocalAiEndpointUrl(envUrl, true);
  }
  return DEFAULT_LLAMACPP_URL;
}

export function resolveActiveProvider(
  overrideProvider?: AiProviderKind,
  overrides?: AiRequestOverrides
): 'gemini' | 'lmstudio' | 'ollama' | 'llamacpp' | 'custom_local' {
  const mode = overrides?.providerMode;
  if (mode === 'gemini' || overrideProvider === 'gemini') return 'gemini';

  if (overrideProvider === 'lmstudio') return 'lmstudio';
  if (overrideProvider === 'ollama') return 'ollama';
  if (overrideProvider === 'llamacpp') return 'llamacpp';
  if (overrideProvider === 'custom_local') return 'custom_local';

  if (mode === 'local' || mode === 'custom') {
    if (overrides?.preset === 'lmstudio') return 'lmstudio';
    if (overrides?.preset === 'ollama') return 'ollama';
    if (overrides?.preset === 'llamacpp') return 'llamacpp';
    return 'custom_local';
  }

  const envProvider = (process.env.AI_PROVIDER || '').toLowerCase().trim();
  if (envProvider === 'lmstudio') return 'lmstudio';
  if (envProvider === 'ollama') return 'ollama';
  if (envProvider === 'llamacpp') return 'llamacpp';
  if (envProvider === 'custom_local') return 'custom_local';
  if (envProvider === 'gemini') return 'gemini';

  if (!process.env.GEMINI_API_KEY) {
    if (overrides?.preset === 'ollama') return 'ollama';
    if (overrides?.preset === 'lmstudio') return 'lmstudio';
    if (overrides?.preset === 'llamacpp') return 'llamacpp';
    if (overrides?.baseUrl || overrides?.customLocalUrl) return 'custom_local';
    return 'lmstudio';
  }

  return 'gemini';
}

export function isLocalProvider(provider: string): boolean {
  return (
    provider === 'lmstudio' ||
    provider === 'ollama' ||
    provider === 'llamacpp' ||
    provider === 'custom_local'
  );
}

function formatByteSize(bytes?: number): string | undefined {
  if (!bytes || !Number.isFinite(bytes) || bytes <= 0) return undefined;
  const gb = bytes / (1024 * 1024 * 1024);
  return `${gb.toFixed(1)} GB`;
}

export function getMachineLanIpv4Addresses(): string[] {
  const result = new Set<string>();
  try {
    const nets = os.networkInterfaces();
    for (const entries of Object.values(nets)) {
      if (!Array.isArray(entries)) continue;
      for (const entry of entries) {
        if (!entry || entry.internal) continue;
        const isV4 = entry.family === 'IPv4' || (entry.family as unknown) === 4;
        if (!isV4 || !entry.address) continue;
        const ip = entry.address;
        if (
          ip.startsWith('10.') ||
          ip.startsWith('192.168.') ||
          /^172\.(1[6-9]|2\d|3[0-1])\./.test(ip)
        ) {
          result.add(ip);
        }
      }
    }
  } catch {
    // Ignore restricted OS network query
  }
  return Array.from(result);
}

function inferServerMeta(
  origin: string,
  hint?: LocalServerPreset
): {
  preset: LocalServerPreset;
  provider: 'ollama' | 'lmstudio' | 'llamacpp' | 'custom_local';
  label: string;
} {
  const lower = origin.toLowerCase();
  if (hint === 'openrouter' || lower.includes('openrouter.ai')) {
    return { preset: 'openrouter', provider: 'custom_local', label: 'OpenRouter' };
  }
  if (hint === 'groq' || lower.includes('groq.com')) {
    return { preset: 'groq', provider: 'custom_local', label: 'Groq Cloud' };
  }
  if (hint === 'openai' || lower.includes('api.openai.com')) {
    return { preset: 'openai', provider: 'custom_local', label: 'OpenAI' };
  }
  if (hint === 'deepseek' || lower.includes('deepseek.com')) {
    return { preset: 'deepseek', provider: 'custom_local', label: 'DeepSeek' };
  }
  if (hint === 'ollama' || lower.includes(':11434')) {
    return { preset: 'ollama', provider: 'ollama', label: 'Ollama' };
  }
  if (hint === 'lmstudio' || lower.includes(':1234')) {
    return { preset: 'lmstudio', provider: 'lmstudio', label: 'LM Studio' };
  }
  if (hint === 'llamacpp' || lower.includes(':8080')) {
    return { preset: 'llamacpp', provider: 'llamacpp', label: 'llama.cpp / vLLM' };
  }
  return {
    preset: 'custom',
    provider: 'custom_local',
    label: lower.startsWith('https://') ? 'Custom Cloud AI' : 'Local OpenAI Server',
  };
}

/**
 * Probes any local, private-LAN, or custom HTTPS OpenAI-compatible AI server URL
 * (supports /v1/models, Ollama /api/tags, llama.cpp /props, and /health).
 */
export async function probeLocalAiEndpoint(
  rawUrl: string,
  preferredPreset?: LocalServerPreset,
  apiKey?: string,
  timeoutMs = 2600
): Promise<DiscoveredLocalServer | null> {
  let apiBaseUrl = '';
  let origin = '';
  let isPublicHttps = false;
  try {
    apiBaseUrl = validateCustomAiEndpointUrl(rawUrl, true);
    const parsed = new URL(apiBaseUrl);
    origin = parsed.origin;
    isPublicHttps = parsed.protocol === 'https:' && !/^(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[0-1])\.)/i.test(parsed.hostname);
  } catch {
    return null;
  }

  const started = Date.now();
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (apiKey && apiKey.trim() && apiKey.trim() !== 'local') {
    headers.Authorization = `Bearer ${apiKey.trim()}`;
  }

  // 1. Try OpenAI-compatible /models (works for llama.cpp, LM Studio, Ollama, OpenRouter, Groq, OpenAI, DeepSeek, vLLM)
  try {
    const res = await fetch(`${apiBaseUrl}/models`, {
      headers,
      signal: AbortSignal.timeout(isPublicHttps ? Math.max(timeoutMs, 4500) : timeoutMs),
    });
    if (res.ok) {
      const data: any = await res.json().catch(() => ({}));
      const list = Array.isArray(data?.data) ? data.data : Array.isArray(data?.models) ? data.models : [];
      const models: string[] = list
        .map((m: any) => String(m?.id || m?.name || m?.model || '').trim())
        .filter(Boolean)
        .slice(0, 60);
      const meta = inferServerMeta(apiBaseUrl, preferredPreset);
      return {
        ...meta,
        baseUrl: isPublicHttps ? apiBaseUrl : origin,
        apiBaseUrl,
        models,
        activeModel: models[0] || (isPublicHttps ? '' : 'local-model'),
        via: 'proxy',
        latencyMs: Date.now() - started,
      };
    }
    // For public cloud APIs (e.g. OpenAI/DeepSeek) a 401 still proves the server endpoint is live & reachable
    if (isPublicHttps && (res.status === 401 || res.status === 403)) {
      const meta = inferServerMeta(apiBaseUrl, preferredPreset);
      return {
        ...meta,
        baseUrl: apiBaseUrl,
        apiBaseUrl,
        models: [],
        activeModel: '',
        via: 'proxy',
        latencyMs: Date.now() - started,
      };
    }
  } catch {
    // try next endpoint
  }

  // Do not run local-only Ollama/llama.cpp probes against public HTTPS APIs
  if (isPublicHttps) {
    return null;
  }

  // 2. Try Ollama native /api/tags
  try {
    const res = await fetch(`${origin}/api/tags`, {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (res.ok) {
      const data: any = await res.json().catch(() => ({}));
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
        via: 'proxy',
        latencyMs: Date.now() - started,
      };
    }
  } catch {
    // try next endpoint
  }

  // 3. Try llama.cpp /props or /health
  try {
    const res = await fetch(`${origin}/props`, {
      headers,
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (res.ok) {
      const data: any = await res.json().catch(() => ({}));
      const rawModel = String(
        data?.model_alias || data?.default_generation_settings?.model || data?.model_path || ''
      ).trim();
      const modelId = rawModel ? rawModel.split(/[\\/]/).pop() || rawModel : 'local-model';
      const meta = inferServerMeta(origin, 'llamacpp');
      return {
        ...meta,
        baseUrl: origin,
        apiBaseUrl,
        models: [modelId],
        activeModel: modelId,
        via: 'proxy',
        latencyMs: Date.now() - started,
      };
    }
  } catch {
    // ignore
  }

  try {
    const res = await fetch(`${origin}/health`, {
      headers,
      signal: AbortSignal.timeout(Math.min(timeoutMs, 1500)),
    });
    if (res.ok) {
      const meta = inferServerMeta(origin, preferredPreset);
      return {
        ...meta,
        baseUrl: origin,
        apiBaseUrl,
        models: ['local-model'],
        activeModel: 'local-model',
        via: 'proxy',
        latencyMs: Date.now() - started,
      };
    }
  } catch {
    // unreachable
  }

  return null;
}

/**
 * Scans 127.0.0.1, all local PC LAN IPv4 addresses, and any user-provided/saved extra URLs
 * across common local AI ports (8080 llama.cpp, 1234 LM Studio, 11434 Ollama, 8000 vLLM/LocalAI).
 */
export async function autoDetectLocalAiEndpoints(
  extraUrls: string[] = [],
  timeoutMs = 1400
): Promise<{
  servers: DiscoveredLocalServer[];
  machineLanIps: string[];
}> {
  const machineLanIps = getMachineLanIpv4Addresses();
  const candidates: Array<{ url: string; preset?: LocalServerPreset }> = [];
  const seenCandidates = new Set<string>();

  const addCandidate = (rawUrl: string, preset?: LocalServerPreset) => {
    try {
      const valid = validateLocalAiEndpointUrl(rawUrl, false).replace(/\/v1$/i, '');
      if (!seenCandidates.has(valid)) {
        seenCandidates.add(valid);
        candidates.push({ url: valid, preset });
      }
    } catch {
      // skip invalid
    }
  };

  for (const u of extraUrls) {
    if (u && u.trim()) addCandidate(u);
  }

  const hosts = ['127.0.0.1', ...machineLanIps.slice(0, 4)];
  const ports: Array<{ port: number; preset: LocalServerPreset }> = [
    { port: 8080, preset: 'llamacpp' },
    { port: 1234, preset: 'lmstudio' },
    { port: 11434, preset: 'ollama' },
    { port: 8000, preset: 'custom' },
  ];

  for (const host of hosts) {
    for (const p of ports) {
      addCandidate(`http://${host}:${p.port}`, p.preset);
    }
  }

  const probed = await Promise.all(
    candidates.map((c) => probeLocalAiEndpoint(c.url, c.preset, undefined, timeoutMs))
  );

  const servers: DiscoveredLocalServer[] = [];
  const seenOrigins = new Set<string>();
  for (const s of probed) {
    if (s && !seenOrigins.has(s.baseUrl)) {
      seenOrigins.add(s.baseUrl);
      servers.push(s);
    }
  }

  return { servers, machineLanIps };
}

/**
 * Checks if LM Studio's local OpenAI-compatible server is running and lists loaded models.
 */
export async function checkLmStudioStatus(overrideUrl?: string): Promise<LocalRuntimeStatus> {
  let baseUrl = DEFAULT_LM_STUDIO_URL;
  try {
    baseUrl = resolveLmStudioBaseUrl(overrideUrl);
  } catch (err: any) {
    return {
      reachable: false,
      baseUrl: overrideUrl || DEFAULT_LM_STUDIO_URL,
      models: [],
      modelDetails: [],
      activeModel: '',
      error: err?.message || 'Invalid LM Studio URL',
    };
  }

  const started = Date.now();
  try {
    const headers: Record<string, string> = { Accept: 'application/json' };
    if (process.env.LM_STUDIO_API_KEY) {
      headers.Authorization = `Bearer ${process.env.LM_STUDIO_API_KEY}`;
    }

    const res = await fetch(`${baseUrl}/models`, {
      headers,
      signal: AbortSignal.timeout(2500),
    });
    if (!res.ok) {
      return {
        reachable: false,
        baseUrl,
        models: [],
        modelDetails: [],
        activeModel: '',
        latencyMs: Date.now() - started,
        error: `LM Studio responded with HTTP ${res.status}`,
      };
    }

    const data: any = await res.json();
    const rawList: any[] = Array.isArray(data?.data) ? data.data : [];
    const models = rawList.map((m) => String(m?.id || '')).filter(Boolean);
    const modelDetails: LocalRuntimeModelInfo[] = models.map((id) => ({ id }));

    const configuredModel = process.env.LM_STUDIO_MODEL?.trim();
    const activeModel =
      (configuredModel && models.includes(configuredModel) ? configuredModel : '') ||
      models[0] ||
      configuredModel ||
      'local-model';

    return {
      reachable: true,
      baseUrl,
      models,
      modelDetails,
      activeModel,
      latencyMs: Date.now() - started,
    };
  } catch (err: any) {
    return {
      reachable: false,
      baseUrl,
      models: [],
      modelDetails: [],
      activeModel: process.env.LM_STUDIO_MODEL?.trim() || '',
      latencyMs: Date.now() - started,
      error:
        err?.name === 'TimeoutError'
          ? 'Timed out. In LM Studio, open Developer tab -> click Start Server (port 1234).'
          : 'LM Studio not detected on this host. Start LM Studio Local Server on port 1234.',
    };
  }
}

/**
 * Checks if Ollama is running locally (default http://127.0.0.1:11434) and lists all pulled models.
 */
export async function checkOllamaStatus(overrideUrl?: string): Promise<LocalRuntimeStatus> {
  let baseUrl = DEFAULT_OLLAMA_URL;
  try {
    baseUrl = resolveOllamaBaseUrl(overrideUrl);
  } catch (err: any) {
    return {
      reachable: false,
      baseUrl: overrideUrl || DEFAULT_OLLAMA_URL,
      models: [],
      modelDetails: [],
      activeModel: '',
      error: err?.message || 'Invalid Ollama URL',
    };
  }

  const started = Date.now();
  const origin = new URL(baseUrl).origin;

  try {
    const res = await fetch(`${origin}/api/tags`, {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(2500),
    });
    if (res.ok) {
      const data: any = await res.json();
      const rawModels: any[] = Array.isArray(data?.models) ? data.models : [];
      const modelDetails: LocalRuntimeModelInfo[] = rawModels
        .map((m) => ({
          id: String(m?.name || m?.model || '').trim(),
          sizeLabel: formatByteSize(Number(m?.size)),
          family: m?.details?.parameter_size || m?.details?.family || undefined,
        }))
        .filter((m) => Boolean(m.id));
      const models = modelDetails.map((m) => m.id);
      const configured = process.env.OLLAMA_MODEL?.trim();
      const activeModel =
        (configured && models.includes(configured) ? configured : '') || models[0] || configured || '';

      return {
        reachable: true,
        baseUrl,
        models,
        modelDetails,
        activeModel,
        latencyMs: Date.now() - started,
      };
    }
  } catch {
    // Fall through to /v1/models check
  }

  try {
    const res = await fetch(`${baseUrl}/models`, {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(2200),
    });
    if (res.ok) {
      const data: any = await res.json();
      const models: string[] = Array.isArray(data?.data)
        ? data.data.map((m: any) => String(m?.id || '')).filter(Boolean)
        : [];
      return {
        reachable: true,
        baseUrl,
        models,
        modelDetails: models.map((id) => ({ id })),
        activeModel: models[0] || process.env.OLLAMA_MODEL?.trim() || '',
        latencyMs: Date.now() - started,
      };
    }
  } catch {
    // Not running locally
  }

  return {
    reachable: false,
    baseUrl,
    models: [],
    modelDetails: [],
    activeModel: process.env.OLLAMA_MODEL?.trim() || '',
    latencyMs: Date.now() - started,
    error: 'Ollama not detected on port 11434. Install Ollama and run `ollama serve` (or open the Ollama tray app).',
  };
}

/**
 * Calls any local or private-LAN OpenAI-compatible runtime (LM Studio, Ollama /v1, llama.cpp server, vLLM, Jan).
 */
async function generateWithOpenAiCompatibleLocal(params: {
  provider: 'lmstudio' | 'ollama' | 'llamacpp' | 'custom_local';
  prompt: string;
  systemInstruction: string;
  expectJson: boolean;
  baseUrl: string;
  model?: string;
  apiKey?: string;
  temperature?: number;
  maxTokens?: number;
  timeoutMs?: number;
}): Promise<AiGenerationResult> {
  let model = (params.model || '').trim();

  if (!model || model === 'local-model') {
    const probed = await probeLocalAiEndpoint(
      params.baseUrl,
      params.provider === 'custom_local' ? 'custom' : params.provider,
      params.apiKey,
      2500
    );
    if (!probed) {
      throw new Error(
        `Could not connect to ${params.provider} server at ${params.baseUrl}. Verify the server is running and reachable on your PC or LAN.`
      );
    }
    if (probed.activeModel) {
      model = probed.activeModel;
    } else if (!model) {
      model = params.provider === 'ollama' ? 'qwen2.5:7b' : 'local-model';
    }
  }

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  const effectiveKey =
    (params.apiKey && params.apiKey.trim() !== 'local' ? params.apiKey.trim() : '') ||
    (params.provider === 'lmstudio' ? process.env.LM_STUDIO_API_KEY || '' : '');
  if (effectiveKey) {
    headers.Authorization = `Bearer ${effectiveKey}`;
  }
  if (params.baseUrl.toLowerCase().includes('openrouter.ai')) {
    headers['HTTP-Referer'] = 'https://foundnforward.42web.io';
    headers['X-Title'] = 'Found & Forward Studio';
  }

  const temp =
    typeof params.temperature === 'number' && Number.isFinite(params.temperature)
      ? params.temperature
      : params.expectJson
      ? 0.25
      : 0.7;
  const maxTokens =
    typeof params.maxTokens === 'number' && Number.isFinite(params.maxTokens)
      ? Math.max(512, Math.min(16384, params.maxTokens))
      : 4096;

  const body: Record<string, unknown> = {
    model,
    messages: [
      { role: 'system', content: params.systemInstruction },
      { role: 'user', content: params.prompt },
    ],
    temperature: temp,
    max_tokens: maxTokens,
    stream: false,
  };

  const res = await fetch(`${params.baseUrl}/chat/completions`, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(params.timeoutMs ?? 150000),
  });

  // Fallback to native Ollama /api/chat if /v1/chat/completions returned 404 on an older Ollama build
  if (res.status === 404 && params.provider === 'ollama') {
    const origin = new URL(params.baseUrl).origin;
    const ollamaRes = await fetch(`${origin}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model,
        messages: body.messages,
        stream: false,
        options: { temperature: temp, num_predict: maxTokens },
      }),
      signal: AbortSignal.timeout(params.timeoutMs ?? 150000),
    });
    if (ollamaRes.ok) {
      const ollamaData: any = await ollamaRes.json();
      const rawContent = ollamaData?.message?.content;
      if (rawContent && typeof rawContent === 'string') {
        return {
          text: params.expectJson ? cleanLlmJsonText(rawContent) : rawContent.replace(/<think>[\s\S]*?<\/think>/gi, '').trim(),
          providerUsed: 'ollama',
          modelUsed: ollamaData?.model || model,
          sources: [],
        };
      }
    }
  }

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(
      `Local AI (${params.baseUrl}) error (HTTP ${res.status}): ${
        errText.slice(0, 240) || 'Verify your model is loaded and running.'
      }`
    );
  }

  const data: any = await res.json();
  const rawContent = data?.choices?.[0]?.message?.content;
  if (!rawContent || typeof rawContent !== 'string') {
    throw new Error('Local AI returned an empty response. Make sure a chat model is loaded.');
  }

  return {
    text: params.expectJson
      ? cleanLlmJsonText(rawContent)
      : rawContent.replace(/<think>[\s\S]*?<\/think>/gi, '').trim(),
    providerUsed: params.provider,
    modelUsed: data?.model || model,
    sources: [],
  };
}

/**
 * Calls Google Gemini (gemini-4-hydrogen -> gemini-3.1-flash-lite fallback) with optional Google Search grounding.
 */
async function generateWithGemini(params: {
  prompt: string;
  systemInstruction: string;
  expectJson: boolean;
  useGoogleSearch?: boolean;
  timeoutMs?: number;
}): Promise<AiGenerationResult> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error(
      'GEMINI_API_KEY is not set. Connect a Local/LAN AI server in AI & Local Setup or add GEMINI_API_KEY in .env.'
    );
  }

  const ai = new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });

  const timeoutMs = params.timeoutMs ?? 55000;
  const sources: Array<{ title: string; uri: string }> = [];

  if (params.useGoogleSearch) {
    let timerId: ReturnType<typeof setTimeout> | undefined;
    try {
      const searchPromise = ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: params.prompt,
        config: {
          systemInstruction: params.systemInstruction,
          tools: [{ googleSearch: {} }],
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        },
      });
      const timeoutPromise = new Promise<never>((_, reject) => {
        timerId = setTimeout(() => reject(new Error('Gemini search-grounded call timed out')), timeoutMs);
      });
      const response = await Promise.race([searchPromise, timeoutPromise]);
      const chunks = (response as any)?.candidates?.[0]?.groundingMetadata?.groundingChunks;
      if (Array.isArray(chunks)) {
        const seen = new Set<string>();
        for (const ch of chunks) {
          const uri = ch?.web?.uri;
          const title = ch?.web?.title || uri;
          if (uri && /^https?:\/\//i.test(uri) && !seen.has(uri)) {
            seen.add(uri);
            sources.push({ title: String(title), uri: String(uri) });
          }
        }
      }
      if (response?.text) {
        return {
          text: params.expectJson ? cleanLlmJsonText(response.text) : response.text.trim(),
          providerUsed: 'gemini',
          modelUsed: 'gemini-4-hydrogen',
          sources,
        };
      }
    } catch {
      // Fall through cleanly to structured JSON cascade
    } finally {
      if (timerId) clearTimeout(timerId);
    }
  }

  const models: Array<{ id: string; thinking: ThinkingLevel }> = [
    { id: 'gemini-4-hydrogen', thinking: ThinkingLevel.LOW },
    { id: 'gemini-3.1-flash-lite', thinking: ThinkingLevel.MINIMAL },
  ];

  let lastError: any = null;
  for (const m of models) {
    let timerId: ReturnType<typeof setTimeout> | undefined;
    try {
      const config: Record<string, unknown> = {
        systemInstruction: params.systemInstruction,
        thinkingConfig: { thinkingLevel: m.thinking },
      };
      if (params.expectJson) {
        config.responseMimeType = 'application/json';
      }

      const callPromise = ai.models.generateContent({
        model: m.id,
        contents: params.prompt,
        config,
      });
      const timeoutPromise = new Promise<never>((_, reject) => {
        timerId = setTimeout(() => reject(new Error(`Timeout on model ${m.id}`)), timeoutMs);
      });
      const response = await Promise.race([callPromise, timeoutPromise]);
      if (response?.text) {
        return {
          text: params.expectJson ? cleanLlmJsonText(response.text) : response.text.trim(),
          providerUsed: 'gemini',
          modelUsed: m.id,
          sources,
        };
      }
    } catch (err: any) {
      lastError = err;
    } finally {
      if (timerId) clearTimeout(timerId);
    }
  }

  throw lastError || new Error('Gemini generation failed.');
}

function resolveExplicitLocalTarget(
  provider: 'lmstudio' | 'ollama' | 'llamacpp' | 'custom_local',
  overrides?: AiRequestOverrides
): { baseUrl: string; model?: string } {
  if (provider === 'lmstudio') {
    const rawUrl =
      overrides?.preset === 'lmstudio' && overrides?.baseUrl
        ? overrides.baseUrl
        : overrides?.lmStudioUrl || overrides?.baseUrl;
    return {
      baseUrl: resolveLmStudioBaseUrl(rawUrl),
      model:
        (overrides?.preset === 'lmstudio' ? overrides?.model : undefined) ||
        overrides?.lmStudioModel ||
        overrides?.model ||
        process.env.LM_STUDIO_MODEL,
    };
  }
  if (provider === 'ollama') {
    const rawUrl =
      overrides?.preset === 'ollama' && overrides?.baseUrl
        ? overrides.baseUrl
        : overrides?.ollamaUrl || overrides?.baseUrl;
    return {
      baseUrl: resolveOllamaBaseUrl(rawUrl),
      model:
        (overrides?.preset === 'ollama' ? overrides?.model : undefined) ||
        overrides?.ollamaModel ||
        overrides?.model ||
        process.env.OLLAMA_MODEL,
    };
  }
  if (provider === 'llamacpp') {
    const rawUrl =
      overrides?.baseUrl || overrides?.customLocalUrl || process.env.LLAMACPP_BASE_URL || DEFAULT_LLAMACPP_URL;
    return {
      baseUrl: resolveLlamaCppBaseUrl(rawUrl),
      model: overrides?.model || overrides?.customLocalModel || process.env.LOCAL_AI_MODEL,
    };
  }
  const rawCustom =
    overrides?.baseUrl || overrides?.customLocalUrl || process.env.LOCAL_AI_BASE_URL || DEFAULT_LLAMACPP_URL;
  return {
    baseUrl: validateCustomAiEndpointUrl(rawCustom, true),
    model: overrides?.model || overrides?.customLocalModel || process.env.LOCAL_AI_MODEL,
  };
}

/**
 * Resolves the best reachable local/LAN AI server for 'auto' mode (fast check of configured URLs first, then LAN auto-detect).
 */
async function findReachableLocalServer(overrides?: AiRequestOverrides): Promise<{
  provider: 'lmstudio' | 'ollama' | 'llamacpp' | 'custom_local';
  baseUrl: string;
  model: string;
} | null> {
  const priorityCandidates: Array<{ url: string; preset?: LocalServerPreset; model?: string }> = [];
  if (overrides?.baseUrl) {
    priorityCandidates.push({
      url: overrides.baseUrl,
      preset: overrides.preset,
      model: overrides.model,
    });
  }
  if (overrides?.customLocalUrl) {
    priorityCandidates.push({
      url: overrides.customLocalUrl,
      preset: overrides.preset === 'llamacpp' ? 'llamacpp' : 'custom',
      model: overrides.customLocalModel,
    });
  }
  if (overrides?.lmStudioUrl) {
    priorityCandidates.push({
      url: overrides.lmStudioUrl,
      preset: 'lmstudio',
      model: overrides.lmStudioModel,
    });
  }
  if (overrides?.ollamaUrl) {
    priorityCandidates.push({
      url: overrides.ollamaUrl,
      preset: 'ollama',
      model: overrides.ollamaModel,
    });
  }

  for (const cand of priorityCandidates) {
    const probed = await probeLocalAiEndpoint(cand.url, cand.preset, overrides?.apiKey, 1100);
    if (probed) {
      return {
        provider: probed.provider,
        baseUrl: probed.apiBaseUrl,
        model: (cand.model && cand.model.trim()) || probed.activeModel || 'local-model',
      };
    }
  }

  // Fallback full scan across 127.0.0.1 & machine LAN IPs on common ports
  const detected = await autoDetectLocalAiEndpoints(
    priorityCandidates.map((c) => c.url),
    1000
  );
  if (detected.servers.length > 0) {
    const first = detected.servers[0];
    return {
      provider: first.provider,
      baseUrl: first.apiBaseUrl,
      model: first.activeModel || 'local-model',
    };
  }
  return null;
}

/**
 * Unified AI router supporting Local/LAN servers (llama.cpp, LM Studio, Ollama, Custom IP)
 * and Cloud Gemini, with seamless offline auto-detection and fallback in 'auto' mode.
 */
export async function generateTextWithActiveProvider(params: {
  prompt: string;
  systemInstruction: string;
  expectJson?: boolean;
  useGoogleSearch?: boolean;
  timeoutMs?: number;
  overrides?: AiRequestOverrides;
}): Promise<AiGenerationResult> {
  const overrides = params.overrides;
  const customSys = typeof overrides?.customSystemPrompt === 'string' ? overrides.customSystemPrompt.trim() : '';
  const effectiveSystemInstruction = customSys
    ? `${customSys}\n\n---\n\n${params.systemInstruction}`
    : params.systemInstruction;

  const isExplicitAuto =
    (!overrides?.provider || overrides.provider === 'auto') &&
    (!overrides?.providerMode || overrides.providerMode === 'auto') &&
    !(process.env.AI_PROVIDER || '').trim();

  // Smart Auto Mode: check reachable Local/LAN AI first (fast 1s probe) so offline PCs connect instantly;
  // if no local server is running, seamlessly use Cloud Gemini.
  if (isExplicitAuto) {
    const reachableLocal = await findReachableLocalServer(overrides);
    if (reachableLocal) {
      return generateWithOpenAiCompatibleLocal({
        provider: reachableLocal.provider,
        prompt: params.prompt,
        systemInstruction: effectiveSystemInstruction,
        expectJson: params.expectJson ?? true,
        baseUrl: reachableLocal.baseUrl,
        model: reachableLocal.model,
        apiKey: overrides?.apiKey,
        temperature: overrides?.temperature,
        maxTokens: overrides?.maxTokens,
        timeoutMs: params.timeoutMs ?? 150000,
      });
    }

    if (process.env.GEMINI_API_KEY) {
      return generateWithGemini({
        prompt: params.prompt,
        systemInstruction: effectiveSystemInstruction,
        expectJson: params.expectJson ?? true,
        useGoogleSearch: params.useGoogleSearch,
        timeoutMs: params.timeoutMs ?? 55000,
      });
    }

    throw new Error(
      'No Local/LAN AI server responded and GEMINI_API_KEY is not set. Start Ollama, LM Studio, or llama.cpp, or connect a Custom AI API in AI & Research.'
    );
  }

  const provider = resolveActiveProvider(overrides?.provider, overrides);

  if (
    provider === 'lmstudio' ||
    provider === 'ollama' ||
    provider === 'llamacpp' ||
    provider === 'custom_local'
  ) {
    const target = resolveExplicitLocalTarget(provider, overrides);
    return generateWithOpenAiCompatibleLocal({
      provider,
      prompt: params.prompt,
      systemInstruction: effectiveSystemInstruction,
      expectJson: params.expectJson ?? true,
      baseUrl: target.baseUrl,
      model: target.model,
      apiKey: overrides?.apiKey,
      temperature: overrides?.temperature,
      maxTokens: overrides?.maxTokens,
      timeoutMs: params.timeoutMs ?? 150000,
    });
  }

  return generateWithGemini({
    prompt: params.prompt,
    systemInstruction: effectiveSystemInstruction,
    expectJson: params.expectJson ?? true,
    useGoogleSearch: params.useGoogleSearch,
    timeoutMs: params.timeoutMs ?? 55000,
  });
}

/**
 * Runs a fast round-trip connection test against the currently selected AI engine.
 */
export async function testActiveProviderConnection(overrides?: AiRequestOverrides): Promise<{
  ok: boolean;
  provider: string;
  model: string;
  reply: string;
  latencyMs: number;
}> {
  const started = Date.now();
  const res = await generateTextWithActiveProvider({
    prompt: 'Respond with a single short sentence confirming you are online and ready to write.',
    systemInstruction: 'Reply concisely in plain text (under 15 words).',
    expectJson: false,
    useGoogleSearch: false,
    timeoutMs: 25000,
    overrides,
  });
  return {
    ok: true,
    provider: res.providerUsed,
    model: res.modelUsed,
    reply: res.text.replace(/<think>[\s\S]*?<\/think>/gi, '').trim().slice(0, 180),
    latencyMs: Date.now() - started,
  };
}
