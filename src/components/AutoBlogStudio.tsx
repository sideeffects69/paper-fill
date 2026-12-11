import React, { useState, useEffect, useMemo } from 'react';
import {
  Search,
  Sparkles,
  CheckCircle2,
  Loader2,
  ArrowRight,
  ExternalLink,
  Download,
  FileEdit,
  ShieldCheck,
  SlidersHorizontal,
  RotateCcw,
  AlertCircle,
  Globe,
  ShoppingBag,
  BookOpen,
  Cpu,
  Pin,
  Feather,
} from 'lucide-react';
import { ArticleData } from '../types';
import { getCuratedImage } from '../utils/imageDatabase';
import {
  type ClientAiConfig,
  type PinnedStoreProduct,
  type StoreResearchSettings,
  formatActiveAiLabel,
  toServerAiPayload,
} from '../utils/localAiConfig';
import type { PinnedWebPage } from './LocalAiWebHub';
import type { WritingSkill } from '../utils/writingSkills';

export interface DiscoveredProduct {
  id: string;
  name: string;
  brand: string;
  award: string;
  price: string;
  bestFor: string;
  keySpecs: string;
  pros: string[];
  cons: string[];
  verdict: string;
  productUrl: string;
}

export interface AutoBlogResearchDossier {
  topic: string;
  detectedType: string;
  detectedLabel: string;
  detectionReason: string;
  includesProducts: boolean;
  primaryKeyword: string;
  secondaryKeywords: string[];
  searchIntent: 'commercial' | 'informational' | 'transactional' | 'navigational';
  category: string;
  targetAudience: string;
  editorialAngle: string;
  keyFindings: string[];
  buyingCriteria: string[];
  peopleAlsoAsk: string[];
  products: DiscoveredProduct[];
}

interface CrawledPageSummary {
  title: string;
  url: string;
  domain: string;
  wordCount: number;
  fetchedOk: boolean;
}

interface AutoBlogStudioProps {
  prefillTopic?: string;
  onConsumePrefill?: () => void;
  aiConfig: ClientAiConfig;
  writingSkills: WritingSkill[];
  activeSkillId: string;
  onSelectSkill: (id: string) => void;
  storeSettings: StoreResearchSettings;
  pinnedProducts: PinnedStoreProduct[];
  onRemovePinnedProduct: (url: string) => void;
  onClearPinnedProducts: () => void;
  pinnedPages: PinnedWebPage[];
  onRemovePinnedPage: (url: string) => void;
  onClearPinnedPages: () => void;
  onOpenEngineSettings: () => void;
  onOpenSkills: () => void;
  onOpenStores: () => void;
  onOpenWebBrowser: () => void;
  onArticleGenerated: (article: ArticleData, summaryMessage: string) => void;
  onOpenEditor: () => void;
  onOpenSeoAudit: () => void;
  onDownloadHtml: () => void;
}

const EXAMPLE_TOPICS = [
  'Best noise-canceling headphones under ₹20,000 in India',
  'How to build a daily deep work routine that actually sticks',
  'Sony WH-1000XM5 vs Bose QuietComfort Ultra: honest comparison',
  'Why morning sunlight improves sleep and focus (science explained)',
  'Best ergonomic office chairs under $500 for long workdays',
];

type FormatChoice =
  | 'auto'
  | 'product_roundup'
  | 'single_review'
  | 'comparison'
  | 'howto_tutorial'
  | 'explainer_guide'
  | 'listicle_ideas'
  | 'news_analysis';

type PipelineStage = 'idle' | 'researching' | 'writing' | 'complete' | 'error';

