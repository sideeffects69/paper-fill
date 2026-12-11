import { validatePublicHttpUrl } from './urlSafety';

export interface WebSearchResult {
  title: string;
  url: string;
  snippet: string;
  source: 'duckduckgo' | 'wikipedia' | 'searxng' | 'tavily' | 'user_url';
}

export interface CrawledWebPage {
  title: string;
  url: string;
  domain: string;
  snippet: string;
  content: string;
  wordCount: number;
  fetchedOk: boolean;
}

export interface WebSurfReport {
  query: string;
  results: WebSearchResult[];
  pages: CrawledWebPage[];
  sources: Array<{ title: string; uri: string }>;
  providerUsed: string;
}

const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';

const MAX_HTML_BYTES = 450_000;
const MAX_PAGE_TEXT_CHARS = 3200;

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/&#(\d+);/g, (_, num) => {
      const code = Number(num);
      return Number.isFinite(code) && code >= 32 && code < 65535 ? String.fromCharCode(code) : ' ';
    });
}

/**
 * Extracts clean, human-readable main text and title from raw HTML.
 */
export function extractReadableTextFromHtml(html: string): { title: string; text: string } {
  const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const title = titleMatch ? decodeHtmlEntities(titleMatch[1].replace(/\s+/g, ' ').trim()) : '';

  // Prefer <article> or <main> if substantial content exists there
  const articleMatch = html.match(/<article[^>]*>([\s\S]*?)<\/article>/i);
  const mainMatch = html.match(/<main[^>]*>([\s\S]*?)<\/main>/i);
  const bodyMatch = html.match(/<body[^>]*>([\s\S]*?)<\/body>/i);

  let target =
    (articleMatch && articleMatch[1].length > 500 ? articleMatch[1] : '') ||
    (mainMatch && mainMatch[1].length > 500 ? mainMatch[1] : '') ||
    (bodyMatch ? bodyMatch[1] : html);

  target = target
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
    .replace(/<svg[\s\S]*?<\/svg>/gi, ' ')
    .replace(/<nav[\s\S]*?<\/nav>/gi, ' ')
    .replace(/<footer[\s\S]*?<\/footer>/gi, ' ')
    .replace(/<header[\s\S]*?<\/header>/gi, ' ')
    .replace(/<aside[\s\S]*?<\/aside>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<\/(p|div|h1|h2|h3|h4|li|tr|section|article)>/gi, '\n')
    .replace(/<[^>]+>/g, ' ');

  const cleaned = decodeHtmlEntities(target)
    .replace(/[ \t]+/g, ' ')
    .replace(/\n\s*\n+/g, '\n')
    .trim();

  return {
    title,
    text: cleaned.slice(0, MAX_PAGE_TEXT_CHARS),
  };
}

/**
 * Parses DuckDuckGo HTML search results without requiring any API key.
 */
