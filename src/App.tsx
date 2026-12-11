import React, { useState, useRef, useEffect, useMemo } from 'react';
import { Header, MainWorkspaceTab } from './components/Header';
import { AutoBlogStudio } from './components/AutoBlogStudio';
import { SeoAuditWorkspace } from './components/SeoAuditWorkspace';
import {
  LocalAiWebHub,
  type HubSubTab,
  type PinnedWebPage,
} from './components/LocalAiWebHub';
import { ThemesStudio } from './components/ThemesStudio';
import { ArticleDetails } from './components/ArticleDetails';
import { SectionEditor } from './components/SectionEditor';
import { PreviewPanel } from './components/PreviewPanel';
import { ExportModal } from './components/ExportModal';
import { MediaStudioModal } from './components/MediaStudioModal';
import { AffiliateLinkManagerModal } from './components/AffiliateLinkManagerModal';
import { CreateNewPostModal } from './components/CreateNewPostModal';
import { SmartSectionEditorModal } from './components/SmartSectionEditorModal';
import { AiAssistantModal } from './components/AiAssistantModal';
import { ArticleData, ArticleTheme, Section, PreviewMode } from './types';
import { STARTER_TEMPLATES } from './constants/templates';
import { generateArticleHtml } from './utils/generators';
import {
  BUILTIN_THEMES,
  DEFAULT_THEME_ID,
  loadLocalCustomThemes,
  saveLocalCustomThemes,
  loadActiveThemeId,
  saveActiveThemeId,
} from './utils/themeEngine';
import {
  type ClientAiConfig,
  type PinnedStoreProduct,
  type StoreResearchSettings,
  formatActiveAiLabel,
  loadDiskAiConfigIfAvailable,
  loadLocalAiConfig,
  loadStoreSettings,
  saveLocalAiConfig,
  saveStoreSettings,
  toServerAiPayload,
} from './utils/localAiConfig';
import {
  BUILTIN_WRITING_SKILLS,
  type WritingSkill,
  loadActiveWritingSkillId,
  loadCustomWritingSkills,
  saveActiveWritingSkillId,
  saveCustomWritingSkills,
} from './utils/writingSkills';
import { importHtmlToArticle, triggerFileDownload } from './utils/htmlImporter';
import { generateStandaloneToolHtml } from './utils/standaloneTool';
import { slugify } from './utils/markdown';
import {
  CheckCircle2,
  Columns,
  FileEdit,
  Eye,
  FolderOpen,
  Image as ImageIcon,
  Tag,
  Plus,
  Palette,
  ShieldCheck,
  Wand2,
  Loader2,
  ShoppingBag,
  Feather,
  Link2,
  X,
} from 'lucide-react';

type EditorLayoutMode = 'split' | 'write' | 'preview';
type StudioSubTab = 'seo' | 'themes';

