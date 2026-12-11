import React from 'react';
import {
  Sparkles,
  FileEdit,
  ShieldCheck,
  Download,
  UploadCloud,
  Cpu,
} from 'lucide-react';

export type MainWorkspaceTab = 'auto' | 'editor' | 'studio' | 'ai';

interface HeaderProps {
  activeTab: MainWorkspaceTab;
  onChangeTab: (tab: MainWorkspaceTab) => void;
  onDownloadHtml: () => void;
  onOpenPublishModal: () => void;
  engineLabel: string;
  sectionCount: number;
  pinnedCount?: number;
}

export const Header: React.FC<HeaderProps> = ({
  activeTab,
  onChangeTab,
  onDownloadHtml,
  onOpenPublishModal,
  engineLabel,
  sectionCount,
  pinnedCount = 0,
}) => {
  const tabs: Array<{
    id: MainWorkspaceTab;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    badge?: string;
  }> = [
    { id: 'auto', label: 'Write', icon: Sparkles },
    { id: 'editor', label: 'Editor', icon: FileEdit, badge: sectionCount > 0 ? String(sectionCount) : undefined },
    { id: 'studio', label: 'SEO & Themes', icon: ShieldCheck },
    {
      id: 'ai',
      label: 'AI & Research',
      icon: Cpu,
      badge: pinnedCount > 0 ? `${pinnedCount} pinned` : engineLabel,
    },
  ];

  return (
    <header className="sticky top-0 z-40 bg-white/95 backdrop-blur-xs border-b border-[#e5e7eb]">
      <div className="max-w-[1440px] mx-auto px-4 sm:px-6 h-15 flex items-center justify-between gap-3">
        {/* Zone 1: Clean Brand Mark */}
        <button
          type="button"
          onClick={() => onChangeTab('auto')}
          className="flex items-center gap-2.5 shrink-0 text-left cursor-pointer"
        >
          <span className="w-8 h-8 rounded-lg bg-[#1a73e8] text-white font-bold text-xs flex items-center justify-center tracking-tight shrink-0">
            F+
          </span>
          <span className="font-display font-bold text-[15px] text-[#202124] tracking-tight whitespace-nowrap hidden md:inline">
            Found &amp; Forward
          </span>
        </button>

        {/* Zone 2: 4 Clean Primary Workspace Views */}
        <nav aria-label="Main workspace views" className="flex items-center gap-1 overflow-x-auto no-scrollbar">
          {tabs.map((tab) => {
            const Icon = tab.icon;
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => onChangeTab(tab.id)}
                className={`h-12 px-5 rounded-lg text-sm font-medium flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  isActive
                    ? 'bg-[#e8f0fe] text-[#1a73e8] font-semibold'
                    : 'text-[#5f6368] hover:text-[#202124] hover:bg-[#f1f3f4]'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span>{tab.label}</span>
                {tab.badge && (
                  <span
                    className={`hidden xl:inline text-[11px] font-mono tabular-nums ${
                      isActive ? 'text-[#174ea6]' : 'text-[#80868b]'
                    }`}
                  >
                    {tab.badge}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        {/* Zone 3: Export & Publish */}
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onDownloadHtml}
            className="hidden sm:flex items-center gap-1.5 h-12 px-4 bg-white hover:bg-[#f8fafc] text-[#3c4043] border border-[#dadce0] rounded-lg text-sm font-medium transition-colors whitespace-nowrap cursor-pointer"
            title="Download standalone HTML file with active theme"
          >
            <Download className="w-4 h-4 text-[#5f6368]" />
            <span>Download HTML</span>
          </button>

          <button
            type="button"
            onClick={onOpenPublishModal}
            className="flex items-center gap-1.5 h-12 px-4 bg-[#1a73e8] hover:bg-[#1557b0] text-white rounded-lg text-sm font-semibold transition-colors whitespace-nowrap cursor-pointer min-w-[44px] min-h-[44px] flex items-center justify-center"
            title="Export HTML, ZIP bundle, sitemap & publish checklist"
          >
            <UploadCloud className="w-4 h-4" />
            <span>Publish</span>
          </button>
        </div>
      </div>
    </header>
  );
};
