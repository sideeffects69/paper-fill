import React, { useState } from 'react';
import {
  Sparkles,
  Lock,
  Unlock,
  Clock,
  Tag,
  SlidersHorizontal,
} from 'lucide-react';
import { ArticleData } from '../types';
import { slugify, calculateReadTime } from '../utils/markdown';

interface ArticleDetailsProps {
  article: ArticleData;
  onChange: (updated: Partial<ArticleData>) => void;
  onSuggestTitles: () => void;
}

const CATEGORY_SUGGESTIONS = [
  'Buying guide',
  'Curated Edit',
  'Living & Routine',
  'Workspace Edit',
  'Kitchen & Table',
  'Design Objects',
  'Minimalist Habits',
  'Travel & Carry',
  'How-To Guide',
  'Opinion & Essay',
  'News & Analysis',
];

export const ArticleDetails: React.FC<ArticleDetailsProps> = ({
  article,
  onChange,
  onSuggestTitles,
}) => {
  const [autoSlug, setAutoSlug] = useState(true);
  const [showAdvanced, setShowAdvanced] = useState(false);

  const titleLength = article.title.length;
  const descLength = article.description.length;

  const handleRecalculateReadTime = () => {
    let fullText = article.title + ' ' + article.description;
    article.sections.forEach((s) => {
      fullText +=
        ' ' +
        (s.heading || '') +
        ' ' +
        (s.body || '') +
        ' ' +
        (s.productVerdict || '') +
        ' ' +
        (s.productName || '');
      s.faqItems?.forEach((f) => (fullText += ' ' + f.question + ' ' + f.answer));
      s.takeaways?.forEach((t) => (fullText += ' ' + t));
    });
    onChange({ readTime: calculateReadTime(fullText) });
  };

  const handleTitleChange = (newTitle: string) => {
    if (autoSlug) {
      onChange({ title: newTitle, slug: slugify(newTitle) });
    } else {
      onChange({ title: newTitle });
    }
  };

  return (
    <div className="bg-white border border-[#e5e7eb] rounded-xl p-5">
      <div className="flex flex-wrap items-center justify-between gap-3 pb-3.5 mb-4 border-b border-[#e5e7eb]">
        <div>
          <h2 className="text-base font-semibold text-[#202124]">Article Details &amp; SEO</h2>
          <p className="text-xs text-[#5f6368] mt-0.5">
            Title, URL slug, search snippet, and editorial metadata
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onSuggestTitles}
            className="flex items-center gap-1.5 h-8 px-3 text-xs font-medium text-[#1a73e8] bg-[#e8f0fe] hover:bg-[#d2e3fc] rounded-lg transition-colors cursor-pointer"
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>AI Ideas</span>
          </button>
          <button
            type="button"
            onClick={() => setShowAdvanced(!showAdvanced)}
            className={`flex items-center gap-1.5 h-8 px-3 text-xs font-medium border rounded-lg transition-colors cursor-pointer ${
              showAdvanced
                ? 'bg-[#f1f3f4] text-[#202124] border-[#dadce0]'
                : 'bg-white text-[#5f6368] hover:text-[#202124] border-[#dadce0] hover:bg-[#f8fafc]'
            }`}
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            <span>{showAdvanced ? 'Hide Advanced' : 'Advanced'}</span>
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {/* Title */}
        <div className="md:col-span-2">
          <div className="flex items-center justify-between mb-1.5">
            <label className="text-xs font-semibold text-[#3c4043]">
              Article Title <span className="text-[#c5221f]">*</span>
            </label>
            <span
              className={`text-[11px] font-mono tabular-nums ${
                titleLength >= 40 && titleLength <= 70
                  ? 'text-[#137333] font-semibold'
                  : titleLength > 70
                  ? 'text-[#c5221f]'
                  : 'text-[#5f6368]'
              }`}
            >
              {titleLength}/70 chars{' '}
              {titleLength >= 40 && titleLength <= 70
                ? '· Optimal'
                : titleLength > 70
                ? '· Truncated on Google'
                : ''}
            </span>
          </div>
          <input
            type="text"
            value={article.title}
            onChange={(e) => handleTitleChange(e.target.value)}
            placeholder="e.g. A Practical Guide to Better Everyday Choices"
            className="w-full h-10 text-sm font-medium px-3.5 bg-white border border-[#dadce0] rounded-lg focus:outline-none focus:border-[#1a73e8] focus:ring-1 focus:ring-[#1a73e8] text-[#202124] transition-colors"
          />
        </div>

        {/* Slug / Filename */}
        <div>
          <div className="flex items-center justify-between mb-1.5">
            <label className="text-xs font-semibold text-[#3c4043] flex items-center gap-2">
              <span>URL Slug</span>
              <button
                type="button"
                onClick={() => setAutoSlug(!autoSlug)}
                className="text-[11px] text-[#5f6368] hover:text-[#1a73e8] flex items-center gap-1 font-normal cursor-pointer"
                title={
                  autoSlug
                    ? 'Auto-sync from title is ON. Click to edit manually.'
                    : 'Auto-sync is OFF. Click to re-sync.'
                }
              >
                {autoSlug ? (
                  <Lock className="w-3 h-3 text-[#137333]" />
                ) : (
                  <Unlock className="w-3 h-3 text-[#b06000]" />
                )}
                <span>{autoSlug ? 'Auto' : 'Manual'}</span>
              </button>
            </label>
            <span className="text-[11px] text-[#5f6368] font-mono truncate max-w-[150px]">
              blog/{article.slug}.html
            </span>
          </div>
          <input
            type="text"
            value={article.slug}
            onChange={(e) => {
              setAutoSlug(false);
              onChange({ slug: slugify(e.target.value) });
            }}
            placeholder="practical-guide"
            className="w-full h-9 font-mono text-xs px-3 bg-white border border-[#dadce0] rounded-lg focus:outline-none focus:border-[#1a73e8] text-[#202124] transition-colors"
          />
        </div>

        {/* Category */}
        <div>
          <div className="flex items-center justify-between mb-1.5">
            <label className="text-xs font-semibold text-[#3c4043]">Category</label>
            <span className="text-[11px] text-[#5f6368]">Section label</span>
          </div>
          <div className="relative">
            <input
              type="text"
              value={article.category}
              onChange={(e) => onChange({ category: e.target.value })}
              placeholder="Buying guide"
              list="category-suggestions"
              className="w-full h-9 text-xs px-3 bg-white border border-[#dadce0] rounded-lg focus:outline-none focus:border-[#1a73e8] text-[#202124] transition-colors"
            />
            <datalist id="category-suggestions">
              {CATEGORY_SUGGESTIONS.map((cat) => (
                <option key={cat} value={cat} />
              ))}
            </datalist>
          </div>
        </div>

        {/* Read Time */}
        <div>
          <div className="flex items-center justify-between mb-1.5">
            <label className="text-xs font-semibold text-[#3c4043]">Reading Time</label>
            <button
              type="button"
              onClick={handleRecalculateReadTime}
              className="text-[11px] text-[#1a73e8] hover:underline flex items-center gap-1 font-medium cursor-pointer"
            >
              <Clock className="w-3 h-3" /> Recalculate
            </button>
          </div>
          <input
            type="text"
            value={article.readTime}
            onChange={(e) => onChange({ readTime: e.target.value })}
            placeholder="6 min read"
            className="w-full h-9 text-xs px-3 bg-white border border-[#dadce0] rounded-lg focus:outline-none focus:border-[#1a73e8] text-[#202124] transition-colors"
          />
        </div>

        {/* Published Date */}
        <div>
          <div className="flex items-center justify-between mb-1.5">
            <label className="text-xs font-semibold text-[#3c4043]">Published Date</label>
            <span className="text-[11px] text-[#5f6368]">ISO-8601</span>
          </div>
          <input
            type="date"
            value={article.date}
            onChange={(e) => onChange({ date: e.target.value })}
            className="w-full h-9 text-xs px-3 bg-white border border-[#dadce0] rounded-lg focus:outline-none focus:border-[#1a73e8] text-[#202124] transition-colors"
          />
        </div>

        {/* SEO Description */}
        <div className="md:col-span-2">
          <div className="flex items-center justify-between mb-1.5">
            <label className="text-xs font-semibold text-[#3c4043]">
              Meta Description (Google Search Snippet)
            </label>
            <span
              className={`text-[11px] font-mono tabular-nums ${
                descLength >= 140 && descLength <= 165
                  ? 'text-[#137333] font-semibold'
                  : descLength > 165
                  ? 'text-[#c5221f]'
                  : 'text-[#5f6368]'
              }`}
            >
              {descLength}/160 chars{' '}
              {descLength >= 140 && descLength <= 165
                ? '· Optimal'
                : descLength > 165
                ? '· Truncated'
                : '· Short'}
            </span>
          </div>
          <textarea
            value={article.description}
            onChange={(e) => onChange({ description: e.target.value })}
            rows={2}
            placeholder="Concise 140–160 character summary for search results..."
            className="w-full text-xs px-3.5 py-2.5 bg-white border border-[#dadce0] rounded-lg focus:outline-none focus:border-[#1a73e8] text-[#202124] resize-none leading-relaxed transition-colors"
          />
          <div className="w-full h-1 bg-[#e5e7eb] rounded-full overflow-hidden mt-1.5">
            <div
              className={`h-full transition-all duration-300 ${
                descLength < 100
                  ? 'bg-[#dadce0]'
                  : descLength < 140
                  ? 'bg-[#f9ab00]'
                  : descLength <= 165
                  ? 'bg-[#137333]'
                  : 'bg-[#c5221f]'
              }`}
              style={{ width: `${Math.min(100, (descLength / 160) * 100)}%` }}
            />
          </div>
        </div>

        {/* Keyword Strategy */}
        <div className="md:col-span-2 pt-3 border-t border-[#e5e7eb]">
          <div className="flex items-center justify-between mb-2.5">
            <div className="flex items-center gap-1.5">
              <Tag className="w-3.5 h-3.5 text-[#1a73e8]" />
              <span className="text-xs font-semibold text-[#202124]">
                Keyword Strategy &amp; Search Intent
              </span>
            </div>
            <div className="text-[11px] font-mono tabular-nums text-[#5f6368]">
              {(() => {
                let totalWords = (article.title + ' ' + article.description)
                  .trim()
                  .split(/\s+/)
                  .filter(Boolean).length;
                article.sections.forEach((s) => {
                  totalWords += (
                    (s.heading || '') +
                    ' ' +
                    (s.body || '') +
                    ' ' +
                    (s.productVerdict || '')
                  )
                    .trim()
                    .split(/\s+/)
                    .filter(Boolean).length;
                  s.takeaways?.forEach(
                    (t) => (totalWords += t.trim().split(/\s+/).filter(Boolean).length)
                  );
                  s.faqItems?.forEach(
                    (f) =>
                      (totalWords += (f.question + ' ' + f.answer)
                        .trim()
                        .split(/\s+/)
                        .filter(Boolean).length)
                  );
                  s.tutorialSteps?.forEach(
                    (st) =>
                      (totalWords += (st.title + ' ' + st.instruction + ' ' + (st.tip || ''))
                        .trim()
                        .split(/\s+/)
                        .filter(Boolean).length)
                  );
                });
                const target = article.targetWordCount || 1500;
                const pct = Math.min(100, Math.round((totalWords / target) * 100));
                return `${totalWords.toLocaleString()} / ${target.toLocaleString()} words (${pct}%)`;
              })()}
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3 bg-[#f8fafc] p-4 rounded-xl border border-[#e5e7eb]">
            {/* Primary Keyword */}
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="text-[11px] font-semibold text-[#3c4043]">
                  Primary Keyword
                </label>
                {(() => {
                  if (!article.primaryKeyword) return null;
                  const kw = article.primaryKeyword.toLowerCase().trim();
                  let count = 0;
                  const fullText = (
                    article.title +
                    ' ' +
                    article.description +
                    ' ' +
                    article.sections
                      .map((s) => (s.heading || '') + ' ' + (s.body || '') + ' ' + (s.productVerdict || ''))
                      .join(' ')
                  ).toLowerCase();
                  let pos = 0;
                  while ((pos = fullText.indexOf(kw, pos)) !== -1) {
                    count++;
                    pos += kw.length;
                  }
                  return (
                    <span
                      className={`text-[10px] font-mono font-semibold tabular-nums ${
                        count >= 2 && count <= 8
                          ? 'text-[#137333]'
                          : count === 0
                          ? 'text-[#c5221f]'
                          : 'text-[#3c4043]'
                      }`}
                    >
                      {count} in post
                    </span>
                  );
                })()}
              </div>
              <input
                type="text"
                value={article.primaryKeyword || ''}
                onChange={(e) => onChange({ primaryKeyword: e.target.value })}
                placeholder="e.g. pour-over coffee drippers"
                className="w-full h-9 text-xs px-3 bg-white border border-[#dadce0] rounded-lg font-medium text-[#202124] focus:outline-none focus:border-[#1a73e8] transition-colors"
              />
            </div>

            {/* Search Intent */}
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="text-[11px] font-semibold text-[#3c4043]">Search Intent</label>
              </div>
              <select
                value={article.searchIntent || 'commercial'}
                onChange={(e) => onChange({ searchIntent: e.target.value as any })}
                className="w-full h-9 text-xs px-3 bg-white border border-[#dadce0] rounded-lg text-[#202124] focus:outline-none focus:border-[#1a73e8] transition-colors"
              >
                <option value="commercial">Commercial (Roundups / Reviews)</option>
                <option value="informational">Informational (Guides / Tutorials)</option>
                <option value="transactional">Transactional (Direct Purchase)</option>
                <option value="navigational">Navigational (Brand / Landing)</option>
              </select>
            </div>

            {/* Target Word Count */}
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="text-[11px] font-semibold text-[#3c4043]">
                  Target Word Count
                </label>
              </div>
              <input
                type="number"
                step="100"
                min="500"
                max="8000"
                value={article.targetWordCount || 1500}
                onChange={(e) => onChange({ targetWordCount: Number(e.target.value) })}
                className="w-full h-9 text-xs px-3 bg-white border border-[#dadce0] rounded-lg font-mono text-[#202124] focus:outline-none focus:border-[#1a73e8] transition-colors"
              />
            </div>

            {/* Secondary Keywords */}
            <div className="md:col-span-3 pt-1">
              <label className="block text-[11px] font-semibold text-[#3c4043] mb-1">
                Secondary &amp; LSI Keywords (comma separated)
              </label>
              <input
                type="text"
                value={(article.secondaryKeywords || []).join(', ')}
                onChange={(e) => {
                  const arr = e.target.value
                    .split(',')
                    .map((s) => s.trim())
                    .filter(Boolean);
                  onChange({ secondaryKeywords: arr });
                }}
                placeholder="e.g. ceramic dripper, brew ratio, temperature stability"
                className="w-full h-9 text-xs px-3 bg-white border border-[#dadce0] rounded-lg text-[#202124] focus:outline-none focus:border-[#1a73e8] transition-colors"
              />
              {article.secondaryKeywords && article.secondaryKeywords.length > 0 && (
                <div className="flex flex-wrap gap-1.5 mt-2">
                  {article.secondaryKeywords.map((kw, i) => {
                    const fullText = (
                      article.title +
                      ' ' +
                      article.description +
                      ' ' +
                      article.sections
                        .map((s) => (s.heading || '') + ' ' + (s.body || ''))
                        .join(' ')
                    ).toLowerCase();
                    const found = fullText.includes(kw.toLowerCase().trim());
                    return (
                      <span
                        key={i}
                        className={`text-[11px] px-2 py-0.5 rounded-md font-mono flex items-center gap-1 border ${
                          found
                            ? 'bg-[#e6f4ea] text-[#137333] border-[#ceead6] font-medium'
                            : 'bg-white text-[#5f6368] border-[#dadce0]'
                        }`}
                      >
                        <span>{found ? '✓' : '·'}</span>
                        <span>{kw}</span>
                      </span>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Advanced Settings Drawer */}
        {showAdvanced && (
          <div className="md:col-span-2 p-4 bg-[#f8fafc] rounded-xl border border-[#e5e7eb] grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-[11px] font-semibold text-[#3c4043] mb-1">
                Author
              </label>
              <input
                type="text"
                value={article.author}
                onChange={(e) => onChange({ author: e.target.value })}
                placeholder="Found & Forward"
                className="w-full h-9 text-xs px-3 bg-white border border-[#dadce0] rounded-lg focus:outline-none focus:border-[#1a73e8]"
              />
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-[#3c4043] mb-1">
                Canonical Base URL
              </label>
              <input
                type="text"
                value={article.canonicalBase}
                onChange={(e) => onChange({ canonicalBase: e.target.value })}
                placeholder="https://foundnforward.42web.io"
                className="w-full h-9 text-xs px-3 bg-white border border-[#dadce0] rounded-lg font-mono focus:outline-none focus:border-[#1a73e8]"
              />
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-[#3c4043] mb-1">
                Featured Social / OG Image URL
              </label>
              <input
                type="text"
                value={article.featuredImageUrl || ''}
                onChange={(e) => onChange({ featuredImageUrl: e.target.value })}
                placeholder="https://images.unsplash.com/..."
                className="w-full h-9 text-xs px-3 bg-white border border-[#dadce0] rounded-lg font-mono focus:outline-none focus:border-[#1a73e8]"
              />
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-[#3c4043] mb-1">
                Tone of Voice
              </label>
              <select
                value={article.toneOfVoice || 'Authoritative & Discerning'}
                onChange={(e) => onChange({ toneOfVoice: e.target.value })}
                className="w-full h-9 text-xs px-3 bg-white border border-[#dadce0] rounded-lg text-[#202124] focus:outline-none focus:border-[#1a73e8]"
              >
                <option value="Authoritative & Discerning">
                  Authoritative, calm, objective
                </option>
                <option value="Conversational & Direct">Conversational, friendly &amp; direct</option>
                <option value="Technical & Analytical">Technical, data-driven &amp; analytical</option>
                <option value="Minimalist & Inspiring">Minimalist, editorial &amp; clear</option>
              </select>
            </div>

            <div className="flex flex-col justify-center space-y-2 pt-1 md:col-span-2">
              <label className="flex items-center gap-2 cursor-pointer text-xs text-[#202124]">
                <input
                  type="checkbox"
                  checked={article.showTableOfContents !== false}
                  onChange={(e) => onChange({ showTableOfContents: e.target.checked })}
                  className="rounded accent-[#1a73e8]"
                />
                <span>Include clickable numbered Table of Contents</span>
              </label>

              <label className="flex items-center gap-2 cursor-pointer text-xs text-[#202124]">
                <input
                  type="checkbox"
                  checked={article.affiliateDisclosure}
                  onChange={(e) => onChange({ affiliateDisclosure: e.target.checked })}
                  className="rounded accent-[#1a73e8]"
                />
                <span>Include affiliate disclosure notice</span>
              </label>

              <label className="flex items-center gap-2 cursor-pointer text-xs text-[#202124]">
                <input
                  type="checkbox"
                  checked={article.standaloneCss}
                  onChange={(e) => onChange({ standaloneCss: e.target.checked })}
                  className="rounded accent-[#1a73e8]"
                />
                <span>Inline all CSS (single standalone HTML file)</span>
              </label>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