export default function App() {
  const [currentArticle, setCurrentArticle] = useState<ArticleData>(() => STARTER_TEMPLATES[0]);
  const [activeTab, setActiveTab] = useState<MainWorkspaceTab>('auto');
  const [studioSubTab, setStudioSubTab] = useState<StudioSubTab>('seo');
  const [hubSubTab, setHubSubTab] = useState<HubSubTab>('engine');
  const [editorLayout, setEditorLayout] = useState<EditorLayoutMode>('split');
  const [activeSectionId, setActiveSectionId] = useState<string | null>(null);
  const [previewMode, setPreviewMode] = useState<PreviewMode>('desktop');
  const [prefillTopic, setPrefillTopic] = useState<string>('');

  // Persistent Custom & Local AI Config (localStorage + disk data/ai-config.json)
  const [aiConfig, setAiConfig] = useState<ClientAiConfig>(() => loadLocalAiConfig());

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const { config: diskCfg } = await loadDiskAiConfigIfAvailable();
      if (!cancelled && diskCfg) {
        setAiConfig((prev) => ({
          ...diskCfg,
          // Keep any session-only API key in memory
          apiKey: prev.apiKey && prev.apiKey !== 'local' ? prev.apiKey : diskCfg.apiKey,
        }));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  // Writing Skills (built-in + custom persisted in localStorage & data/writing-skills.json)
  const [customSkills, setCustomSkills] = useState<WritingSkill[]>(() => loadCustomWritingSkills());
  const [activeSkillId, setActiveSkillId] = useState<string>(() => loadActiveWritingSkillId());

  const allWritingSkills = useMemo<WritingSkill[]>(
    () => [...BUILTIN_WRITING_SKILLS, ...customSkills],
    [customSkills]
  );

  const activeSkill = useMemo<WritingSkill>(
    () => allWritingSkills.find((s) => s.id === activeSkillId) || BUILTIN_WRITING_SKILLS[0],
    [allWritingSkills, activeSkillId]
  );

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch('/api/writing-skills');
        if (!res.ok) return;
        const data = await res.json();
        if (cancelled || !Array.isArray(data?.skills) || data.skills.length === 0) return;
        const builtInIds = new Set(BUILTIN_WRITING_SKILLS.map((s) => s.id));
        const serverCustom = data.skills.filter(
          (s: any) => s && typeof s.id === 'string' && !builtInIds.has(s.id)
        );
        if (serverCustom.length === 0) return;
        setCustomSkills((prev) => {
          const map = new Map<string, WritingSkill>();
          prev.forEach((s) => map.set(s.id, s));
          serverCustom.forEach((s: WritingSkill) => map.set(s.id, { ...s, isBuiltIn: false }));
          const merged = Array.from(map.values());
          saveCustomWritingSkills(merged);
          return merged;
        });
      } catch {
        // Offline mode: localStorage skills already loaded
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  // Online Store Settings + Pinned Store Products + Pinned Web Pages
  const [storeSettings, setStoreSettings] = useState<StoreResearchSettings>(() => loadStoreSettings());
  const [pinnedProducts, setPinnedProducts] = useState<PinnedStoreProduct[]>([]);
  const [pinnedPages, setPinnedPages] = useState<PinnedWebPage[]>([]);

  // Article Themes state (built-in + browser localStorage + disk data/themes.json)
  const [customThemes, setCustomThemes] = useState<ArticleTheme[]>(() => loadLocalCustomThemes());
  const [activeThemeId, setActiveThemeId] = useState<string>(() => loadActiveThemeId());

  const allThemes = useMemo<ArticleTheme[]>(
    () => [...BUILTIN_THEMES, ...customThemes],
    [customThemes]
  );

  const activeTheme = useMemo<ArticleTheme>(
    () => allThemes.find((t) => t.id === activeThemeId) || BUILTIN_THEMES[0],
    [allThemes, activeThemeId]
  );

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch('/api/themes');
        if (!res.ok) return;
        const data = await res.json();
        if (cancelled || !Array.isArray(data?.themes)) return;

        const builtInIds = new Set(BUILTIN_THEMES.map((t) => t.id));
        const serverThemes: ArticleTheme[] = data.themes.filter(
          (t: any) => t && typeof t.id === 'string' && !builtInIds.has(t.id)
        );
        if (serverThemes.length === 0) return;

        setCustomThemes((localPrev) => {
          const merged = new Map<string, ArticleTheme>();
          localPrev.forEach((t) => merged.set(t.id, t));
          serverThemes.forEach((st) => {
            const existing = merged.get(st.id);
            if (!existing || (st.updatedAt || '') >= (existing.updatedAt || '')) {
              merged.set(st.id, { ...st, isBuiltIn: false });
            }
          });
          const next = Array.from(merged.values());
          saveLocalCustomThemes(next);
          return next;
        });
      } catch {
        // Offline / browser-only mode: localStorage themes already loaded
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  // Editor Quick Actions: 1-Click Polish with Writing Skill & Quick Store URL Insert
  const [isPolishingArticle, setIsPolishingArticle] = useState(false);
  const [showQuickStoreBar, setShowQuickStoreBar] = useState(false);
  const [quickStoreUrl, setQuickStoreUrl] = useState('');
  const [isExtractingQuickUrl, setIsExtractingQuickUrl] = useState(false);

  // Contextual Editor & Export modals
  const [isExportModalOpen, setIsExportModalOpen] = useState(false);
  const [isMediaStudioOpen, setIsMediaStudioOpen] = useState(false);
  const [isAffiliateModalOpen, setIsAffiliateModalOpen] = useState(false);
  const [isCreatePostModalOpen, setIsCreatePostModalOpen] = useState(false);
  const [isAiModalOpen, setIsAiModalOpen] = useState(false);
  const [smartSectionTarget, setSmartSectionTarget] = useState<{ section: Section; index: number } | null>(null);
  const [isSmartSectionModalOpen, setIsSmartSectionModalOpen] = useState(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);

  const showToast = (msg: string) => {
    setToastMessage(msg);
    window.setTimeout(() => setToastMessage((cur) => (cur === msg ? null : cur)), 3800);
  };

  // Writing Skill handlers
  const handleSelectSkill = (skillId: string) => {
    const found = allWritingSkills.find((s) => s.id === skillId);
    if (!found) return;
    setActiveSkillId(found.id);
    saveActiveWritingSkillId(found.id);
    showToast(`Active Writing Skill: ${found.name}`);
  };

  const handleSaveSkill = async (skill: WritingSkill) => {
    const clean: WritingSkill = { ...skill, isBuiltIn: false };
    setCustomSkills((prev) => {
      const idx = prev.findIndex((s) => s.id === clean.id);
      const next = idx >= 0 ? prev.map((s, i) => (i === idx ? clean : s)) : [clean, ...prev];
      saveCustomWritingSkills(next);
      return next;
    });
    setActiveSkillId(clean.id);
    saveActiveWritingSkillId(clean.id);

    try {
      await fetch('/api/writing-skills', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ skill: clean }),
      });
    } catch {
      // Already saved to localStorage
    }
    showToast(`Saved & activated skill "${clean.name}"`);
  };

  const handleDeleteSkill = async (skillId: string) => {
    const target = customSkills.find((s) => s.id === skillId);
    setCustomSkills((prev) => {
      const next = prev.filter((s) => s.id !== skillId);
      saveCustomWritingSkills(next);
      return next;
    });
    if (activeSkillId === skillId) {
      setActiveSkillId(BUILTIN_WRITING_SKILLS[0].id);
      saveActiveWritingSkillId(BUILTIN_WRITING_SKILLS[0].id);
    }
    try {
      await fetch(`/api/writing-skills/${encodeURIComponent(skillId)}`, { method: 'DELETE' });
    } catch {
      // Already deleted locally
    }
    showToast(`Deleted skill "${target?.name || skillId}"`);
  };

  // Online Store & Pinned Products handlers
  const handleUpdateStoreSettings = (next: StoreResearchSettings) => {
    const saved = saveStoreSettings(next);
    setStoreSettings(saved);
  };

  const handleTogglePinProduct = (product: PinnedStoreProduct) => {
    setPinnedProducts((prev) => {
      const exists = prev.some((p) => p.url === product.url);
      if (exists) {
        showToast(`Unpinned "${product.title.slice(0, 42)}"`);
        return prev.filter((p) => p.url !== product.url);
      }
      if (prev.length >= 6) {
        showToast('Maximum 6 store products can be pinned at once');
        return prev;
      }
      showToast(`Pinned "${product.title.slice(0, 42)}" (${product.storeName})`);
      return [...prev, product];
    });
  };

  const handleInsertProductToEditor = (product: PinnedStoreProduct) => {
    const newSection: Section = {
      id: `sec_store_${Date.now()}`,
      type: 'product_pick',
      productName: product.title,
      productTag: product.storeName,
      productPrice: product.price || 'Check price',
      productUrl: product.affiliateUrl || product.url,
      productImageUrl: product.imageUrl,
      productButtonText: `Check Price on ${product.storeName} ↗`,
      productVerdict:
        product.snippet ||
        `${product.title} available on ${product.storeName}${product.rating ? ` (${product.rating}★)` : ''}.`,
      productPros: [
        product.brand ? `Brand: ${product.brand}` : `Available via ${product.storeName}`,
        product.rating ? `Customer rating: ${product.rating} / 5` : 'Direct store link verified',
      ],
      productCons: ['Check current stock and seller warranty before ordering'],
    };

    setCurrentArticle((prev) => ({
      ...prev,
      affiliateDisclosure: true,
      sections: [...prev.sections, newSection],
      updatedAt: new Date().toISOString().slice(0, 10),
    }));
    setActiveSectionId(newSection.id);
    setActiveTab('editor');
    showToast(`Inserted "${product.title.slice(0, 40)}" into Editor`);
  };

  const handleQuickExtractStoreUrl = async (e: React.FormEvent) => {
    e.preventDefault();
    const raw = quickStoreUrl.trim();
    if (!raw || isExtractingQuickUrl) return;
    setIsExtractingQuickUrl(true);
    try {
      const res = await fetch('/api/stores/extract', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: raw, affiliateTags: storeSettings.affiliateTags }),
      });
      const data = await res.json();
      if (!res.ok || !data?.product) {
        throw new Error(data?.error || 'Could not read product URL.');
      }
      handleInsertProductToEditor(data.product);
      setQuickStoreUrl('');
      setShowQuickStoreBar(false);
    } catch (err: any) {
      showToast(err?.message || 'Could not import that store URL.');
    } finally {
      setIsExtractingQuickUrl(false);
    }
  };

  // 1-Click Polish & Humanize Entire Draft with Active Writing Skill
  const handlePolishArticleWithSkill = async () => {
    if (isPolishingArticle || !currentArticle.sections?.length) return;
    setIsPolishingArticle(true);
    try {
      const res = await fetch('/api/ai/polish-article', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          article: currentArticle,
          writingSkill: activeSkill,
          aiConfig: toServerAiPayload(aiConfig),
        }),
      });
      const data = await res.json();
      if (!res.ok || !data?.article) {
        throw new Error(data?.error || 'Could not polish article.');
      }
      setCurrentArticle(data.article);
      showToast(`Polished article with "${activeSkill.name}"`);
    } catch (err: any) {
      showToast(err?.message || 'Polish failed — check your AI Engine.');
    } finally {
      setIsPolishingArticle(false);
    }
  };

  // Theme handlers
  const handleSelectTheme = (themeId: string) => {
    const found = allThemes.find((t) => t.id === themeId);
    if (!found) return;
    setActiveThemeId(found.id);
    saveActiveThemeId(found.id);
    showToast(`Active theme: ${found.name}`);
  };

  const handleSaveTheme = async (theme: ArticleTheme, activate = true) => {
    const cleanTheme: ArticleTheme = {
      ...theme,
      isBuiltIn: false,
      updatedAt: new Date().toISOString(),
    };

    setCustomThemes((prev) => {
      const idx = prev.findIndex((t) => t.id === cleanTheme.id);
      const next = idx >= 0
        ? prev.map((t, i) => (i === idx ? cleanTheme : t))
        : [cleanTheme, ...prev];
      saveLocalCustomThemes(next);
      return next;
    });

    if (activate) {
      setActiveThemeId(cleanTheme.id);
      saveActiveThemeId(cleanTheme.id);
    }

    try {
      await fetch('/api/themes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ theme: cleanTheme }),
      });
    } catch {
      // Saved locally in browser
    }

    showToast(
      activate
        ? `Saved & activated "${cleanTheme.name}"`
        : `Saved theme "${cleanTheme.name}"`
    );
  };

  const handleDeleteTheme = async (themeId: string) => {
    const target = customThemes.find((t) => t.id === themeId);
    setCustomThemes((prev) => {
      const next = prev.filter((t) => t.id !== themeId);
      saveLocalCustomThemes(next);
      return next;
    });

    if (activeThemeId === themeId) {
      setActiveThemeId(DEFAULT_THEME_ID);
      saveActiveThemeId(DEFAULT_THEME_ID);
    }

    try {
      await fetch(`/api/themes/${encodeURIComponent(themeId)}`, { method: 'DELETE' });
    } catch {
      // Local removal already applied
    }

    showToast(`Deleted theme "${target?.name || themeId}"`);
  };

  const handleImportTheme = async (theme: ArticleTheme) => {
    await handleSaveTheme(theme, true);
  };

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (isSmartSectionModalOpen) {
        setIsSmartSectionModalOpen(false);
        setSmartSectionTarget(null);
      } else if (isAiModalOpen) {
        setIsAiModalOpen(false);
      } else if (isMediaStudioOpen) {
        setIsMediaStudioOpen(false);
      } else if (isAffiliateModalOpen) {
        setIsAffiliateModalOpen(false);
      } else if (isExportModalOpen) {
        setIsExportModalOpen(false);
      } else if (isCreatePostModalOpen) {
        setIsCreatePostModalOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    isSmartSectionModalOpen,
    isAiModalOpen,
    isMediaStudioOpen,
    isAffiliateModalOpen,
    isExportModalOpen,
    isCreatePostModalOpen,
  ]);

  const handleUpdateArticle = (updatedFields: Partial<ArticleData>, toast?: string) => {
    setCurrentArticle((prev) => ({
      ...prev,
      ...updatedFields,
      updatedAt: new Date().toISOString().slice(0, 10),
    }));
    if (toast) showToast(toast);
  };

  const handleUpdateSections = (sections: Section[]) => {
    handleUpdateArticle({ sections });
  };

  const handleImportHtmlClick = () => {
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
      fileInputRef.current.click();
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const htmlText = await file.text();
      if (!htmlText.trim()) {
        showToast('Selected file was empty');
        return;
      }
      const { article: importedArticle, warnings } = importHtmlToArticle(htmlText, file.name);
      setCurrentArticle(importedArticle);
      setActiveTab('editor');
      showToast(
        warnings.length > 0
          ? `Imported "${importedArticle.title || file.name}" (${warnings[0]})`
          : `Imported "${importedArticle.title || file.name}"`
      );
    } catch {
      showToast('Could not parse HTML file. Ensure it is valid HTML.');
    }
  };

  const handleDownloadHtml = () => {
    try {
      const slug = slugify(currentArticle.slug || currentArticle.title || 'blog-post');
      const html = generateArticleHtml(
        {
          ...currentArticle,
          standaloneCss: true,
        },
        activeTheme
      );
      triggerFileDownload(html, `${slug}.html`, 'text/html;charset=utf-8');
      showToast(`Downloaded "${slug}.html" (${activeTheme.name})`);
    } catch {
      showToast('Could not generate HTML download');
    }
  };

  const handleDownloadStandaloneTool = () => {
    const html = generateStandaloneToolHtml();
    triggerFileDownload(html, 'found-and-forward-publisher.html', 'text/html;charset=utf-8');
    showToast('Downloaded standalone offline HTML file');
  };

  const handleCreateBlankPost = (customMeta: {
    title: string;
    slug: string;
    category: string;
    primaryKeyword: string;
    author: string;
    description: string;
  }) => {
    const now = new Date().toISOString().slice(0, 10);
    const stamp = Date.now();
    const newArticle: ArticleData = {
      id: `art_${stamp}`,
      title: customMeta.title,
      slug: customMeta.slug,
      category: customMeta.category,
      readTime: '4 min read',
      date: now,
      updatedAt: now,
      author: customMeta.author || 'Found & Forward',
      description: customMeta.description,
      heroLabel: 'The Found & Forward Journal',
      canonicalBase: 'https://foundnforward.42web.io',
      affiliateDisclosure: false,
      standaloneCss: false,
      showTableOfContents: true,
      primaryKeyword: customMeta.primaryKeyword,
      sections: [
        {
          id: `s_intro_${stamp}`,
          type: 'heading_text',
          heading: customMeta.title,
          body: 'Start writing here, or switch to Write to research the web & draft automatically.',
        },
      ],
    };
    setCurrentArticle(newArticle);
    setActiveTab('editor');
    showToast(`Created "${customMeta.title}"`);
  };

  const handleCreateFromFramework = (templateId: string, customTitle?: string) => {
    const template = STARTER_TEMPLATES.find((t) => t.id === templateId) || STARTER_TEMPLATES[0];
    const now = new Date().toISOString().slice(0, 10);
    const stamp = Date.now();
    const finalTitle = customTitle || template.title;
    setCurrentArticle({
      ...template,
      id: `art_${stamp}`,
      title: finalTitle,
      slug: customTitle ? slugify(customTitle) : template.slug,
      date: now,
      updatedAt: now,
      sections: template.sections.map((s, idx) => ({
        ...s,
        id: `s_${stamp}_${idx}`,
      })),
    });
    setActiveTab('editor');
    showToast(`Loaded "${template.category || template.title}" template`);
  };

  const handleAiPolishSection = (section: Section, index: number) => {
    setSmartSectionTarget({ section, index });
    setIsSmartSectionModalOpen(true);
  };

  const handleTogglePinPage = (page: PinnedWebPage) => {
    setPinnedPages((prev) => {
      const exists = prev.some((p) => p.url === page.url);
      if (exists) {
        showToast(`Unpinned "${page.title || page.domain}"`);
        return prev.filter((p) => p.url !== page.url);
      }
      if (prev.length >= 5) {
        showToast('Maximum 5 pages can be pinned at once');
        return prev;
      }
      showToast(`Pinned "${page.title || page.domain}" for research`);
      return [...prev, page];
    });
  };

  const handleChangeAiConfig = (next: ClientAiConfig, silent?: boolean) => {
    const saved = saveLocalAiConfig(next, true);
    const changed = saved.providerMode !== aiConfig.providerMode || saved.preset !== aiConfig.preset;
    setAiConfig(saved);
    if (!silent && changed) {
      showToast(`AI Engine: ${formatActiveAiLabel(saved)}`);
    }
  };

  const engineLabel = formatActiveAiLabel(aiConfig);
  const totalPinnedCount = pinnedProducts.length + pinnedPages.length;

  return (
    <div className="min-h-screen bg-[#f8fafc] text-[#202124] flex flex-col">
      <input
        type="file"
        ref={fileInputRef}
        onChange={handleFileChange}
        accept=".html,.htm"
        className="hidden"
      />

      {toastMessage && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-5 right-5 z-[70] bg-[#202124] text-white px-4 py-2.5 rounded-lg shadow-lg flex items-center gap-2 text-sm font-medium"
        >
          <CheckCircle2 className="w-4 h-4 text-[#81c995] shrink-0" />
          <span>{toastMessage}</span>
        </div>
      )}

      <Header
        activeTab={activeTab}
        onChangeTab={setActiveTab}
        onDownloadHtml={handleDownloadHtml}
        onOpenPublishModal={() => setIsExportModalOpen(true)}
        engineLabel={engineLabel}
        sectionCount={currentArticle.sections?.length || 0}
        pinnedCount={totalPinnedCount}
      />

      <main className="flex-1 w-full">
        {activeTab === 'auto' && (
          <AutoBlogStudio
            prefillTopic={prefillTopic}
            onConsumePrefill={() => setPrefillTopic('')}
            aiConfig={aiConfig}
            writingSkills={allWritingSkills}
            activeSkillId={activeSkill.id}
            onSelectSkill={handleSelectSkill}
            storeSettings={storeSettings}
            pinnedProducts={pinnedProducts}
            onRemovePinnedProduct={(url) =>
              setPinnedProducts((prev) => prev.filter((p) => p.url !== url))
            }
            onClearPinnedProducts={() => {
              setPinnedProducts([]);
              showToast('Cleared pinned store products');
            }}
            pinnedPages={pinnedPages}
            onRemovePinnedPage={(url) => setPinnedPages((prev) => prev.filter((p) => p.url !== url))}
            onClearPinnedPages={() => {
              setPinnedPages([]);
              showToast('Cleared pinned web pages');
            }}
            onOpenEngineSettings={() => {
              setHubSubTab('engine');
              setActiveTab('ai');
            }}
            onOpenSkills={() => {
              setHubSubTab('skills');
              setActiveTab('ai');
            }}
            onOpenStores={() => {
              setHubSubTab('stores');
              setActiveTab('ai');
            }}
            onOpenWebBrowser={() => {
              setHubSubTab('browser');
              setActiveTab('ai');
            }}
            onArticleGenerated={(article, msg) => {
              setCurrentArticle(article);
              showToast(msg);
            }}
            onOpenEditor={() => setActiveTab('editor')}
            onOpenSeoAudit={() => {
              setStudioSubTab('seo');
              setActiveTab('studio');
            }}
            onDownloadHtml={handleDownloadHtml}
          />
        )}

        {activeTab === 'editor' && (
          <div className="max-w-[1440px] mx-auto px-4 sm:px-6 py-6 space-y-4">
            {/* Clean Unified Editor Toolbar */}
            <div className="bg-white border border-[#e5e7eb] rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0 flex items-center gap-2 text-sm">
                <span className="font-semibold text-[#202124] truncate max-w-[200px] sm:max-w-sm">
                  {currentArticle.title || 'Untitled Draft'}
                </span>
                <span className="text-[#dadce0] hidden sm:inline">·</span>
                <span className="text-xs text-[#5f6368] font-mono tabular-nums hidden sm:inline">
                  {currentArticle.sections?.length || 0} blocks · {currentArticle.readTime || '5 min read'}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {/* 1-Click Polish Article with Active Writing Skill */}
                <button
                  type="button"
                  onClick={handlePolishArticleWithSkill}
                  disabled={isPolishingArticle}
                  className="h-8 px-3 bg-[#e8f0fe] hover:bg-[#d2e3fc] text-[#174ea6] rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-60"
                  title={`Humanize & polish draft using "${activeSkill.name}"`}
                >
                  {isPolishingArticle ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Wand2 className="w-3.5 h-3.5" />
                  )}
                  <span>{isPolishingArticle ? 'Polishing...' : `Polish · ${activeSkill.badge}`}</span>
                </button>

                {/* Quick Store Product Import Button */}
                <button
                  type="button"
                  onClick={() => setShowQuickStoreBar((v) => !v)}
                  className={`h-8 px-2.5 border rounded-lg text-xs font-medium flex items-center gap-1.5 cursor-pointer transition-colors ${
                    showQuickStoreBar
                      ? 'bg-[#e6f4ea] border-[#a8dab5] text-[#137333]'
                      : 'bg-white hover:bg-[#f8fafc] border-[#dadce0] text-[#3c4043]'
                  }`}
                  title="Paste an Amazon, Flipkart, or store URL to insert a product card"
                >
                  <ShoppingBag className="w-3.5 h-3.5 text-[#137333]" />
                  <span>+ Store Product</span>
                </button>

                {/* Inline Article Theme Switcher */}
                <div className="flex items-center gap-1.5 bg-[#f8fafc] border border-[#dadce0] rounded-lg px-2.5 h-8">
                  <Palette className="w-3.5 h-3.5 text-[#1a73e8] shrink-0" />
                  <select
                    aria-label="Active article theme"
                    value={activeTheme.id}
                    onChange={(e) => {
                      if (e.target.value === '__manage__') {
                        setStudioSubTab('themes');
                        setActiveTab('studio');
                      } else {
                        handleSelectTheme(e.target.value);
                      }
                    }}
                    className="bg-transparent text-xs font-medium text-[#202124] focus:outline-none cursor-pointer max-w-[140px]"
                  >
                    {allThemes.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name}
                      </option>
                    ))}
                    <option value="__manage__">+ Manage Themes…</option>
                  </select>
                </div>

                {/* Split / Write / Preview Toggle */}
                <div className="inline-flex bg-[#f1f3f4] p-0.5 rounded-lg">
                  <button
                    type="button"
                    onClick={() => setEditorLayout('split')}
                    className={`h-7 px-2.5 rounded-md text-xs font-medium flex items-center gap-1 transition-colors cursor-pointer ${
                      editorLayout === 'split'
                        ? 'bg-white text-[#202124] shadow-2xs font-semibold'
                        : 'text-[#5f6368] hover:text-[#202124]'
                    }`}
                  >
                    <Columns className="w-3.5 h-3.5" />
                    <span>Split</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditorLayout('write')}
                    className={`h-7 px-2.5 rounded-md text-xs font-medium flex items-center gap-1 transition-colors cursor-pointer ${
                      editorLayout === 'write'
                        ? 'bg-white text-[#202124] shadow-2xs font-semibold'
                        : 'text-[#5f6368] hover:text-[#202124]'
                    }`}
                  >
                    <FileEdit className="w-3.5 h-3.5" />
                    <span>Write</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditorLayout('preview')}
                    className={`h-7 px-2.5 rounded-md text-xs font-medium flex items-center gap-1 transition-colors cursor-pointer ${
                      editorLayout === 'preview'
                        ? 'bg-white text-[#202124] shadow-2xs font-semibold'
                        : 'text-[#5f6368] hover:text-[#202124]'
                    }`}
                  >
                    <Eye className="w-3.5 h-3.5" />
                    <span>Preview</span>
                  </button>
                </div>

                <div className="h-5 w-px bg-[#e5e7eb] hidden xl:block" />

                <button
                  type="button"
                  onClick={() => setIsMediaStudioOpen(true)}
                  className="h-8 px-2.5 bg-white hover:bg-[#f8fafc] border border-[#dadce0] rounded-lg text-xs font-medium text-[#3c4043] flex items-center gap-1.5 cursor-pointer"
                >
                  <ImageIcon className="w-3.5 h-3.5 text-[#5f6368]" />
                  <span>Media</span>
                </button>
                <button
                  type="button"
                  onClick={() => setIsAffiliateModalOpen(true)}
                  className="h-8 px-2.5 bg-white hover:bg-[#f8fafc] border border-[#dadce0] rounded-lg text-xs font-medium text-[#3c4043] flex items-center gap-1.5 cursor-pointer"
                >
                  <Tag className="w-3.5 h-3.5 text-[#5f6368]" />
                  <span>Links</span>
                </button>
                <button
                  type="button"
                  onClick={handleImportHtmlClick}
                  className="h-8 px-2.5 bg-white hover:bg-[#f8fafc] border border-[#dadce0] rounded-lg text-xs font-medium text-[#3c4043] flex items-center gap-1.5 cursor-pointer"
                >
                  <FolderOpen className="w-3.5 h-3.5 text-[#5f6368]" />
                  <span>Import</span>
                </button>
                <button
                  type="button"
                  onClick={() => setIsCreatePostModalOpen(true)}
                  className="h-8 px-2.5 bg-white hover:bg-[#f8fafc] border border-[#dadce0] rounded-lg text-xs font-medium text-[#3c4043] flex items-center gap-1.5 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5 text-[#5f6368]" />
                  <span>New</span>
                </button>
              </div>
            </div>

            {/* Quick Inline Amazon / Flipkart Product Importer Bar */}
            {showQuickStoreBar && (
              <form
                onSubmit={handleQuickExtractStoreUrl}
                className="bg-[#e6f4ea]/60 border border-[#a8dab5] rounded-xl px-4 py-3 flex flex-wrap items-center gap-2.5"
              >
                <div className="flex items-center gap-1.5 text-xs font-semibold text-[#137333] shrink-0">
                  <Link2 className="w-4 h-4" />
                  <span>Paste Amazon, Flipkart, Best Buy or Store URL:</span>
                </div>
                <input
                  type="url"
                  value={quickStoreUrl}
                  onChange={(e) => setQuickStoreUrl(e.target.value)}
                  placeholder="https://www.amazon.in/dp/... or https://www.flipkart.com/..."
                  className="flex-1 min-w-[220px] h-9 px-3 bg-white border border-[#ceead6] focus:border-[#137333] rounded-lg text-xs font-mono text-[#202124] focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={!quickStoreUrl.trim() || isExtractingQuickUrl}
                  className="h-9 px-3.5 bg-[#137333] hover:bg-[#0d652d] disabled:opacity-50 text-white rounded-lg text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                >
                  {isExtractingQuickUrl ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Plus className="w-3.5 h-3.5" />
                  )}
                  <span>Insert Product Card</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setHubSubTab('stores');
                    setActiveTab('ai');
                  }}
                  className="text-xs font-semibold text-[#137333] hover:underline cursor-pointer"
                >
                  Browse Stores →
                </button>
                <button
                  type="button"
                  onClick={() => setShowQuickStoreBar(false)}
                  className="p-1 text-[#5f6368] hover:text-[#202124] cursor-pointer"
                  aria-label="Close store bar"
                >
                  <X className="w-4 h-4" />
                </button>
              </form>
            )}

            {editorLayout === 'split' ? (
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
                <div className="lg:col-span-6 space-y-5">
                  <ArticleDetails
                    article={currentArticle}
                    onChange={(fields) => handleUpdateArticle(fields)}
                    onSuggestTitles={() => setIsAiModalOpen(true)}
                  />
                  <SectionEditor
                    sections={currentArticle.sections}
                    onChange={handleUpdateSections}
                    onAiPolishSection={handleAiPolishSection}
                    activeSectionId={activeSectionId}
                    onSelectSection={(id) => setActiveSectionId(id)}
                  />
                </div>
                <div className="lg:col-span-6 sticky top-20">
                  <PreviewPanel
                    article={currentArticle}
                    activeTheme={activeTheme}
                    onOpenThemesStudio={() => {
                      setStudioSubTab('themes');
                      setActiveTab('studio');
                    }}
                    previewMode={previewMode}
                    setPreviewMode={setPreviewMode}
                    onApplyFix={(fields) => handleUpdateArticle(fields)}
                    activeSectionId={activeSectionId}
                    onSelectSection={(id) => setActiveSectionId(id)}
                  />
                </div>
              </div>
            ) : editorLayout === 'write' ? (
              <div className="max-w-4xl mx-auto space-y-5">
                <ArticleDetails
                  article={currentArticle}
                  onChange={(fields) => handleUpdateArticle(fields)}
                  onSuggestTitles={() => setIsAiModalOpen(true)}
                />
                <SectionEditor
                  sections={currentArticle.sections}
                  onChange={handleUpdateSections}
                  onAiPolishSection={handleAiPolishSection}
                  activeSectionId={activeSectionId}
                  onSelectSection={(id) => setActiveSectionId(id)}
                />
              </div>
            ) : (
              <div className="max-w-5xl mx-auto">
                <PreviewPanel
                  article={currentArticle}
                  activeTheme={activeTheme}
                  onOpenThemesStudio={() => {
                    setStudioSubTab('themes');
                    setActiveTab('studio');
                  }}
                  previewMode={previewMode}
                  setPreviewMode={setPreviewMode}
                  onApplyFix={(fields) => handleUpdateArticle(fields)}
                  activeSectionId={activeSectionId}
                  onSelectSection={(id) => setActiveSectionId(id)}
                />
              </div>
            )}
          </div>
        )}

        {activeTab === 'studio' && (
          <div className="w-full">
            <div className="max-w-5xl mx-auto px-4 sm:px-6 pt-6 flex items-center justify-between gap-3">
              <div className="inline-flex bg-[#f1f3f4] p-1 rounded-xl">
                <button
                  type="button"
                  onClick={() => setStudioSubTab('seo')}
                  className={`h-9 px-4 rounded-lg text-sm font-medium flex items-center gap-2 transition-colors cursor-pointer ${
                    studioSubTab === 'seo'
                      ? 'bg-white text-[#1a73e8] shadow-2xs font-semibold'
                      : 'text-[#5f6368] hover:text-[#202124]'
                  }`}
                >
                  <ShieldCheck className="w-4 h-4" />
                  <span>SEO &amp; GEO Audit</span>
                </button>
                <button
                  type="button"
                  onClick={() => setStudioSubTab('themes')}
                  className={`h-9 px-4 rounded-lg text-sm font-medium flex items-center gap-2 transition-colors cursor-pointer ${
                    studioSubTab === 'themes'
                      ? 'bg-white text-[#1a73e8] shadow-2xs font-semibold'
                      : 'text-[#5f6368] hover:text-[#202124]'
                  }`}
                >
                  <Palette className="w-4 h-4" />
                  <span>Article Themes ({allThemes.length})</span>
                </button>
              </div>
              <div className="hidden sm:flex items-center gap-1.5 text-xs text-[#5f6368]">
                <Feather className="w-3.5 h-3.5 text-[#1a73e8]" />
                <span>Skill: <strong className="text-[#202124]">{activeSkill.name}</strong></span>
              </div>
            </div>

            {studioSubTab === 'seo' ? (
              <SeoAuditWorkspace
                article={currentArticle}
                aiConfig={aiConfig}
                onUpdateArticle={handleUpdateArticle}
                onAutoWriteTopic={(topic) => {
                  setPrefillTopic(topic);
                  setActiveTab('auto');
                }}
              />
            ) : (
              <ThemesStudio
                themes={allThemes}
                activeThemeId={activeTheme.id}
                currentArticle={currentArticle}
                aiConfig={aiConfig}
                onSelectTheme={handleSelectTheme}
                onSaveTheme={handleSaveTheme}
                onDeleteTheme={handleDeleteTheme}
                onImportTheme={handleImportTheme}
              />
            )}
          </div>
        )}

        {activeTab === 'ai' && (
          <LocalAiWebHub
            initialSubTab={hubSubTab}
            config={aiConfig}
            onChangeConfig={handleChangeAiConfig}
            writingSkills={allWritingSkills}
            activeSkillId={activeSkill.id}
            onSelectSkill={handleSelectSkill}
            onSaveSkill={handleSaveSkill}
            onDeleteSkill={handleDeleteSkill}
            storeSettings={storeSettings}
            onUpdateStoreSettings={handleUpdateStoreSettings}
            pinnedProducts={pinnedProducts}
            onTogglePinProduct={handleTogglePinProduct}
            onRemovePinnedProduct={(url) =>
              setPinnedProducts((prev) => prev.filter((p) => p.url !== url))
            }
            onInsertProductToEditor={handleInsertProductToEditor}
            pinnedPages={pinnedPages}
            onTogglePinPage={handleTogglePinPage}
            onRemovePinnedPage={(url) => setPinnedPages((prev) => prev.filter((p) => p.url !== url))}
            onClearPinnedPages={() => {
              setPinnedPages([]);
              showToast('Cleared pinned web pages');
            }}
            onSendToAutoWrite={(topicSuggestion) => {
              if (topicSuggestion && topicSuggestion.trim()) {
                setPrefillTopic(topicSuggestion.trim());
              }
              setActiveTab('auto');
            }}
          />
        )}
      </main>

      <SmartSectionEditorModal
        isOpen={isSmartSectionModalOpen}
        onClose={() => {
          setIsSmartSectionModalOpen(false);
          setSmartSectionTarget(null);
        }}
        section={smartSectionTarget?.section || null}
        sectionIndex={smartSectionTarget?.index ?? 0}
        article={currentArticle}
        aiConfig={aiConfig}
        activeSkill={activeSkill}
        onApplySection={(idx, updatedSection) => {
          const next = [...currentArticle.sections];
          next[idx] = updatedSection;
          handleUpdateSections(next);
          showToast(`Updated Section #${idx + 1}`);
        }}
      />

      <AiAssistantModal
        isOpen={isAiModalOpen}
        onClose={() => setIsAiModalOpen(false)}
        currentArticle={currentArticle}
        aiConfig={aiConfig}
        onApplyArticle={(fields) => {
          handleUpdateArticle(fields);
          showToast('Updated article with AI suggestions');
        }}
        onAddSection={(newSection) => {
          handleUpdateSections([...currentArticle.sections, newSection]);
          showToast('Added AI block');
        }}
        targetSection={null}
        onUpdateSection={(idx, updated) => {
          const next = [...currentArticle.sections];
          next[idx] = { ...next[idx], ...updated };
          handleUpdateSections(next);
          showToast('Updated section');
        }}
      />

      <ExportModal
        isOpen={isExportModalOpen}
        onClose={() => setIsExportModalOpen(false)}
        article={currentArticle}
        activeTheme={activeTheme}
        onDownloadStandaloneTool={handleDownloadStandaloneTool}
      />

      <MediaStudioModal
        isOpen={isMediaStudioOpen}
        onClose={() => setIsMediaStudioOpen(false)}
        onSelectImage={(imageUrl) => {
          handleUpdateArticle({ featuredImageUrl: imageUrl }, 'Updated featured image');
        }}
        currentArticleTitle={currentArticle.title}
      />

      <AffiliateLinkManagerModal
        isOpen={isAffiliateModalOpen}
        onClose={() => setIsAffiliateModalOpen(false)}
        article={currentArticle}
        onUpdateArticle={(updates) => {
          handleUpdateArticle(updates, 'Updated affiliate links');
        }}
      />

      <CreateNewPostModal
        isOpen={isCreatePostModalOpen}
        onClose={() => setIsCreatePostModalOpen(false)}
        onCreateBlank={handleCreateBlankPost}
        onCreateFromFramework={handleCreateFromFramework}
        onLaunchSeoWizard={() => {
          setIsCreatePostModalOpen(false);
          setActiveTab('auto');
        }}
      />
    </div>
  );
}