const isSafeHttpUrl = (url?: string): boolean => Boolean(url && /^https?:\/\//i.test(url.trim()));

export const AutoBlogStudio: React.FC<AutoBlogStudioProps> = ({
  prefillTopic,
  onConsumePrefill,
  aiConfig,
  writingSkills,
  activeSkillId,
  onSelectSkill,
  storeSettings,
  pinnedProducts,
  onRemovePinnedProduct,
  onClearPinnedProducts,
  pinnedPages,
  onRemovePinnedPage,
  onClearPinnedPages,
  onOpenEngineSettings,
  onOpenSkills,
  onOpenStores,
  onOpenWebBrowser,
  onArticleGenerated,
  onOpenEditor,
  onOpenSeoAudit,
  onDownloadHtml,
}) => {
  const [topic, setTopic] = useState('');
  const [contentStyle, setContentStyle] = useState<FormatChoice>('auto');
  const [productCount, setProductCount] = useState<number>(4);
  const [enableWebSurf, setEnableWebSurf] = useState<boolean>(true);
  const [enableStoreSearch, setEnableStoreSearch] = useState<boolean>(storeSettings.enableAutoStoreResearch);
  const [referenceUrlsText, setReferenceUrlsText] = useState('');
  const [customNotes, setCustomNotes] = useState('');
  const [showOptions, setShowOptions] = useState(false);

  const [stage, setStage] = useState<PipelineStage>('idle');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [research, setResearch] = useState<AutoBlogResearchDossier | null>(null);
  const [sources, setSources] = useState<Array<{ title: string; uri: string }>>([]);
  const [pagesRead, setPagesRead] = useState<CrawledPageSummary[]>([]);
  const [browseLog, setBrowseLog] = useState<string[]>([]);
  const [engineInfo, setEngineInfo] = useState<{ provider?: string; model?: string; searchBackend?: string } | null>(null);
  const [generatedArticle, setGeneratedArticle] = useState<ArticleData | null>(null);
  const [generatedWordCount, setGeneratedWordCount] = useState<number>(0);
  const [editorialSummary, setEditorialSummary] = useState<{
    geoHook?: string;
    seoHighlights?: string[];
  } | null>(null);

  const activeSkill = useMemo(
    () => writingSkills.find((s) => s.id === activeSkillId) || writingSkills[0],
    [writingSkills, activeSkillId]
  );

  useEffect(() => {
    if (prefillTopic && prefillTopic.trim()) {
      setTopic(prefillTopic.trim());
      setStage('idle');
      setErrorMessage(null);
      onConsumePrefill?.();
    }
  }, [prefillTopic, onConsumePrefill]);

  const runAutonomousPipeline = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const cleanTopic = topic.trim();
    if (!cleanTopic || stage === 'researching' || stage === 'writing') return;

    const referenceUrls = referenceUrlsText
      .split(/[\n,]+/)
      .map((s) => s.trim())
      .filter((s) => /^https?:\/\//i.test(s))
      .slice(0, 3);

    setStage('researching');
    setErrorMessage(null);
    setResearch(null);
    setSources([]);
    setPagesRead([]);
    setBrowseLog([]);
    setEngineInfo(null);
    setGeneratedArticle(null);
    setEditorialSummary(null);

    const serverAiConfig = toServerAiPayload(aiConfig);

    try {
      // Stage 1: Live Web Surfing + Online Store Listings + Auto Format Detection
      const researchRes = await fetch('/api/auto-blog/research', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          topic: cleanTopic,
          productCount,
          contentStyle,
          customNotes,
          referenceUrls,
          pinnedPages,
          pinnedProducts,
          enableWebSurf,
          enableStoreSearch,
          storeRegion: storeSettings.region,
          affiliateTags: storeSettings.affiliateTags,
          writingSkill: activeSkill,
          aiConfig: serverAiConfig,
        }),
      });
      const researchData = await researchRes.json();
      if (!researchRes.ok) {
        throw new Error(researchData.error || 'Web research failed. Please try again.');
      }

      const dossier: AutoBlogResearchDossier = researchData.research;
      const webSources: Array<{ title: string; uri: string }> = Array.isArray(researchData.sources)
        ? researchData.sources
        : [];
      const crawledPages: CrawledPageSummary[] = Array.isArray(researchData.pagesRead)
        ? researchData.pagesRead
        : [];
      const liveLog: string[] = Array.isArray(researchData.browseLog) ? researchData.browseLog : [];

      setResearch(dossier);
      setSources(webSources);
      setPagesRead(crawledPages);
      setBrowseLog(liveLog);
      setEngineInfo(researchData.engine || null);
      setStage('writing');

      // Stage 2: Human-Voice Editorial Writing shaped by the Active Writing Skill
      const writeRes = await fetch('/api/auto-blog/write', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          topic: cleanTopic,
          research: dossier,
          tone: 'conversational_expert',
          targetWordCount: dossier.detectedType === 'explainer_guide' ? 2000 : 1700,
          writingSkill: activeSkill,
          aiConfig: serverAiConfig,
        }),
      });
      const writeData = await writeRes.json();
      if (!writeRes.ok) {
        throw new Error(writeData.error || 'Article writing failed. Please try again.');
      }

      const rawArticle: ArticleData = writeData.article;
      const heroImg = getCuratedImage(rawArticle.title, rawArticle.category);
      const enrichedArticle: ArticleData = {
        ...rawArticle,
        featuredImageUrl: rawArticle.featuredImageUrl || heroImg.url,
        sections: (rawArticle.sections || []).map((sec) => {
          if (sec.type === 'product_pick' && !sec.productImageUrl) {
            const matchedPinned = pinnedProducts.find(
              (pp) =>
                pp.imageUrl &&
                sec.productName &&
                (pp.title.toLowerCase().includes(sec.productName.toLowerCase()) ||
                  sec.productName.toLowerCase().includes(pp.title.toLowerCase().slice(0, 18)))
            );
            const fallbackImg = getCuratedImage(sec.productName || rawArticle.title, rawArticle.category).url;
            return {
              ...sec,
              productImageUrl: matchedPinned?.imageUrl || fallbackImg,
            };
          }
          return sec;
        }),
      };

      setGeneratedArticle(enrichedArticle);
      setGeneratedWordCount(Number(writeData.wordCount) || 0);
      setEditorialSummary(writeData.editorialSummary || null);
      if (writeData.engine) {
        setEngineInfo((prev) => ({ ...prev, ...writeData.engine }));
      }
      setStage('complete');

      onArticleGenerated(
        enrichedArticle,
        `Drafted "${enrichedArticle.title}" using ${activeSkill?.name || 'Editorial Skill'}`
      );
    } catch (err: any) {
      setErrorMessage(err?.message || 'Something went wrong while generating your article.');
      setStage('error');
    }
  };

  const handleReset = () => {
    setStage('idle');
    setErrorMessage(null);
    setResearch(null);
    setSources([]);
    setPagesRead([]);
    setBrowseLog([]);
    setEngineInfo(null);
    setGeneratedArticle(null);
    setEditorialSummary(null);
  };

  const isRunning = stage === 'researching' || stage === 'writing';
  const activeEngineLabel = formatActiveAiLabel(aiConfig);

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 py-10 sm:py-14">
      {/* Calm Centered Editorial Prompt Hero */}
      <div className="max-w-3xl mx-auto text-center mb-8">
        <h1 className="text-3xl sm:text-4xl font-bold text-[#202124] tracking-tight leading-tight">
          What do you want to write about?
        </h1>
        <p className="mt-3 text-base text-[#5f6368] max-w-2xl mx-auto leading-relaxed">
          Enter any topic. Your AI surfs the live web, checks Amazon &amp; Flipkart listings when relevant, and writes in your selected Writing Skill.
        </p>
      </div>

      {/* Pinned Online Store Products Strip */}
      {pinnedProducts.length > 0 && (
        <div className="max-w-3xl mx-auto mb-3 bg-[#e6f4ea]/70 border border-[#a8dab5] rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-1.5 min-w-0">
            <span className="inline-flex items-center gap-1 text-xs font-bold text-[#137333] mr-1">
              <ShoppingBag className="w-4 h-4" />
              <span>Pinned Store Products ({pinnedProducts.length}):</span>
            </span>
            {pinnedProducts.map((p) => (
              <span
                key={p.url}
                className="inline-flex items-center gap-1.5 px-2 py-0.5 bg-white border border-[#ceead6] rounded-md text-xs text-[#202124] max-w-[230px]"
              >
                <span className="text-[10px] font-bold text-[#137333] uppercase shrink-0">{p.storeName}</span>
                <span className="truncate">{p.title}</span>
                <button
                  type="button"
                  onClick={() => onRemovePinnedProduct(p.url)}
                  className="text-[#5f6368] hover:text-[#c5221f] cursor-pointer min-w-[44px] min-h-[44px] flex items-center justify-center p-2 rounded-lg transition-colors"
                  aria-label={`Remove ${p.title}`}
                >
                  <span className="text-lg leading-none">×</span>
                </button>
              </span>
            ))}
          </div>
          <div className="flex items-center gap-2 shrink-0 text-xs">
            <button
              type="button"
              onClick={onOpenStores}
              className="font-semibold text-[#137333] hover:underline cursor-pointer"
            >
              Add more
            </button>
            <span className="text-[#bdc1c6]">·</span>
            <button
              type="button"
              onClick={onClearPinnedProducts}
              className="text-[#5f6368] hover:text-[#202124] cursor-pointer"
            >
              Clear
            </button>
          </div>
        </div>
      )}

      {/* Pinned Web Browser Pages Strip */}
      {pinnedPages.length > 0 && (
        <div className="max-w-3xl mx-auto mb-4 bg-[#e8f0fe]/60 border border-[#1a73e8]/30 rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-1.5 min-w-0">
            <span className="inline-flex items-center gap-1 text-xs font-bold text-[#174ea6] mr-1">
              <Pin className="w-4 h-4" />
              <span>Pinned Web Pages ({pinnedPages.length}):</span>
            </span>
            {pinnedPages.map((p) => (
              <span
                key={p.url}
                className="inline-flex items-center gap-1 px-2 py-0.5 bg-white border border-[#dadce0] rounded-md text-xs text-[#202124] max-w-[200px]"
              >
                <span className="truncate">{p.title || p.domain}</span>
                <button
                  type="button"
                  onClick={() => onRemovePinnedPage(p.url)}
                  className="text-[#5f6368] hover:text-[#c5221f] cursor-pointer"
                  aria-label={`Remove ${p.title}`}
                >
                  ×
                </button>
              </span>
            ))}
          </div>
          <div className="flex items-center gap-2 shrink-0 text-xs">
            <button
              type="button"
              onClick={onOpenWebBrowser}
              className="font-semibold text-[#1a73e8] hover:underline cursor-pointer"
            >
              Browse more
            </button>
            <span className="text-[#bdc1c6]">·</span>
            <button
              type="button"
              onClick={onClearPinnedPages}
              className="text-[#5f6368] hover:text-[#202124] cursor-pointer"
            >
              Clear
            </button>
          </div>
        </div>
      )}

      {/* Main Clean Prompt Surface */}
      <form
        onSubmit={runAutonomousPipeline}
        className="max-w-3xl mx-auto bg-white border border-[#dadce0] rounded-2xl shadow-sm focus-within:border-[#1a73e8] focus-within:shadow-md transition-all"
      >
        <div className="p-4 sm:p-5">
          <div className="flex items-start gap-3">
            <Search className="w-5 h-5 text-[#5f6368] mt-1 shrink-0" />
            <textarea
              rows={2}
              value={topic}
              onChange={(e) => setTopic(e.target.value)}
              disabled={isRunning}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  runAutonomousPipeline();
                }
              }}
              placeholder="e.g. Best wireless earbuds under ₹5,000 on Amazon & Flipkart, or How to plan a deep work schedule"
              className="w-full resize-none bg-transparent text-base sm:text-lg text-[#202124] placeholder:text-[#80868b] focus:outline-none leading-snug"
            />
          </div>
        </div>

        {/* Clean Action Bar inside Prompt Card */}
        <div className="px-4 sm:px-5 py-3 border-t border-[#f1f3f4] bg-[#f8fafc]/70 rounded-b-2xl flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-2">
            {/* Inline Writing Skill Picker */}
            <div className="flex items-center gap-1.5 bg-white border border-[#dadce0] rounded-lg px-2.5 h-11">
              <Feather className="w-4 h-4 text-[#1a73e8] shrink-0" />
              <select
                aria-label="Writing skill"
                value={activeSkillId}
                onChange={(e) => {
                  if (e.target.value === '__manage__') {
                    onOpenSkills();
                  } else {
                    onSelectSkill(e.target.value);
                  }
                }}
                disabled={isRunning}
                className="bg-transparent text-xs sm:text-sm font-medium text-[#202124] focus:outline-none cursor-pointer max-w-[165px]"
              >
                {writingSkills.map((sk) => (
                  <option key={sk.id} value={sk.id}>
                    {sk.name}
                  </option>
                ))}
                <option value="__manage__">+ Customize Writing Skills…</option>
              </select>
            </div>

            <select
              aria-label="Article format"
              value={contentStyle}
              onChange={(e) => setContentStyle(e.target.value as FormatChoice)}
              disabled={isRunning}
              className="h-11 px-2.5 bg-white border border-[#dadce0] rounded-lg text-xs sm:text-sm text-[#3c4043] font-medium hover:border-[#bdc1c6] focus:border-[#1a73e8] focus:outline-none"
            >
              <option value="auto">Auto Format</option>
              <option value="product_roundup">Buying Guide</option>
              <option value="single_review">Product Review</option>
              <option value="comparison">Comparison (X vs Y)</option>
              <option value="howto_tutorial">How-To Guide</option>
              <option value="explainer_guide">Deep Explainer</option>
              <option value="listicle_ideas">Listicle &amp; Ideas</option>
              <option value="news_analysis">Trends &amp; Analysis</option>
            </select>

            <button
              type="button"
              onClick={() => setShowOptions((v) => !v)}
              disabled={isRunning}
              className="h-11 px-2.5 text-xs text-[#5f6368] hover:text-[#202124] hover:bg-[#e8eaed]/60 rounded-lg font-medium flex items-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer min-w-[44px] min-h-[44px] flex items-center justify-center"
            >
              <SlidersHorizontal className="w-4 h-4" />
              <span>Options</span>
            </button>
          </div>

          <button
            type="submit"
            disabled={!topic.trim() || isRunning}
            className="h-10 px-5 bg-[#1a73e8] hover:bg-[#1557b0] disabled:bg-[#dadce0] disabled:text-[#80868b] text-white rounded-lg text-sm font-semibold flex items-center gap-2 transition-colors shadow-xs whitespace-nowrap shrink-0 cursor-pointer disabled:cursor-not-allowed"
          >
            {isRunning ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>{stage === 'researching' ? 'Researching...' : 'Writing...'}</span>
              </>
            ) : (
              <>
                <Sparkles className="w-4 h-4" />
                <span>Research &amp; Write</span>
              </>
            )}
          </button>
        </div>

        {/* Expandable Clean Options Drawer */}
        {showOptions && (
          <div className="px-4 sm:px-5 py-4 border-t border-[#e5e7eb] bg-white rounded-b-2xl space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-[#5f6368] mb-1.5">
                  Optional Angle or Notes
                </label>
                <input
                  type="text"
                  value={customNotes}
                  onChange={(e) => setCustomNotes(e.target.value)}
                  disabled={isRunning}
                  placeholder="e.g. Focus on India pricing (₹), write for remote workers"
                  className="w-full h-11 px-3 bg-white border border-[#dadce0] rounded-lg text-sm text-[#202124] placeholder:text-[#80868b]"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#5f6368] mb-1.5">
                  Specific Web / Store URLs to Read (Optional)
                </label>
                <input
                  type="text"
                  value={referenceUrlsText}
                  onChange={(e) => setReferenceUrlsText(e.target.value)}
                  disabled={isRunning}
                  placeholder="https://amazon.in/dp/..., https://example.com/guide"
                  className="w-full h-11 px-3 bg-white border border-[#dadce0] rounded-lg text-xs font-mono text-[#202124] placeholder:text-[#80868b]"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-4 pt-1">
              <div className="flex flex-wrap items-center gap-5">
                <label className="flex items-center gap-2 text-xs font-medium text-[#3c4043] cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={enableWebSurf}
                    onChange={(e) => setEnableWebSurf(e.target.checked)}
                    disabled={isRunning}
                    className="w-4 h-4 accent-[#1a73e8] rounded"
                  />
                  <span>Live Web Research</span>
                </label>
                <label className="flex items-center gap-2 text-xs font-medium text-[#3c4043] cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={enableStoreSearch}
                    onChange={(e) => setEnableStoreSearch(e.target.checked)}
                    disabled={isRunning}
                    className="w-4 h-4 accent-[#1a73e8] rounded"
                  />
                  <span>Search Online Stores (Amazon, Flipkart, etc.)</span>
                </label>
              </div>

              {contentStyle === 'product_roundup' && (
                <select
                  aria-label="Number of products"
                  value={productCount}
                  onChange={(e) => setProductCount(Number(e.target.value))}
                  disabled={isRunning}
                  className="h-8 px-2.5 bg-white border border-[#dadce0] rounded-lg text-xs text-[#3c4043] font-medium"
                >
                  <option value={3}>3 products</option>
                  <option value={4}>4 products</option>
                  <option value={5}>5 products</option>
                  <option value={6}>6 products</option>
                </select>
              )}
            </div>
          </div>
        )}
      </form>

      {/* Quick Connection Strip under Prompt Box */}
      <div className="max-w-3xl mx-auto mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-[#5f6368] px-1">
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={onOpenEngineSettings}
            className="inline-flex items-center gap-1.5 hover:text-[#1a73e8] cursor-pointer"
          >
            <Cpu className="w-4 h-4" />
            <span>Engine: <strong className="text-[#202124]">{activeEngineLabel}</strong></span>
          </button>
          <span className="text-[#dadce0]">·</span>
          <button
            type="button"
            onClick={onOpenStores}
            className="inline-flex items-center gap-1.5 hover:text-[#1a73e8] cursor-pointer"
          >
            <ShoppingBag className="w-4 h-4 text-[#137333]" />
            <span>Search Amazon &amp; Flipkart</span>
          </button>
          <span className="text-[#dadce0]">·</span>
          <button
            type="button"
            onClick={onOpenWebBrowser}
            className="inline-flex items-center gap-1.5 hover:text-[#1a73e8] cursor-pointer"
          >
            <Globe className="w-4 h-4 text-[#1a73e8]" />
            <span>Web Browser</span>
          </button>
        </div>

        <button
          type="button"
          onClick={onOpenSkills}
          className="text-xs font-medium text-[#1a73e8] hover:underline cursor-pointer"
        >
          Manage Writing Skills →
        </button>
      </div>

      {/* Diverse Example Topics (only shown when idle) */}
      {stage === 'idle' && (
        <div className="max-w-3xl mx-auto mt-7">
          <p className="text-xs font-medium text-[#5f6368] mb-2.5 text-center">
            Try an example topic
          </p>
          <div className="flex flex-wrap items-center justify-center gap-2">
            {EXAMPLE_TOPICS.map((sample) => (
              <button
                key={sample}
                type="button"
                onClick={() => setTopic(sample)}
                className="px-3.5 py-2.5 text-sm text-[#3c4043] bg-white hover:bg-[#f1f3f4] border border-[#e5e7eb] rounded-lg transition-colors text-left cursor-pointer min-w-[44px] min-h-[44px] flex items-center justify-center"
              >
                {sample}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Error State */}
      {stage === 'error' && errorMessage && (
        <div className="max-w-3xl mx-auto mt-6 bg-[#fce8e6] border border-[#f6aea9] rounded-xl p-4 flex items-start justify-between gap-4">
          <div className="flex items-start gap-3">
            <AlertCircle className="w-5 h-5 text-[#c5221f] shrink-0 mt-0.5" />
            <div>
              <p className="text-sm font-semibold text-[#a50e0e]">Couldn’t finish generating the article</p>
              <p className="text-sm text-[#c5221f] mt-0.5">{errorMessage}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => runAutonomousPipeline()}
            className="h-11 px-4 bg-white hover:bg-[#f8fafc] border border-[#f6aea9] text-[#a50e0e] rounded-lg text-sm font-semibold shrink-0 cursor-pointer min-w-[44px] min-h-[44px] flex items-center justify-center"
          >
            Try Again
          </button>
        </div>
      )}

      {/* Live Progress Tracker */}
      {(stage === 'researching' || stage === 'writing' || stage === 'complete') && (
        <div className="mt-8 space-y-6">
          <div className="bg-white border border-[#e5e7eb] rounded-xl p-5">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="flex items-start gap-3">
                {stage === 'researching' ? (
                  <Loader2 className="w-5 h-5 text-[#1a73e8] animate-spin shrink-0 mt-0.5" />
                ) : (
                  <CheckCircle2 className="w-5 h-5 text-[#137333] shrink-0 mt-0.5" />
                )}
                <div>
                  <p className="text-sm font-semibold text-[#202124]">1. Web &amp; Store Research</p>
                  <p className="text-xs text-[#5f6368] mt-0.5">
                    {stage === 'researching'
                      ? 'Surfing live web pages & checking online stores...'
                      : `${research?.detectedLabel || 'Guide'} · ${sources.length} sources`}
                  </p>
                </div>
              </div>

              <div className="flex items-start gap-3">
                {stage === 'writing' ? (
                  <Loader2 className="w-5 h-5 text-[#1a73e8] animate-spin shrink-0 mt-0.5" />
                ) : stage === 'complete' ? (
                  <CheckCircle2 className="w-5 h-5 text-[#137333] shrink-0 mt-0.5" />
                ) : (
                  <div className="w-5 h-5 rounded-full border-2 border-[#dadce0] shrink-0 mt-0.5" />
                )}
                <div>
                  <p className={`text-sm font-semibold ${stage === 'researching' ? 'text-[#80868b]' : 'text-[#202124]'}`}>
                    2. Writing with {activeSkill?.name || 'Skill'}
                  </p>
                  <p className="text-xs text-[#5f6368] mt-0.5">
                    {stage === 'writing'
                      ? 'Applying human cadence, SEO & GEO structure...'
                      : stage === 'complete'
                      ? `${generatedWordCount.toLocaleString()} words · ${generatedArticle?.sections.length || 0} sections`
                      : 'Waiting for research dossier'}
                  </p>
                </div>
              </div>

              <div className="flex items-start gap-3">
                {stage === 'complete' ? (
                  <CheckCircle2 className="w-5 h-5 text-[#137333] shrink-0 mt-0.5" />
                ) : (
                  <div className="w-5 h-5 rounded-full border-2 border-[#dadce0] shrink-0 mt-0.5" />
                )}
                <div>
                  <p className={`text-sm font-semibold ${stage === 'complete' ? 'text-[#202124]' : 'text-[#80868b]'}`}>
                    3. Ready in Editor
                  </p>
                  <p className="text-xs text-[#5f6368] mt-0.5">
                    {stage === 'complete'
                      ? `Generated via ${engineInfo?.model || engineInfo?.provider || activeEngineLabel}`
                      : 'Finalizing draft & metadata'}
                  </p>
                </div>
              </div>
            </div>
          </div>

          {/* Completed Article Summary Card */}
          {stage === 'complete' && generatedArticle && (
            <div className="bg-white border border-[#1a73e8]/30 rounded-xl p-6 shadow-xs">
              <div className="space-y-1.5 pb-5 border-b border-[#f1f3f4]">
                <div className="text-xs font-semibold text-[#137333] flex flex-wrap items-center gap-2">
                  <span className="uppercase tracking-wider">Draft Ready</span>
                  {research?.detectedLabel && (
                    <>
                      <span className="text-[#dadce0]">·</span>
                      <span className="text-[#1a73e8]">{research.detectedLabel}</span>
                    </>
                  )}
                  {activeSkill && (
                    <>
                      <span className="text-[#dadce0]">·</span>
                      <span className="text-[#5f6368]">Skill: {activeSkill.name}</span>
                    </>
                  )}
                </div>
                <h2 className="text-xl sm:text-2xl font-bold text-[#202124] leading-snug">
                  {generatedArticle.title}
                </h2>
                <p className="text-sm text-[#5f6368] leading-relaxed">
                  {generatedArticle.description}
                </p>
                <div className="pt-1 text-xs text-[#5f6368] font-mono tabular-nums flex flex-wrap items-center gap-x-2 gap-y-1">
                  <span>{generatedWordCount.toLocaleString()} words</span>
                  <span aria-hidden="true">·</span>
                  <span>{generatedArticle.readTime}</span>
                  <span aria-hidden="true">·</span>
                  <span>Keyword: {generatedArticle.primaryKeyword}</span>
                </div>
              </div>

              {editorialSummary?.geoHook && (
                <div className="mt-4 p-4 bg-[#f8fafc] border border-[#e5e7eb] rounded-lg">
                  <p className="text-xs font-semibold text-[#5f6368] uppercase tracking-wider mb-1">
                    AI Overview Direct Answer
                  </p>
                  <p className="text-sm text-[#202124] leading-relaxed">
                    {editorialSummary.geoHook}
                  </p>
                </div>
              )}

              <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2.5">
                  <button
                    type="button"
                    onClick={onOpenEditor}
                    className="h-10 px-4 bg-[#1a73e8] hover:bg-[#1557b0] text-white rounded-lg text-sm font-semibold flex items-center gap-2 transition-colors cursor-pointer"
                  >
                    <FileEdit className="w-4 h-4" />
                    <span>Open in Editor</span>
                    <ArrowRight className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={onOpenSeoAudit}
                    className="h-10 px-4 bg-white hover:bg-[#f8fafc] text-[#202124] border border-[#dadce0] rounded-lg text-sm font-semibold flex items-center gap-2 transition-colors cursor-pointer"
                  >
                    <ShieldCheck className="w-4 h-4 text-[#137333]" />
                    <span>SEO Audit</span>
                  </button>
                  <button
                    type="button"
                    onClick={onDownloadHtml}
                    className="h-10 px-4 bg-white hover:bg-[#f8fafc] text-[#202124] border border-[#dadce0] rounded-lg text-sm font-semibold flex items-center gap-2 transition-colors cursor-pointer"
                  >
                    <Download className="w-4 h-4 text-[#5f6368]" />
                    <span>Download HTML</span>
                  </button>
                </div>

                <button
                  type="button"
                  onClick={handleReset}
                  className="h-11 px-3 text-sm text-[#5f6368] hover:text-[#202124] font-medium flex items-center gap-1.5 cursor-pointer min-w-[44px] min-h-[44px] flex items-center justify-center"
                >
                  <RotateCcw className="w-4 h-4" />
                  <span>New topic</span>
                </button>
              </div>
            </div>
          )}

          {/* Research Dossier Panel */}
          {research && (
            <div className="bg-white border border-[#e5e7eb] rounded-xl p-6 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  {research.includesProducts && research.products.length > 0 ? (
                    <ShoppingBag className="w-4 h-4 text-[#1a73e8]" />
                  ) : (
                    <BookOpen className="w-4 h-4 text-[#1a73e8]" />
                  )}
                  <h3 className="text-base font-semibold text-[#202124]">
                    {research.includesProducts && research.products.length > 0
                      ? 'Products Researched from Stores & Web'
                      : `Live Web Research · ${research.detectedLabel}`}
                  </h3>
                </div>
                <span className="text-xs text-[#5f6368] font-mono">
                  {research.primaryKeyword} · {research.searchIntent}
                </span>
              </div>

              {research.includesProducts && research.products.length > 0 && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                  {research.products.map((prod) => (
                    <div
                      key={prod.id}
                      className="p-4 bg-[#f8fafc] border border-[#e5e7eb] rounded-xl flex flex-col justify-between gap-2"
                    >
                      <div>
                        <div className="flex items-start justify-between gap-2">
                          <div>
                            <span className="text-xs font-semibold text-[#1a73e8]">{prod.award}</span>
                            <h4 className="text-sm font-bold text-[#202124] mt-0.5">{prod.name}</h4>
                          </div>
                          <span className="text-sm font-semibold font-mono tabular-nums text-[#202124] shrink-0">
                            {prod.price}
                          </span>
                        </div>
                        <p className="text-xs text-[#5f6368] mt-1.5 leading-relaxed">
                          <strong className="text-[#3c4043]">Best for:</strong> {prod.bestFor}
                          {prod.keySpecs ? ` · ${prod.keySpecs}` : ''}
                        </p>
                        {prod.verdict && (
                          <p className="text-xs text-[#3c4043] mt-2 leading-relaxed">{prod.verdict}</p>
                        )}
                      </div>

                      {isSafeHttpUrl(prod.productUrl) && (
                        <a
                          href={prod.productUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-xs font-medium text-[#1a73e8] hover:underline mt-1 w-fit"
                        >
                          <span>View store / reference</span>
                          <ExternalLink className="w-3 h-3" />
                        </a>
                      )}
                    </div>
                  ))}
                </div>
              )}

              {(!research.includesProducts || research.products.length === 0) &&
                research.keyFindings &&
                research.keyFindings.length > 0 && (
                  <div className="space-y-2">
                    <p className="text-xs font-semibold text-[#5f6368] uppercase tracking-wider">
                      Key Findings Synthesized
                    </p>
                    <ul className="space-y-2">
                      {research.keyFindings.map((fact, idx) => (
                        <li
                          key={idx}
                          className="p-3 bg-[#f8fafc] border border-[#e5e7eb] rounded-lg text-sm text-[#202124] leading-relaxed flex items-start gap-2.5"
                        >
                          <span className="text-xs font-mono font-bold text-[#1a73e8] mt-0.5">
                            0{idx + 1}
                          </span>
                          <span>{fact}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

              {(pagesRead.length > 0 || sources.length > 0 || browseLog.length > 0) && (
                <div className="pt-4 border-t border-[#f1f3f4] space-y-2.5">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-[#5f6368]">
                    <Globe className="w-4 h-4 text-[#137333]" />
                    <span>
                      Research Sources ({sources.length})
                    </span>
                  </div>
                  {browseLog.length > 0 && (
                    <ul className="space-y-1 text-xs text-[#5f6368] bg-[#f8fafc] border border-[#e5e7eb] rounded-lg px-3 py-2">
                      {browseLog.slice(0, 5).map((line, i) => (
                        <li key={i} className="truncate">
                          • {line}
                        </li>
                      ))}
                    </ul>
                  )}
                  <div className="flex flex-wrap gap-x-4 gap-y-1.5">
                    {sources
                      .filter((s) => isSafeHttpUrl(s.uri))
                      .slice(0, 8)
                      .map((src, i) => (
                        <a
                          key={i}
                          href={src.uri}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-xs text-[#1a73e8] hover:underline inline-flex items-center gap-1 max-w-[280px] truncate"
                        >
                          <span className="truncate">{src.title || src.uri}</span>
                          <ExternalLink className="w-3 h-3 shrink-0" />
                        </a>
                      ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