export function parseDuckDuckGoHtml(html: string): WebSearchResult[] {
  const results: WebSearchResult[] = [];
  const seen = new Set<string>();

  // Match result links: <a rel="nofollow" class="result__a" href="...">Title</a>
  const linkRegex = /<a[^>]*class=["'][^"']*result__a[^"']*["'][^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
  const snippetRegex = /<(?:a|div)[^>]*class=["'][^"']*result__snippet[^"']*["'][^>]*>([\s\S]*?)<\/(?:a|div)>/gi;

  const snippets: string[] = [];
  let sMatch: RegExpExecArray | null;
  while ((sMatch = snippetRegex.exec(html)) !== null) {
    snippets.push(decodeHtmlEntities(sMatch[1].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()));
  }

  let match: RegExpExecArray | null;
  let idx = 0;
  while ((match = linkRegex.exec(html)) !== null) {
    let rawHref = decodeHtmlEntities(match[1].trim());
    const rawTitle = decodeHtmlEntities(match[2].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim());

    // Unwrap DuckDuckGo uddg redirect URL if present
    if (rawHref.includes('uddg=')) {
      try {
        const ddgUrl = new URL(rawHref.startsWith('//') ? `https:${rawHref}` : rawHref, 'https://duckduckgo.com');
        const unwrapped = ddgUrl.searchParams.get('uddg');
        if (unwrapped) rawHref = unwrapped;
      } catch {
        // ignore unwrap errors
      }
    } else if (rawHref.startsWith('//')) {
      rawHref = `https:${rawHref}`;
    }

    try {
      const valid = validatePublicHttpUrl(rawHref);
      if (!seen.has(valid.href) && rawTitle) {
        seen.add(valid.href);
        results.push({
          title: rawTitle,
          url: valid.href,
          snippet: snippets[idx] || '',
          source: 'duckduckgo',
        });
      }
    } catch {
      // Skip non-public or malformed URLs
    }
    idx += 1;
    if (results.length >= 8) break;
  }

  return results;
}

/**
 * Optional Tavily API search (if TAVILY_API_KEY is configured in .env)
 */
async function searchViaTavily(query: string, maxResults: number): Promise<WebSearchResult[]> {
  const apiKey = process.env.TAVILY_API_KEY?.trim();
  if (!apiKey) return [];
  try {
    const res = await fetch('https://api.tavily.com/search', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        api_key: apiKey,
        query,
        search_depth: 'basic',
        max_results: maxResults,
      }),
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return [];
    const data: any = await res.json();
    if (!Array.isArray(data?.results)) return [];
    const out: WebSearchResult[] = [];
    for (const r of data.results) {
      try {
        const u = validatePublicHttpUrl(r.url);
        out.push({
          title: String(r.title || u.hostname),
          url: u.href,
          snippet: String(r.content || '').slice(0, 400),
          source: 'tavily',
        });
      } catch {
        // skip
      }
    }
    return out;
  } catch {
    return [];
  }
}

/**
 * Optional local/self-hosted SearXNG search (if SEARXNG_URL is configured in .env)
 */
async function searchViaSearxng(query: string, maxResults: number): Promise<WebSearchResult[]> {
  const base = process.env.SEARXNG_URL?.trim();
  if (!base) return [];
  try {
    const endpoint = new URL('/search', base);
    endpoint.searchParams.set('q', query);
    endpoint.searchParams.set('format', 'json');
    const res = await fetch(endpoint.href, {
      headers: { Accept: 'application/json', 'User-Agent': USER_AGENT },
      signal: AbortSignal.timeout(7000),
    });
    if (!res.ok) return [];
    const data: any = await res.json();
    if (!Array.isArray(data?.results)) return [];
    const out: WebSearchResult[] = [];
    for (const r of data.results.slice(0, maxResults)) {
      try {
        const u = validatePublicHttpUrl(r.url);
        out.push({
          title: String(r.title || u.hostname),
          url: u.href,
          snippet: String(r.content || '').slice(0, 400),
          source: 'searxng',
        });
      } catch {
        // skip
      }
    }
    return out;
  } catch {
    return [];
  }
}

/**
 * Zero-key live DuckDuckGo web search
 */
async function searchViaDuckDuckGo(query: string): Promise<WebSearchResult[]> {
  try {
    const url = `https://html.duckduckgo.com/html/?q=${encodeURIComponent(query)}`;
    const res = await fetch(url, {
      headers: {
        'User-Agent': USER_AGENT,
        Accept: 'text/html,application/xhtml+xml',
        'Accept-Language': 'en-US,en;q=0.9',
      },
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return [];
    const html = await res.text();
    return parseDuckDuckGoHtml(html);
  } catch {
    return [];
  }
}

/**
 * Zero-key Wikipedia REST/Search fallback for factual & explainer topics
 */
async function searchViaWikipedia(query: string, limit = 3): Promise<WebSearchResult[]> {
  try {
    const url = `https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(
      query
    )}&srlimit=${limit}&format=json&origin=*`;
    const res = await fetch(url, {
      headers: { 'User-Agent': 'FoundForwardEditorialSurfer/1.0' },
      signal: AbortSignal.timeout(6000),
    });
    if (!res.ok) return [];
    const data: any = await res.json();
    const items = data?.query?.search;
    if (!Array.isArray(items)) return [];
    return items.map((item: any) => ({
      title: String(item.title || ''),
      url: `https://en.wikipedia.org/wiki/${encodeURIComponent(String(item.title || '').replace(/ /g, '_'))}`,
      snippet: decodeHtmlEntities(String(item.snippet || '').replace(/<[^>]+>/g, '')),
      source: 'wikipedia' as const,
    }));
  } catch {
    return [];
  }
}

/**
 * Reads Wikipedia pages via MediaWiki's official plaintext extract API (avoids 403 HTML bot blocks).
 */
async function fetchWikipediaExtract(validUrl: URL): Promise<CrawledWebPage | null> {
  const host = validUrl.hostname.toLowerCase();
  if (!host.endsWith('.wikipedia.org') || !validUrl.pathname.startsWith('/wiki/')) {
    return null;
  }
  const slug = decodeURIComponent(validUrl.pathname.slice('/wiki/'.length)).replace(/_/g, ' ').trim();
  if (!slug || slug.includes(':')) return null;

  try {
    const apiUrl = new URL(`https://${host}/w/api.php`);
    apiUrl.searchParams.set('action', 'query');
    apiUrl.searchParams.set('prop', 'extracts');
    apiUrl.searchParams.set('explaintext', '1');
    apiUrl.searchParams.set('exchars', String(MAX_PAGE_TEXT_CHARS));
    apiUrl.searchParams.set('redirects', '1');
    apiUrl.searchParams.set('titles', slug);
    apiUrl.searchParams.set('format', 'json');

    const res = await fetch(apiUrl.href, {
      headers: {
        'User-Agent': 'FoundForwardEditorialSurfer/1.0 (https://foundnforward.42web.io)',
        Accept: 'application/json',
      },
      signal: AbortSignal.timeout(6500),
    });
    if (!res.ok) return null;
    const data: any = await res.json();
    const pagesObj = data?.query?.pages || {};
    const firstKey = Object.keys(pagesObj)[0];
    const page = firstKey ? pagesObj[firstKey] : null;
    const text = String(page?.extract || '').trim();
    if (!text || text.length < 80) return null;

    const title = String(page?.title || slug).trim();
    const cleanText = text.replace(/\n{3,}/g, '\n\n').slice(0, MAX_PAGE_TEXT_CHARS);
    return {
      title,
      url: validUrl.href,
      domain: host.replace(/^www\./, ''),
      snippet: cleanText.slice(0, 260),
      content: cleanText,
      wordCount: cleanText.split(/\s+/).filter(Boolean).length,
      fetchedOk: true,
    };
  } catch {
    return null;
  }
}

/**
 * Safely fetches a single public web page with redirect validation and size caps.
 */
export async function fetchPublicWebPage(rawUrl: string, fallbackTitle = '', fallbackSnippet = ''): Promise<CrawledWebPage> {
  const validUrl = validatePublicHttpUrl(rawUrl);

  // Fast, reliable path for Wikipedia articles via official MediaWiki extract API
  const wikiPage = await fetchWikipediaExtract(validUrl);
  if (wikiPage) {
    return wikiPage;
  }

  try {
    const res = await fetch(validUrl.href, {
      headers: {
        'User-Agent': USER_AGENT,
        Accept: 'text/html,application/xhtml+xml,text/plain;q=0.9',
        'Accept-Language': 'en-US,en;q=0.9',
      },
      redirect: 'follow',
      signal: AbortSignal.timeout(7000),
    });

    // Re-verify final redirected URL to guard against open-redirect SSRF
    if (res.url) {
      validatePublicHttpUrl(res.url);
    }

    if (!res.ok) {
      return {
        title: fallbackTitle || validUrl.hostname,
        url: validUrl.href,
        domain: validUrl.hostname.replace(/^www\./, ''),
        snippet: fallbackSnippet,
        content: fallbackSnippet,
        wordCount: fallbackSnippet.split(/\s+/).filter(Boolean).length,
        fetchedOk: false,
      };
    }

    const contentType = (res.headers.get('content-type') || '').toLowerCase();
    if (!contentType.includes('text/html') && !contentType.includes('text/plain') && !contentType.includes('application/xhtml')) {
      return {
        title: fallbackTitle || validUrl.hostname,
        url: validUrl.href,
        domain: validUrl.hostname.replace(/^www\./, ''),
        snippet: fallbackSnippet,
        content: fallbackSnippet,
        wordCount: fallbackSnippet.split(/\s+/).filter(Boolean).length,
        fetchedOk: false,
      };
    }

    // Stream read with byte cap so huge pages never exhaust memory
    const reader = res.body?.getReader();
    let html = '';
    if (reader) {
      const decoder = new TextDecoder('utf-8', { fatal: false });
      let received = 0;
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        received += value.byteLength;
        html += decoder.decode(value, { stream: true });
        if (received >= MAX_HTML_BYTES) {
          await reader.cancel().catch(() => {});
          break;
        }
      }
    } else {
      html = (await res.text()).slice(0, MAX_HTML_BYTES);
    }

    const extracted = extractReadableTextFromHtml(html);
    const content = extracted.text.length > 140 ? extracted.text : fallbackSnippet;
    return {
      title: extracted.title || fallbackTitle || validUrl.hostname,
      url: res.url || validUrl.href,
      domain: validUrl.hostname.replace(/^www\./, ''),
      snippet: fallbackSnippet || content.slice(0, 240),
      content,
      wordCount: content.split(/\s+/).filter(Boolean).length,
      fetchedOk: extracted.text.length > 140,
    };
  } catch {
    return {
      title: fallbackTitle || validUrl.hostname,
      url: validUrl.href,
      domain: validUrl.hostname.replace(/^www\./, ''),
      snippet: fallbackSnippet,
      content: fallbackSnippet,
      wordCount: fallbackSnippet.split(/\s+/).filter(Boolean).length,
      fetchedOk: false,
    };
  }
}

/**
 * Full live Internet Surfing pipeline:
 * 1. Searches the live web (Tavily / SearXNG / DuckDuckGo + Wikipedia supplement).
 * 2. Reads user-provided reference URLs (if any) + top live search results in parallel.
 * 3. Returns clean grounded excerpts and clickable source citations usable by BOTH LM Studio & Gemini.
 */
export async function surfWebForTopic(
  query: string,
  options: { maxPages?: number; referenceUrls?: string[] } = {}
): Promise<WebSurfReport> {
  const maxPages = Math.max(1, Math.min(options.maxPages ?? 4, 6));
  const cleanQuery = String(query || '').trim();
  const referenceUrls = Array.isArray(options.referenceUrls) ? options.referenceUrls : [];

  let providerUsed = 'duckduckgo';
  let results: WebSearchResult[] = [];

  // 1. Optional Tavily or SearXNG if user configured them in .env
  if (process.env.TAVILY_API_KEY) {
    results = await searchViaTavily(cleanQuery, 6);
    if (results.length > 0) providerUsed = 'tavily';
  }
  if (results.length === 0 && process.env.SEARXNG_URL) {
    results = await searchViaSearxng(cleanQuery, 6);
    if (results.length > 0) providerUsed = 'searxng';
  }

  // 2. Default zero-key live DuckDuckGo search
  if (results.length === 0) {
    results = await searchViaDuckDuckGo(cleanQuery);
    providerUsed = 'duckduckgo';
  }

  // 3. Supplement with Wikipedia when results are thin (great for explainers, guides, science, travel)
  if (results.length < 3) {
    const wiki = await searchViaWikipedia(cleanQuery, 3);
    const seen = new Set(results.map((r) => r.url));
    for (const w of wiki) {
      if (!seen.has(w.url)) {
        seen.add(w.url);
        results.push(w);
      }
    }
    if (results.length > 0 && providerUsed === 'duckduckgo' && results.every((r) => r.source === 'wikipedia')) {
      providerUsed = 'wikipedia';
    }
  }

  // 4. Prepend any explicit reference URLs provided by the user
  const userEntries: WebSearchResult[] = [];
  for (const raw of referenceUrls.slice(0, 3)) {
    try {
      const u = validatePublicHttpUrl(raw);
      userEntries.push({
        title: u.hostname,
        url: u.href,
        snippet: 'User-provided reference source',
        source: 'user_url',
      });
    } catch {
      // ignore invalid user URL
    }
  }

  const combinedCandidates = [...userEntries, ...results];
  const uniqueToCrawl: WebSearchResult[] = [];
  const seenCrawl = new Set<string>();
  for (const item of combinedCandidates) {
    if (!seenCrawl.has(item.url)) {
      seenCrawl.add(item.url);
      uniqueToCrawl.push(item);
    }
    if (uniqueToCrawl.length >= maxPages) break;
  }

  // 5. Fetch & extract readable content in parallel
  const pages = await Promise.all(
    uniqueToCrawl.map((item) => fetchPublicWebPage(item.url, item.title, item.snippet))
  );

  // Build deduplicated clickable source list
  const sourcesMap = new Map<string, { title: string; uri: string }>();
  for (const p of pages) {
    sourcesMap.set(p.url, { title: p.title || p.domain, uri: p.url });
  }
  for (const r of results) {
    if (!sourcesMap.has(r.url)) {
      sourcesMap.set(r.url, { title: r.title, uri: r.url });
    }
  }

  return {
    query: cleanQuery,
    results,
    pages,
    sources: Array.from(sourcesMap.values()).slice(0, 10),
    providerUsed,
  };
}

export interface MultiQuerySurfReport extends WebSurfReport {
  queriesExecuted: string[];
  browseLog: string[];
}

/**
 * Multi-query autonomous web surfer designed to act as the "web browser" for offline local AI models
 * (Qwen on LM Studio, Ollama, etc.). Runs 1-3 targeted queries, deduplicates the best live pages,
 * reads them safely in parallel, and records a transparent browsing trace.
 */
export async function surfWebMultiQuery(
  queries: string[],
  options: { maxPages?: number; referenceUrls?: string[] } = {}
): Promise<MultiQuerySurfReport> {
  const cleanQueries = Array.from(
    new Set(
      (queries || [])
        .map((q) => String(q || '').trim())
        .filter((q) => q.length >= 2)
    )
  ).slice(0, 3);

  const primaryQuery = cleanQueries[0] || '';
  if (!primaryQuery) {
    return {
      query: '',
      queriesExecuted: [],
      browseLog: ['No search queries provided.'],
      results: [],
      pages: [],
      sources: [],
      providerUsed: 'none',
    };
  }

  const maxPages = Math.max(1, Math.min(options.maxPages ?? 5, 6));
  const browseLog: string[] = [];

  // Search all planned queries in parallel
  const searchBatches = await Promise.all(
    cleanQueries.map(async (q) => {
      browseLog.push(`Searched web for: "${q}"`);
      let batch: WebSearchResult[] = [];
      let backend = 'duckduckgo';

      if (process.env.TAVILY_API_KEY) {
        batch = await searchViaTavily(q, 5);
        if (batch.length > 0) backend = 'tavily';
      }
      if (batch.length === 0 && process.env.SEARXNG_URL) {
        batch = await searchViaSearxng(q, 5);
        if (batch.length > 0) backend = 'searxng';
      }
      if (batch.length === 0) {
        batch = await searchViaDuckDuckGo(q);
        backend = 'duckduckgo';
      }
      if (batch.length < 2) {
        const wiki = await searchViaWikipedia(q, 3);
        const seen = new Set(batch.map((r) => r.url));
        for (const w of wiki) {
          if (!seen.has(w.url)) {
            seen.add(w.url);
            batch.push(w);
          }
        }
        if (batch.length > 0 && batch.every((r) => r.source === 'wikipedia')) {
          backend = 'wikipedia';
        }
      }
      return { q, batch, backend };
    })
  );

  // Deduplicate combined results across all queries
  const allResults: WebSearchResult[] = [];
  const seenUrls = new Set<string>();
  const usedBackends = new Set<string>();

  for (const { batch, backend } of searchBatches) {
    if (batch.length > 0) usedBackends.add(backend);
    for (const item of batch) {
      if (!seenUrls.has(item.url)) {
        seenUrls.add(item.url);
        allResults.push(item);
      }
    }
  }

  browseLog.push(`Found ${allResults.length} unique live web results across ${cleanQueries.length} quer${cleanQueries.length === 1 ? 'y' : 'ies'}.`);

  // Prepend any explicit reference/pinned URLs from the user
  const userEntries: WebSearchResult[] = [];
  for (const raw of (options.referenceUrls || []).slice(0, 4)) {
    try {
      const u = validatePublicHttpUrl(raw);
      userEntries.push({
        title: u.hostname,
        url: u.href,
        snippet: 'Pinned browser source',
        source: 'user_url',
      });
    } catch {
      // ignore invalid URLs
    }
  }

  const toCrawl: WebSearchResult[] = [];
  const seenCrawl = new Set<string>();
  for (const item of [...userEntries, ...allResults]) {
    if (!seenCrawl.has(item.url)) {
      seenCrawl.add(item.url);
      toCrawl.push(item);
    }
    if (toCrawl.length >= maxPages) break;
  }

  // Open & read each selected web page in parallel
  const pages = await Promise.all(
    toCrawl.map((item) => fetchPublicWebPage(item.url, item.title, item.snippet))
  );

  const okCount = pages.filter((p) => p.fetchedOk).length;
  const totalWords = pages.reduce((acc, p) => acc + (p.wordCount || 0), 0);
  browseLog.push(`Opened ${pages.length} web pages (${okCount} full articles extracted · ~${totalWords.toLocaleString()} words read).`);

  const sourcesMap = new Map<string, { title: string; uri: string }>();
  for (const p of pages) {
    sourcesMap.set(p.url, { title: p.title || p.domain, uri: p.url });
  }
  for (const r of allResults) {
    if (!sourcesMap.has(r.url)) {
      sourcesMap.set(r.url, { title: r.title, uri: r.url });
    }
  }

  return {
    query: primaryQuery,
    queriesExecuted: cleanQueries,
    browseLog,
    results: allResults.slice(0, 12),
    pages,
    sources: Array.from(sourcesMap.values()).slice(0, 12),
    providerUsed: Array.from(usedBackends).join(' + ') || 'duckduckgo',
  };
}

