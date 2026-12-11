import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  Cpu,
  Globe,
  RefreshCw,
  CheckCircle2,
  XCircle,
  Loader2,
  Search,
  ExternalLink,
  Pin,
  PinOff,
  Sparkles,
  Trash2,
  KeyRound,
  Feather,
  Plus,
  ShoppingBag,
  Link2,
  Star,
  SlidersHorizontal,
  Edit3,
  Copy,
  Check,
  AlertCircle,
  Zap,
  Tag,
} from 'lucide-react';
import {
  type AiProviderMode,
  type ClientAiConfig,
  type DetectedPcServer,
  type LocalServerPreset,
  type PinnedStoreProduct,
  type StoreRegion,
  type StoreResearchSettings,
  LOCAL_AI_PRESETS,
  autoDetectPcAiServers,
  discoverLocalModels,
  isCloudPreset,
  normalizeClientAiConfig,
  pingAiServer,
  testAiRoundTrip,
} from '../utils/localAiConfig';
import {
  type WritingSkill,
  BUILTIN_WRITING_SKILLS,
} from '../utils/writingSkills';

export type { ClientAiConfig, PinnedStoreProduct };

export interface PinnedWebPage {
  title: string;
  url: string;
  domain: string;
  snippet: string;
  content: string;
  wordCount: number;
}

export type HubSubTab = 'engine' | 'skills' | 'stores' | 'browser';

interface LocalAiWebHubProps {
  initialSubTab?: HubSubTab;
  config: ClientAiConfig;
  onChangeConfig: (next: ClientAiConfig, silent?: boolean) => void;
  // Writing Skills
  writingSkills: WritingSkill[];
  activeSkillId: string;
  onSelectSkill: (id: string) => void;
  onSaveSkill: (skill: WritingSkill) => Promise<void>;
  onDeleteSkill: (id: string) => Promise<void>;
  // Online Stores & Pinned Products
  storeSettings: StoreResearchSettings;
  onUpdateStoreSettings: (next: StoreResearchSettings) => void;
  pinnedProducts: PinnedStoreProduct[];
  onTogglePinProduct: (product: PinnedStoreProduct) => void;
  onRemovePinnedProduct: (url: string) => void;
  onInsertProductToEditor: (product: PinnedStoreProduct) => void;
  // Web Research Browser
  pinnedPages: PinnedWebPage[];
  onTogglePinPage: (page: PinnedWebPage) => void;
  onRemovePinnedPage: (url: string) => void;
  onClearPinnedPages: () => void;
  onSendToAutoWrite: (topicSuggestion?: string) => void;
}

interface StoreMeta {
  id: string;
  name: string;
  domain: string;
  region: 'in' | 'us';
}

const DEFAULT_STORES: StoreMeta[] = [
  { id: 'amazon_in', name: 'Amazon.in', domain: 'amazon.in', region: 'in' },
  { id: 'flipkart', name: 'Flipkart', domain: 'flipkart.com', region: 'in' },
  { id: 'croma', name: 'Croma', domain: 'croma.com', region: 'in' },
  { id: 'reliancedigital', name: 'Reliance Digital', domain: 'reliancedigital.in', region: 'in' },
  { id: 'myntra', name: 'Myntra', domain: 'myntra.com', region: 'in' },
  { id: 'nykaa', name: 'Nykaa', domain: 'nykaa.com', region: 'in' },
  { id: 'amazon_com', name: 'Amazon.com', domain: 'amazon.com', region: 'us' },
  { id: 'bestbuy', name: 'Best Buy', domain: 'bestbuy.com', region: 'us' },
  { id: 'walmart', name: 'Walmart', domain: 'walmart.com', region: 'us' },
  { id: 'target', name: 'Target', domain: 'target.com', region: 'us' },
  { id: 'bhphoto', name: 'B&H Photo', domain: 'bhphotovideo.com', region: 'us' },
  { id: 'rei', name: 'REI', domain: 'rei.com', region: 'us' },
];

const LOCAL_PRESET_KEYS: LocalServerPreset[] = ['llamacpp', 'ollama', 'lmstudio'];
const CLOUD_PRESET_KEYS: LocalServerPreset[] = ['openrouter', 'groq', 'openai', 'deepseek', 'custom'];

const isSafeHttpUrl = (url?: string): boolean => Boolean(url && /^https?:\/\//i.test(url.trim()));

export const LocalAiWebHub: React.FC<LocalAiWebHubProps> = ({
  initialSubTab = 'engine',
  config,
  onChangeConfig,
  writingSkills,
  activeSkillId,
  onSelectSkill,
  onSaveSkill,
  onDeleteSkill,
  storeSettings,
  onUpdateStoreSettings,
  pinnedProducts,
  onTogglePinProduct,
  onRemovePinnedProduct,
  onInsertProductToEditor,
  pinnedPages,
  onTogglePinPage,
  onRemovePinnedPage,
  onClearPinnedPages,
  onSendToAutoWrite,
}) => {
  const [subTab, setSubTab] = useState<HubSubTab>(initialSubTab);

  // Sync subTab when parent directs user to a specific sub-tab
  useEffect(() => {
    setSubTab(initialSubTab);
  }, [initialSubTab]);

  // =========================================================================
  // 1. AI ENGINE STATE (Custom Cloud + Local/LAN + Live 30s Ping-Pong Health)
  // =========================================================================
  const [pingState, setPingState] = useState<{
    status: 'idle' | 'checking' | 'online' | 'offline';
    latencyMs?: number;
    error?: string;
    lastChecked?: string;
  }>({ status: 'idle' });
  const [discoveredModels, setDiscoveredModels] = useState<string[]>([]);
  const [probingUrl, setProbingUrl] = useState(false);
  const [probeFeedback, setProbeFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  const [scanningLan, setScanningLan] = useState(false);
  const [detectedServers, setDetectedServers] = useState<DetectedPcServer[]>([]);
  const [machineLanIps, setMachineLanIps] = useState<string[]>([]);
  const [geminiConfigured, setGeminiConfigured] = useState(false);

  const [testingAi, setTestingAi] = useState(false);
  const [testResult, setTestResult] = useState<{
    ok: boolean;
    message: string;
    latencyMs?: number;
  } | null>(null);
  const [showAdvancedAi, setShowAdvancedAi] = useState(false);

  // Automatic ping-pong server health check on mount and every 30 seconds
  const runHealthPing = useCallback(async () => {
    if (config.providerMode === 'gemini' || !config.baseUrl.trim()) {
      setPingState({ status: 'idle' });
      return;
    }
    setPingState((prev) => ({ ...prev, status: prev.status === 'idle' ? 'checking' : prev.status }));
    const res = await pingAiServer(config.baseUrl, 3500, config.apiKey);
    const nowTime = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
    if (res.reachable) {
      setPingState({ status: 'online', latencyMs: res.latencyMs, lastChecked: nowTime });
      if (Array.isArray(res.models) && res.models.length > 0) {
        setDiscoveredModels(res.models);
      }
    } else {
      setPingState({
        status: 'offline',
        latencyMs: res.latencyMs,
        error: res.error || 'Unreachable',
        lastChecked: nowTime,
      });
    }
  }, [config.baseUrl, config.apiKey, config.providerMode]);

  useEffect(() => {
    runHealthPing();
    const timer = window.setInterval(runHealthPing, 30_000);
    return () => window.clearInterval(timer);
  }, [runHealthPing]);

  const handleAutoDetectServers = useCallback(async () => {
    setScanningLan(true);
    try {
      const result = await autoDetectPcAiServers([config.baseUrl, config.customLocalUrl, config.lmStudioUrl, config.ollamaUrl]);
      setDetectedServers(result.servers);
      setMachineLanIps(result.machineLanIps);
      setGeminiConfigured(result.geminiConfigured);
    } finally {
      setScanningLan(false);
    }
  }, [config.baseUrl, config.customLocalUrl, config.lmStudioUrl, config.ollamaUrl]);

  useEffect(() => {
    handleAutoDetectServers();
  }, []);

  const handleSelectMode = (mode: AiProviderMode) => {
    const nextPreset: LocalServerPreset =
      mode === 'custom' && !isCloudPreset(config.preset)
        ? 'openrouter'
        : mode === 'local' && isCloudPreset(config.preset)
        ? 'llamacpp'
        : config.preset;
    const presetMeta = LOCAL_AI_PRESETS[nextPreset];
    const shouldSwitchUrl = nextPreset !== config.preset;
    onChangeConfig(
      normalizeClientAiConfig({
        ...config,
        providerMode: mode,
        preset: nextPreset,
        baseUrl: shouldSwitchUrl ? presetMeta.defaultUrl : config.baseUrl,
        model: shouldSwitchUrl ? presetMeta.defaultModel : config.model,
      })
    );
    setProbeFeedback(null);
    setTestResult(null);
  };

  const handleSelectPreset = (preset: LocalServerPreset) => {
    const meta = LOCAL_AI_PRESETS[preset];
    const nextMode: AiProviderMode =
      config.providerMode === 'gemini'
        ? meta.category === 'cloud'
          ? 'custom'
          : 'local'
        : meta.category === 'cloud'
        ? 'custom'
        : config.providerMode === 'auto'
        ? 'auto'
        : 'local';
    onChangeConfig(
      normalizeClientAiConfig({
        ...config,
        providerMode: nextMode,
        preset,
        baseUrl: meta.defaultUrl,
        model: meta.defaultModel === 'local-model' ? '' : meta.defaultModel,
      })
    );
    setDiscoveredModels([]);
    setProbeFeedback(null);
    setTestResult(null);
  };

  const handleProbeAndLoadModels = async () => {
    setProbingUrl(true);
    setProbeFeedback(null);
    try {
      const res = await discoverLocalModels(config);
      setDiscoveredModels(res.models);
      setPingState({
        status: 'online',
        latencyMs: 0,
        lastChecked: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }),
      });
      if (res.activeModel && (!config.model || config.model === 'local-model')) {
        onChangeConfig(normalizeClientAiConfig({ ...config, model: res.activeModel }), true);
      }
      setProbeFeedback({ ok: true, text: res.message });
    } catch (err: any) {
      setPingState({ status: 'offline', error: err?.message || 'Unreachable' });
      setProbeFeedback({ ok: false, text: err?.message || 'Could not reach server.' });
    } finally {
      setProbingUrl(false);
    }
  };

  const handleConnectDetectedServer = (srv: DetectedPcServer) => {
    const next = normalizeClientAiConfig({
      ...config,
      providerMode: 'local',
      preset: srv.preset,
      baseUrl: srv.baseUrl,
      model: srv.activeModel || srv.models[0] || '',
    });
    onChangeConfig(next);
    setDiscoveredModels(srv.models);
    setPingState({ status: 'online' });
    setProbeFeedback({ ok: true, text: `Connected to ${srv.label} at ${srv.baseUrl}` });
  };

  const handleTestRoundTrip = async () => {
    setTestingAi(true);
    setTestResult(null);
    try {
      const res = await testAiRoundTrip(config);
      setTestResult({
        ok: true,
        message: `${res.provider} (${res.model}): "${res.reply}"`,
        latencyMs: res.latencyMs,
      });
    } catch (err: any) {
      setTestResult({
        ok: false,
        message: err?.message || 'Test failed. Check your URL, API key, or running server.',
      });
    } finally {
      setTestingAi(false);
    }
  };

  // =========================================================================
  // 2. WRITING SKILLS STATE
  // =========================================================================
  const [editingSkill, setEditingSkill] = useState<WritingSkill | null>(null);
  const [bannedInput, setBannedInput] = useState('');
  const [savingSkill, setSavingSkill] = useState(false);

  const activeSkill = useMemo(
    () => writingSkills.find((s) => s.id === activeSkillId) || BUILTIN_WRITING_SKILLS[0],
    [writingSkills, activeSkillId]
  );

  const openNewSkillEditor = (template?: WritingSkill) => {
    const draft: WritingSkill = template
      ? {
          ...template,
          id: `custom_${Date.now()}`,
          name: `${template.name} (Custom)`,
          badge: 'Custom',
          isBuiltIn: false,
        }
      : {
          id: `custom_${Date.now()}`,
          name: '',
          tagline: '',
          badge: 'Custom',
          isBuiltIn: false,
          targetAudience: '',
          voiceAndCadence: '',
          structuralPlaybook: '',
          evidenceRules: '',
          bannedPhrases: [],
          styleSample: '',
        };
    setEditingSkill(draft);
    setBannedInput((draft.bannedPhrases || []).join(', '));
  };

  const openEditExistingSkill = (skill: WritingSkill) => {
    setEditingSkill({ ...skill });
    setBannedInput((skill.bannedPhrases || []).join(', '));
  };

  const handleSaveEditingSkill = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingSkill || !editingSkill.name.trim()) return;
    setSavingSkill(true);
    try {
      const cleanBanned = bannedInput
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      const saved: WritingSkill = {
        ...editingSkill,
        name: editingSkill.name.trim(),
        tagline: editingSkill.tagline.trim() || 'Custom editorial writing skill',
        badge: editingSkill.badge.trim() || 'Custom',
        bannedPhrases: cleanBanned,
        isBuiltIn: false,
      };
      await onSaveSkill(saved);
      setEditingSkill(null);
    } finally {
      setSavingSkill(false);
    }
  };

  // =========================================================================
  // 3. ONLINE STORES STATE (Amazon.in, Flipkart, Amazon.com, Best Buy, Walmart...)
  // =========================================================================
  const [storeQuery, setStoreQuery] = useState('');
  const [selectedStoreIds, setSelectedStoreIds] = useState<string[]>([]);
  const [storeSearching, setStoreSearching] = useState(false);
  const [storeError, setStoreError] = useState<string | null>(null);
  const [storeResults, setStoreResults] = useState<PinnedStoreProduct[]>([]);
  const [storesSearchedLabels, setStoresSearchedLabels] = useState<string[]>([]);

  const [directProductUrl, setDirectProductUrl] = useState('');
  const [extractingProduct, setExtractingProduct] = useState(false);
  const [showAffiliateSettings, setShowAffiliateSettings] = useState(false);

  const visibleStores = useMemo(() => {
    if (storeSettings.region === 'in') return DEFAULT_STORES.filter((s) => s.region === 'in');
    if (storeSettings.region === 'us') return DEFAULT_STORES.filter((s) => s.region === 'us');
    return DEFAULT_STORES;
  }, [storeSettings.region]);

  const toggleStoreFilter = (id: string) => {
    setSelectedStoreIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const handleSearchStores = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const q = storeQuery.trim();
    if (!q || storeSearching) return;
    setStoreSearching(true);
    setStoreError(null);
    try {
      const res = await fetch('/api/stores/search', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          query: q,
          storeIds: selectedStoreIds,
          region: storeSettings.region,
          maxResults: 12,
          affiliateTags: storeSettings.affiliateTags,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || 'Store search failed.');
      setStoreResults(Array.isArray(data?.report?.products) ? data.report.products : []);
      setStoresSearchedLabels(Array.isArray(data?.report?.storesSearched) ? data.report.storesSearched : []);
    } catch (err: any) {
      setStoreError(err?.message || 'Store search failed.');
    } finally {
      setStoreSearching(false);
    }
  };

  const handleExtractStoreUrl = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const u = directProductUrl.trim();
    if (!u || extractingProduct) return;
    setExtractingProduct(true);
    setStoreError(null);
    try {
      const res = await fetch('/api/stores/extract', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          url: u,
          affiliateTags: storeSettings.affiliateTags,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || 'Could not read product page.');
      if (data?.product) {
        const extracted: PinnedStoreProduct = data.product;
        setStoreResults((prev) => [extracted, ...prev.filter((p) => p.url !== extracted.url)]);
        setDirectProductUrl('');
      }
    } catch (err: any) {
      setStoreError(err?.message || 'Failed to extract product URL.');
    } finally {
      setExtractingProduct(false);
    }
  };

  const isProductPinned = (url: string) => pinnedProducts.some((p) => p.url === url);

  // =========================================================================
  // 4. WEB RESEARCH BROWSER STATE
  // =========================================================================
  const [browserMode, setBrowserMode] = useState<'agent' | 'search' | 'url'>('agent');
  const [browserInput, setBrowserInput] = useState('');
  const [isBrowsing, setIsBrowsing] = useState(false);
  const [browseError, setBrowseError] = useState<string | null>(null);
  const [browseLog, setBrowseLog] = useState<string[]>([]);
  const [browsedPages, setBrowsedPages] = useState<PinnedWebPage[]>([]);
  const [expandedPageUrl, setExpandedPageUrl] = useState<string | null>(null);

  const handleRunBrowser = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const input = browserInput.trim();
    if (!input || isBrowsing) return;
    setIsBrowsing(true);
    setBrowseError(null);
    try {
      if (browserMode === 'url') {
        const res = await fetch('/api/web/read-page', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ url: input }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Could not open that URL.');
        const page: PinnedWebPage = {
          title: data.page.title,
          url: data.page.url,
          domain: data.page.domain,
          snippet: data.page.snippet,
          content: data.page.content,
          wordCount: data.page.wordCount,
        };
        setBrowsedPages([page]);
        setBrowseLog([`Opened ${page.url} (${page.wordCount.toLocaleString()} words extracted)`]);
        setExpandedPageUrl(page.url);
      } else {
        const endpoint = browserMode === 'agent' ? '/api/web/agent-surf' : '/api/web/surf';
        const body =
          browserMode === 'agent'
            ? { topic: input, aiConfig: config }
            : { query: input, maxPages: 5 };
        const res = await fetch(endpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Web research failed.');
        const report = data.report;
        setBrowseLog(Array.isArray(report?.browseLog) ? report.browseLog : []);
        const pages: PinnedWebPage[] = (report?.pages || []).map((p: any) => ({
          title: p.title,
          url: p.url,
          domain: p.domain,
          snippet: p.snippet,
          content: p.content,
          wordCount: p.wordCount,
        }));
        setBrowsedPages(pages);
        setExpandedPageUrl(pages[0]?.url || null);
      }
    } catch (err: any) {
      setBrowseError(err?.message || 'Web research failed.');
    } finally {
      setIsBrowsing(false);
    }
  };

  const isPagePinned = (url: string) => pinnedPages.some((p) => p.url === url);

  // =========================================================================
  // RENDER
  // =========================================================================
  const subTabs: Array<{
    id: HubSubTab;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    badge?: string;
  }> = [
    { id: 'engine', label: 'AI Engine', icon: Cpu },
    { id: 'skills', label: 'Writing Skills', icon: Feather, badge: activeSkill.badge },
    {
      id: 'stores',
      label: 'Online Stores',
      icon: ShoppingBag,
      badge: pinnedProducts.length > 0 ? String(pinnedProducts.length) : undefined,
    },
    {
      id: 'browser',
      label: 'Web Research',
      icon: Globe,
      badge: pinnedPages.length > 0 ? String(pinnedPages.length) : undefined,
    },
  ];

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-8 space-y-6">
      {/* Clean Page Header + 4-Tab Switcher */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-[#202124] tracking-tight">AI, Writing Skills &amp; Research</h1>
          <p className="text-sm text-[#5f6368] mt-0.5">
            Connect any Custom or Local AI, customize writing skills, and pull real products from Amazon, Flipkart &amp; the web.
          </p>
        </div>

        <div className="inline-flex bg-[#f1f3f4] p-1 rounded-xl self-start sm:self-auto overflow-x-auto max-w-full">
          {subTabs.map((t) => {
            const Icon = t.icon;
            const active = subTab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setSubTab(t.id)}
                className={`h-9 px-3.5 rounded-lg text-xs sm:text-sm font-medium flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  active ? 'bg-white text-[#1a73e8] shadow-2xs font-semibold' : 'text-[#5f6368] hover:text-[#202124]'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span>{t.label}</span>
                {t.badge && (
                  <span className="text-[11px] font-mono text-[#174ea6] bg-[#e8f0fe] px-1.5 py-0.5 rounded">
                    {t.badge}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* ================================================================= */}
      {/* TAB 1: AI ENGINE (CUSTOM CLOUD API + LOCAL/LAN + GEMINI)          */}
      {/* ================================================================= */}
      {subTab === 'engine' && (
        <div className="space-y-5">
          {/* Mode Selector */}
          <div className="bg-white border border-[#e5e7eb] rounded-xl p-5 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold text-[#202124]">AI Provider Mode</h2>
                <p className="text-xs text-[#5f6368] mt-0.5">
                  Run offline with your PC/LAN model, connect any Custom OpenAI-compatible API, or use Gemini.
                </p>
              </div>
              <div className="inline-flex bg-[#f1f3f4] p-1 rounded-lg">
                {(
                  [
                    { id: 'auto', label: 'Auto' },
                    { id: 'local', label: 'Local / LAN' },
                    { id: 'custom', label: 'Custom AI API' },
                    { id: 'gemini', label: 'Gemini' },
                  ] as Array<{ id: AiProviderMode; label: string }>
                ).map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => handleSelectMode(m.id)}
                    className={`h-8 px-3 rounded-md text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                      config.providerMode === m.id
                        ? 'bg-white text-[#1a73e8] shadow-2xs font-semibold'
                        : 'text-[#5f6368] hover:text-[#202124]'
                    }`}
                  >
                    {m.label}
                  </button>
                ))}
              </div>
            </div>

            {config.providerMode === 'gemini' ? (
              <div className="p-4 bg-[#f8fafc] border border-[#e5e7eb] rounded-xl flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <Sparkles className="w-5 h-5 text-[#1a73e8]" />
                  <div>
                    <p className="text-sm font-semibold text-[#202124]">Google Gemini Cloud</p>
                    <p className="text-xs text-[#5f6368]">
                      {geminiConfigured
                        ? 'Server GEMINI_API_KEY is configured and ready.'
                        : 'Set GEMINI_API_KEY in .env or switch to Local / Custom AI API.'}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleTestRoundTrip}
                  disabled={testingAi}
                  className="h-11 px-4 bg-[#1a73e8] hover:bg-[#1557b0] text-white rounded-lg text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-60 min-w-[44px] min-h-[44px] flex items-center justify-center"
                >
                  {testingAi ? <Loader2 className="w-4 h-4 animate-spin" /> : <Zap className="w-4 h-4" />}
                  <span>Test Gemini</span>
                </button>
              </div>
            ) : (
              <>
                {/* Provider Presets */}
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-[11px] font-semibold uppercase tracking-wider text-[#5f6368] mr-1">
                      Local:
                    </span>
                    {LOCAL_PRESET_KEYS.map((key) => {
                      const active = config.preset === key;
                      return (
                        <button
                          key={key}
                          type="button"
                          onClick={() => handleSelectPreset(key)}
                          className={`h-8 px-3 rounded-lg text-xs font-medium border transition-colors cursor-pointer ${
                            active
                              ? 'bg-[#e8f0fe] border-[#1a73e8] text-[#174ea6] font-semibold'
                              : 'bg-white border-[#dadce0] text-[#3c4043] hover:bg-[#f8fafc]'
                          }`}
                        >
                          {LOCAL_AI_PRESETS[key].label}
                        </button>
                      );
                    })}
                    <span className="text-[#dadce0] mx-1">|</span>
                    <span className="text-[11px] font-semibold uppercase tracking-wider text-[#5f6368] mr-1">
                      Custom Cloud:
                    </span>
                    {CLOUD_PRESET_KEYS.map((key) => {
                      const active = config.preset === key;
                      return (
                        <button
                          key={key}
                          type="button"
                          onClick={() => handleSelectPreset(key)}
                          className={`h-8 px-3 rounded-lg text-xs font-medium border transition-colors cursor-pointer ${
                            active
                              ? 'bg-[#e8f0fe] border-[#1a73e8] text-[#174ea6] font-semibold'
                              : 'bg-white border-[#dadce0] text-[#3c4043] hover:bg-[#f8fafc]'
                          }`}
                        >
                          {LOCAL_AI_PRESETS[key].label}
                        </button>
                      );
                    })}
                  </div>
                  <p className="text-xs text-[#5f6368]">{LOCAL_AI_PRESETS[config.preset]?.hint}</p>
                </div>

                {/* Endpoint URL + Live Green/Red Health Badge + Model + API Key */}
                <div className="grid grid-cols-1 md:grid-cols-12 gap-4">
                  <div className="md:col-span-7 space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <label className="text-xs font-semibold text-[#3c4043]">
                        AI Server Base URL (LAN IP, Localhost, or HTTPS API)
                      </label>
                      {/* Automatic 30s Ping-Pong Connection Status Badge */}
                      <span
                        className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md text-[11px] font-medium font-mono tabular-nums ${
                          pingState.status === 'online'
                            ? 'bg-[#e6f4ea] text-[#137333]'
                            : pingState.status === 'offline'
                            ? 'bg-[#fce8e6] text-[#c5221f]'
                            : 'bg-[#f1f3f4] text-[#5f6368]'
                        }`}
                        title={
                          pingState.lastChecked
                            ? `Auto-checked every 30s · Last ping: ${pingState.lastChecked}`
                            : 'Checking server availability...'
                        }
                      >
                        <span
                          className={`w-2 h-2 rounded-full ${
                            pingState.status === 'online'
                              ? 'bg-[#137333]'
                              : pingState.status === 'offline'
                              ? 'bg-[#c5221f]'
                              : 'bg-[#80868b] animate-pulse'
                          }`}
                        />
                        {pingState.status === 'online'
                          ? `Reachable${pingState.latencyMs ? ` · ${pingState.latencyMs}ms` : ''}`
                          : pingState.status === 'offline'
                          ? 'Offline'
                          : 'Checking...'}
                      </span>
                    </div>
                    <div className="flex gap-2">
                      <input
                        type="text"
                        value={config.baseUrl}
                        onChange={(e) =>
                          onChangeConfig(normalizeClientAiConfig({ ...config, baseUrl: e.target.value }), true)
                        }
                        placeholder="http://10.105.195.89:8080 or https://openrouter.ai/api/v1"
                        className="flex-1 h-10 px-3 bg-white border border-[#dadce0] focus:border-[#1a73e8] rounded-lg text-sm font-mono text-[#202124] focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={handleProbeAndLoadModels}
                        disabled={probingUrl}
                        className="h-10 px-3.5 bg-[#f8fafc] hover:bg-[#f1f3f4] border border-[#dadce0] rounded-lg text-xs font-semibold text-[#202124] flex items-center gap-1.5 whitespace-nowrap cursor-pointer disabled:opacity-60"
                      >
                        {probingUrl ? <Loader2 className="w-4 h-4 animate-spin" /> : <RefreshCw className="w-4 h-4" />}
                        <span>Load Models</span>
                      </button>
                    </div>
                  </div>

                  <div className="md:col-span-5 space-y-1.5">
                    <label className="block text-xs font-semibold text-[#3c4043]">Model ID</label>
                    <input
                      type="text"
                      value={config.model}
                      onChange={(e) =>
                        onChangeConfig(normalizeClientAiConfig({ ...config, model: e.target.value }), true)
                      }
                      placeholder={LOCAL_AI_PRESETS[config.preset]?.defaultModel || 'Auto-detect loaded model'}
                      className="w-full h-10 px-3 bg-white border border-[#dadce0] focus:border-[#1a73e8] rounded-lg text-sm font-mono text-[#202124] focus:outline-none"
                    />
                  </div>
                </div>

                {/* Discovered Models Selector */}
                {discoveredModels.length > 0 && (
                  <div className="space-y-1.5">
                    <span className="text-xs font-medium text-[#5f6368]">
                      Available models ({discoveredModels.length}) — click to select:
                    </span>
                    <div className="flex flex-wrap gap-1.5 max-h-28 overflow-y-auto">
                      {discoveredModels.slice(0, 24).map((m) => (
                        <button
                          key={m}
                          type="button"
                          onClick={() => onChangeConfig(normalizeClientAiConfig({ ...config, model: m }), true)}
                          className={`px-2.5 py-1 rounded-md text-xs font-mono border cursor-pointer transition-colors ${
                            config.model === m
                              ? 'bg-[#e8f0fe] border-[#1a73e8] text-[#174ea6] font-semibold'
                              : 'bg-[#f8fafc] border-[#e5e7eb] text-[#3c4043] hover:bg-[#f1f3f4]'
                          }`}
                        >
                          {m}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {/* API Key Input (Highlighted for Cloud/Custom, available for any authenticated server) */}
                {(isCloudPreset(config.preset) || config.providerMode === 'custom' || showAdvancedAi) && (
                  <div className="space-y-1.5">
                    <label className="flex items-center gap-1.5 text-xs font-semibold text-[#3c4043]">
                      <KeyRound className="w-4 h-4 text-[#5f6368]" />
                      <span>
                        API Key{' '}
                        <span className="font-normal text-[#5f6368]">
                          (kept in session memory only — never written to disk)
                        </span>
                      </span>
                    </label>
                    <input
                      type="password"
                      value={config.apiKey === 'local' ? '' : config.apiKey}
                      onChange={(e) =>
                        onChangeConfig(
                          normalizeClientAiConfig({ ...config, apiKey: e.target.value.trim() || 'local' }),
                          true
                        )
                      }
                      placeholder={
                        LOCAL_AI_PRESETS[config.preset]?.needsApiKey
                          ? `Enter your ${LOCAL_AI_PRESETS[config.preset].label} API key (sk-...)`
                          : 'Optional for local servers'
                      }
                      className="w-full h-10 px-3 bg-white border border-[#dadce0] focus:border-[#1a73e8] rounded-lg text-sm font-mono text-[#202124] focus:outline-none"
                    />
                  </div>
                )}

                {/* Advanced Tuning Toggle */}
                <div className="pt-2 border-t border-[#f1f3f4] flex flex-wrap items-center justify-between gap-3">
                  <button
                    type="button"
                    onClick={() => setShowAdvancedAi((v) => !v)}
                    className="text-xs font-medium text-[#5f6368] hover:text-[#202124] flex items-center gap-1.5 cursor-pointer"
                  >
                    <SlidersHorizontal className="w-4 h-4" />
                    <span>{showAdvancedAi ? 'Hide' : 'Show'} Temperature, Max Tokens &amp; Custom System Prompt</span>
                  </button>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={runHealthPing}
                      className="h-11 px-3 bg-white hover:bg-[#f8fafc] border border-[#dadce0] rounded-lg text-xs font-medium text-[#3c4043] cursor-pointer min-w-[44px] min-h-[44px] flex items-center justify-center"
                    >
                      Ping Now
                    </button>
                    <button
                      type="button"
                      onClick={handleTestRoundTrip}
                      disabled={testingAi}
                      className="h-11 px-4 bg-[#1a73e8] hover:bg-[#1557b0] text-white rounded-lg text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-60 min-w-[44px] min-h-[44px] flex items-center justify-center"
                    >
                      {testingAi ? <Loader2 className="w-4 h-4 animate-spin" /> : <Zap className="w-4 h-4" />}
                      <span>Test AI Response</span>
                    </button>
                  </div>
                </div>

                {showAdvancedAi && (
                  <div className="p-4 bg-[#f8fafc] border border-[#e5e7eb] rounded-xl space-y-4">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div>
                        <div className="flex justify-between text-xs font-medium text-[#3c4043] mb-1">
                          <span>Temperature</span>
                          <span className="font-mono tabular-nums">{config.temperature.toFixed(2)}</span>
                        </div>
                        <input
                          type="range"
                          min={0}
                          max={1.2}
                          step={0.05}
                          value={config.temperature}
                          onChange={(e) =>
                            onChangeConfig(
                              normalizeClientAiConfig({ ...config, temperature: Number(e.target.value) }),
                              true
                            )
                          }
                          className="w-full accent-[#1a73e8]"
                        />
                      </div>
                      <div>
                        <div className="flex justify-between text-xs font-medium text-[#3c4043] mb-1">
                          <span>Max Output Tokens</span>
                          <span className="font-mono tabular-nums">{config.maxTokens}</span>
                        </div>
                        <input
                          type="range"
                          min={1024}
                          max={12288}
                          step={512}
                          value={config.maxTokens}
                          onChange={(e) =>
                            onChangeConfig(
                              normalizeClientAiConfig({ ...config, maxTokens: Number(e.target.value) }),
                              true
                            )
                          }
                          className="w-full accent-[#1a73e8]"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-[#3c4043] mb-1">
                        Global Custom AI Instructions (Optional — applied to all generations)
                      </label>
                      <textarea
                        rows={2}
                        value={config.customSystemPrompt || ''}
                        onChange={(e) =>
                          onChangeConfig(
                            normalizeClientAiConfig({ ...config, customSystemPrompt: e.target.value }),
                            true
                          )
                        }
                        placeholder="e.g. Always include Indian Rupee (₹) pricing when relevant, keep paragraphs under 3 sentences, write for product designers."
                        className="w-full p-2.5 bg-white border border-[#dadce0] focus:border-[#1a73e8] rounded-lg text-xs text-[#202124] focus:outline-none"
                      />
                    </div>
                  </div>
                )}

                {probeFeedback && (
                  <div
                    className={`px-3.5 py-2.5 rounded-lg text-xs flex items-center gap-2 border ${
                      probeFeedback.ok
                        ? 'bg-[#e6f4ea] border-[#a8dab5] text-[#137333]'
                        : 'bg-[#fce8e6] border-[#f6aea9] text-[#c5221f]'
                    }`}
                  >
                    {probeFeedback.ok ? <CheckCircle2 className="w-4 h-4 shrink-0" /> : <XCircle className="w-4 h-4 shrink-0" />}
                    <span>{probeFeedback.text}</span>
                  </div>
                )}
              </>
            )}

            {testResult && (
              <div
                className={`px-4 py-3 rounded-xl text-xs border flex items-start gap-2.5 ${
                  testResult.ok
                    ? 'bg-[#e6f4ea] border-[#a8dab5] text-[#137333]'
                    : 'bg-[#fce8e6] border-[#f6aea9] text-[#c5221f]'
                }`}
              >
                {testResult.ok ? <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" /> : <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />}
                <div className="min-w-0">
                  <p className="font-semibold">
                    {testResult.ok
                      ? `AI Connected (${testResult.latencyMs}ms)`
                      : 'AI Connection Test Failed'}
                  </p>
                  <p className="mt-0.5 break-words">{testResult.message}</p>
                </div>
              </div>
            )}
          </div>

          {/* Local & LAN Server Auto-Detector */}
          <div className="bg-white border border-[#e5e7eb] rounded-xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-semibold text-[#202124]">Auto-Detect Local &amp; LAN AI Servers</h3>
                <p className="text-xs text-[#5f6368] mt-0.5">
                  Scans localhost and your PC’s LAN IPv4 addresses across llama.cpp (:8080), LM Studio (:1234), Ollama (:11434), and :8000.
                </p>
              </div>
              <button
                type="button"
                onClick={handleAutoDetectServers}
                disabled={scanningLan}
                className="h-11 px-3.5 bg-white hover:bg-[#f8fafc] border border-[#dadce0] rounded-lg text-xs font-semibold text-[#202124] flex items-center gap-1.5 cursor-pointer disabled:opacity-60 min-w-[44px] min-h-[44px] flex items-center justify-center"
              >
                {scanningLan ? <Loader2 className="w-4 h-4 animate-spin" /> : <RefreshCw className="w-4 h-4" />}
                <span>Scan PC &amp; LAN</span>
              </button>
            </div>

            {machineLanIps.length > 0 && (
              <div className="text-xs text-[#5f6368] flex flex-wrap items-center gap-1.5">
                <span>Detected LAN IPs:</span>
                {machineLanIps.map((ip) => (
                  <button
                    key={ip}
                    type="button"
                    onClick={() =>
                      onChangeConfig(
                        normalizeClientAiConfig({
                          ...config,
                          providerMode: 'local',
                          preset: 'llamacpp',
                          baseUrl: `http://${ip}:8080`,
                        })
                      )
                    }
                    className="px-2 py-0.5 bg-[#f8fafc] hover:bg-[#e8f0fe] border border-[#e5e7eb] rounded font-mono text-[11px] text-[#202124] cursor-pointer"
                    title="Use this LAN IP with port 8080"
                  >
                    {ip}:8080
                  </button>
                ))}
              </div>
            )}

            {detectedServers.length > 0 ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {detectedServers.map((srv) => {
                  const isActive = config.baseUrl === srv.baseUrl && config.providerMode !== 'gemini';
                  return (
                    <div
                      key={srv.baseUrl}
                      className={`p-3.5 rounded-xl border flex items-center justify-between gap-3 ${
                        isActive ? 'bg-[#e8f0fe]/50 border-[#1a73e8]' : 'bg-[#f8fafc] border-[#e5e7eb]'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="w-2 h-2 rounded-full bg-[#137333] shrink-0" />
                          <span className="text-sm font-semibold text-[#202124] truncate">{srv.label}</span>
                        </div>
                        <p className="text-xs font-mono text-[#5f6368] truncate mt-0.5">{srv.baseUrl}</p>
                        {srv.activeModel && (
                          <p className="text-[11px] text-[#174ea6] font-mono truncate mt-0.5">{srv.activeModel}</p>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => handleConnectDetectedServer(srv)}
                        className={`h-8 px-3 rounded-lg text-xs font-semibold shrink-0 cursor-pointer ${
                          isActive
                            ? 'bg-[#137333] text-white'
                            : 'bg-white hover:bg-[#1a73e8] hover:text-white border border-[#dadce0] text-[#202124]'
                        }`}
                      >
                        {isActive ? 'Connected' : 'Connect'}
                      </button>
                    </div>
                  );
                })}
              </div>
            ) : (
              <p className="text-xs text-[#5f6368] bg-[#f8fafc] border border-[#e5e7eb] rounded-lg px-3.5 py-2.5">
                {scanningLan
                  ? 'Scanning local ports...'
                  : 'No local AI server detected right now. Start Ollama, LM Studio, or llama-server — or choose a Custom Cloud AI preset above.'}
              </p>
            )}
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* TAB 2: WRITING SKILLS ENGINE                                      */}
      {/* ================================================================= */}
      {subTab === 'skills' && (
        <div className="space-y-5">
          <div className="bg-white border border-[#e5e7eb] rounded-xl p-5 flex flex-wrap items-center justify-between gap-4">
            <div>
              <div className="flex items-center gap-2">
                <Feather className="w-4 h-4 text-[#1a73e8]" />
                <h2 className="text-base font-semibold text-[#202124]">Writing Skills Library</h2>
              </div>
              <p className="text-xs text-[#5f6368] mt-0.5">
                Active skill (<strong className="text-[#202124]">{activeSkill.name}</strong>) shapes Auto-Write, Section Edits, and 1-Click Polish with human cadence and strict anti-cliché rules.
              </p>
            </div>
            <button
              type="button"
              onClick={() => openNewSkillEditor()}
              className="h-11 px-4 bg-[#1a73e8] hover:bg-[#1557b0] text-white rounded-lg text-xs font-semibold flex items-center gap-1.5 cursor-pointer min-w-[44px] min-h-[44px] flex items-center justify-center"
            >
              <Plus className="w-4 h-4" />
              <span>Create Custom Skill</span>
            </button>
          </div>

          {/* Skill Editor Drawer/Card */}
          {editingSkill && (
            <form
              onSubmit={handleSaveEditingSkill}
              className="bg-white border-2 border-[#1a73e8] rounded-xl p-5 space-y-4 shadow-xs"
            >
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-[#202124]">
                  {editingSkill.name ? `Edit Skill: ${editingSkill.name}` : 'Create Custom Writing Skill'}
                </h3>
                <button
                  type="button"
                  onClick={() => setEditingSkill(null)}
                  className="text-xs font-medium text-[#5f6368] hover:text-[#202124] cursor-pointer"
                >
                  Cancel
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[#3c4043] mb-1">Skill Name *</label>
                  <input
                    type="text"
                    required
                    value={editingSkill.name}
                    onChange={(e) => setEditingSkill({ ...editingSkill, name: e.target.value })}
                    placeholder="e.g. Indian Tech Reviewer"
                    className="w-full h-9 px-3 border border-[#dadce0] rounded-lg text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#3c4043] mb-1">Short Badge</label>
                  <input
                    type="text"
                    value={editingSkill.badge}
                    onChange={(e) => setEditingSkill({ ...editingSkill, badge: e.target.value })}
                    placeholder="e.g. Tech / India"
                    className="w-full h-9 px-3 border border-[#dadce0] rounded-lg text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#3c4043] mb-1">Tagline</label>
                  <input
                    type="text"
                    value={editingSkill.tagline}
                    onChange={(e) => setEditingSkill({ ...editingSkill, tagline: e.target.value })}
                    placeholder="Punchy, price-conscious hardware reviews"
                    className="w-full h-9 px-3 border border-[#dadce0] rounded-lg text-sm"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#3c4043] mb-1">Target Audience</label>
                <input
                  type="text"
                  value={editingSkill.targetAudience}
                  onChange={(e) => setEditingSkill({ ...editingSkill, targetAudience: e.target.value })}
                  placeholder="Who is reading and what do they care about?"
                  className="w-full h-9 px-3 border border-[#dadce0] rounded-lg text-sm"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[#3c4043] mb-1">Voice &amp; Sentence Cadence</label>
                  <textarea
                    rows={3}
                    value={editingSkill.voiceAndCadence}
                    onChange={(e) => setEditingSkill({ ...editingSkill, voiceAndCadence: e.target.value })}
                    placeholder="Describe tone, rhythm, sentence length, and personality..."
                    className="w-full p-2.5 border border-[#dadce0] rounded-lg text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#3c4043] mb-1">Structural Playbook</label>
                  <textarea
                    rows={3}
                    value={editingSkill.structuralPlaybook}
                    onChange={(e) => setEditingSkill({ ...editingSkill, structuralPlaybook: e.target.value })}
                    placeholder="How openings, headings, comparisons, and verdicts should be structured..."
                    className="w-full p-2.5 border border-[#dadce0] rounded-lg text-xs"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[#3c4043] mb-1">Evidence &amp; Honesty Rules</label>
                  <textarea
                    rows={2}
                    value={editingSkill.evidenceRules}
                    onChange={(e) => setEditingSkill({ ...editingSkill, evidenceRules: e.target.value })}
                    placeholder="Factuality rules, price accuracy, honest drawbacks..."
                    className="w-full p-2.5 border border-[#dadce0] rounded-lg text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#3c4043] mb-1">
                    Extra Banned Phrases (comma-separated)
                  </label>
                  <textarea
                    rows={2}
                    value={bannedInput}
                    onChange={(e) => setBannedInput(e.target.value)}
                    placeholder="bang for the buck, must-have, best-in-class"
                    className="w-full p-2.5 border border-[#dadce0] rounded-lg text-xs"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-[#3c4043] mb-1">
                  Sample Paragraph (Optional — shows the AI your exact prose style)
                </label>
                <textarea
                  rows={2}
                  value={editingSkill.styleSample || ''}
                  onChange={(e) => setEditingSkill({ ...editingSkill, styleSample: e.target.value })}
                  placeholder="Paste 2-3 sentences written in your ideal voice..."
                  className="w-full p-2.5 border border-[#dadce0] rounded-lg text-xs"
                />
              </div>

              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setEditingSkill(null)}
                  className="h-11 px-3.5 bg-white border border-[#dadce0] rounded-lg text-xs font-medium text-[#3c4043] cursor-pointer min-w-[44px] min-h-[44px] flex items-center justify-center"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingSkill || !editingSkill.name.trim()}
                  className="h-11 px-4 bg-[#1a73e8] hover:bg-[#1557b0] text-white rounded-lg text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-60 min-w-[44px] min-h-[44px] flex items-center justify-center"
                >
                  {savingSkill ? <Loader2 className="w-4 h-4 animate-spin" /> : <Check className="w-4 h-4" />}
                  <span>Save &amp; Activate Skill</span>
                </button>
              </div>
            </form>
          )}

          {/* Skills Grid */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {writingSkills.map((skill) => {
              const isActive = skill.id === activeSkill.id;
              return (
                <div
                  key={skill.id}
                  className={`bg-white rounded-xl p-5 border flex flex-col justify-between gap-4 transition-colors ${
                    isActive ? 'border-[#1a73e8] ring-1 ring-[#1a73e8]/20' : 'border-[#e5e7eb]'
                  }`}
                >
                  <div className="space-y-2.5">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <span className="text-[11px] font-semibold uppercase tracking-wider text-[#1a73e8]">
                          {skill.badge}
                        </span>
                        <h3 className="text-base font-bold text-[#202124] mt-0.5">{skill.name}</h3>
                      </div>
                      {isActive && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#e6f4ea] text-[#137333] text-[11px] font-semibold shrink-0">
                          <CheckCircle2 className="w-3 h-3" />
                          <span>Active</span>
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-[#5f6368] leading-relaxed">{skill.tagline}</p>
                    <div className="text-xs text-[#3c4043] bg-[#f8fafc] border border-[#f1f3f4] rounded-lg p-3 space-y-1.5">
                      <p>
                        <strong className="text-[#202124]">Voice:</strong> {skill.voiceAndCadence.slice(0, 145)}
                        {skill.voiceAndCadence.length > 145 ? '…' : ''}
                      </p>
                      <p>
                        <strong className="text-[#202124]">Audience:</strong> {skill.targetAudience.slice(0, 110)}
                        {skill.targetAudience.length > 110 ? '…' : ''}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#f1f3f4]">
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => openNewSkillEditor(skill)}
                        className="h-8 px-2.5 text-xs font-medium text-[#5f6368] hover:text-[#202124] hover:bg-[#f1f3f4] rounded-lg flex items-center gap-1 cursor-pointer"
                        title="Duplicate & customize this skill"
                      >
                        <Copy className="w-4 h-4" />
                        <span>Customize</span>
                      </button>
                      {!skill.isBuiltIn && (
                        <>
                          <button
                            type="button"
                            onClick={() => openEditExistingSkill(skill)}
                            className="h-8 px-2.5 text-xs font-medium text-[#5f6368] hover:text-[#202124] hover:bg-[#f1f3f4] rounded-lg flex items-center gap-1 cursor-pointer"
                          >
                            <Edit3 className="w-4 h-4" />
                            <span>Edit</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => onDeleteSkill(skill.id)}
                            className="h-8 px-2 text-xs text-[#c5221f] hover:bg-[#fce8e6] rounded-lg cursor-pointer"
                            title="Delete custom skill"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </>
                      )}
                    </div>

                    <button
                      type="button"
                      onClick={() => onSelectSkill(skill.id)}
                      className={`h-8 px-3.5 rounded-lg text-xs font-semibold cursor-pointer transition-colors ${
                        isActive
                          ? 'bg-[#e8f0fe] text-[#174ea6]'
                          : 'bg-[#1a73e8] hover:bg-[#1557b0] text-white'
                      }`}
                    >
                      {isActive ? 'Using Skill' : 'Use Skill'}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* TAB 3: ONLINE STORES (AMAZON, FLIPKART, BEST BUY, CROMA, WALMART) */}
      {/* ================================================================= */}
      {subTab === 'stores' && (
        <div className="space-y-5">
          {/* Store Search + Direct URL Extractor Card */}
          <div className="bg-white border border-[#e5e7eb] rounded-xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold text-[#202124]">Online Store Product Search &amp; Import</h2>
                <p className="text-xs text-[#5f6368] mt-0.5">
                  Search live listings across Amazon, Flipkart, Croma, Best Buy &amp; Walmart — or paste any product URL to pull price, rating &amp; link.
                </p>
              </div>

              <div className="flex items-center gap-2">
                <div className="inline-flex bg-[#f1f3f4] p-0.5 rounded-lg">
                  {(
                    [
                      { id: 'all', label: 'All Stores' },
                      { id: 'in', label: 'India (Amazon.in & Flipkart)' },
                      { id: 'us', label: 'US / Global' },
                    ] as Array<{ id: StoreRegion; label: string }>
                  ).map((r) => (
                    <button
                      key={r.id}
                      type="button"
                      onClick={() => {
                        onUpdateStoreSettings({ ...storeSettings, region: r.id });
                        setSelectedStoreIds([]);
                      }}
                      className={`h-8 px-2.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                        storeSettings.region === r.id
                          ? 'bg-white text-[#1a73e8] shadow-2xs font-semibold'
                          : 'text-[#5f6368] hover:text-[#202124]'
                      }`}
                    >
                      {r.label}
                    </button>
                  ))}
                </div>

                <button
                  type="button"
                  onClick={() => setShowAffiliateSettings((v) => !v)}
                  className="h-11 px-3 bg-white hover:bg-[#f8fafc] border border-[#dadce0] rounded-lg text-xs font-medium text-[#3c4043] flex items-center gap-1.5 cursor-pointer min-w-[44px] min-h-[44px] flex items-center justify-center"
                >
                  <Tag className="w-4 h-4 text-[#1a73e8]" />
                  <span>Affiliate Tags</span>
                </button>
              </div>
            </div>

            {/* Store Filter Chips */}
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] font-semibold text-[#5f6368] mr-1">Stores:</span>
              {visibleStores.map((st) => {
                const active = selectedStoreIds.includes(st.id);
                return (
                  <button
                    key={st.id}
                    type="button"
                    onClick={() => toggleStoreFilter(st.id)}
                    className={`h-7 px-2.5 rounded-md text-xs font-medium border transition-colors cursor-pointer ${
                      active
                        ? 'bg-[#e8f0fe] border-[#1a73e8] text-[#174ea6] font-semibold'
                        : 'bg-[#f8fafc] border-[#e5e7eb] text-[#3c4043] hover:bg-[#f1f3f4]'
                    }`}
                  >
                    {st.name}
                  </button>
                );
              })}
              {selectedStoreIds.length > 0 && (
                <button
                  type="button"
                  onClick={() => setSelectedStoreIds([])}
                  className="text-xs text-[#1a73e8] hover:underline ml-1 cursor-pointer"
                >
                  Reset
                </button>
              )}
            </div>

            {/* Collapsible Affiliate Tags */}
            {showAffiliateSettings && (
              <div className="p-4 bg-[#f8fafc] border border-[#e5e7eb] rounded-xl grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-[#3c4043] mb-1">Amazon.in Associate Tag</label>
                  <input
                    type="text"
                    value={storeSettings.affiliateTags.amazonInTag || ''}
                    onChange={(e) =>
                      onUpdateStoreSettings({
                        ...storeSettings,
                        affiliateTags: { ...storeSettings.affiliateTags, amazonInTag: e.target.value },
                      })
                    }
                    placeholder="yourtag-21"
                    className="w-full h-9 px-3 bg-white border border-[#dadce0] rounded-lg text-xs font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#3c4043] mb-1">Amazon.com Associate Tag</label>
                  <input
                    type="text"
                    value={storeSettings.affiliateTags.amazonComTag || ''}
                    onChange={(e) =>
                      onUpdateStoreSettings({
                        ...storeSettings,
                        affiliateTags: { ...storeSettings.affiliateTags, amazonComTag: e.target.value },
                      })
                    }
                    placeholder="yourtag-20"
                    className="w-full h-9 px-3 bg-white border border-[#dadce0] rounded-lg text-xs font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-[#3c4043] mb-1">Flipkart Affiliate ID</label>
                  <input
                    type="text"
                    value={storeSettings.affiliateTags.flipkartAffId || ''}
                    onChange={(e) =>
                      onUpdateStoreSettings({
                        ...storeSettings,
                        affiliateTags: { ...storeSettings.affiliateTags, flipkartAffId: e.target.value },
                      })
                    }
                    placeholder="yourflipkartid"
                    className="w-full h-9 px-3 bg-white border border-[#dadce0] rounded-lg text-xs font-mono"
                  />
                </div>
              </div>
            )}

            {/* Search Bar + Direct Product URL Import */}
            <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
              <form onSubmit={handleSearchStores} className="md:col-span-7 flex gap-2">
                <div className="relative flex-1">
                  <Search className="w-4 h-4 text-[#80868b] absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={storeQuery}
                    onChange={(e) => setStoreQuery(e.target.value)}
                    placeholder="Search Amazon & Flipkart (e.g. Sony WH-1000XM5, mechanical keyboard)"
                    className="w-full h-10 pl-9 pr-3 bg-white border border-[#dadce0] focus:border-[#1a73e8] rounded-lg text-sm text-[#202124] focus:outline-none"
                  />
                </div>
                <button
                  type="submit"
                  disabled={!storeQuery.trim() || storeSearching}
                  className="h-10 px-4 bg-[#1a73e8] hover:bg-[#1557b0] disabled:bg-[#dadce0] text-white rounded-lg text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                >
                  {storeSearching ? <Loader2 className="w-4 h-4 animate-spin" /> : <ShoppingBag className="w-4 h-4" />}
                  <span>Search Stores</span>
                </button>
              </form>

              <form onSubmit={handleExtractStoreUrl} className="md:col-span-5 flex gap-2">
                <div className="relative flex-1">
                  <Link2 className="w-4 h-4 text-[#80868b] absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="url"
                    value={directProductUrl}
                    onChange={(e) => setDirectProductUrl(e.target.value)}
                    placeholder="Paste Amazon / Flipkart URL..."
                    className="w-full h-10 pl-9 pr-3 bg-white border border-[#dadce0] focus:border-[#1a73e8] rounded-lg text-xs font-mono text-[#202124] focus:outline-none"
                  />
                </div>
                <button
                  type="submit"
                  disabled={!directProductUrl.trim() || extractingProduct}
                  className="h-10 px-3.5 bg-[#f8fafc] hover:bg-[#f1f3f4] border border-[#dadce0] rounded-lg text-xs font-semibold text-[#202124] flex items-center gap-1.5 whitespace-nowrap cursor-pointer disabled:opacity-50"
                >
                  {extractingProduct ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />}
                  <span>Import URL</span>
                </button>
              </form>
            </div>

            {storeError && (
              <div className="px-3.5 py-2.5 bg-[#fce8e6] border border-[#f6aea9] rounded-lg text-xs text-[#c5221f] flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{storeError}</span>
              </div>
            )}
          </div>

          {/* Pinned Products Strip */}
          {pinnedProducts.length > 0 && (
            <div className="bg-[#e8f0fe]/60 border border-[#1a73e8]/30 rounded-xl p-4 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-xs font-bold text-[#174ea6]">
                  <Pin className="w-4 h-4" />
                  <span>Pinned Store Products for Auto-Write ({pinnedProducts.length}/6)</span>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    onSendToAutoWrite(
                      pinnedProducts.length === 1
                        ? `${pinnedProducts[0].title} Review`
                        : `Best ${storeQuery || pinnedProducts[0].title.split(' ').slice(0, 3).join(' ')} Buying Guide`
                    )
                  }
                  className="h-8 px-3 bg-[#1a73e8] hover:bg-[#1557b0] text-white rounded-lg text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                >
                  <Sparkles className="w-4 h-4" />
                  <span>Write Article with Pinned Products</span>
                </button>
              </div>
              <div className="flex flex-wrap gap-2">
                {pinnedProducts.map((p) => (
                  <span
                    key={p.url}
                    className="inline-flex items-center gap-2 px-2.5 py-1 bg-white border border-[#dadce0] rounded-lg text-xs text-[#202124] max-w-[280px]"
                  >
                    <span className="text-[10px] font-bold uppercase text-[#1a73e8] shrink-0">{p.storeName}</span>
                    <span className="truncate">{p.title}</span>
                    {p.price && <span className="font-mono font-semibold shrink-0">{p.price}</span>}
                    <button
                      type="button"
                      onClick={() => onRemovePinnedProduct(p.url)}
                      className="text-[#5f6368] hover:text-[#c5221f] cursor-pointer"
                      aria-label={`Unpin ${p.title}`}
                    >
                      ×
                    </button>
                  </span>
                ))}
              </div>
            </div>
          )}

          {/* Store Results Grid */}
          {storeResults.length > 0 && (
            <div className="space-y-3">
              <div className="flex items-center justify-between text-xs text-[#5f6368]">
                <span>
                  Found <strong className="text-[#202124]">{storeResults.length}</strong> live product listings
                  {storesSearchedLabels.length > 0 ? ` across ${storesSearchedLabels.join(', ')}` : ''}
                </span>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                {storeResults.map((prod) => {
                  const pinned = isProductPinned(prod.url);
                  return (
                    <div
                      key={prod.url}
                      className={`bg-white rounded-xl p-4 border flex flex-col justify-between gap-3 ${
                        pinned ? 'border-[#1a73e8] bg-[#e8f0fe]/15' : 'border-[#e5e7eb]'
                      }`}
                    >
                      <div className="flex gap-3">
                        {isSafeHttpUrl(prod.imageUrl) && (
                          <img
                            src={prod.imageUrl}
                            alt={prod.title}
                            className="w-16 h-16 rounded-lg object-contain bg-[#f8fafc] border border-[#f1f3f4] shrink-0 p-1"
                          />
                        )}
                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[11px] font-semibold text-[#1a73e8] uppercase tracking-wider">
                              {prod.storeName}
                            </span>
                            <div className="flex items-center gap-2 shrink-0">
                              {prod.rating && (
                                <span className="inline-flex items-center gap-0.5 text-xs font-mono text-[#b06000]">
                                  <Star className="w-3 h-3 fill-current" />
                                  {prod.rating}
                                </span>
                              )}
                              {prod.price && (
                                <span className="text-sm font-bold font-mono tabular-nums text-[#202124]">
                                  {prod.price}
                                </span>
                              )}
                            </div>
                          </div>
                          <h4 className="text-sm font-semibold text-[#202124] leading-snug line-clamp-2">
                            {prod.title}
                          </h4>
                          {prod.snippet && (
                            <p className="text-xs text-[#5f6368] line-clamp-2 leading-relaxed">{prod.snippet}</p>
                          )}
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#f1f3f4]">
                        {isSafeHttpUrl(prod.affiliateUrl || prod.url) && (
                          <a
                            href={prod.affiliateUrl || prod.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-xs font-medium text-[#1a73e8] hover:underline"
                          >
                            <span>View on {prod.storeName}</span>
                            <ExternalLink className="w-3 h-3" />
                          </a>
                        )}
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => onInsertProductToEditor(prod)}
                            className="h-8 px-2.5 bg-white hover:bg-[#f8fafc] border border-[#dadce0] rounded-lg text-xs font-medium text-[#3c4043] cursor-pointer"
                          >
                            + Editor
                          </button>
                          <button
                            type="button"
                            onClick={() => onTogglePinProduct(prod)}
                            className={`h-8 px-2.5 rounded-lg text-xs font-semibold flex items-center gap-1 cursor-pointer ${
                              pinned
                                ? 'bg-[#1a73e8] text-white'
                                : 'bg-[#f8fafc] hover:bg-[#e8f0fe] text-[#174ea6] border border-[#dadce0]'
                            }`}
                          >
                            {pinned ? <PinOff className="w-4 h-4" /> : <Pin className="w-4 h-4" />}
                            <span>{pinned ? 'Pinned' : 'Pin'}</span>
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}

      {/* ================================================================= */}
      {/* TAB 4: WEB RESEARCH BROWSER                                       */}
      {/* ================================================================= */}
      {subTab === 'browser' && (
        <div className="space-y-5">
          <div className="bg-white border border-[#e5e7eb] rounded-xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold text-[#202124]">Live Web Research Browser</h2>
                <p className="text-xs text-[#5f6368] mt-0.5">
                  Search the live web or read any public webpage, then pin verified pages straight into your AI’s Auto-Write context.
                </p>
              </div>
              <div className="inline-flex bg-[#f1f3f4] p-0.5 rounded-lg">
                {(
                  [
                    { id: 'agent', label: 'AI Research' },
                    { id: 'search', label: 'Web Search' },
                    { id: 'url', label: 'Read URL' },
                  ] as const
                ).map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setBrowserMode(m.id)}
                    className={`h-8 px-3 rounded-md text-xs font-medium transition-colors cursor-pointer ${
                      browserMode === m.id
                        ? 'bg-white text-[#1a73e8] shadow-2xs font-semibold'
                        : 'text-[#5f6368] hover:text-[#202124]'
                    }`}
                  >
                    {m.label}
                  </button>
                ))}
              </div>
            </div>

            <form onSubmit={handleRunBrowser} className="flex gap-2">
              <div className="relative flex-1">
                <Search className="w-4 h-4 text-[#80868b] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={browserInput}
                  onChange={(e) => setBrowserInput(e.target.value)}
                  placeholder={
                    browserMode === 'url'
                      ? 'https://example.com/article-to-read'
                      : 'Enter any topic or question to research on the live web...'
                  }
                  className="w-full h-10 pl-9 pr-3 bg-white border border-[#dadce0] focus:border-[#1a73e8] rounded-lg text-sm text-[#202124] focus:outline-none"
                />
              </div>
              <button
                type="submit"
                disabled={!browserInput.trim() || isBrowsing}
                className="h-10 px-4 bg-[#1a73e8] hover:bg-[#1557b0] disabled:bg-[#dadce0] text-white rounded-lg text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
              >
                {isBrowsing ? <Loader2 className="w-4 h-4 animate-spin" /> : <Globe className="w-4 h-4" />}
                <span>{browserMode === 'url' ? 'Read Page' : 'Surf Web'}</span>
              </button>
            </form>

            {browseError && (
              <div className="px-3.5 py-2.5 bg-[#fce8e6] border border-[#f6aea9] rounded-lg text-xs text-[#c5221f] flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{browseError}</span>
              </div>
            )}

            {browseLog.length > 0 && (
              <ul className="text-xs text-[#5f6368] bg-[#f8fafc] border border-[#e5e7eb] rounded-lg px-3.5 py-2.5 space-y-1">
                {browseLog.slice(0, 6).map((line, idx) => (
                  <li key={idx} className="truncate">
                    • {line}
                  </li>
                ))}
              </ul>
            )}
          </div>

          {/* Pinned Web Pages Bar */}
          {pinnedPages.length > 0 && (
            <div className="bg-[#e8f0fe]/60 border border-[#1a73e8]/30 rounded-xl p-4 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[#174ea6]">
                  <Pin className="w-4 h-4" />
                  <span>Pinned Research Pages ({pinnedPages.length}/5)</span>
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={onClearPinnedPages}
                    className="text-xs text-[#5f6368] hover:text-[#202124] cursor-pointer"
                  >
                    Clear
                  </button>
                  <button
                    type="button"
                    onClick={() => onSendToAutoWrite(browserInput || pinnedPages[0]?.title)}
                    className="h-8 px-3 bg-[#1a73e8] hover:bg-[#1557b0] text-white rounded-lg text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                  >
                    <Sparkles className="w-4 h-4" />
                    <span>Write Article from Pinned</span>
                  </button>
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                {pinnedPages.map((p) => (
                  <span
                    key={p.url}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-white border border-[#dadce0] rounded-lg text-xs text-[#202124] max-w-[260px]"
                  >
                    <span className="truncate">{p.title || p.domain}</span>
                    <button
                      type="button"
                      onClick={() => onRemovePinnedPage(p.url)}
                      className="text-[#5f6368] hover:text-[#c5221f] cursor-pointer"
                    >
                      ×
                    </button>
                  </span>
                ))}
              </div>
            </div>
          )}

          {/* Browsed Pages List */}
          {browsedPages.length > 0 && (
            <div className="space-y-3">
              {browsedPages.map((page) => {
                const pinned = isPagePinned(page.url);
                const expanded = expandedPageUrl === page.url;
                return (
                  <div
                    key={page.url}
                    className={`bg-white border rounded-xl p-4 space-y-2.5 ${
                      pinned ? 'border-[#1a73e8]' : 'border-[#e5e7eb]'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 text-xs text-[#5f6368]">
                          <span className="font-mono">{page.domain}</span>
                          <span>·</span>
                          <span className="font-mono tabular-nums">{page.wordCount.toLocaleString()} words</span>
                        </div>
                        <h4 className="text-sm font-semibold text-[#202124] mt-0.5">{page.title}</h4>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        {isSafeHttpUrl(page.url) && (
                          <a
                            href={page.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="h-8 px-2.5 bg-white hover:bg-[#f8fafc] border border-[#dadce0] rounded-lg text-xs font-medium text-[#3c4043] flex items-center gap-1"
                          >
                            <span>Open</span>
                            <ExternalLink className="w-3 h-3" />
                          </a>
                        )}
                        <button
                          type="button"
                          onClick={() => onTogglePinPage(page)}
                          className={`h-8 px-2.5 rounded-lg text-xs font-semibold flex items-center gap-1 cursor-pointer ${
                            pinned
                              ? 'bg-[#1a73e8] text-white'
                              : 'bg-[#f8fafc] hover:bg-[#e8f0fe] text-[#174ea6] border border-[#dadce0]'
                          }`}
                        >
                          {pinned ? <PinOff className="w-4 h-4" /> : <Pin className="w-4 h-4" />}
                          <span>{pinned ? 'Pinned' : 'Pin'}</span>
                        </button>
                      </div>
                    </div>

                    {page.snippet && <p className="text-xs text-[#5f6368] leading-relaxed">{page.snippet}</p>}

                    {page.content && (
                      <div>
                        <button
                          type="button"
                          onClick={() => setExpandedPageUrl(expanded ? null : page.url)}
                          className="text-xs font-medium text-[#1a73e8] hover:underline cursor-pointer"
                        >
                          {expanded ? 'Hide extracted text' : 'Preview extracted text'}
                        </button>
                        {expanded && (
                          <div className="mt-2 p-3 bg-[#f8fafc] border border-[#e5e7eb] rounded-lg text-xs text-[#3c4043] leading-relaxed max-h-52 overflow-y-auto whitespace-pre-wrap">
                            {page.content.slice(0, 2600)}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
