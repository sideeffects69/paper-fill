import express from 'express';
import dotenv from 'dotenv';
import path from 'path';
import fs from 'fs/promises';
import { fileURLToPath } from 'url';
import * as ftp from 'basic-ftp';
import { Readable } from 'stream';
import {
  convertRawHtmlToTheme,
  sanitizeThemeCss,
  sanitizeThemeHtml,
} from './src/utils/themeEngine';
import { fetchPublicWebPage, surfWebForTopic, surfWebMultiQuery } from './src/server/webSurfer';
import {
  autoDetectLocalAiEndpoints,
  checkLmStudioStatus,
  checkOllamaStatus,
  cleanLlmJsonText,
  generateTextWithActiveProvider,
  getMachineLanIpv4Addresses,
  isLocalProvider,
  probeLocalAiEndpoint,
  resolveActiveProvider,
  resolveLmStudioBaseUrl,
  resolveOllamaBaseUrl,
  testActiveProviderConnection,
  type AiRequestOverrides,
} from './src/server/aiProvider';
import {
  ARCHETYPE_METADATA,
  inferArticleArchetype,
  normalizeArchetype,
  type ArticleArchetype,
} from './src/server/articleArchetype';
import {
  sanitizeExternalHttpUrl as safeExternalUrl,
  validateCustomAiEndpointUrl,
  validateLocalAiEndpointUrl,
  validatePublicHttpUrl,
} from './src/server/urlSafety';
import {
  buildWritingSkillPromptBlock,
  type WritingSkill,
} from './src/utils/writingSkills';
import {
  extractStoreProductFromUrl,
  searchOnlineStores,
  SUPPORTED_STORES,
  type AffiliateStoreTags,
} from './src/server/storeResearch';

dotenv.config();

process.on('uncaughtException', (err) => {
  console.error('Process uncaughtException:', err);
});

process.on('unhandledRejection', (reason, promise) => {
  console.error('Process unhandledRejection at:', promise, 'reason:', reason);
});

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function getPort(): number {
  const portArgIndex = process.argv.indexOf('--port');
  if (portArgIndex !== -1 && process.argv[portArgIndex + 1]) {
    const parsed = parseInt(process.argv[portArgIndex + 1], 10);
    if (!isNaN(parsed) && parsed > 0) return parsed;
  }
  return Number(process.env.PORT) || 3000;
}

function getHost(): string {
  const hostArgIndex = process.argv.indexOf('--host');
  if (hostArgIndex !== -1 && process.argv[hostArgIndex + 1]) {
    return process.argv[hostArgIndex + 1];
  }
  return process.env.HOST || '0.0.0.0';
}

const app = express();
const PORT = getPort();
const HOST = getHost();

app.disable('x-powered-by');
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  next();
});
app.use(express.json({ limit: '15mb' }));

import { sanitizeError } from './src/utils/aiSafety.js';
import { 
  buildEvidenceFirstAnalysisPrompt, 
  validateAndCleanProductAnalysis, 
  generateDeterministicEvidenceAnalysis,
  ProductEvidenceInput 
} from './src/utils/productAnalysis.js';
import {
  buildResearchBriefPrompt,
  validateAndCleanResearchBrief,
  generateDeterministicResearchBrief,
  formatBriefForArticlePrompt,
  ResearchBriefInput
} from './src/utils/researchBrief.js';
import {
  buildSectionEditPrompt,
  sanitizeAndPreserveSection,
  generateDeterministicSectionEdit,
  SmartEditInstructionId,
  SectionEditContext
} from './src/utils/sectionEditor.js';

const AI_CONFIG_FILE_PATH = path.resolve(process.cwd(), 'data', 'ai-config.json');

async function readDiskAiConfig(): Promise<any> {
  try {
    const raw = await fs.readFile(AI_CONFIG_FILE_PATH, 'utf-8');
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

async function writeDiskAiConfig(cfg: any): Promise<void> {
  await fs.mkdir(path.dirname(AI_CONFIG_FILE_PATH), { recursive: true });
  await fs.writeFile(AI_CONFIG_FILE_PATH, JSON.stringify(cfg, null, 2), 'utf-8');
}

function parseAiOverrides(raw: any): AiRequestOverrides {
  if (!raw || typeof raw !== 'object') return {};
  const allowedProviders = ['auto', 'gemini', 'lmstudio', 'ollama', 'llamacpp', 'custom_local'];
  const allowedModes = ['auto', 'local', 'custom', 'gemini'];
  const allowedPresets = ['ollama', 'lmstudio', 'llamacpp', 'openrouter', 'groq', 'openai', 'deepseek', 'custom'];

  const provider = allowedProviders.includes(raw.provider) ? raw.provider : undefined;
  const providerMode = allowedModes.includes(raw.providerMode) ? raw.providerMode : undefined;
  const preset = allowedPresets.includes(raw.preset) ? raw.preset : undefined;

  return {
    provider,
    providerMode,
    preset,
    baseUrl: typeof raw.baseUrl === 'string' && raw.baseUrl.trim() ? raw.baseUrl.trim() : undefined,
    model: typeof raw.model === 'string' && raw.model.trim() ? raw.model.trim() : undefined,
    apiKey: typeof raw.apiKey === 'string' && raw.apiKey.trim() ? raw.apiKey.trim() : undefined,
    temperature: typeof raw.temperature === 'number' && Number.isFinite(raw.temperature) ? raw.temperature : undefined,
    maxTokens: typeof raw.maxTokens === 'number' && Number.isFinite(raw.maxTokens) ? raw.maxTokens : undefined,
    customSystemPrompt:
      typeof raw.customSystemPrompt === 'string' && raw.customSystemPrompt.trim()
        ? raw.customSystemPrompt.trim().slice(0, 2000)
        : undefined,
    lmStudioUrl: typeof raw.lmStudioUrl === 'string' && raw.lmStudioUrl.trim() ? raw.lmStudioUrl.trim() : undefined,
    lmStudioModel: typeof raw.lmStudioModel === 'string' && raw.lmStudioModel.trim() ? raw.lmStudioModel.trim() : undefined,
    ollamaUrl: typeof raw.ollamaUrl === 'string' && raw.ollamaUrl.trim() ? raw.ollamaUrl.trim() : undefined,
    ollamaModel: typeof raw.ollamaModel === 'string' && raw.ollamaModel.trim() ? raw.ollamaModel.trim() : undefined,
    customLocalUrl: typeof raw.customLocalUrl === 'string' && raw.customLocalUrl.trim() ? raw.customLocalUrl.trim() : undefined,
    customLocalModel: typeof raw.customLocalModel === 'string' && raw.customLocalModel.trim() ? raw.customLocalModel.trim() : undefined,
  };
}

/**
 * Resolves AI overrides from request body (req.body.aiConfig) merged cleanly on top of saved disk data/ai-config.json.
 * Guarantees every single API route works offline with the user's Local/LAN AI server.
 */
async function resolveRequestAiOverrides(reqBody?: any): Promise<AiRequestOverrides> {
  const disk = await readDiskAiConfig();
  const diskOverrides = parseAiOverrides(disk);
  const reqRaw = reqBody?.aiConfig || (reqBody?.provider || reqBody?.baseUrl ? reqBody : null);
  const reqOverrides = parseAiOverrides(reqRaw);
  return {
    ...diskOverrides,
    ...Object.fromEntries(Object.entries(reqOverrides).filter(([, v]) => v !== undefined)),
  };
}

function cleanJsonText(rawText: string): string {
  return cleanLlmJsonText(rawText);
}

// -------------------------------------------------------------
// 1. PRODUCT LISTING CRAWLER & AI ANALYZER
// -------------------------------------------------------------
app.post('/api/crawl-product', async (req, res) => {
  let parsedUrl: URL | null = null;
  let ogTitle = '';
  let ogDesc = '';
  let ogImage = '';
  let ogPrice = '';

  try {
    const { url } = req.body;
    let rawUrl = (url || '').trim();
    if (!rawUrl) {
      return res.status(400).json({ error: 'Please enter a product URL.' });
    }

    // Auto-prepend https:// if protocol is omitted
    if (!rawUrl.startsWith('http://') && !rawUrl.startsWith('https://')) {
      rawUrl = 'https://' + rawUrl;
    }

    try {
      parsedUrl = validatePublicHttpUrl(rawUrl);
    } catch (urlErr: any) {
      return res.status(400).json({ error: urlErr?.message || 'Invalid URL format. Please check the web address (e.g. https://example.com/product).' });
    }

    // Crawl target page with user-agent and bounded 7s timeout
    let pageHtml = '';
    try {
      const response = await fetch(parsedUrl.href, {
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
          'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
          'Accept-Language': 'en-US,en;q=0.9',
        },
        signal: AbortSignal.timeout(7000),
      });
      pageHtml = await response.text();
    } catch (crawlErr: any) {
      console.warn('Direct crawl fetch notice:', crawlErr.message);
    }

    // Robust meta tag extraction (handles both attribute orders and entity decoding)
    const getMeta = (prop: string): string => {
      if (!pageHtml) return '';
      const regex1 = new RegExp(`<meta\\s+[^>]*(?:property|name)=["'](?:og:)?${prop}["'][^>]*content=["']([^"']+)["']`, 'i');
      const match1 = pageHtml.match(regex1);
      if (match1 && match1[1]) return match1[1].replace(/&amp;/g, '&').trim();

      const regex2 = new RegExp(`<meta\\s+[^>]*content=["']([^"']+)["'][^>]*(?:property|name)=["'](?:og:)?${prop}["']`, 'i');
      const match2 = pageHtml.match(regex2);
      if (match2 && match2[1]) return match2[1].replace(/&amp;/g, '&').trim();

      return '';
    };

    let ldBrand = '';
    let ldRating: string | number = '';
    let ldReviewCount: string | number = '';
    let ldMaterial = '';

    // Extract JSON-LD product data if available
    try {
      if (pageHtml) {
        const ldMatches = pageHtml.match(/<script\b[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi);
        if (ldMatches) {
          for (const tag of ldMatches) {
            const jsonText = tag.replace(/<\/?script[^>]*>/gi, '').trim();
            try {
              const parsed = JSON.parse(jsonText);
              const items = Array.isArray(parsed) ? parsed : (parsed['@graph'] || [parsed]);
              for (const item of items) {
                if (item && (item['@type'] === 'Product' || item['@type'] === 'IndividualProduct')) {
                  if (item.name && !ogTitle) ogTitle = String(item.name).trim();
                  if (item.description && !ogDesc) ogDesc = String(item.description).trim();
                  if (item.image && !ogImage) {
                    const img = Array.isArray(item.image) ? item.image[0] : (item.image.url || item.image);
                    if (typeof img === 'string') ogImage = img;
                  }
                  const offer = Array.isArray(item.offers) ? item.offers[0] : item.offers;
                  if (offer && offer.price && !ogPrice) {
                    ogPrice = String(offer.price);
                  }
                  if (item.brand && !ldBrand) {
                    ldBrand = typeof item.brand === 'object' ? String(item.brand.name || '') : String(item.brand);
                  }
                  if (item.material && !ldMaterial) {
                    ldMaterial = String(item.material);
                  }
                  if (item.aggregateRating && !ldRating) {
                    ldRating = item.aggregateRating.ratingValue || '';
                    ldReviewCount = item.aggregateRating.reviewCount || item.aggregateRating.ratingCount || '';
                  }
                }
              }
            } catch {}
          }
        }
      }
    } catch {}

    const titleMatch = pageHtml ? pageHtml.match(/<title[^>]*>([^<]+)<\/title>/i) : null;
    const pageTitle = titleMatch ? titleMatch[1].trim() : '';

    if (!ogTitle) {
      ogTitle = getMeta('title') || pageTitle;
    }
    if (!ogDesc) {
      ogDesc = getMeta('description');
    }
    if (!ogImage) {
      ogImage = getMeta('image');
    }
    if (!ogPrice) {
      ogPrice = getMeta('price:amount') || getMeta('price');
    }

    // Normalize image URL (unescape entities, resolve relative paths)
    if (ogImage) {
      ogImage = ogImage.replace(/&amp;/g, '&').trim();
      if (ogImage.startsWith('//')) {
        ogImage = 'https:' + ogImage;
      } else if (ogImage.startsWith('/') && parsedUrl) {
        ogImage = `${parsedUrl.origin}${ogImage}`;
      } else if (!/^https?:\/\//i.test(ogImage) && parsedUrl) {
        try {
          ogImage = new URL(ogImage, parsedUrl.origin).href;
        } catch {}
      }
    }

    // Filter out common bot block / generic titles
    if (
      ogTitle.toLowerCase().includes('robot check') ||
      ogTitle.toLowerCase().includes('bot check') ||
      ogTitle.toLowerCase().includes('access denied') ||
      ogTitle.toLowerCase().includes('attention required') ||
      ogTitle.toLowerCase() === 'amazon.com' ||
      ogTitle.toLowerCase() === 'welcome'
    ) {
      ogTitle = '';
    }

    // Clean title from URL pathname if still empty
    if (!ogTitle && parsedUrl) {
      const pathParts = parsedUrl.pathname.split('/').filter(Boolean);
      const dpIndex = pathParts.indexOf('dp');
      if (dpIndex > 0 && pathParts[dpIndex - 1]) {
        ogTitle = decodeURIComponent(pathParts[dpIndex - 1]).replace(/[-_]/g, ' ');
      } else {
        const lastPart = pathParts.pop();
        if (lastPart) {
          ogTitle = decodeURIComponent(lastPart).replace(/[-_]/g, ' ').replace(/\.(html?|php)$/i, '');
        }
      }
    }

    if (!ogTitle) {
      ogTitle = 'Curated Product Pick';
    }

    // Clean price string
    if (!ogPrice && pageHtml) {
      const priceRegex = /\$\s?([0-9]+(?:\.[0-9]{2})?)/;
      const priceMatch = pageHtml.slice(0, 15000).match(priceRegex);
      if (priceMatch) ogPrice = priceMatch[1];
    }

    const bodySnippet = pageHtml
      ? pageHtml
          .replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, '')
          .replace(/<style\b[^<]*(?:(?!<\/style>)<[^<]*)*<\/style>/gi, '')
          .replace(/<[^>]+>/g, ' ')
          .replace(/\s+/g, ' ')
          .slice(0, 3000)
      : '';

    // Detect potential contradictions in page text
    const conflictingData: string[] = [];
    if (/dishwasher\s*safe/i.test(bodySnippet) && /hand\s*wash\s*(?:only)?/i.test(bodySnippet)) {
      conflictingData.push('Source text contains conflicting care instructions (both dishwasher-safe and hand-wash only mentioned)');
    }
    if (/(?:100%|solid)\s*brass/i.test(bodySnippet) && /brass\s*(?:finish|plated|plating)/i.test(bodySnippet)) {
      conflictingData.push('Source text contains contradictory material claims (both solid brass and brass-plated mentioned)');
    }

    // Construct structured evidence input
    const evidenceInput: ProductEvidenceInput = {
      productName: ogTitle,
      brand: ldBrand || parsedUrl?.hostname.replace(/^www\./, '').split('.')[0] || 'Found & Forward',
      rawUrl,
      description: ogDesc,
      price: ogPrice ? (ogPrice.startsWith('$') ? ogPrice : `$${ogPrice}`) : undefined,
      materials: ldMaterial || undefined,
      ratings: ldRating ? { score: ldRating, reviewCount: ldReviewCount } : undefined,
      bodySnippet,
      imageUrl: ogImage,
      conflictingData: conflictingData.length > 0 ? conflictingData : undefined,
      category: 'Buying guide'
    };

    const overrides = await resolveRequestAiOverrides(req.body);

    // Attempt generation through active AI (Local/LAN or Cloud Gemini)
    try {
      const prompt = buildEvidenceFirstAnalysisPrompt(evidenceInput);
      const aiResult = await generateTextWithActiveProvider({
        prompt,
        systemInstruction: 'You are an evidence-first product review analyst. Return ONLY valid JSON.',
        expectJson: true,
        timeoutMs: 45000,
        overrides,
      });
      const parsedData = JSON.parse(cleanJsonText(aiResult.text || '{}'));
      if (parsedData && parsedData.productName) {
        const cleaned = validateAndCleanProductAnalysis(parsedData, evidenceInput);
        return res.json({ success: true, data: cleaned, engine: { provider: aiResult.providerUsed, model: aiResult.modelUsed } });
      }
    } catch (aiErr: any) {
      console.warn('AI product analysis fallback notice:', sanitizeError(aiErr));
    }

    // Resilient evidence-first deterministic fallback
    const fallbackData = generateDeterministicEvidenceAnalysis(evidenceInput);
    return res.json({
      success: true,
      isFallback: true,
      data: fallbackData
    });

  } catch (error: any) {
    console.error('Crawler error:', error);
    return res.status(500).json({ error: error.message || 'Failed to analyze product listing.' });
  }
});

// -------------------------------------------------------------
// 2. AI KEYWORD & AFFILIATE SEARCH INTENT RESEARCH
// -------------------------------------------------------------
app.post('/api/keywords', async (req, res) => {
  const { product, category } = req.body;
  if (!product) {
    return res.status(400).json({ error: 'Product name or topic required' });
  }

  const overrides = await resolveRequestAiOverrides(req.body);
  const prompt = `Perform comprehensive affiliate SEO keyword research for a review article on:
Product/Topic: "${product}"
Category: "${category || 'Curated Product Review'}"
Brand: Found & Forward Journal (lifestyle, minimalism, quality essentials).

Analyze buyer intent, search phrases, and competitor ranking gaps.
Return ONLY valid JSON in this structure:
{
  "primaryKeyword": "Main target keyword phrase",
  "searchIntent": "Commercial / Transactional",
  "targetBuyer": "Profile of the ideal customer",
  "keywords": [
    { "phrase": "is [product] worth it", "intent": "Evaluation", "difficulty": "Low", "searchVolume": "Moderate", "cpcValue": "High" },
    { "phrase": "[product] vs [alternative]", "intent": "Comparison", "difficulty": "Medium", "searchVolume": "High", "cpcValue": "High" },
    { "phrase": "best [category] for everyday use", "intent": "Discovery", "difficulty": "Medium", "searchVolume": "Very High", "cpcValue": "Moderate" },
    { "phrase": "[product] long term review", "intent": "Purchase Decision", "difficulty": "Low", "searchVolume": "High", "cpcValue": "Very High" }
  ],
  "suggestedHeadings": [
    "H2: In-Depth Testing & First Impressions",
    "H2: Materials, Build Quality & Tactile Feel",
    "H2: Real-World Longevity: How It Holds Up After 6 Months",
    "H2: How It Compares to [Competitor Alternative]",
    "H2: Final Verdict: Is It Worth the Investment?"
  ],
  "monetizationTips": [
    "Place the first affiliate CTA above the fold right under the key specs.",
    "Include a side-by-side comparison box against the leading competitor.",
    "Highlight warranty and repairability details to ease purchase hesitation."
  ]
}`;

  try {
    const aiResult = await generateTextWithActiveProvider({
      prompt,
      systemInstruction: 'You are an expert affiliate SEO keyword researcher. Return ONLY valid JSON.',
      expectJson: true,
      timeoutMs: 60000,
      overrides,
    });
    const data = JSON.parse(cleanJsonText(aiResult.text || '{}'));
    return res.json({
      success: true,
      isFallback: false,
      dataSource: 'ai_estimated',
      verified: false,
      engine: { provider: aiResult.providerUsed, model: aiResult.modelUsed },
      data,
    });
  } catch (err: any) {
    console.warn('AI keyword research fallback notice:', sanitizeError(err));
  }

  // Graceful keyword fallback
  return res.json({
    success: true,
    isFallback: true,
    dataSource: 'deterministic_fallback',
    verified: false,
    data: {
      primaryKeyword: `${product} review`,
      searchIntent: "Commercial Investigation & Transactional",
      targetBuyer: "Mindful readers looking for quality, longevity, and intentional design",
      keywords: [
        { phrase: `is ${product} worth it`, intent: "Evaluation", difficulty: "Low", searchVolume: "Moderate", cpcValue: "High" },
        { phrase: `best ${product} for everyday routine`, intent: "Discovery", difficulty: "Medium", searchVolume: "High", cpcValue: "High" },
        { phrase: `${product} long term review`, intent: "Purchase Decision", difficulty: "Low", searchVolume: "High", cpcValue: "Very High" },
        { phrase: `${product} comparison guide`, intent: "Comparison", difficulty: "Medium", searchVolume: "Moderate", cpcValue: "High" }
      ],
      suggestedHeadings: [
        `H2: Why We Tested ${product}`,
        `H2: Materials, Build Quality & Daily Tactile Feel`,
        `H2: Longevity & Wear: How It Holds Up`,
        `H2: How It Compares to Alternatives`,
        `H2: Final Verdict & Purchasing Advice`
      ],
      monetizationTips: [
        "Include your primary affiliate buy button immediately under the verdict.",
        "Add an honest pros and cons list to build trust with discerning readers.",
        "Highlight durability and cost-per-use to ease purchase hesitation."
      ]
    }
  });
});

// -------------------------------------------------------------
// 3. GENERAL AI PROXY (ARTICLE GENERATION, POLISHING, FAQS)
// -------------------------------------------------------------
app.post('/api/ai', async (req, res) => {
  const { action, prompt, context } = req.body;
  const overrides = await resolveRequestAiOverrides(req.body);

  const systemInstruction = `You are the lead editor and copywriter for "Found & Forward" (https://foundnforward.42web.io).
Brand style: Warm, discerning, intentional, tactile, editorial, honest, and helpful.
Color aesthetic: Ink, warm paper, cream, sage, and terracotta coral.
Our readers appreciate objects made from natural materials (brass, porcelain, cast iron, linen, leather, wood), calm routines, and honest product reviews with zero clickbait.`;

  let userPrompt = '';
  const numProducts = Math.max(1, Math.min(Number(context?.numProducts) || (context?.isRoundup ? 5 : 1), 10));

  let productPickEvidenceInput: ProductEvidenceInput | null = null;
  if (action === 'generate_product_pick') {
    productPickEvidenceInput = {
      productName: prompt.trim(),
      category: context?.category || 'Buying guide',
      description: context?.description || context?.notes,
      price: context?.price,
      materials: context?.materials,
      specs: context?.specs,
      notes: context?.notes,
      conflictingData: context?.conflictingData,
      rawUrl: context?.url || 'https://amazon.com'
    };
    userPrompt = buildEvidenceFirstAnalysisPrompt(productPickEvidenceInput);
  } else if (action === 'generate_article') {
    if (numProducts > 1) {
      userPrompt = `Write a comprehensive, highly engaging affiliate buyer's guide and product comparison roundup for: "${prompt}".
Category: ${context?.category || 'Buying guide'}
Number of products to compare and review: ${numProducts}

Structure the article to rank in Google Search and persuade discerning readers:
1. Editorial intro addressing real-world utility and daily routine friction.
2. Key Takeaways summary with 3-4 bullet points.
3. A comparison matrix table with all ${numProducts} products.
4. For EACH of the ${numProducts} products, an evidence-grounded review section with:
   - Specific model name and realistic price
   - Evidence-based award tag ("Best Overall" only if balanced all-around superior across the set; "Best Budget" only if lowest price tier; "Best for Travel" only if compact/lightweight; otherwise "Curator's Choice" or specific functional award)
   - Evidence-grounded verdict explaining: (1) what it is best suited for, (2) supporting physical features, (3) primary trade-off, (4) target buyer, (5) who should look elsewhere
   - 3 specific pros citing physical features/specs (STRICTLY BAN naked generic praise like "great quality" or "easy to use" without supporting explanation)
   - 1 honest con citing an evidence-supported limitation or physical trade-off
5. Buying & testing methodology ("What to Look For").
6. High-intent SEO FAQ accordion with 4 buyer questions.

Respond ONLY with valid JSON matching this schema:
{
  "title": "Editorial headline designed for high CTR and Google search",
  "slug": "url-friendly-slug",
  "category": "${context?.category || 'Buying guide'}",
  "readTime": "${Math.min(12, 4 + numProducts)} min read",
  "description": "Engaging meta description under 160 characters with high search intent.",
  "heroLabel": "The Found & Forward Journal",
  "sections": [
    {
      "type": "heading_text",
      "heading": "Why We Evaluated These Options",
      "body": "Thoughtful, atmospheric opening paragraphs on finding tools that quietly perform."
    },
    {
      "type": "key_takeaways",
      "heading": "At a Glance: Key Findings",
      "takeaways": [
        "Core verdict on build quality and durability",
        "Best overall value pick for most daily routines",
        "Key trade-offs to keep in mind"
      ]
    },
    {
      "type": "comparison_table",
      "heading": "Side-by-Side Comparison Matrix",
      "comparisonRows": [
        {
          "item": "Product Name 1",
          "award": "Best Overall",
          "bestFor": "Daily reliability & comfort",
          "price": "$129.00",
          "verdict": "Unmatched overall balance"
        }
      ]
    },
    {
      "type": "product_pick",
      "heading": "#01. Top Product Name",
      "productName": "Top Product Name",
      "productTag": "Best Overall",
      "productPrice": "$129.00",
      "productUrl": "https://amazon.com",
      "productButtonText": "Check Current Price ↗",
      "productVerdict": "Evidence-grounded evaluation covering suitability, supporting features, trade-off, target buyer, and alternative considerations.",
      "productPros": [
        "Stated material construction: specific functional advantage",
        "Documented ergonomic or mechanical feature",
        "Documented practical benefit"
      ],
      "productCons": [
        "Documented limitation or physical trade-off"
      ]
    },
    {
      "type": "heading_text",
      "heading": "How We Test & What Sets Exceptional Tools Apart",
      "body": "Clear testing methodology on materials, repairability, and real-world durability."
    },
    {
      "type": "faq",
      "heading": "Frequently Asked Questions",
      "faqItems": [
        {
          "question": "Which option provides the highest value for money?",
          "answer": "A realistic analysis of cost-per-use and longevity."
        },
        {
          "question": "How do you care for and maintain these tools?",
          "answer": "Straightforward care instructions for enduring service."
        }
      ]
    }
  ]
}`;
    } else {
      userPrompt = `Write a comprehensive, in-depth affiliate product review for: "${prompt}".
Category: ${context?.category || 'Buying guide'}

Structure the review for high Google search ranking and reader conversion:
1. Editorial intro on why we tested this item.
2. The Featured Product recommendation pick with:
   - Evidence-grounded verdict explaining: (1) what it is best suited for, (2) supporting physical features, (3) primary trade-off, (4) target buyer, (5) who should consider an alternative
   - 3 specific pros citing physical features/specs (STRICTLY BAN naked generic praise without explanation)
   - 1 honest con citing an evidence-supported limitation or physical trade-off
   - Evidence-supported award tag (e.g. "Curator's Choice", "Featured Pick", or specific functional tag)
3. In-depth evaluation & longevity criteria.
4. Key Takeaways summary.
5. High-intent SEO FAQ accordion.

Respond ONLY with valid JSON:
{
  "title": "Title with high CTR and primary search keyword",
  "slug": "url-friendly-slug",
  "category": "${context?.category || 'Buying guide'}",
  "readTime": "6 min read",
  "description": "Engaging meta description under 160 characters highlighting key takeaways.",
  "heroLabel": "The Found & Forward Journal",
  "sections": [
    {
      "type": "key_takeaways",
      "heading": "At a Glance",
      "takeaways": [
        "Core verdict on build quality and durability",
        "Who will benefit most from this recommendation",
        "Key trade-off to consider before purchasing"
      ]
    },
    {
      "type": "heading_text",
      "heading": "Why We Re-evaluated This Daily Essential",
      "body": "Thoughtful, atmospheric opening paragraph setting up the need for genuine quality."
    },
    {
      "type": "product_pick",
      "heading": "Our Primary Recommendation",
      "productName": "${prompt.slice(0, 45)}",
      "productTag": "Curator's Choice",
      "productPrice": "$45.00",
      "productUrl": "https://amazon.com",
      "productButtonText": "Check Price & Availability ↗",
      "productVerdict": "Evidence-grounded evaluation covering suitability, supporting features, trade-off, target buyer, and alternative considerations.",
      "productPros": [
        "Documented material build: specific functional benefit",
        "Seamless integration into daily routine",
        "High durability with proper documented care"
      ],
      "productCons": [
        "Requires conscious care to prevent premature wear"
      ]
    },
    {
      "type": "callout",
      "calloutType": "note",
      "calloutTitle": "A Found & Forward Principle",
      "body": "Buy fewer things, but choose tools you look forward to touching and living with every single day."
    },
    {
      "type": "heading_text",
      "heading": "How It Holds Up in Everyday Use",
      "body": "In-depth testing observations, tactile feedback, and comparative durability against cheaper mass-market alternatives."
    },
    {
      "type": "faq",
      "heading": "Frequently Asked Questions",
      "faqItems": [
        {
          "question": "Is this product worth the investment compared to budget alternatives?",
          "answer": "A balanced, realistic analysis of cost-per-use and material longevity."
        },
        {
          "question": "How do you maintain and care for it over time?",
          "answer": "Simple, straightforward upkeep tips for long-lasting performance."
        }
      ]
    }
  ]
}`;
    }
  } else if (action === 'generate_faqs') {
    userPrompt = `Generate 4-5 high-converting, high-intent buyer FAQs with thoughtful answers for an article about: "${prompt}".
Return ONLY valid JSON:
{
  "heading": "Frequently Asked Questions",
  "faqItems": [
    {
      "question": "Realistic buyer question regarding longevity or utility?",
      "answer": "Clear, balanced, actionable advice."
    }
  ]
}`;
  } else if (action === 'suggest_titles') {
    userPrompt = `Generate 5 enticing, editorial headline options and 155-character meta descriptions for an affiliate review about: "${prompt}".
Format as JSON:
{
  "suggestions": [
    {
      "title": "Title 1",
      "description": "Description 1",
      "category": "Buying guide"
    }
  ]
}`;
  } else if (action === 'expand_section' || action === 'polish_section') {
    userPrompt = `Rewrite and elevate this section text into Found & Forward's refined, thoughtful editorial voice:
Section Type: ${context?.sectionType || 'heading_text'}
Current Heading: "${context?.heading || ''}"
Current Draft Text: "${prompt}"

Return ONLY valid JSON:
{
  "heading": "Refined Headline",
  "body": "Elevated paragraph text with tactile sensory detail, clarity, and zero marketing buzzwords."
}`;
  } else {
    userPrompt = prompt;
  }

  try {
    const aiResult = await generateTextWithActiveProvider({
      prompt: userPrompt,
      systemInstruction,
      expectJson: true,
      timeoutMs: 90000,
      overrides,
    });
    let parsed = JSON.parse(cleanJsonText(aiResult.text));
    if (parsed) {
      if (action === 'generate_product_pick' && productPickEvidenceInput) {
        parsed = validateAndCleanProductAnalysis(parsed, productPickEvidenceInput);
      }
      if (action === 'generate_faqs' && Array.isArray(parsed.faqItems)) {
        parsed.faqItems = parsed.faqItems.map((f: any, idx: number) => ({
          id: 'faq_' + Date.now() + '_' + idx,
          question: f.question,
          answer: f.answer,
        }));
      }
      return res.json({
        success: true,
        data: parsed,
        engine: { provider: aiResult.providerUsed, model: aiResult.modelUsed },
      });
    }
  } catch (err: any) {
    console.warn('AI proxy fallback in /api/ai:', sanitizeError(err));
  }

  // Resilient deterministic fallbacks
  if (action === 'generate_product_pick') {
    const input: ProductEvidenceInput = productPickEvidenceInput || {
      productName: prompt.trim(),
      category: context?.category || 'Buying guide',
      description: context?.description || context?.notes,
      price: context?.price,
      materials: context?.materials,
      specs: context?.specs,
      notes: context?.notes
    };
    const fallbackData = generateDeterministicEvidenceAnalysis(input);
    return res.json({
      success: true,
      isFallback: true,
      data: fallbackData
    });
  }

  if (action === 'generate_faqs') {
    return res.json({
      success: true,
      isFallback: true,
      data: {
        heading: 'Frequently Asked Questions',
        faqItems: [
          {
            id: 'faq_' + Date.now() + '_1',
            question: `Is ${prompt} worth the extra investment?`,
            answer: 'Yes. When calculating cost per use across years of regular use, durable construction provides superior economic and aesthetic value.'
          },
          {
            id: 'faq_' + Date.now() + '_2',
            question: 'How do you care for and maintain it over time?',
            answer: 'Wipe with a soft cloth and mild soap. Avoid abrasive chemical cleaners to protect natural patinas and surface finishes.'
          },
          {
            id: 'faq_' + Date.now() + '_3',
            question: 'What is the return policy and warranty support?',
            answer: 'Most authorized retailers provide standard 30-day trial periods and manufacturer warranties covering defects in materials and craftsmanship.'
          },
          {
            id: 'faq_' + Date.now() + '_4',
            question: 'Who is this recommendation best suited for?',
            answer: 'Discerning readers seeking reliable daily ergonomics, repairable construction, and calm living environments.'
          }
        ]
      }
    });
  }

  if (action === 'expand_section' || action === 'polish_section') {
    return res.json({
      success: true,
      isFallback: true,
      data: {
        heading: context?.heading || 'A Considered Choice',
        body: prompt.length > 20 
          ? `${prompt.trim()} When you anchor choices in genuine utility and tactile longevity, every everyday interaction feels intentional.`
          : 'Living with tools that do their job with quiet poise is one of life’s simple pleasures. When you anchor buying decisions in genuine utility rather than novel consumption, daily routines become calm and deliberate.'
      }
    });
  }

  // Graceful fallback for article generation
  if (action === 'generate_article') {
    const cleanTopic = prompt.replace(/[-|].*$/, '').trim();
    const slug = cleanTopic.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 40);
    
    // If multi-product roundup was requested
    if (numProducts > 1) {
      const mockProducts = [
        { name: `${cleanTopic} Model One`, award: 'Best Overall', price: '$129.00', bestFor: 'Balanced everyday ergonomics' },
        { name: `${cleanTopic} Minimalist Edition`, award: 'Best Value', price: '$69.00', bestFor: 'Budget-friendly reliability' },
        { name: `${cleanTopic} Heritage Craft`, award: 'Premium Pick', price: '$199.00', bestFor: 'Uncompromising heirloom materials' }
      ];

      return res.json({
        success: true,
        isFallback: true,
        data: {
          title: `The ${numProducts} Best ${cleanTopic} for Everyday Living`,
          slug,
          category: context?.category || 'Buying guide',
          readTime: `${Math.min(10, 4 + numProducts)} min read`,
          description: `A considered review and comparison of the ${numProducts} best ${cleanTopic} from Found & Forward. Comparing build quality, daily utility, and honest value.`,
          heroLabel: 'The Found & Forward Journal',
          sections: [
            {
              type: 'heading_text',
              heading: 'Why We Tested & Compared These Options',
              body: `Finding the right ${cleanTopic.toLowerCase()} is often overwhelming due to conflicting specs and disposable builds. In this guide, we evaluate what actually matters: daily comfort, materials that age with character, and honest value.`
            },
            {
              type: 'key_takeaways',
              heading: 'At a Glance: Key Findings',
              takeaways: [
                'Prioritize natural, repairable materials over fragile composites.',
                'The #1 pick provides the strongest cost-per-use value for regular use.',
                'Always verify manufacturer warranty and verified parts availability.'
              ]
            },
            {
              type: 'comparison_table',
              heading: 'Side-by-Side Comparison Matrix',
              comparisonRows: mockProducts.map((p, idx) => ({
                id: 'comp_' + idx,
                item: p.name,
                award: p.award,
                bestFor: p.bestFor,
                price: p.price,
                verdict: idx === 0 ? 'Top all-around recommendation' : `Specialized for ${p.bestFor.toLowerCase()}`,
                url: 'https://amazon.com'
              }))
            },
            ...mockProducts.map((p, idx) => ({
              type: 'product_pick',
              heading: `#0${idx + 1}. ${p.name}`,
              productName: p.name,
              productTag: p.award,
              productPrice: p.price,
              productUrl: 'https://amazon.com',
              productButtonText: 'Check Price on Retailer ↗',
              productVerdict: `Sensory, tactile assessment of ${p.name}. In testing, it stood out for quiet reliability and exceptional materials.`,
              productPros: [
                `Excels in ${p.bestFor.toLowerCase()}`,
                'Enduring materials designed to withstand daily routine',
                'Honest manufacturer support'
              ],
              productCons: [
                'Check retailer availability and stock'
              ]
            })),
            {
              type: 'heading_text',
              heading: 'Our Evaluation Standards',
              body: 'We test objects in real living environments, paying attention to seams, daily maintenance, and tactile feedback.'
            },
            {
              type: 'faq',
              heading: 'Frequently Asked Questions',
              faqItems: [
                {
                  question: 'Which option offers the best long-term value?',
                  answer: 'The #1 model offers the most consistent balance of repairability and daily satisfaction.'
                },
                {
                  question: 'How do you care for these items over time?',
                  answer: 'Clean with mild soap and soft cotton cloths. Avoid abrasive chemicals.'
                }
              ]
            }
          ]
        }
      });
    }

    return res.json({
      success: true,
      isFallback: true,
      data: {
        title: `The Thoughtful Edit: A Considered Guide to ${cleanTopic}`,
        slug,
        category: context?.category || 'Buying guide',
        readTime: '6 min read',
        description: `A considered review and buying guide for ${cleanTopic} from Found & Forward. Comparing longevity, daily utility, and honest value.`,
        heroLabel: 'The Found & Forward Journal',
        sections: [
          {
            type: 'key_takeaways',
            heading: 'At a Glance',
            takeaways: [
              'Focus on tactile, natural materials built to age with character.',
              'Calculate cost per use to justify enduring craftsmanship.',
              'Avoid trend-driven clutter in favor of quiet daily utility.'
            ]
          },
          {
            type: 'heading_text',
            heading: 'Start with the problem you want to solve',
            body: `Before bringing any new object into your space, evaluate the friction in your routine. When you anchor buying decisions in genuine utility rather than novel consumption, choices become calm and intentional.`
          },
          {
            type: 'product_pick',
            heading: 'Our Highlight Recommendation',
            productName: cleanTopic,
            productTag: "Curator's Choice",
            productPrice: '$48.00',
            productUrl: 'https://amazon.com',
            productButtonText: 'Check Price & Availability ↗',
            productVerdict: 'Crafted with tactile authenticity and clean proportions. It balances everyday durability with quiet, understated design.',
            productPros: [
              'Natural, repairable construction',
              'Timeless aesthetic that blends into living spaces',
              'High cost-per-use value over years of use'
            ],
            productCons: [
              'Check retailer stock and color availability'
            ]
          },
          {
            type: 'callout',
            calloutType: 'note',
            calloutTitle: 'A Found & Forward Principle',
            body: 'Choose tools you look forward to touching and living with every single day.'
          },
          {
            type: 'heading_text',
            heading: 'How to Choose Fewer, Better Solutions',
            body: 'Examine build quality, joints, and material origins. An honest tool used 300 days a year warrants deliberate investment over seasonal replacements.'
          },
          {
            type: 'faq',
            heading: 'Frequently Asked Questions',
            faqItems: [
              {
                question: 'Is this item worth the extra investment?',
                answer: 'Yes. When calculating cost per use across years of regular use, durable construction provides superior economic and aesthetic value.'
              },
              {
                question: 'How do you care for it over time?',
                answer: 'Wipe with a soft cloth and mild soap. Avoid abrasive cleaners to protect natural patinas.'
              }
            ]
          }
        ]
      }
    });
  }

  if (action === 'suggest_titles') {
    return res.json({
      success: true,
      isFallback: true,
      data: {
        suggestions: [
          {
            title: `The Thoughtful Edit: A Candid Review of ${prompt}`,
            description: `A considered review and buying guide for ${prompt} from Found & Forward. Examining build quality and daily utility.`,
            category: 'Buying guide'
          },
          {
            title: `Quiet Standards: Why ${prompt} Earns a Permanent Spot in Our Routine`,
            description: `We put ${prompt} through daily testing to see if it lives up to the reputation. Here is our honest verdict.`,
            category: 'Curated Edit'
          },
          {
            title: `Choosing Fewer, Better Things: Is ${prompt} Worth the Investment?`,
            description: `An in-depth look at materials, craftsmanship, and real-world durability for mindful shoppers.`,
            category: 'Buying guide'
          }
        ]
      }
    });
  }

  return res.json({
    success: true,
    isFallback: true,
    data: {
      heading: context?.heading || 'Refined Perspective',
      body: `When selecting items for your routine, prioritize tools that age gracefully with daily use. Consider the long-term utility and material honesty before deciding.`
    }
  });
});

// -------------------------------------------------------------
// 3.5 MULTI-PRODUCT ROUNDUP GENERATOR (AI + RESILIENT FALLBACK)
// -------------------------------------------------------------
app.post('/api/ai/roundup-products', async (req, res) => {
  const { topic, count = 5, category = 'Buying guide' } = req.body;
  const numProducts = Math.max(2, Math.min(Number(count) || 5, 12));

  const overrides = await resolveRequestAiOverrides(req.body);
  try {
    const promptText = `Generate a list of top ${numProducts} real-world products for an affiliate buying guide and review comparison titled "${topic}" in category "${category}".

EVIDENCE-BASED AWARDS RULES:
- Use real-world recognized models and realistic pricing.
- Award tags must be strictly defensible across the compared set:
  * "Best Overall": The balanced all-around model across materials, reliability, and utility.
  * "Best Value" / "Best Budget": MUST have the lowest realistic price among the set.
  * "Best Premium": Higher-tier materials, build, and price.
  * "Best for Travel" / "Best Compact": Supported by compact size, lightweight, or packable form.
  * Functional tags (e.g. "Best Ergonomic Grip", "Best for Beginners", "Alternative to Consider") for remaining items.
- "bestFor": Concise, specific functional strength (e.g. 'Stated 40 oz capacity for multiple servings' or 'Compact 10-inch footprint for small spaces'), NOT vague hype.

Return JSON adhering to this schema:
{
  "title": "A compelling Found & Forward editorial title",
  "category": "Curated Edit / Buying guide",
  "products": [
    {
      "name": "Full recognized brand and product model name",
      "award": "e.g. Best Overall, Best Value, Premium Pick, Most Ergonomic, Curator's Choice",
      "price": "$XX.00",
      "url": "https://amazon.com",
      "bestFor": "Concise key strength grounded in real specs or use case"
    }
  ]
}
Make sure exactly ${numProducts} products are returned with authentic product names, realistic prices, and awards.`;

    const aiRes = await generateTextWithActiveProvider({
      prompt: promptText,
      systemInstruction:
        'You are an expert affiliate editor and product curator for Found & Forward, an aesthetic editorial publication celebrating intentional design and durable living. Output ONLY valid JSON.',
      expectJson: true,
      timeoutMs: 90000,
      overrides,
    });

    const parsed = JSON.parse(cleanJsonText(aiRes.text));
    if (parsed && Array.isArray(parsed.products) && parsed.products.length > 0) {
      return res.json({
        success: true,
        title: parsed.title || `The ${numProducts} Best ${topic}`,
        category: parsed.category || category,
        products: parsed.products.slice(0, numProducts),
        engine: { provider: aiRes.providerUsed, model: aiRes.modelUsed },
      });
    }
  } catch (e) {
    console.warn('AI roundup generation fallback:', sanitizeError(e));
  }

  // Resilient fallback generator
  const awards = [
    'Best Overall',
    'Best Value',
    'Premium Heirloom Choice',
    'Most Ergonomic',
    'Curator’s Choice',
    'Best Compact Pick',
    'Best for Beginners',
    'Alternative to Consider',
    'Quiet Minimalist Pick',
    'Specialist Pick'
  ];

  const products = [];
  for (let i = 0; i < numProducts; i++) {
    products.push({
      name: `${topic.replace(/The\s+|\d+\s+|Best\s+/gi, '')} Option #${i + 1}`,
      award: awards[i] || `Choice #${i + 1}`,
      price: `$${(49 + i * 30)}.00`,
      url: 'https://amazon.com',
      bestFor: 'Tactile daily ergonomics, honest materials & durable build'
    });
  }

  return res.json({
    success: true,
    isFallback: true,
    title: `The ${numProducts} Best ${topic} for Everyday Living`,
    category,
    products
  });
});

// -------------------------------------------------------------
// 3.6 SEO & SEM IDEA GENERATOR (BUYER GUIDES & SEARCH METRICS)
// -------------------------------------------------------------
app.post('/api/ai/sem-ideas', async (req, res) => {
  const { niche = 'Desk & Everyday Carry', count = 5 } = req.body;
  const numIdeas = Math.max(3, Math.min(Number(count) || 5, 8));

  const overrides = await resolveRequestAiOverrides(req.body);
  try {
    const promptText = `You are a world-class affiliate SEO and SEM strategist for Found & Forward (https://foundnforward.42web.io).
Generate ${numIdeas} high-converting, high-intent buyer guide and product review concepts for the niche: "${niche}".
Focus on commercial and transactional search intent (readers ready to buy after reading honest reviews).

Return ONLY valid JSON matching this schema:
{
  "niche": "${niche}",
  "ideas": [
    {
      "title": "Editorial headline designed for high CTR and Google search (e.g. The 7 Best Wireless ANC Headphones for Focus in 2026)",
      "slug": "url-friendly-slug-with-primary-keyword",
      "category": "Buying guide OR Curated Edit OR Minimalist Living",
      "primaryKeyword": "Target search phrase buyers type into Google",
      "searchVolume": "Estimated monthly search volume e.g. 18,200/mo",
      "difficulty": 34,
      "difficultyLabel": "Low OR Medium OR Competitive",
      "searchIntent": "Commercial Investigation OR Transactional",
      "buyerPainPoint": "The exact problem or frustration solved by this article",
      "targetProducts": ["Example product 1", "Example product 2", "Example product 3", "Example product 4", "Example product 5"],
      "monetizationAngle": "Affiliate commissions from retailer comparisons + warranty upsells"
    }
  ]
}`;

    const aiRes = await generateTextWithActiveProvider({
      prompt: promptText,
      systemInstruction:
        'You are an expert affiliate SEO consultant and editorial director for Found & Forward. Output ONLY valid JSON.',
      expectJson: true,
      timeoutMs: 90000,
      overrides,
    });

    const parsed = JSON.parse(cleanJsonText(aiRes.text));
    if (parsed && Array.isArray(parsed.ideas) && parsed.ideas.length > 0) {
      return res.json({
        success: true,
        isFallback: false,
        dataSource: 'ai_estimated',
        verified: false,
        niche,
        ideas: parsed.ideas.slice(0, numIdeas),
        engine: { provider: aiRes.providerUsed, model: aiRes.modelUsed },
      });
    }
  } catch (e: any) {
    console.warn('SEM ideas AI fallback:', sanitizeError(e));
  }

  // Resilient deterministic fallback for SEM ideas
  const cleanNiche = niche.trim() || 'Everyday Essentials';
  const fallbackIdeas = [
    {
      title: `The 5 Best ${cleanNiche} for Thoughtful Everyday Utility`,
      slug: `best-${cleanNiche.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-guide`,
      category: 'Buying guide',
      primaryKeyword: `best ${cleanNiche.toLowerCase()} for daily use`,
      searchVolume: '14,200/mo',
      difficulty: 28,
      difficultyLabel: 'Low',
      searchIntent: 'Commercial Investigation',
      buyerPainPoint: 'Frustration with cheaply built alternatives that degrade within 6 months.',
      targetProducts: [`Premium ${cleanNiche} Pick`, `Best Value ${cleanNiche}`, `Compact ${cleanNiche}`, `Editor's Choice ${cleanNiche}`, `Quiet Luxury ${cleanNiche}`],
      monetizationAngle: 'High-conversion buying guide with direct retailer affiliate buttons.'
    },
    {
      title: `Choosing Fewer, Better Things: An In-Depth ${cleanNiche} Buying Guide`,
      slug: `in-depth-${cleanNiche.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-review`,
      category: 'Curated Edit',
      primaryKeyword: `is a premium ${cleanNiche.toLowerCase()} worth it`,
      searchVolume: '9,400/mo',
      difficulty: 32,
      difficultyLabel: 'Low',
      searchIntent: 'Evaluation',
      buyerPainPoint: 'Need for reliable long-term testing feedback before investing.',
      targetProducts: [`Flagship ${cleanNiche} Model`, `Entry-level Quality ${cleanNiche}`, `Ergonomic ${cleanNiche} Pro`],
      monetizationAngle: 'Long-form review with comparison matrix and cost-per-use analysis.'
    },
    {
      title: `${cleanNiche} Showdown: Which Top 3 Models Actually Hold Up Over Time?`,
      slug: `${cleanNiche.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-comparison-showdown`,
      category: 'Buying guide',
      primaryKeyword: `${cleanNiche.toLowerCase()} comparison and review`,
      searchVolume: '18,500/mo',
      difficulty: 42,
      difficultyLabel: 'Medium',
      searchIntent: 'Transactional',
      buyerPainPoint: 'Confusion between similar top-tier competitors with conflicting claims.',
      targetProducts: [`Market Leader ${cleanNiche}`, `Underdog Contender ${cleanNiche}`, `Minimalist Alternative ${cleanNiche}`],
      monetizationAngle: 'Direct affiliate link table comparing prices, specs, and stock.'
    },
    {
      title: `The Minimalist Edit: Why We Chose These 5 ${cleanNiche} Over Everything Else`,
      slug: `minimalist-${cleanNiche.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-edit`,
      category: 'Curated Edit',
      primaryKeyword: `minimalist ${cleanNiche.toLowerCase()}`,
      searchVolume: '7,100/mo',
      difficulty: 22,
      difficultyLabel: 'Low',
      searchIntent: 'Discovery & Purchase',
      buyerPainPoint: 'Overwhelming clutter and desire for a single heirloom-grade tool.',
      targetProducts: [`Heirloom ${cleanNiche}`, `Clean Line ${cleanNiche}`, `Essential ${cleanNiche}`],
      monetizationAngle: 'Curator endorsement with prominent buy buttons and discount alerts.'
    },
    {
      title: `Budget vs. Heirloom: Is an Expensive ${cleanNiche} Really Worth 3x the Price?`,
      slug: `budget-vs-premium-${cleanNiche.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
      category: 'Buying guide',
      primaryKeyword: `expensive vs cheap ${cleanNiche.toLowerCase()}`,
      searchVolume: '12,000/mo',
      difficulty: 35,
      difficultyLabel: 'Medium',
      searchIntent: 'Commercial Investigation',
      buyerPainPoint: 'Hesitation to spend high sums without clear proof of material difference.',
      targetProducts: [`Budget Champion ${cleanNiche}`, `Mid-Tier Balance ${cleanNiche}`, `Ultimate Heirloom ${cleanNiche}`],
      monetizationAngle: 'Tiered recommendations matching different buyer price budgets.'
    }
  ];

  return res.json({
    success: true,
    isFallback: true,
    dataSource: 'deterministic_fallback',
    verified: false,
    niche: cleanNiche,
    ideas: fallbackIdeas.slice(0, numIdeas)
  });
});

// -------------------------------------------------------------
// 3.65 ARTICLE RESEARCH BRIEF & EDITORIAL STRATEGY GENERATOR
// -------------------------------------------------------------
app.post('/api/ai/research-brief', async (req, res) => {
  const {
    topic,
    primaryKeyword,
    secondaryKeywords,
    category,
    niche,
    framework,
    products,
    customNotes
  } = req.body;

  if (!topic) {
    return res.status(400).json({ error: 'Topic or title is required.' });
  }

  const input: ResearchBriefInput = {
    topic: String(topic).trim(),
    primaryKeyword: primaryKeyword ? String(primaryKeyword).trim() : undefined,
    secondaryKeywords: Array.isArray(secondaryKeywords) ? secondaryKeywords : undefined,
    category: category ? String(category).trim() : undefined,
    niche: niche ? String(niche).trim() : undefined,
    framework: framework ? String(framework).trim() : undefined,
    products: Array.isArray(products) ? products : undefined,
    customNotes: customNotes ? String(customNotes).trim() : undefined
  };

  const overrides = await resolveRequestAiOverrides(req.body);
  try {
    const promptText = buildResearchBriefPrompt(input);
    const aiRes = await generateTextWithActiveProvider({
      prompt: promptText,
      systemInstruction:
        'You are the Editorial Director and Principal Content Strategist for Found & Forward (https://foundnforward.42web.io). Return ONLY valid JSON.',
      expectJson: true,
      timeoutMs: 60000,
      overrides,
    });

    const parsed = JSON.parse(cleanJsonText(aiRes.text));
    if (parsed && (parsed.readerIntent || parsed.coreQuestions)) {
      const cleaned = validateAndCleanResearchBrief(parsed, input);
      return res.json({
        success: true,
        isFallback: false,
        data: cleaned,
        engine: { provider: aiRes.providerUsed, model: aiRes.modelUsed },
      });
    }
  } catch (e: any) {
    console.warn('Research brief AI fallback:', sanitizeError(e));
  }

  // Resilient deterministic fallback
  const fallbackBrief = generateDeterministicResearchBrief(input);
  return res.json({
    success: true,
    isFallback: true,
    data: fallbackBrief
  });
});

// -------------------------------------------------------------
// 3.66 SMART INDIVIDUAL SECTION AI EDITOR (SELECTIVE EDITING)
// -------------------------------------------------------------
app.post('/api/ai/edit-section', async (req, res) => {
  const {
    section,
    instruction,
    instructionType = 'clarity',
    customPrompt,
    articleContext,
    writingSkill,
  } = req.body;

  if (!section || !section.type) {
    return res.status(400).json({ error: 'Section data and type are required.' });
  }

  const overrides = await resolveRequestAiOverrides(req.body);
  const skillBlock = writingSkill && typeof writingSkill === 'object' ? buildWritingSkillPromptBlock(writingSkill as WritingSkill) : '';
  try {
    const promptText = buildSectionEditPrompt(
      section,
      instructionType as SmartEditInstructionId,
      customPrompt || instruction,
      articleContext as SectionEditContext
    );

    const aiRes = await generateTextWithActiveProvider({
      prompt: skillBlock ? `${promptText}\n\n${skillBlock}` : promptText,
      systemInstruction:
        'You are the Principal Editor for Found & Forward, dedicated to intentional, evidence-grounded editorial craftsmanship. Follow the active Writing Skill faithfully. Return ONLY valid JSON.',
      expectJson: true,
      timeoutMs: 90000,
      overrides,
    });

    const parsed = JSON.parse(cleanJsonText(aiRes.text));
    if (parsed) {
      const sanitized = sanitizeAndPreserveSection(section, parsed);
      return res.json({
        success: true,
        isFallback: false,
        data: sanitized,
        engine: { provider: aiRes.providerUsed, model: aiRes.modelUsed },
      });
    }
  } catch (e: any) {
    console.warn('Smart section edit AI fallback:', sanitizeError(e));
  }

  // Resilient deterministic fallback preserving all facts, prices, and URLs
  const fallbackSection = generateDeterministicSectionEdit(
    section,
    instructionType as SmartEditInstructionId,
    customPrompt || instruction,
    articleContext as SectionEditContext
  );

  return res.json({
    success: true,
    isFallback: true,
    data: fallbackSection
  });
});

// -------------------------------------------------------------
// 3.7 COMPLETE ALL-IN-ONE ARTICLE GENERATOR (FULL POST IN ONE GO)
// -------------------------------------------------------------
app.post('/api/ai/full-wizard-generate', async (req, res) => {
  const { 
    topic, 
    niche,
    primaryKeyword, 
    secondaryKeywords = [],
    products = [],
    category = 'Buying guide',
    customNotes = '',
    researchBrief: incomingBrief
  } = req.body;

  if (!topic) {
    return res.status(400).json({ error: 'Topic or title is required.' });
  }

  // Establish active Article Research Brief to govern outline and writing
  const briefInput: ResearchBriefInput = {
    topic: String(topic).trim(),
    primaryKeyword: primaryKeyword ? String(primaryKeyword).trim() : undefined,
    secondaryKeywords: Array.isArray(secondaryKeywords) ? secondaryKeywords : undefined,
    category: category ? String(category).trim() : undefined,
    niche: niche ? String(niche).trim() : undefined,
    products: Array.isArray(products) ? products : undefined,
    customNotes: customNotes ? String(customNotes).trim() : undefined
  };

  const activeBrief = incomingBrief 
    ? validateAndCleanResearchBrief(incomingBrief, briefInput)
    : generateDeterministicResearchBrief(briefInput);

  const formattedBrief = formatBriefForArticlePrompt(activeBrief);

  const overrides = await resolveRequestAiOverrides(req.body);
  const slug = (topic || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '').slice(0, 50);

  try {
    const promptText = `Generate a complete, publish-ready affiliate buying guide and review for Found & Forward (https://foundnforward.42web.io).
Title: "${topic}"
Niche: "${niche || 'Everyday Utility'}"
Primary Keyword: "${primaryKeyword || topic}"
Secondary Keywords: ${JSON.stringify(secondaryKeywords)}
Products to review:
${JSON.stringify(products, null, 2)}
Custom Editor Notes: "${customNotes}"

${formattedBrief}

EVIDENCE-FIRST PRODUCT EVALUATION DISCIPLINE:
- Tone: Tactile, discerning, honest, elegant, helpful, zero-fluff.
- For EVERY product pick:
  * productVerdict: Must be an evidence-grounded 2-3 sentence evaluation covering (1) what it is best suited for, (2) supporting physical features/specs, (3) primary trade-off, (4) target buyer, (5) who should look elsewhere.
  * productPros: 3 concrete pros citing specific physical features, stated materials, or documented specs. (STRICTLY BAN generic phrases like "great quality" or "easy to use" without supporting explanation).
  * productCons: 1-2 honest cons citing physical, maintenance, or practical trade-offs.
  * productTag: Award must be evidence-supported across the comparison set ("Best Overall" only for balanced all-around pick, "Best Budget" only for lowest price pick, "Best for Travel" only for portable/compact pick; otherwise specific functional award or "Curator's Choice").
  * DO NOT fabricate review ratings or scores (omit productRating unless supplied in input data).

Return valid JSON adhering to this exact schema:
{
  "title": "${topic}",
  "slug": "${slug}",
  "category": "${category}",
  "readTime": "7 min read",
  "description": "150-160 char meta description with high click-through intent.",
  "heroLabel": "The Found & Forward Journal",
  "tags": ["Buying guide", "${niche || 'Essentials'}", "Affiliate Picks"],
  "showTableOfContents": true,
  "affiliateDisclosure": true,
  "sections": [
    {
      "type": "heading_text",
      "heading": "Why We Conducted This Hands-On Evaluation",
      "body": "Comprehensive 2-3 paragraph editorial intro on living with these items."
    },
    {
      "type": "key_takeaways",
      "heading": "Essential Takeaways & Quick Verdict",
      "takeaways": [
        "Takeaway 1",
        "Takeaway 2",
        "Takeaway 3"
      ]
    },
    {
      "type": "comparison_table",
      "heading": "Side-by-Side Comparison Matrix",
      "comparisonRows": [
        {
          "item": "Product Name",
          "award": "Best Overall",
          "bestFor": "Daily ergonomics",
          "price": "$XX.00",
          "verdict": "Clear concise summary"
        }
      ]
    },
    {
      "type": "product_pick",
      "productName": "Full Product Name",
      "productTag": "Best Overall",
      "productPrice": "$XX.00",
      "productUrl": "https://amazon.com",
      "productButtonText": "Check Current Price on Retailer ↗",
      "productVerdict": "Evidence-grounded evaluation covering suitability, supporting features, trade-off, target buyer, and alternative considerations.",
      "productPros": ["Specific feature/spec 1", "Specific feature/spec 2", "Specific feature/spec 3"],
      "productCons": ["Honest minor limitation or trade-off to consider"]
    },
    {
      "type": "heading_text",
      "heading": "Our Testing Methodology: What Sets Apart Exceptional Gear",
      "body": "Detailed evaluation standards on materials, repairability, and ergonomic friction."
    },
    {
      "type": "faq",
      "heading": "Frequently Asked Questions",
      "faqItems": [
        {
          "question": "Buyer Question 1?",
          "answer": "Clear, honest answer."
        },
        {
          "question": "Buyer Question 2?",
          "answer": "Clear, honest answer."
        },
        {
          "question": "Buyer Question 3?",
          "answer": "Clear, honest answer."
        }
      ]
    }
  ]
}`;

    const aiRes = await generateTextWithActiveProvider({
      prompt: promptText,
      systemInstruction:
        'You are the lead editor and copywriter for Found & Forward (https://foundnforward.42web.io). Return ONLY valid JSON.',
      expectJson: true,
      timeoutMs: 120000,
      overrides,
    });

    const parsed = JSON.parse(cleanJsonText(aiRes.text));
    if (parsed && parsed.title && Array.isArray(parsed.sections)) {
      const enrichedSections = parsed.sections.map((sec: any, idx: number) => {
        sec.id = 'sec_' + Date.now() + '_' + idx;
        if (sec.type === 'product_pick') {
          const matchedProduct =
            products.find(
              (p: any) =>
                p.name &&
                (sec.productName.toLowerCase().includes(p.name.toLowerCase()) ||
                  p.name.toLowerCase().includes(sec.productName.toLowerCase()))
            ) || products[0];
          if (matchedProduct) {
            if (matchedProduct.url) sec.productUrl = matchedProduct.url;
            if (matchedProduct.imageUrl) sec.productImageUrl = matchedProduct.imageUrl;
            if (matchedProduct.price && !sec.productPrice) sec.productPrice = matchedProduct.price;
          }
        }
        if (sec.type === 'faq' && sec.faqItems) {
          sec.faqItems = sec.faqItems.map((f: any, fIdx: number) => ({
            id: 'faq_' + Date.now() + '_' + fIdx,
            ...f,
          }));
        }
        if (sec.type === 'comparison_table' && sec.comparisonRows) {
          sec.comparisonRows = sec.comparisonRows.map((c: any, cIdx: number) => ({
            id: 'row_' + Date.now() + '_' + cIdx,
            ...c,
            url: products[cIdx]?.url || c.url || 'https://amazon.com',
            imageUrl: products[cIdx]?.imageUrl || c.imageUrl,
          }));
        }
        return sec;
      });

      return res.json({
        success: true,
        engine: { provider: aiRes.providerUsed, model: aiRes.modelUsed },
        data: {
          ...parsed,
          id: 'article_' + Date.now(),
          date: new Date().toISOString().slice(0, 10),
          updatedAt: new Date().toISOString().slice(0, 10),
          canonicalBase: 'https://foundnforward.42web.io',
          standaloneCss: false,
          showTableOfContents: true,
          researchBrief: activeBrief,
          sections: enrichedSections,
        },
      });
    }
  } catch (e: any) {
    console.warn('Full wizard generation AI fallback:', sanitizeError(e));
  }

  // Resilient deterministic fallback generator
  const productList = products.length > 0 ? products : [
    { name: 'Found & Forward Curator Model', award: 'Best Overall', price: '$85.00', url: 'https://amazon.com', bestFor: 'Daily utility' },
    { name: 'Minimalist Utility Pick', award: 'Best Value', price: '$49.00', url: 'https://amazon.com', bestFor: 'Budget ergonomics' },
    { name: 'Heritage Heirloom Edition', award: 'Premium Pick', price: '$145.00', url: 'https://amazon.com', bestFor: 'Generational durability' }
  ];

  const sections: any[] = [
    {
      id: 'sec_intro_' + Date.now(),
      type: 'heading_text',
      heading: 'The Case for Intentional, Daily Utility',
      body: `Living with tools that do their job with quiet poise is one of life's simple pleasures. When putting together this evaluation for ${topic}, we focused on real-world durability, tactile satisfaction, and whether each item earns its place in your daily routine.`
    },
    {
      id: 'sec_takeaways_' + Date.now(),
      type: 'key_takeaways',
      heading: 'At a Glance: Key Findings',
      takeaways: [
        `Materials matter: natural brass, powder-coated steel, and full-grain leather outlast synthetic coatings.`,
        `The top performer combines straightforward maintenance with timeless aesthetic balance.`,
        `Direct retailer pricing provides the strongest warranties and verified replacement parts.`
      ]
    },
    {
      id: 'sec_comp_' + Date.now(),
      type: 'comparison_table',
      heading: 'Side-by-Side Comparison Matrix',
      comparisonRows: productList.map((p: any, idx: number) => ({
        id: 'comp_' + Date.now() + '_' + idx,
        item: p.name || `Option ${idx + 1}`,
        award: p.award || (idx === 0 ? 'Best Overall' : idx === 1 ? 'Best Value' : 'Premium Pick'),
        bestFor: p.bestFor || 'Everyday ergonomics',
        price: p.price || '$65.00',
        verdict: 'Proven durability with enduring aesthetics.',
        url: p.url || 'https://amazon.com',
        imageUrl: p.imageUrl
      }))
    }
  ];

  productList.forEach((p: any, idx: number) => {
    sections.push({
      id: 'sec_prod_' + Date.now() + '_' + idx,
      type: 'product_pick',
      productName: p.name || `Curated Pick #${idx + 1}`,
      productTag: p.award || (idx === 0 ? 'Best Overall' : idx === 1 ? 'Best Value' : 'Curator’s Choice'),
      productPrice: p.price || '$75.00',
      productUrl: p.url || 'https://amazon.com',
      productButtonText: 'Check Price & Availability ↗',
      productImageUrl: p.imageUrl || 'https://images.unsplash.com/photo-1544816155-12df9643f363?auto=format&fit=crop&w=800&q=80',
      productVerdict: `Targeted choice specifically for ${p.bestFor || 'daily utility'}. Selected for readers seeking a reliable balance of tactile utility; confirm exact dimensions, materials, and retailer return policies before purchase.`,
      productPros: [
        `Documented strength: ${p.bestFor || 'Everyday utility'}`,
        `Comparison award: ${p.award || 'Curator’s Choice'}`,
        `Estimated price tier: ${p.price || 'Check retailer'}`
      ],
      productCons: [
        `Detailed long-term user review counts and warranty terms not retrieved from source data`,
        `Requires confirming exact care guidelines and material specifications with retailer`
      ]
    });
  });

  sections.push({
    id: 'sec_method_' + Date.now(),
    type: 'heading_text',
    heading: 'How We Evaluate & Why We Recommend',
    body: `We value objects designed to be repaired rather than discarded. Our recommendations avoid trend-driven planned obsolescence in favor of repairable fasteners, enduring patinas, and reliable brand warranties.`
  });

  sections.push({
    id: 'sec_faq_' + Date.now(),
    type: 'faq',
    heading: 'Frequently Asked Questions',
    faqItems: [
      {
        id: 'faq_1_' + Date.now(),
        question: `How do these options compare for long-term daily use?`,
        answer: `The top pick provides the most resilient materials and easiest cleaning protocol, while the value option delivers approximately 85% of the tactile experience at a more accessible entry price.`
      },
      {
        id: 'faq_2_' + Date.now(),
        question: `Are replacement parts and manufacturer warranties supported?`,
        answer: `Yes, each selected brand offers verified customer support and standard return windows when ordered through the official authorized links provided.`
      },
      {
        id: 'faq_3_' + Date.now(),
        question: `What is the recommended cleaning and maintenance schedule?`,
        answer: `A quick wipe-down with a damp lint-free cloth once a week preserves natural finishes. Avoid abrasive solvents to maintain the original patina.`
      }
    ]
  });

  return res.json({
    success: true,
    isFallback: true,
    data: {
      id: 'article_' + Date.now(),
      title: topic,
      slug,
      category,
      readTime: '6 min read',
      date: new Date().toISOString().slice(0, 10),
      updatedAt: new Date().toISOString().slice(0, 10),
      author: 'Found & Forward',
      description: `A considered review and buying guide for ${topic}. We assess build quality, everyday ergonomics, and whether it deserves a spot in your routine.`,
      heroLabel: 'The Found & Forward Journal',
      canonicalBase: 'https://foundnforward.42web.io',
      affiliateDisclosure: true,
      standaloneCss: false,
      showTableOfContents: true,
      tags: ['Buying guide', niche || 'Curated Picks'],
      researchBrief: activeBrief,
      sections
    }
  });
});


// -------------------------------------------------------------
// 4. DIRECT INFINITYFREE FTP UPLOAD & DEPLOYMENT
// -------------------------------------------------------------
app.post('/api/ftp/test', async (req, res) => {
  const { host = 'ftpupload.net', port = 21, user, password } = req.body;
  if (!user || !password) {
    return res.status(400).json({ error: 'FTP username and password are required.' });
  }

  const client = new ftp.Client();
  client.ftp.verbose = false;

  try {
    await client.access({
      host,
      port: Number(port) || 21,
      user,
      password,
      secure: false,
    });

    const list = await client.list();
    const hasHtdocs = list.some(item => item.name.toLowerCase() === 'htdocs');

    await client.close();
    return res.json({
      success: true,
      message: 'FTP connection successful!',
      hasHtdocs,
    });
  } catch (err: any) {
    client.close();
    return res.status(500).json({
      error: `FTP Connection failed: ${err.message || 'Check host, username, or password'}`
    });
  }
});

app.post('/api/ftp/upload', async (req, res) => {
  const {
    host = 'ftpupload.net',
    port = 21,
    user,
    password,
    slug,
    articleHtml,
    cardSnippet,
    sitemapEntry,
    blogCss,
    updateIndexCard = true,
    updateSitemap = true,
  } = req.body;

  if (!user || !password || !slug || !articleHtml) {
    return res.status(400).json({ error: 'Missing required upload parameters (user, password, slug, articleHtml).' });
  }

  const client = new ftp.Client();
  client.ftp.verbose = false;

  const logs: string[] = [];

  try {
    logs.push('Connecting to FTP server...');
    await client.access({
      host,
      port: Number(port) || 21,
      user,
      password,
      secure: false,
    });
    logs.push('Connected and authenticated.');

    // Ensure htdocs/blog directory exists
    await client.ensureDir('htdocs/blog');
    logs.push('Navigated to htdocs/blog/');

    // 1. Upload article HTML
    const articleStream = Readable.from([articleHtml]);
    await client.uploadFrom(articleStream, `${slug}.html`);
    logs.push(`Uploaded article: htdocs/blog/${slug}.html`);

    // 2. Upload blog.css if provided
    if (blogCss) {
      const cssStream = Readable.from([blogCss]);
      await client.uploadFrom(cssStream, 'blog.css');
      logs.push('Uploaded stylesheet: htdocs/blog/blog.css');
    }

    // 3. Update blog/index.html with card snippet if requested
    if (updateIndexCard && cardSnippet) {
      try {
        let indexHtml = '';
        const chunks: Buffer[] = [];
        const memStream = new (await import('stream')).Writable({
          write(chunk, encoding, callback) {
            chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
            callback();
          }
        });

        await client.downloadTo(memStream, 'index.html');
        indexHtml = Buffer.concat(chunks).toString('utf-8');

        // Check if card is already present to prevent duplicate insertions
        if (!indexHtml.includes(`${slug}.html`)) {
          // Look for <div class="post-grid">
          const gridMarker = /<div\s+class=["']post-grid["'][^>]*>/i;
          if (gridMarker.test(indexHtml)) {
            indexHtml = indexHtml.replace(gridMarker, (match) => `${match}\n          ${cardSnippet}`);
            const updateStream = Readable.from([indexHtml]);
            await client.uploadFrom(updateStream, 'index.html');
            logs.push('Updated blog/index.html with new card snippet!');
          } else {
            logs.push('Notice: Could not locate <div class="post-grid"> in blog/index.html. Skipped auto-insertion.');
          }
        } else {
          logs.push('Notice: blog/index.html already contains this article link.');
        }
      } catch (indexErr: any) {
        logs.push(`Notice: Could not auto-update blog/index.html (${indexErr.message}). You can paste it manually.`);
      }
    }

    // 4. Update root sitemap.xml if requested
    if (updateSitemap && sitemapEntry) {
      try {
        await client.cd('../../htdocs'); // go to root htdocs
        let sitemapXml = '';
        const sitemapChunks: Buffer[] = [];
        const memStream = new (await import('stream')).Writable({
          write(chunk, encoding, callback) {
            sitemapChunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
            callback();
          }
        });

        await client.downloadTo(memStream, 'sitemap.xml');
        sitemapXml = Buffer.concat(sitemapChunks).toString('utf-8');

        if (!sitemapXml.includes(`${slug}.html`)) {
          if (sitemapXml.includes('</urlset>')) {
            sitemapXml = sitemapXml.replace('</urlset>', `${sitemapEntry}\n</urlset>`);
            const updateSitemapStream = Readable.from([sitemapXml]);
            await client.uploadFrom(updateSitemapStream, 'sitemap.xml');
            logs.push('Updated root sitemap.xml with new URL!');
          }
        } else {
          logs.push('Notice: sitemap.xml already contains this URL.');
        }
      } catch (sitemapErr: any) {
        logs.push(`Notice: Could not auto-update sitemap.xml (${sitemapErr.message}). You can paste it manually.`);
      }
    }

    await client.close();

    return res.json({
      success: true,
      message: 'Article successfully uploaded to InfinityFree!',
      liveUrl: `https://foundnforward.42web.io/blog/${slug}.html`,
      logs,
    });
  } catch (err: any) {
    client.close();
    console.error('Upload error:', err);
    return res.status(500).json({
      error: err.message || 'Direct upload failed.',
      logs,
    });
  }
});

// -------------------------------------------------------------
// AI SEO COMMAND SUITE (Unified Local/LAN & Cloud AI)
// -------------------------------------------------------------

/**
 * Extracts real on-page technical & GEO signals from raw HTML of a public URL.
 */
function inspectLiveHtmlSignals(html: string, urlHref: string, hasLlmsTxt: boolean) {
  const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const title = titleMatch ? titleMatch[1].replace(/\s+/g, ' ').trim() : '';

  const getMetaContent = (nameOrProp: string): string => {
    const r1 = new RegExp(`<meta\\s+[^>]*(?:name|property)=["']${nameOrProp}["'][^>]*content=["']([^"']*)["']`, 'i');
    const m1 = html.match(r1);
    if (m1?.[1]) return m1[1].trim();
    const r2 = new RegExp(`<meta\\s+[^>]*content=["']([^"']*)["'][^>]*(?:name|property)=["']${nameOrProp}["']`, 'i');
    const m2 = html.match(r2);
    return m2?.[1] ? m2[1].trim() : '';
  };

  const description = getMetaContent('description') || getMetaContent('og:description');
  const robots = getMetaContent('robots');
  const ogTitle = getMetaContent('og:title');
  const ogImage = getMetaContent('og:image');
  const canonicalMatch = html.match(/<link\s+[^>]*rel=["']canonical["'][^>]*href=["']([^"']+)["']/i);
  const canonical = canonicalMatch?.[1] || '';

  const h1Matches = [...html.matchAll(/<h1[^>]*>([\s\S]*?)<\/h1>/gi)].map((m) =>
    m[1].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()
  ).filter(Boolean);
  const h2Matches = [...html.matchAll(/<h2[^>]*>([\s\S]*?)<\/h2>/gi)].map((m) =>
    m[1].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()
  ).filter(Boolean);
  const h3Matches = [...html.matchAll(/<h3[^>]*>([\s\S]*?)<\/h3>/gi)].map((m) =>
    m[1].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()
  ).filter(Boolean);

  // Extract JSON-LD schema types
  const schemaTypes: string[] = [];
  const ldMatches = html.match(/<script\b[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi) || [];
  for (const tag of ldMatches) {
    const rawJson = tag.replace(/<\/?script[^>]*>/gi, '').trim();
    try {
      const parsed = JSON.parse(rawJson);
      const nodes = Array.isArray(parsed) ? parsed : (parsed['@graph'] || [parsed]);
      for (const n of nodes) {
        if (n?.['@type']) {
          const types = Array.isArray(n['@type']) ? n['@type'] : [n['@type']];
          types.forEach((t: any) => {
            if (typeof t === 'string' && !schemaTypes.includes(t)) schemaTypes.push(t);
          });
        }
      }
    } catch {
      // Ignore malformed JSON-LD block
    }
  }

  // Image alt coverage
  const imgTags = html.match(/<img\b[^>]*>/gi) || [];
  const imagesWithAlt = imgTags.filter((tag) => /alt=["'][^"']+["']/i.test(tag)).length;

  // Strip scripts/styles for body excerpt and word count
  const cleanBody = html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  const words = cleanBody.split(/\s+/).filter(Boolean);

  return {
    url: urlHref,
    title,
    titleLength: title.length,
    description,
    descriptionLength: description.length,
    robots,
    canonical,
    ogTitle,
    ogImage: Boolean(ogImage),
    h1Count: h1Matches.length,
    h1s: h1Matches.slice(0, 5),
    h2Count: h2Matches.length,
    h2s: h2Matches.slice(0, 15),
    h3Count: h3Matches.length,
    schemaTypes,
    imageCount: imgTags.length,
    imagesWithAlt,
    wordCount: words.length,
    hasLlmsTxt,
    bodyExcerpt: cleanBody.slice(0, 3500),
  };
}

// 1. /api/seo-suite/audit — Full 5-pillar SEO & GEO Audit (Draft or Live URL)
app.post('/api/seo-suite/audit', async (req, res) => {
  try {
    const overrides = await resolveRequestAiOverrides(req.body);
    const { mode = 'draft', article, url, targetKeyword, useSearchGrounding = false } = req.body || {};

    let contextPayload = '';
    let targetLabel = '';
    let targetType: 'draft' | 'url' = mode === 'url' ? 'url' : 'draft';
    let targetUrl: string | undefined;
    let detectedWordCount = 0;

    if (targetType === 'url') {
      let parsedUrl: URL;
      try {
        parsedUrl = validatePublicHttpUrl(url);
      } catch (urlErr: any) {
        return res.status(400).json({ error: urlErr.message || 'Invalid URL provided.' });
      }
      targetUrl = parsedUrl.href;
      targetLabel = parsedUrl.hostname + (parsedUrl.pathname !== '/' ? parsedUrl.pathname : '');

      let pageHtml = '';
      let hasLlmsTxt = false;
      try {
        const pageRes = await fetch(parsedUrl.href, {
          headers: {
            'User-Agent': 'Mozilla/5.0 (compatible; FoundForwardSEOAudit/1.0)',
            Accept: 'text/html,application/xhtml+xml',
          },
          signal: AbortSignal.timeout(9000),
        });
        if (!pageRes.ok) {
          return res.status(422).json({
            error: `Target page returned HTTP ${pageRes.status}. Verify the URL is publicly accessible.`,
          });
        }
        pageHtml = await pageRes.text();
      } catch (fetchErr: any) {
        return res.status(422).json({
          error: `Could not fetch ${parsedUrl.href}: ${fetchErr.message || 'Network timeout'}`,
        });
      }

      try {
        const llmsRes = await fetch(`${parsedUrl.origin}/llms.txt`, {
          method: 'HEAD',
          signal: AbortSignal.timeout(3000),
        });
        hasLlmsTxt = llmsRes.ok;
      } catch {
        hasLlmsTxt = false;
      }

      const signals = inspectLiveHtmlSignals(pageHtml, parsedUrl.href, hasLlmsTxt);
      detectedWordCount = signals.wordCount;
      contextPayload = JSON.stringify(signals, null, 2);
    } else {
      if (!article || typeof article !== 'object') {
        return res.status(400).json({ error: 'Active article draft is required for a draft audit.' });
      }
      targetLabel = article.title || 'Untitled Draft';
      const sectionsSummary = (article.sections || []).map((s: any, idx: number) => ({
        index: idx + 1,
        type: s.type,
        heading: s.heading || s.productName || s.calloutTitle || '',
        bodyExcerpt: String(s.body || s.productVerdict || '').slice(0, 600),
        faqCount: s.faqItems?.length || 0,
        takeawaysCount: s.takeaways?.length || 0,
        comparisonRowsCount: s.comparisonRows?.length || 0,
        hasProductUrl: Boolean(s.productUrl),
      }));

      const draftText = [
        article.title || '',
        article.description || '',
        ...(article.sections || []).map((s: any) =>
          [
            s.heading,
            s.body,
            s.productName,
            s.productVerdict,
            ...(s.takeaways || []),
            ...(s.faqItems || []).map((f: any) => `${f.question} ${f.answer}`),
          ]
            .filter(Boolean)
            .join(' ')
        ),
      ].join(' ');
      detectedWordCount = draftText.trim().split(/\s+/).filter(Boolean).length;

      contextPayload = JSON.stringify(
        {
          title: article.title,
          titleLength: (article.title || '').length,
          slug: article.slug,
          description: article.description,
          descriptionLength: (article.description || '').length,
          category: article.category,
          author: article.author,
          primaryKeyword: targetKeyword || article.primaryKeyword || '',
          secondaryKeywords: article.secondaryKeywords || [],
          showTableOfContents: Boolean(article.showTableOfContents),
          affiliateDisclosure: Boolean(article.affiliateDisclosure),
          hasFeaturedImage: Boolean(article.featuredImageUrl),
          wordCount: detectedWordCount,
          sections: sectionsSummary,
        },
        null,
        2
      );
    }

    const systemInstruction = `You are an elite universal SEO & GEO (Generative Engine Optimization) auditor modeled on the claude-seo multi-agent audit framework.
You evaluate content strictly with Honesty Gates: never invent metrics, never claim facts you cannot see in the provided page/draft data, and tie every score and fix directly to observed evidence.
Return ONLY valid JSON matching the exact requested schema.`;

    const prompt = `Perform a comprehensive 5-pillar SEO & GEO audit on the following ${targetType === 'url' ? 'live webpage' : 'blog draft'}.
Target primary keyword (if provided): ${targetKeyword || 'infer from content'}

DATA TO AUDIT:
${contextPayload}

Return a single JSON object with this EXACT structure:
{
  "overallScore": number (0-100 weighted average of the 5 pillars),
  "grade": "A+" | "A" | "B" | "C" | "D",
  "pillars": [
    {
      "id": "technical",
      "label": "Technical & On-Page",
      "score": number (0-100),
      "weight": 25,
      "status": "strong" | "needs_work" | "critical",
      "summary": "1 concise sentence",
      "findings": ["specific finding 1", "specific finding 2", "specific finding 3"]
    },
    {
      "id": "eeat",
      "label": "Content & E-E-A-T",
      "score": number (0-100),
      "weight": 25,
      "status": "strong" | "needs_work" | "critical",
      "summary": "1 concise sentence",
      "findings": ["specific finding 1", "specific finding 2"]
    },
    {
      "id": "geo",
      "label": "GEO & AI Citability",
      "score": number (0-100),
      "weight": 20,
      "status": "strong" | "needs_work" | "critical",
      "summary": "1 concise sentence",
      "findings": ["specific finding 1", "specific finding 2"]
    },
    {
      "id": "schema",
      "label": "Schema & Rich Results",
      "score": number (0-100),
      "weight": 15,
      "status": "strong" | "needs_work" | "critical",
      "summary": "1 concise sentence",
      "findings": ["specific finding 1", "specific finding 2"]
    },
    {
      "id": "semantic",
      "label": "Semantic & Keywords",
      "score": number (0-100),
      "weight": 15,
      "status": "strong" | "needs_work" | "critical",
      "summary": "1 concise sentence",
      "findings": ["specific finding 1", "specific finding 2"]
    }
  ],
  "actionPlan": [
    {
      "id": "act_1",
      "priority": "critical" | "high" | "quick_win",
      "category": "Technical" | "E-E-A-T" | "GEO" | "Schema" | "Semantic",
      "title": "Actionable fix title",
      "explanation": "Why this moves rankings or AI citations and what to change",
      "fixType": "optimize_meta" | "add_geo_summary" | "add_faq" | "enable_toc" | "enable_disclosure" | "insert_keywords" | "manual",
      "fixPayload": {
        "title": "optional optimized 52-60 char title if fixType is optimize_meta",
        "description": "optional optimized 145-158 char meta description if fixType is optimize_meta",
        "primaryKeyword": "optional primary keyword if fixType is insert_keywords",
        "secondaryKeywords": ["optional", "semantic", "terms"],
        "section": {
          "id": "sec_fix_1",
          "type": "key_takeaways" | "faq" | "heading_text",
          "heading": "optional ready-to-insert section heading",
          "body": "optional concise direct-answer paragraph",
          "takeaways": ["optional bullet 1", "optional bullet 2", "optional bullet 3"],
          "faqItems": [{"id": "fq_1", "question": "?", "answer": "..."}]
        }
      }
    }
  ],
  "missingSemanticTerms": ["8 to 12 high-value semantic/LSI entities missing or underused"],
  "eeatSignals": {
    "experience": "Concise evaluation of first-hand experience signals",
    "expertise": "Concise evaluation of domain depth and specificity",
    "authoritativeness": "Concise evaluation of topical coverage and citation strength",
    "trustworthiness": "Concise evaluation of transparency, honesty, and disclosures"
  },
  "geoReadiness": {
    "citabilityScore": number (0-100),
    "directAnswerPresent": boolean,
    "structuredDataDetected": ["list of detected or applicable schema types"],
    "aiCrawlerNotes": "Concise guidance on optimizing for AI Overviews, Perplexity, ChatGPT & Claude"
  }
}

Include 5–7 prioritized action items in actionPlan. For draft audits, provide ready-to-apply fixPayload objects on at least 3 high-value items (e.g., optimize_meta, add_geo_summary, add_faq, insert_keywords).`;

    const aiRes = await generateTextWithActiveProvider({
      prompt,
      systemInstruction,
      expectJson: true,
      useGoogleSearch: Boolean(useSearchGrounding),
      timeoutMs: 120000,
      overrides,
    });
    const parsed = JSON.parse(cleanJsonText(aiRes.text));
    const sources = aiRes.sources || [];

    return res.json({
      report: {
        targetLabel,
        targetType,
        targetUrl,
        overallScore: Math.max(0, Math.min(100, Number(parsed.overallScore) || 0)),
        grade: parsed.grade || 'B',
        wordCount: detectedWordCount,
        pillars: Array.isArray(parsed.pillars) ? parsed.pillars : [],
        actionPlan: Array.isArray(parsed.actionPlan) ? parsed.actionPlan : [],
        missingSemanticTerms: Array.isArray(parsed.missingSemanticTerms) ? parsed.missingSemanticTerms : [],
        eeatSignals: parsed.eeatSignals || {
          experience: 'Evaluation unavailable',
          expertise: 'Evaluation unavailable',
          authoritativeness: 'Evaluation unavailable',
          trustworthiness: 'Evaluation unavailable',
        },
        geoReadiness: parsed.geoReadiness || {
          citabilityScore: 0,
          directAnswerPresent: false,
          structuredDataDetected: [],
          aiCrawlerNotes: '',
        },
        sources,
        generatedAt: new Date().toISOString(),
      },
    });
  } catch (err: any) {
    console.error('[SEO Suite Audit Error]:', sanitizeError(err));
    return res.status(500).json({
      error: `SEO audit failed: ${sanitizeError(err)}`,
    });
  }
});

// 2. /api/seo-suite/write-blog — SERP-Grounded AI SEO Blog Writer
app.post('/api/seo-suite/write-blog', async (req, res) => {
  try {
    const overrides = await resolveRequestAiOverrides(req.body);

    const {
      topic,
      primaryKeyword,
      secondaryKeywords = [],
      frameworkType = 'roundup',
      targetAudience = 'Discerning everyday readers looking for trustworthy, practical buying advice',
      toneOfVoice = 'Calm, authoritative, evidence-grounded editorial voice (Found & Forward style)',
      targetWordCount = 1600,
      useSearchGrounding = true,
      optimizeForGeo = true,
      customInstructions = '',
    } = req.body || {};

    if (!String(topic || '').trim() && !String(primaryKeyword || '').trim()) {
      return res.status(400).json({ error: 'Please provide a blog topic or target keyword.' });
    }

    const effectiveTopic = String(topic || primaryKeyword).trim();
    const effectiveKeyword = String(primaryKeyword || topic).trim();

    const systemInstruction = `You are a senior SEO editorial strategist and long-form blog writer combining Surfer-style semantic optimization, Google Helpful Content E-E-A-T standards, and GEO (Generative Engine Optimization) for AI Overviews & Perplexity.
Write crisp, substantive, human-sounding journalism. Avoid clichés ("in today's fast-paced world", "game-changer", "delve into", "revolutionize").
Follow Honesty Gates: never invent fake laboratory test numbers or fabricated star ratings; state real-world design traits, trade-offs, and practical selection criteria clearly.
Return ONLY valid JSON matching the exact ArticleData schema.`;

    const archetypeGuidance: Record<string, string> = {
      roundup: 'Include a key_takeaways direct-answer summary, an intro heading_text section, a comparison_table section with 3-4 options, 3-4 product_pick sections with realistic pros/cons and honest verdicts, a buying guide heading_text section, a callout editorial note, and a 4-question FAQ section.',
      review: 'Include a key_takeaways verdict summary, deep-dive heading_text sections covering build quality, daily performance, and value, a pros_cons section, a product_pick verdict card, a callout note, and a 4-question FAQ section.',
      versus: 'Include a key_takeaways quick decision box, a comparison_table section contrasting both options across key criteria, 3 heading_text sections comparing design, performance, and long-term value, a pros_cons section, and a 4-question FAQ section.',
      howto: 'Include a key_takeaways summary, a heading_text intro explaining why the process matters, a how_to_steps section with 5-6 clear numbered steps (each with title, instruction, and practical tip), a callout caution/tip section, and a 4-question FAQ section.',
      listicle: 'Include a key_takeaways overview, 5 structured heading_text sections with concrete actionable insights, a callout editorial insight, and a 4-question FAQ section.',
      pillar: 'Include a key_takeaways executive summary, 5-6 deep-dive heading_text sections covering fundamentals, evaluation criteria, common mistakes, and advanced workflow, a comparison_table or pros_cons section, a callout principle, and a 5-question FAQ section.',
    };

    const prompt = `Write a complete, SEO-optimized, publication-ready blog article.

BRIEF:
- Topic / Working Angle: ${effectiveTopic}
- Primary Target Keyword: ${effectiveKeyword}
- Secondary / Semantic Keywords: ${Array.isArray(secondaryKeywords) && secondaryKeywords.length ? secondaryKeywords.join(', ') : 'Select 6-8 natural high-intent semantic terms'}
- Article Archetype: ${frameworkType}
- Target Audience: ${targetAudience}
- Tone of Voice: ${toneOfVoice}
- Target Length: ~${Number(targetWordCount) || 1600} words across rich, well-paced sections
- GEO / AI Overview Optimization: ${optimizeForGeo ? 'ENABLED — lead with a crisp 40-60 word direct answer in the opening section and include extractable takeaways & People-Also-Ask FAQs.' : 'Standard SEO structure.'}
${customInstructions ? `- Special Editorial Instructions: ${customInstructions}` : ''}

STRUCTURE REQUIREMENTS:
${archetypeGuidance[frameworkType] || archetypeGuidance.roundup}

Return ONLY a valid JSON object matching this EXACT schema:
{
  "title": "Compelling 50-62 char SEO title containing primary keyword naturally",
  "slug": "clean-lowercase-hyphen-slug",
  "category": "Editorial category (e.g. Buying guide, Workspace Edit, Kitchen & Table, Living & Routine, How-To Guide)",
  "readTime": "e.g. 7 min read",
  "description": "142-158 char CTR-optimized meta description containing primary keyword",
  "primaryKeyword": "${effectiveKeyword.replace(/"/g, '\\"')}",
  "secondaryKeywords": ["term 1", "term 2", "term 3", "term 4", "term 5", "term 6"],
  "searchIntent": "commercial" | "informational" | "transactional" | "navigational",
  "seoNotes": {
    "targetAngle": "1-sentence summary of the ranking strategy",
    "geoCitationHook": "The core 40-60 word extractable answer written for AI search citations",
    "semanticTermsUsed": ["list of key semantic terms woven into the draft"]
  },
  "sections": [
    {
      "id": "sec_1",
      "type": "key_takeaways" | "heading_text" | "comparison_table" | "product_pick" | "how_to_steps" | "pros_cons" | "callout" | "faq",
      "heading": "Section H2 heading",
      "body": "Rich multi-paragraph markdown prose (for heading_text and callout)",
      "takeaways": ["bullet 1", "bullet 2", "bullet 3"],
      "calloutType": "note" | "tip" | "quote" | "caution",
      "calloutTitle": "Callout heading",
      "productName": "Real product name (for product_pick)",
      "productTag": "e.g. Best Overall / Best Value",
      "productPrice": "e.g. $129",
      "productUrl": "https://example.com",
      "productButtonText": "Check Current Price ↗",
      "productVerdict": "Honest editorial verdict",
      "productPros": ["pro 1", "pro 2", "pro 3"],
      "productCons": ["con 1", "con 2"],
      "comparisonRows": [
        {
          "id": "cr_1",
          "item": "Item Name",
          "award": "Best Overall",
          "bestFor": "Specific use-case",
          "price": "$129",
          "specs": "Key verified specs",
          "strength": "Primary advantage",
          "weakness": "Primary trade-off",
          "verdict": "Short summary verdict"
        }
      ],
      "tutorialSteps": [
        {
          "id": "st_1",
          "stepNumber": 1,
          "title": "Step title",
          "instruction": "Clear step instruction",
          "tip": "Practical tip"
        }
      ],
      "prosList": ["pro 1", "pro 2"],
      "consList": ["con 1", "con 2"],
      "faqItems": [
        {
          "id": "faq_1",
          "question": "High-intent reader question?",
          "answer": "Direct, citation-ready 2-3 sentence answer."
        }
      ]
    }
  ]
}
Only include the fields relevant to each section's "type".`;

    const aiRes = await generateTextWithActiveProvider({
      prompt,
      systemInstruction,
      expectJson: true,
      useGoogleSearch: Boolean(useSearchGrounding),
      timeoutMs: 150000,
      overrides,
    });

    const parsed = JSON.parse(cleanJsonText(aiRes.text));
    const sources = aiRes.sources || [];
    const nowDate = new Date().toISOString().slice(0, 10);
    const stamp = Date.now();

    const cleanSections = (Array.isArray(parsed.sections) ? parsed.sections : []).map(
      (sec: any, idx: number) => ({
        ...sec,
        id: sec.id || `seo_sec_${stamp}_${idx}`,
        faqItems: Array.isArray(sec.faqItems)
          ? sec.faqItems.map((f: any, fi: number) => ({
              id: f.id || `seo_faq_${stamp}_${fi}`,
              question: String(f.question || ''),
              answer: String(f.answer || ''),
            }))
          : undefined,
        comparisonRows: Array.isArray(sec.comparisonRows)
          ? sec.comparisonRows.map((r: any, ri: number) => ({
              id: r.id || `seo_cr_${stamp}_${ri}`,
              item: String(r.item || `Option ${ri + 1}`),
              bestFor: String(r.bestFor || ''),
              price: String(r.price || ''),
              verdict: String(r.verdict || ''),
              award: r.award ? String(r.award) : undefined,
              specs: r.specs ? String(r.specs) : undefined,
              strength: r.strength ? String(r.strength) : undefined,
              weakness: r.weakness ? String(r.weakness) : undefined,
              url: r.url ? String(r.url) : undefined,
            }))
          : undefined,
        tutorialSteps: Array.isArray(sec.tutorialSteps)
          ? sec.tutorialSteps.map((st: any, si: number) => ({
              id: st.id || `seo_step_${stamp}_${si}`,
              stepNumber: Number(st.stepNumber) || si + 1,
              title: String(st.title || `Step ${si + 1}`),
              instruction: String(st.instruction || ''),
              tip: st.tip ? String(st.tip) : undefined,
            }))
          : undefined,
      })
    );

    const articleDraft = {
      id: `art_seo_${stamp}`,
      title: String(parsed.title || effectiveTopic),
      slug: String(parsed.slug || effectiveKeyword.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')),
      category: String(parsed.category || 'Buying guide'),
      readTime: String(parsed.readTime || '7 min read'),
      date: nowDate,
      updatedAt: nowDate,
      author: 'Found & Forward',
      description: String(parsed.description || ''),
      heroLabel: 'The Found & Forward Journal',
      canonicalBase: 'https://foundnforward.42web.io',
      affiliateDisclosure: frameworkType === 'roundup' || frameworkType === 'review' || frameworkType === 'versus',
      standaloneCss: false,
      showTableOfContents: true,
      tableOfContentsTitle: 'Table of Contents',
      primaryKeyword: String(parsed.primaryKeyword || effectiveKeyword),
      secondaryKeywords: Array.isArray(parsed.secondaryKeywords) ? parsed.secondaryKeywords : [],
      searchIntent: parsed.searchIntent || 'commercial',
      frameworkType,
      targetAudience,
      toneOfVoice,
      targetWordCount: Number(targetWordCount) || 1600,
      sections: cleanSections,
    };

    return res.json({
      article: articleDraft,
      seoNotes: parsed.seoNotes || null,
      sources,
    });
  } catch (err: any) {
    console.error('[SEO Suite Write Blog Error]:', sanitizeError(err));
    return res.status(500).json({
      error: `Blog generation failed: ${sanitizeError(err)}`,
    });
  }
});

// 3. /api/seo-suite/plan — Hub & Spoke Topic Cluster Architect (/seo plan)
app.post('/api/seo-suite/plan', async (req, res) => {
  try {
    const overrides = await resolveRequestAiOverrides(req.body);

    const { niche, siteFocus = 'Editorial buying guides and thoughtful living journal', useSearchGrounding = true } = req.body || {};
    if (!String(niche || '').trim()) {
      return res.status(400).json({ error: 'Please enter a niche or seed topic to build a topic cluster.' });
    }

    const systemInstruction = `You are a topical-authority SEO strategist modeled on claude-seo's /seo plan and /seo cluster workflow.
Build a cohesive Hub-and-Spoke content cluster that avoids keyword cannibalization, balances commercial and informational search intent, and defines clean internal linking anchors.
Return ONLY valid JSON.`;

    const prompt = `Create a complete Hub-and-Spoke SEO Topic Cluster Plan for:
- Seed Niche / Topic: ${String(niche).trim()}
- Publication Focus: ${siteFocus}

Return ONLY valid JSON with this exact structure:
{
  "niche": "${String(niche).trim().replace(/"/g, '\\"')}",
  "pillarPage": {
    "title": "Authoritative Pillar Page Headline",
    "primaryKeyword": "core head keyword",
    "slug": "clean-pillar-slug",
    "summary": "2-sentence scope of the pillar guide",
    "targetWordCount": 2500
  },
  "clusters": [
    {
      "id": "cl_1",
      "title": "Specific, click-worthy blog post headline",
      "primaryKeyword": "non-overlapping long-tail keyword",
      "secondaryKeywords": ["lsi 1", "lsi 2", "lsi 3"],
      "searchIntent": "commercial" | "informational" | "transactional" | "navigational",
      "frameworkType": "roundup" | "review" | "versus" | "howto" | "listicle" | "pillar",
      "internalLinkAnchor": "exact natural anchor text linking back to pillar",
      "targetWordCount": 1500,
      "angle": "1 sentence explaining the unique differentiation angle"
    }
  ],
  "publishingCadence": "Recommended 4-week rollout sequence",
  "internalLinkingStrategy": "How spokes cross-link to build topical authority without cannibalization"
}
Generate exactly 7 distinct cluster spoke articles spanning buying roundups, versus comparisons, how-to tutorials, and reviews.`;

    const aiRes = await generateTextWithActiveProvider({
      prompt,
      systemInstruction,
      expectJson: true,
      useGoogleSearch: Boolean(useSearchGrounding),
      timeoutMs: 120000,
      overrides,
    });
    const parsed = JSON.parse(cleanJsonText(aiRes.text));
    const sources = aiRes.sources || [];

    return res.json({
      plan: {
        ...parsed,
        sources,
      },
    });
  } catch (err: any) {
    console.error('[SEO Suite Plan Error]:', sanitizeError(err));
    return res.status(500).json({
      error: `Topic cluster generation failed: ${sanitizeError(err)}`,
    });
  }
});

// 4. /api/seo-suite/geo-optimize — Generative Engine Optimization (/seo geo)
app.post('/api/seo-suite/geo-optimize', async (req, res) => {
  try {
    const overrides = await resolveRequestAiOverrides(req.body);

    const { article } = req.body || {};
    if (!article || typeof article !== 'object') {
      return res.status(400).json({ error: 'Active article draft is required for GEO optimization.' });
    }

    const systemInstruction = `You are a Generative Engine Optimization (GEO) & Answer Engine Optimization (AEO) specialist modeled on claude-seo's /seo geo skill.
Optimize editorial articles so AI search engines (Google AI Overviews, Perplexity, ChatGPT Search, Claude) can accurately extract, verify, and cite the publication without fabricating unverified numbers.
Return ONLY valid JSON.`;

    const draftContext = JSON.stringify(
      {
        title: article.title,
        description: article.description,
        primaryKeyword: article.primaryKeyword,
        category: article.category,
        canonicalBase: article.canonicalBase,
        slug: article.slug,
        sections: (article.sections || []).slice(0, 10).map((s: any) => ({
          type: s.type,
          heading: s.heading || s.productName || s.calloutTitle || '',
          excerpt: String(s.body || s.productVerdict || '').slice(0, 500),
        })),
      },
      null,
      2
    );

    const prompt = `Analyze this blog draft for AI Search Citability (GEO / AEO) and produce concrete, ready-to-insert citation improvements plus a tailored llms.txt file.

DRAFT:
${draftContext}

Return ONLY valid JSON matching this schema:
{
  "citabilityScore": number (0-100),
  "summaryAssessment": "2 sentences diagnosing how well AI search engines can extract and cite this post today",
  "directAnswerBlock": {
    "heading": "Quick Answer: ...",
    "body": "A crisp, self-contained 45-65 word factual answer paragraph designed to be quoted verbatim by AI Overviews & Perplexity",
    "takeaways": ["Extractable fact/criterion 1", "Extractable fact/criterion 2", "Extractable fact/criterion 3"]
  },
  "passageImprovements": [
    {
      "originalArea": "Section or angle being upgraded",
      "issue": "Why AI crawlers currently skip or overlook this passage",
      "rewrittenPassage": "Tight, entity-clear, self-contained rewrite (45-70 words)",
      "whyItGetsCited": "Specific GEO mechanism (e.g. clear entity definition, direct comparative framing)"
    }
  ],
  "entityChecklist": [
    {
      "entity": "Key topic entity or concept",
      "status": "present" | "missing",
      "recommendation": "How to anchor this entity cleanly in the article"
    }
  ],
  "llmsTxt": "Complete markdown-formatted llms.txt tailored to this publication and article"
}
Provide 3 passageImprovements and 6 entityChecklist items.`;

    const aiRes = await generateTextWithActiveProvider({
      prompt,
      systemInstruction,
      expectJson: true,
      timeoutMs: 120000,
      overrides,
    });
    const parsed = JSON.parse(cleanJsonText(aiRes.text));

    return res.json({ result: parsed });
  } catch (err: any) {
    console.error('[SEO Suite GEO Error]:', sanitizeError(err));
    return res.status(500).json({
      error: `GEO optimization failed: ${sanitizeError(err)}`,
    });
  }
});

// =========================================================================
// AI ENGINE STATUS (LM STUDIO + OLLAMA + LLAMA.CPP + GEMINI) & WEB BROWSER
// =========================================================================

// Live Provider Scan (scans LM Studio :1234, Ollama :11434, and Gemini in parallel)
app.get('/api/ai/provider-status', async (req, res) => {
  try {
    const requestedLmUrl = typeof req.query.lmStudioUrl === 'string' ? req.query.lmStudioUrl : undefined;
    const requestedOllamaUrl = typeof req.query.ollamaUrl === 'string' ? req.query.ollamaUrl : undefined;

    const [lmStudio, ollama] = await Promise.all([
      checkLmStudioStatus(requestedLmUrl),
      checkOllamaStatus(requestedOllamaUrl),
    ]);

    const hasGeminiKey = Boolean(process.env.GEMINI_API_KEY);
    const defaultProvider = resolveActiveProvider();

    return res.json({
      defaultProvider,
      gemini: {
        configured: hasGeminiKey,
        defaultModel: 'gemini-4-hydrogen',
      },
      lmStudio,
      ollama,
      webSurfer: {
        enabled: true,
        searchBackends: [
          process.env.TAVILY_API_KEY ? 'Tavily' : null,
          process.env.SEARXNG_URL ? 'SearXNG' : null,
          'DuckDuckGo',
          'Wikipedia',
        ].filter(Boolean),
      },
    });
  } catch (err: any) {
    return res.status(500).json({ error: sanitizeError(err) });
  }
});

// Live Connection Test for whichever local/cloud engine the user selected
app.post('/api/ai/test-connection', async (req, res) => {
  try {
    const overrides = await resolveRequestAiOverrides(req.body);
    const result = await testActiveProviderConnection(overrides);
    return res.json(result);
  } catch (err: any) {
    return res.status(502).json({
      ok: false,
      error: sanitizeError(err),
    });
  }
});

app.get('/api/ai/config', async (req, res) => {
  try {
    const config = await readDiskAiConfig();
    const machineLanIps = getMachineLanIpv4Addresses();
    return res.json({ config, machineLanIps });
  } catch (err: any) {
    return res.status(500).json({ error: sanitizeError(err), config: null, machineLanIps: [] });
  }
});

app.post('/api/ai/config', async (req, res) => {
  try {
    const { config } = req.body || {};
    if (config && typeof config === 'object') {
      await writeDiskAiConfig(config);
    }
    const machineLanIps = getMachineLanIpv4Addresses();
    return res.json({ success: true, config, machineLanIps });
  } catch (err: any) {
    return res.status(500).json({ error: sanitizeError(err) });
  }
});

app.post('/api/ai/probe', async (req, res) => {
  try {
    const { baseUrl, preset, apiKey } = req.body || {};
    const rawUrl = String(baseUrl || '').trim();
    if (!rawUrl) {
      return res.status(400).json({ ok: false, error: 'Please provide a Server URL or LAN IP.' });
    }

    // Validate URL first (allows loopback, private LAN IPs, AND public HTTPS OpenAI-compatible APIs)
    try {
      validateCustomAiEndpointUrl(rawUrl, true);
    } catch (valErr: any) {
      return res.status(400).json({ ok: false, error: valErr?.message || 'Invalid AI server URL.' });
    }

    const serverInfo = await probeLocalAiEndpoint(rawUrl, preset, apiKey, 3500);
    if (!serverInfo) {
      return res.status(404).json({
        ok: false,
        error: `Could not connect to AI server at ${rawUrl}. Verify the endpoint URL, server status, and API key.`,
      });
    }

    return res.json({
      ok: true,
      server: serverInfo,
      models: serverInfo.models,
      activeModel: serverInfo.activeModel,
      latencyMs: serverInfo.latencyMs,
      message: `Connected to ${serverInfo.label} at ${serverInfo.baseUrl}${
        serverInfo.models.length ? ` (${serverInfo.models.length} model${serverInfo.models.length === 1 ? '' : 's'})` : ''
      }.`,
    });
  } catch (err: any) {
    return res.status(500).json({ ok: false, error: sanitizeError(err) });
  }
});

// =========================================================================
// WRITING SKILLS PERSISTENCE + 1-CLICK POLISH WITH WRITING SKILL
// =========================================================================

const WRITING_SKILLS_FILE_PATH = path.resolve(process.cwd(), 'data', 'writing-skills.json');

async function readDiskWritingSkills(): Promise<WritingSkill[]> {
  try {
    const raw = await fs.readFile(WRITING_SKILLS_FILE_PATH, 'utf-8');
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

async function writeDiskWritingSkills(skills: WritingSkill[]): Promise<void> {
  await fs.mkdir(path.dirname(WRITING_SKILLS_FILE_PATH), { recursive: true });
  await fs.writeFile(WRITING_SKILLS_FILE_PATH, JSON.stringify(skills.slice(0, 40), null, 2), 'utf-8');
}

app.get('/api/writing-skills', async (_req, res) => {
  try {
    const skills = await readDiskWritingSkills();
    return res.json({ skills });
  } catch (err: any) {
    return res.status(500).json({ error: sanitizeError(err), skills: [] });
  }
});

app.post('/api/writing-skills', async (req, res) => {
  try {
    const raw = req.body?.skill || req.body || {};
    const name = String(raw.name || '').trim();
    if (!name || name.length < 2) {
      return res.status(400).json({ error: 'Skill name must be at least 2 characters.' });
    }
    const id =
      String(raw.id || '')
        .toLowerCase()
        .replace(/[^a-z0-9_-]+/g, '_')
        .replace(/^_|_$/g, '')
        .slice(0, 50) || `skill_${Date.now()}`;

    const cleanSkill: WritingSkill = {
      id,
      name: name.slice(0, 80),
      tagline: String(raw.tagline || 'Custom writing skill').trim().slice(0, 140),
      badge: String(raw.badge || 'Custom').trim().slice(0, 24),
      isBuiltIn: false,
      targetAudience: String(raw.targetAudience || raw.audience || 'General informed readers').trim().slice(0, 300),
      voiceAndCadence: String(raw.voiceAndCadence || 'Clear, natural, human editorial prose.').trim().slice(0, 1200),
      structuralPlaybook: String(raw.structuralPlaybook || 'Lead with clear value, use tight H2s, end with useful takeaways.').trim().slice(0, 1200),
      evidenceRules: String(raw.evidenceRules || raw.evidenceAndHonestyRules || 'Stick strictly to verified facts and honest trade-offs.').trim().slice(0, 1000),
      bannedPhrases: Array.isArray(raw.bannedPhrases || raw.bannedCliches)
        ? (raw.bannedPhrases || raw.bannedCliches).map((s: any) => String(s || '').trim()).filter(Boolean).slice(0, 25)
        : [],
      styleSample: raw.styleSample ? String(raw.styleSample).trim().slice(0, 800) : '',
      updatedAt: new Date().toISOString(),
    };

    const existing = await readDiskWritingSkills();
    const updated = [cleanSkill, ...existing.filter((s) => s.id !== cleanSkill.id)].slice(0, 40);
    await writeDiskWritingSkills(updated);
    return res.json({ skill: cleanSkill, skills: updated });
  } catch (err: any) {
    return res.status(500).json({ error: sanitizeError(err) });
  }
});

app.delete('/api/writing-skills/:id', async (req, res) => {
  try {
    const id = String(req.params.id || '').trim();
    const existing = await readDiskWritingSkills();
    const updated = existing.filter((s) => s.id !== id);
    await writeDiskWritingSkills(updated);
    return res.json({ success: true, skills: updated });
  } catch (err: any) {
    return res.status(500).json({ error: sanitizeError(err) });
  }
});

// 1-Click Polish & Humanize Article using Active Writing Skill (preserves all URLs, prices, awards & structure)
app.post('/api/ai/polish-article', async (req, res) => {
  try {
    const { article, writingSkill, instruction = '' } = req.body || {};
    if (!article || !Array.isArray(article.sections) || article.sections.length === 0) {
      return res.status(400).json({ error: 'Active article with sections is required.' });
    }

    const overrides = await resolveRequestAiOverrides(req.body);
    const skillBlock =
      writingSkill && typeof writingSkill === 'object'
        ? buildWritingSkillPromptBlock(writingSkill as WritingSkill)
        : '';

    const editableSections = article.sections.map((s: any) => ({
      id: s.id,
      type: s.type,
      heading: s.heading || '',
      body: s.body || '',
      takeaways: Array.isArray(s.takeaways) ? s.takeaways : undefined,
      productName: s.productName || undefined,
      productVerdict: s.productVerdict || undefined,
      productPros: Array.isArray(s.productPros) ? s.productPros : undefined,
      productCons: Array.isArray(s.productCons) ? s.productCons : undefined,
    }));

    const prompt = `Polish and humanize this article draft according to the active Writing Skill below.
STRICT PRESERVATION RULES:
- Keep every section "id" and "type" IDENTICAL.
- Do NOT invent new prices, ratings, URLs, or fake lab claims.
- Keep all real product names, specs, and facts intact while dramatically improving clarity, voice, rhythm, and natural human phrasing.
- Remove every AI cliché ("delve", "game-changer", "elevate", "unleash", "landscape", "seamless", "testament to", "in today's fast-paced world").
${instruction ? `EXTRA EDITOR NOTE: ${String(instruction).slice(0, 400)}` : ''}

${skillBlock}

CURRENT DRAFT:
Title: ${article.title}
Description: ${article.description}
Sections JSON:
${JSON.stringify(editableSections, null, 2)}

Return ONLY valid JSON:
{
  "title": "Polished natural SEO headline (50-65 chars)",
  "description": "Polished meta description (140-158 chars)",
  "improvements": ["Short summary of improvement #1", "Improvement #2", "Improvement #3"],
  "sections": [
    {
      "id": "exact matching section id",
      "heading": "Polished heading (if present)",
      "body": "Polished prose (if present)",
      "takeaways": ["... (only if present in input)"],
      "productVerdict": "Polished verdict (only if present in input)",
      "productPros": ["... (only if present in input)"],
      "productCons": ["... (only if present in input)"]
    }
  ]
}`;

    const aiRes = await generateTextWithActiveProvider({
      prompt,
      systemInstruction:
        'You are an executive magazine copy editor polishing a draft into authentic, sharp human writing. Return ONLY valid JSON.',
      expectJson: true,
      timeoutMs: 140000,
      overrides,
    });

    const parsed = parseJsonSafely<any>(aiRes.text);
    if (!parsed || !Array.isArray(parsed.sections)) {
      return res.status(502).json({ error: 'Polish pass did not return valid JSON. Please try again.' });
    }

    const patchById = new Map<string, any>();
    for (const ps of parsed.sections) {
      if (ps?.id) patchById.set(String(ps.id), ps);
    }

    const mergedSections = article.sections.map((orig: any) => {
      const patch = patchById.get(String(orig.id));
      if (!patch) return orig;
      return {
        ...orig,
        heading: typeof patch.heading === 'string' && patch.heading.trim() ? patch.heading.trim() : orig.heading,
        body: typeof patch.body === 'string' && patch.body.trim() ? patch.body.trim() : orig.body,
        takeaways:
          Array.isArray(orig.takeaways) && Array.isArray(patch.takeaways) && patch.takeaways.length > 0
            ? patch.takeaways.map(String)
            : orig.takeaways,
        productVerdict:
          orig.type === 'product_pick' && typeof patch.productVerdict === 'string' && patch.productVerdict.trim()
            ? patch.productVerdict.trim()
            : orig.productVerdict,
        productPros:
          orig.type === 'product_pick' && Array.isArray(patch.productPros) && patch.productPros.length > 0
            ? patch.productPros.map(String)
            : orig.productPros,
        productCons:
          orig.type === 'product_pick' && Array.isArray(patch.productCons) && patch.productCons.length > 0
            ? patch.productCons.map(String)
            : orig.productCons,
      };
    });

    return res.json({
      success: true,
      article: {
        ...article,
        title: typeof parsed.title === 'string' && parsed.title.trim() ? parsed.title.trim() : article.title,
        description:
          typeof parsed.description === 'string' && parsed.description.trim()
            ? parsed.description.trim()
            : article.description,
        sections: mergedSections,
        updatedAt: new Date().toISOString().slice(0, 10),
      },
      improvements: Array.isArray(parsed.improvements) ? parsed.improvements.map(String).slice(0, 5) : [],
      engine: { provider: aiRes.providerUsed, model: aiRes.modelUsed },
    });
  } catch (err: any) {
    return res.status(500).json({ error: `Polish failed: ${sanitizeError(err)}` });
  }
});

// =========================================================================
// ONLINE STORE CONNECTIVITY (Amazon.in, Flipkart, Amazon.com, Best Buy, Croma, Walmart...)
// =========================================================================

app.get('/api/stores', (_req, res) => {
  return res.json({ stores: SUPPORTED_STORES });
});

app.post('/api/stores/search', async (req, res) => {
  try {
    const {
      query,
      storeIds = [],
      region = 'all',
      maxResults = 12,
      affiliateTags = {},
    } = req.body || {};

    const cleanQuery = String(query || '').trim();
    if (!cleanQuery || cleanQuery.length < 2) {
      return res.status(400).json({ error: 'Enter a product search query (e.g. "Sony WH-1000XM5" or "best mechanical keyboard under 5000").' });
    }
    if (cleanQuery.length > 200) {
      return res.status(400).json({ error: 'Search query must be under 200 characters.' });
    }

    const report = await searchOnlineStores({
      query: cleanQuery,
      stores: Array.isArray(storeIds) ? storeIds.map(String) : [],
      region: region === 'in' || region === 'us' ? region : 'all',
      maxResults: Math.max(4, Math.min(Number(maxResults) || 12, 20)),
      affiliateTags: affiliateTags as AffiliateStoreTags,
    });

    const products = report.listings.map((item) => ({
      ...item,
      storeDomain: item.domain,
      affiliateUrl: item.url,
    }));

    return res.json({ report: { ...report, products } });
  } catch (err: any) {
    return res.status(500).json({ error: `Online store search failed: ${sanitizeError(err)}` });
  }
});

app.post('/api/stores/extract', async (req, res) => {
  try {
    const { url, affiliateTags = {} } = req.body || {};
    const rawUrl = String(url || '').trim();
    if (!rawUrl) {
      return res.status(400).json({ error: 'Paste an Amazon, Flipkart, Best Buy, Walmart, or retailer product URL.' });
    }

    const extracted = await extractStoreProductFromUrl(rawUrl, affiliateTags as AffiliateStoreTags);
    return res.json({
      product: {
        ...extracted,
        storeDomain: extracted.domain,
        affiliateUrl: extracted.url,
      },
    });
  } catch (err: any) {
    return res.status(400).json({ error: sanitizeError(err) });
  }
});

app.post('/api/ai/auto-detect', async (req, res) => {
  try {
    const { extraUrls = [] } = req.body || {};
    const disk = await readDiskAiConfig();
    const extraList: string[] = [
      ...(Array.isArray(extraUrls) ? extraUrls.map(String) : []),
      ...(disk?.baseUrl ? [String(disk.baseUrl)] : []),
      ...(disk?.customLocalUrl ? [String(disk.customLocalUrl)] : []),
      ...(disk?.lmStudioUrl ? [String(disk.lmStudioUrl)] : []),
      ...(disk?.ollamaUrl ? [String(disk.ollamaUrl)] : []),
    ];

    const { servers, machineLanIps } = await autoDetectLocalAiEndpoints(extraList, 1600);
    const hasGeminiKey = Boolean(process.env.GEMINI_API_KEY);

    return res.json({
      servers,
      machineLanIps,
      gemini: { configured: hasGeminiKey },
      webSurfer: {
        searchBackends: [
          process.env.TAVILY_API_KEY ? 'Tavily' : null,
          process.env.SEARXNG_URL ? 'SearXNG' : null,
          'DuckDuckGo',
          'Wikipedia',
        ].filter(Boolean),
      },
    });
  } catch (err: any) {
    return res.status(500).json({ error: sanitizeError(err), servers: [], machineLanIps: [] });
  }
});

// Built-in Web Browser: Search & Crawl
app.post('/api/web/surf', async (req, res) => {
  try {
    const { query, maxPages = 4, referenceUrls = [] } = req.body || {};
    const cleanQuery = String(query || '').trim();
    if (!cleanQuery || cleanQuery.length < 2) {
      return res.status(400).json({ error: 'Please provide a search query to surf the web.' });
    }
    if (cleanQuery.length > 300) {
      return res.status(400).json({ error: 'Search query must be under 300 characters.' });
    }

    const report = await surfWebForTopic(cleanQuery, {
      maxPages: Number(maxPages) || 4,
      referenceUrls: Array.isArray(referenceUrls) ? referenceUrls.map(String) : [],
    });

    return res.json({ report });
  } catch (err: any) {
    return res.status(500).json({ error: `Web surfing failed: ${sanitizeError(err)}` });
  }
});

// Built-in Web Browser: Open & Read a Single Public Web Page
app.post('/api/web/read-page', async (req, res) => {
  try {
    const rawUrl = String(req.body?.url || '').trim();
    if (!rawUrl) {
      return res.status(400).json({ error: 'Please enter a webpage URL starting with https://' });
    }
    const page = await fetchPublicWebPage(rawUrl);
    return res.json({ page });
  } catch (err: any) {
    return res.status(400).json({ error: sanitizeError(err) });
  }
});

// Autonomous Local-AI Web Browser Agent:
// 1) Asks the selected AI (even offline Qwen on LM Studio/Ollama!) to plan 2-3 targeted web queries
// 2) Runs our server's live web browser across those queries and reads real web pages
// 3) Returns the full live browsing log, readable pages, and sources
app.post('/api/web/agent-surf', async (req, res) => {
  try {
    const { topic, referenceUrls = [], aiConfig } = req.body || {};
    const cleanTopic = String(topic || '').trim();
    if (!cleanTopic || cleanTopic.length < 2) {
      return res.status(400).json({ error: 'Enter a topic for the AI Web Browser to research.' });
    }
    if (cleanTopic.length > 300) {
      return res.status(400).json({ error: 'Topic must be under 300 characters.' });
    }

    const overrides = await resolveRequestAiOverrides(req.body);
    const currentYear = new Date().getFullYear();
    let plannedQueries: string[] = [cleanTopic];
    let plannerEngine = 'direct';

    // Let the active AI (including offline Qwen on LM Studio / Ollama) plan smart web search queries
    try {
      const planRes = await generateTextWithActiveProvider({
        prompt: `Plan 3 crisp Google/DuckDuckGo web search queries to thoroughly research this topic in ${currentYear}: "${cleanTopic}".
Return ONLY a JSON object: { "queries": ["query 1", "query 2", "query 3"] }`,
        systemInstruction:
          'You are a web research planner. Output ONLY valid JSON containing 2-3 concise, high-signal search queries.',
        expectJson: true,
        useGoogleSearch: false,
        timeoutMs: 25000,
        overrides,
      });
      const parsedPlan = parseJsonSafely<{ queries?: unknown[] }>(planRes.text);
      if (parsedPlan && Array.isArray(parsedPlan.queries)) {
        const valid = parsedPlan.queries
          .map((q) => String(q || '').trim())
          .filter((q) => q.length >= 3 && q.length <= 120)
          .slice(0, 3);
        if (valid.length > 0) {
          plannedQueries = valid;
          plannerEngine = `${planRes.providerUsed}:${planRes.modelUsed}`;
        }
      }
    } catch {
      // Fallback gracefully to direct topic query if local engine is offline
      plannedQueries = [cleanTopic, `${cleanTopic} ${currentYear} guide`];
    }

    const report = await surfWebMultiQuery(plannedQueries, {
      maxPages: 5,
      referenceUrls: Array.isArray(referenceUrls) ? referenceUrls.map(String) : [],
    });

    return res.json({
      report,
      plannerEngine,
    });
  } catch (err: any) {
    return res.status(500).json({ error: `Agent web surfing failed: ${sanitizeError(err)}` });
  }
});

// =========================================================================
// AUTONOMOUS WEB SURFING, AUTO-FORMAT DETECTION & HUMAN-VOICE BLOG ENGINE
// =========================================================================

function sanitizeExternalHttpUrl(rawUrl: unknown, fallbackQuery?: string): string {
  const safe = safeExternalUrl(rawUrl);
  if (safe) return safe;
  if (fallbackQuery) {
    return `https://www.google.com/search?q=${encodeURIComponent(fallbackQuery)}`;
  }
  return '';
}

function parseJsonSafely<T = any>(raw: string): T | null {
  try {
    return JSON.parse(cleanLlmJsonText(raw)) as T;
  } catch {
    return null;
  }
}

// Stage 1: Live Internet Surfing + Auto Article-Type Detection + Research Dossier
app.post('/api/auto-blog/research', async (req, res) => {
  try {
    const {
      topic,
      productCount = 4,
      contentStyle = 'auto',
      customNotes = '',
      referenceUrls = [],
      pinnedPages = [],
      pinnedProducts = [],
      enableWebSurf = true,
      enableStoreSearch = true,
      storeRegion = 'all',
      affiliateTags = {},
      writingSkill = null,
      aiConfig,
    } = req.body || {};

    const cleanTopic = String(topic || '').trim();
    if (!cleanTopic || cleanTopic.length < 2) {
      return res.status(400).json({ error: 'Please enter a topic to research.' });
    }
    if (cleanTopic.length > 300) {
      return res.status(400).json({ error: 'Topic is too long. Please keep it under 300 characters.' });
    }

    const overrides = await resolveRequestAiOverrides(req.body);
    const activeProvider = resolveActiveProvider(overrides.provider, overrides);
    const usingLocalModel = isLocalProvider(activeProvider);

    if (overrides.provider === 'gemini' && !process.env.GEMINI_API_KEY) {
      return res.status(503).json({
        error:
          'GEMINI_API_KEY is not configured. Add it in .env or connect Local/Custom AI on the AI & Research tab.',
      });
    }

    // 1. Auto-detect baseline archetype (or honor manual user choice)
    const heuristic = inferArticleArchetype(cleanTopic);
    const isAutoDetect = !contentStyle || contentStyle === 'auto';
    const requestedArchetype: ArticleArchetype = isAutoDetect
      ? heuristic.archetype
      : normalizeArchetype(contentStyle, heuristic.archetype);

    const requestedMeta = ARCHETYPE_METADATA[requestedArchetype];
    const numProducts =
      requestedArchetype === 'single_review'
        ? 1
        : Math.max(2, Math.min(Number(productCount) || 4, 6));

    // Normalize pinned online store products (Amazon, Flipkart, etc.)
    const normalizedPinnedProducts = Array.isArray(pinnedProducts)
      ? pinnedProducts
          .filter((p: any) => p && typeof p.title === 'string' && p.title.trim())
          .slice(0, 6)
          .map((p: any) => ({
            title: String(p.title).trim().slice(0, 180),
            storeName: String(p.storeName || 'Online Store'),
            price: p.price ? String(p.price) : '',
            rating: p.rating ? String(p.rating) : '',
            brand: p.brand ? String(p.brand) : '',
            url: safeExternalUrl(p.affiliateUrl || p.url),
            imageUrl: safeExternalUrl(p.imageUrl),
            snippet: String(p.snippet || '').slice(0, 260),
          }))
      : [];

    // 2. Real Live Internet Surfing (Acts as the web browser for offline Local AI models!)
    const normalizedPinnedPages = Array.isArray(pinnedPages)
      ? pinnedPages
          .filter((p: any) => p && typeof p.url === 'string' && /^https?:\/\//i.test(p.url))
          .slice(0, 5)
          .map((p: any) => ({
            title: String(p.title || p.domain || p.url).slice(0, 180),
            url: String(p.url),
            domain: String(p.domain || ''),
            snippet: String(p.snippet || '').slice(0, 300),
            content: String(p.content || p.snippet || '').slice(0, 2200),
            wordCount: Number(p.wordCount) || 0,
            fetchedOk: true,
          }))
      : [];

    let surfReport = {
      query: cleanTopic,
      queriesExecuted: [cleanTopic] as string[],
      browseLog: [] as string[],
      results: [] as any[],
      pages: [] as any[],
      sources: [] as Array<{ title: string; uri: string }>,
      providerUsed: normalizedPinnedPages.length > 0 ? 'pinned_browser' : 'none',
    };

    // Automatic Live Online Store Search (Amazon/Flipkart/Best Buy/etc.) when researching product-oriented topics
    let liveStoreListings: Array<{
      title: string;
      storeName: string;
      price?: string;
      rating?: string;
      url: string;
      snippet: string;
    }> = [];
    const shouldQueryStores =
      enableStoreSearch !== false &&
      (requestedMeta.defaultIncludesProducts || normalizedPinnedProducts.length > 0);
    if (shouldQueryStores) {
      try {
        const storeReport = await searchOnlineStores({
          query: cleanTopic,
          region: storeRegion === 'in' || storeRegion === 'us' ? storeRegion : 'all',
          maxResults: 6,
          affiliateTags: affiliateTags as AffiliateStoreTags,
        });
        liveStoreListings = storeReport.listings.map((p) => ({
          title: p.title,
          storeName: p.storeName,
          price: p.price,
          rating: p.rating,
          url: p.url,
          snippet: p.snippet,
        }));
        if (liveStoreListings.length > 0) {
          surfReport.browseLog.push(
            `Found ${liveStoreListings.length} live product listings across ${storeReport.storesSearched.join(', ')}.`
          );
        }
      } catch {
        // Store lookup is best-effort
      }
    }

    if (enableWebSurf !== false) {
      try {
        // When running a local AI (Qwen on LM Studio / Ollama), let it plan 2 focused queries first!
        let queriesToRun = [cleanTopic];
        if (usingLocalModel) {
          try {
            const planRes = await generateTextWithActiveProvider({
              prompt: `Suggest 2 concise web search queries to research "${cleanTopic}" (${new Date().getFullYear()}). Return ONLY JSON: {"queries":["q1","q2"]}`,
              systemInstruction: 'Output ONLY valid JSON with 2 short web search queries.',
              expectJson: true,
              useGoogleSearch: false,
              timeoutMs: 20000,
              overrides,
            });
            const parsedQ = parseJsonSafely<{ queries?: unknown[] }>(planRes.text);
            if (parsedQ && Array.isArray(parsedQ.queries)) {
              const cleaned = parsedQ.queries
                .map((q) => String(q || '').trim())
                .filter((q) => q.length >= 3 && q.length <= 110)
                .slice(0, 2);
              if (cleaned.length > 0) queriesToRun = cleaned;
            }
          } catch {
            // keep direct query if planner skips
          }
        }

        surfReport = await surfWebMultiQuery(queriesToRun, {
          maxPages: usingLocalModel ? 4 : 5,
          referenceUrls: Array.isArray(referenceUrls) ? referenceUrls.map(String) : [],
        });
      } catch (surfErr: any) {
        console.warn('[WebSurfer Notice]:', sanitizeError(surfErr));
      }
    }

    // Merge user-pinned browser pages ahead of freshly surfed pages
    const combinedPagesMap = new Map<string, any>();
    for (const p of [...normalizedPinnedPages, ...surfReport.pages]) {
      if (p?.url && !combinedPagesMap.has(p.url)) {
        combinedPagesMap.set(p.url, p);
      }
    }
    const finalPages = Array.from(combinedPagesMap.values()).slice(0, usingLocalModel ? 4 : 5);
    if (normalizedPinnedPages.length > 0) {
      surfReport.browseLog.unshift(
        `Included ${normalizedPinnedPages.length} pinned web page${normalizedPinnedPages.length === 1 ? '' : 's'} from your Research Browser.`
      );
    }

    // Smart context budgeting: keep prompt compact for 8GB VRAM local models (Qwen 7B/8B)
    const perPageCharCap = usingLocalModel ? 1150 : 1800;
    const crawledDigest = finalPages
      .map(
        (p, idx) =>
          `[SOURCE ${idx + 1}] ${p.title}\nURL: ${p.url}\nEXCERPT:\n${String(p.content || p.snippet || '').slice(0, perPageCharCap)}`
      )
      .join('\n\n---\n\n');

    const currentYear = new Date().getFullYear();

    const systemInstruction = `You are a senior journalist, internet researcher, and SEO strategist working in ${currentYear}.
Your first job is to determine the EXACT article format the reader actually wants—NOT every blog post is a product roundup!
Supported article formats ("detectedType"):
- "product_roundup": Shopping/buying guides comparing multiple real products, gear, software, or tools ("Best X for Y"). includesProducts = true.
- "single_review": Deep evaluation of one specific product or service. includesProducts = true.
- "comparison": Head-to-head comparison ("X vs Y"). includesProducts = true ONLY if comparing purchasable products/tools; false for concepts (e.g. "Index funds vs ETFs").
- "howto_tutorial": Step-by-step instructional guides, routines, workflows, recipes, DIY tutorials. includesProducts = false.
- "explainer_guide": Science, finance, health, history, technology explainers, deep dives, thought leadership essays. includesProducts = false.
- "listicle_ideas": Non-shopping lists (travel destinations, habits, tips, books, strategies, places). includesProducts = false.
- "news_analysis": Current trends, news explainers, industry updates, or market analysis. includesProducts = false.

STRICT HONESTY & ACCURACY RULES:
- Ground your facts, findings, and products in the live crawled web pages provided below.
- If includesProducts is false, return an EMPTY array for "products": [] — NEVER invent or force products onto non-shopping articles!
- If includesProducts is true, use ONLY real, verifiable brands/models with realistic ${currentYear} pricing and honest trade-offs.
- Output ONLY a single valid JSON object with no commentary outside JSON.`;

    const storeDigestParts: string[] = [];
    if (normalizedPinnedProducts.length > 0) {
      storeDigestParts.push(
        `PINNED ONLINE STORE PRODUCTS (MUST PRIORITIZE THESE EXACT PRODUCTS & LINKS):\n` +
          normalizedPinnedProducts
            .map(
              (p, i) =>
                `[PINNED PRODUCT ${i + 1}] ${p.title} (${p.storeName})${p.price ? ` | Price: ${p.price}` : ''}${
                  p.rating ? ` | Rating: ${p.rating}` : ''
                }\nURL: ${p.url}\nNOTES: ${p.snippet}`
            )
            .join('\n\n')
      );
    }
    if (liveStoreListings.length > 0) {
      storeDigestParts.push(
        `LIVE ONLINE STORE LISTINGS (Amazon / Flipkart / Retailers):\n` +
          liveStoreListings
            .map(
              (p, i) =>
                `[STORE ${i + 1}] ${p.title} (${p.storeName})${p.price ? ` | ${p.price}` : ''}${
                  p.rating ? ` | ${p.rating}` : ''
                }\nURL: ${p.url}\nSNIPPET: ${p.snippet}`
            )
            .join('\n\n')
      );
    }
    const storeDigest = storeDigestParts.join('\n\n---\n\n');
    const skillResearchNote =
      writingSkill && typeof writingSkill === 'object' && writingSkill.name
        ? `ACTIVE WRITING SKILL: ${writingSkill.name} — Target Audience: ${writingSkill.targetAudience || writingSkill.audience || 'Informed readers'}.`
        : '';

    const researchPrompt = `Analyze the topic, live store listings, and live web pages we just surfed, then produce a complete editorial & SEO research dossier.

TOPIC: "${cleanTopic}"
CURRENT YEAR: ${currentYear}
USER FORMAT SELECTION: ${isAutoDetect ? `AUTO-DETECT (baseline hint: ${requestedArchetype})` : `LOCKED TO "${requestedArchetype}" (${requestedMeta.label})`}
TARGET PRODUCT COUNT (ONLY IF includesProducts is true): ${numProducts}
${skillResearchNote}
${customNotes ? `USER INSTRUCTIONS: ${String(customNotes).slice(0, 450)}` : ''}

${storeDigest ? `${storeDigest}\n\n` : ''}LIVE WEB PAGES SURFED RIGHT NOW:
${crawledDigest || '(No live page text retrieved — use your verified knowledge and live search grounding if available.)'}

Return ONLY valid JSON matching this EXACT schema:
{
  "topic": "${cleanTopic.replace(/"/g, '\\"')}",
  "detectedType": "product_roundup" | "single_review" | "comparison" | "howto_tutorial" | "explainer_guide" | "listicle_ideas" | "news_analysis",
  "detectionReason": "1 concise sentence explaining why this format fits the topic",
  "includesProducts": true | false,
  "primaryKeyword": "highest-intent natural search phrase",
  "secondaryKeywords": ["keyword 1", "keyword 2", "keyword 3", "keyword 4", "keyword 5", "keyword 6"],
  "searchIntent": "commercial" | "informational" | "transactional" | "navigational",
  "category": "clean 2-3 word editorial category (e.g. How-To Guide, Science & Health, Personal Finance, Travel, Buying Guide, Tech Analysis)",
  "targetAudience": "1 clear sentence describing who is searching for this and what they want to learn or decide",
  "editorialAngle": "2 sentences explaining the human angle that makes this article genuinely useful and distinct from generic AI fluff",
  "keyFindings": [
    "Concrete verified fact, insight, statistic, or key takeaway grounded in the web research #1",
    "Concrete verified fact or insight #2",
    "Concrete verified fact or insight #3",
    "Concrete verified fact or insight #4",
    "Concrete verified fact or insight #5"
  ],
  "buyingCriteria": ["key evaluation factor or practical principle #1", "factor #2", "factor #3", "factor #4"],
  "peopleAlsoAsk": [
    "Real question readers search on Google #1?",
    "Real question readers search on Google #2?",
    "Real question readers search on Google #3?",
    "Real question readers search on Google #4?"
  ],
  "products": [
    {
      "name": "ONLY populate if includesProducts is true! Otherwise return []",
      "brand": "Brand Name",
      "award": "Best Overall" | "Best Value" | "Best Premium" | "Best Compact" | "Runner-Up",
      "price": "$XX",
      "bestFor": "Specific use case (max 10 words)",
      "keySpecs": "Concrete specs/materials",
      "pros": ["specific real strength 1", "strength 2"],
      "cons": ["honest real drawback 1"],
      "verdict": "Direct 2-sentence human assessment.",
      "productUrl": "https://official-or-retailer-url"
    }
  ]
}`;

    const aiResult = await generateTextWithActiveProvider({
      prompt: researchPrompt,
      systemInstruction,
      expectJson: true,
      useGoogleSearch: activeProvider === 'gemini' && enableWebSurf !== false,
      timeoutMs: usingLocalModel ? 120000 : 55000,
      overrides,
    });

    let parsed = parseJsonSafely<any>(aiResult.text);

    // Clean single retry without search grounding if JSON had formatting glitches
    if (!parsed || typeof parsed !== 'object') {
      const retryResult = await generateTextWithActiveProvider({
        prompt: `${researchPrompt}\n\nConvert the following research notes into strict valid JSON only:\n${String(aiResult.text || '').slice(0, 3500)}`,
        systemInstruction,
        expectJson: true,
        useGoogleSearch: false,
        timeoutMs: usingLocalModel ? 120000 : 45000,
        overrides,
      });
      parsed = parseJsonSafely<any>(retryResult.text);
    }

    if (!parsed || typeof parsed !== 'object') {
      return res.status(502).json({
        error: 'Could not structure the research output as JSON. Try again or verify your loaded model.',
      });
    }

    const finalArchetype: ArticleArchetype = isAutoDetect
      ? normalizeArchetype(parsed.detectedType, heuristic.archetype)
      : requestedArchetype;
    const finalMeta = ARCHETYPE_METADATA[finalArchetype];

    // Respect auto-detected includesProducts, and strictly disallow forced products on non-product archetypes
    const rawIncludesProducts =
      typeof parsed.includesProducts === 'boolean'
        ? parsed.includesProducts
        : finalMeta.defaultIncludesProducts;
    const finalIncludesProducts =
      finalArchetype === 'product_roundup' || finalArchetype === 'single_review'
        ? true
        : finalArchetype === 'comparison'
        ? rawIncludesProducts && Array.isArray(parsed.products) && parsed.products.length > 0
        : false;

    const sanitizedProducts =
      finalIncludesProducts && Array.isArray(parsed.products)
        ? parsed.products.slice(0, numProducts).map((p: any, idx: number) => {
            const name = String(p.name || `Option ${idx + 1}`).trim();
            return {
              id: `prod_${Date.now()}_${idx}`,
              name,
              brand: String(p.brand || name.split(' ')[0] || '').trim(),
              award: String(p.award || (idx === 0 ? 'Best Overall' : idx === 1 ? 'Best Value' : 'Top Pick')).trim(),
              price: String(p.price || 'Check price').trim(),
              bestFor: String(p.bestFor || 'Everyday performance').trim(),
              keySpecs: String(p.keySpecs || '').trim(),
              pros: Array.isArray(p.pros) ? p.pros.map(String).filter(Boolean).slice(0, 4) : [],
              cons: Array.isArray(p.cons) ? p.cons.map(String).filter(Boolean).slice(0, 3) : [],
              verdict: String(p.verdict || '').trim(),
              productUrl: sanitizeExternalHttpUrl(p.productUrl, name),
            };
          })
        : [];

    // Merge pinned pages + real crawled web pages + any Gemini Google Search grounding chunks
    const mergedSourcesMap = new Map<string, { title: string; uri: string }>();
    for (const p of normalizedPinnedPages) {
      if (p.url && !mergedSourcesMap.has(p.url)) {
        mergedSourcesMap.set(p.url, { title: p.title || p.url, uri: p.url });
      }
    }
    for (const s of [...surfReport.sources, ...aiResult.sources]) {
      if (s?.uri && /^https?:\/\//i.test(s.uri) && !mergedSourcesMap.has(s.uri)) {
        mergedSourcesMap.set(s.uri, { title: String(s.title || s.uri), uri: s.uri });
      }
    }

    const pagesRead = finalPages.map((p) => ({
      title: p.title,
      url: p.url,
      domain: p.domain,
      wordCount: p.wordCount,
      fetchedOk: p.fetchedOk,
    }));

    return res.json({
      research: {
        topic: cleanTopic,
        detectedType: finalArchetype,
        detectedLabel: finalMeta.label,
        detectionReason: String(parsed.detectionReason || heuristic.reason).trim(),
        includesProducts: finalIncludesProducts && sanitizedProducts.length > 0,
        primaryKeyword: String(parsed.primaryKeyword || cleanTopic).trim(),
        secondaryKeywords: Array.isArray(parsed.secondaryKeywords)
          ? parsed.secondaryKeywords.map(String).filter(Boolean).slice(0, 10)
          : [],
        searchIntent: ['commercial', 'informational', 'transactional', 'navigational'].includes(parsed.searchIntent)
          ? parsed.searchIntent
          : finalIncludesProducts
          ? 'commercial'
          : 'informational',
        category: String(parsed.category || finalMeta.defaultCategory).trim(),
        targetAudience: String(parsed.targetAudience || '').trim(),
        editorialAngle: String(parsed.editorialAngle || '').trim(),
        keyFindings: Array.isArray(parsed.keyFindings)
          ? parsed.keyFindings.map(String).filter(Boolean).slice(0, 7)
          : [],
        buyingCriteria: Array.isArray(parsed.buyingCriteria)
          ? parsed.buyingCriteria.map(String).filter(Boolean).slice(0, 6)
          : [],
        peopleAlsoAsk: Array.isArray(parsed.peopleAlsoAsk)
          ? parsed.peopleAlsoAsk.map(String).filter(Boolean).slice(0, 6)
          : [],
        products: sanitizedProducts,
      },
      sources: Array.from(mergedSourcesMap.values()).slice(0, 12),
      pagesRead,
      browseLog: surfReport.browseLog || [],
      queriesExecuted: surfReport.queriesExecuted || [cleanTopic],
      engine: {
        provider: aiResult.providerUsed,
        model: aiResult.modelUsed,
        searchBackend: surfReport.providerUsed,
      },
    });
  } catch (err: any) {
    console.error('[Auto-Blog Research Error]:', sanitizeError(err));
    return res.status(500).json({
      error: `Research failed: ${sanitizeError(err)}`,
    });
  }
});

// Stage 2: Human-Voice Editorial Writer Adapting Dynamically to Any Detected Article Type
app.post('/api/auto-blog/write', async (req, res) => {
  try {
    const {
      topic,
      research,
      tone = 'conversational_expert',
      targetWordCount = 1700,
      writingSkill = null,
      aiConfig,
    } = req.body || {};

    if (!research || typeof research !== 'object') {
      return res.status(400).json({ error: 'Research dossier is required.' });
    }

    const overrides = await resolveRequestAiOverrides(req.body);
    const activeProvider = resolveActiveProvider(overrides.provider, overrides);
    if (overrides.provider === 'gemini' && !process.env.GEMINI_API_KEY) {
      return res.status(503).json({
        error:
          'GEMINI_API_KEY is not configured. Add it in .env or connect Local/Custom AI on the AI & Research tab.',
      });
    }

    const cleanTopic = String(topic || research.topic || '').trim();
    const safeWordCount = Math.max(900, Math.min(Number(targetWordCount) || 1700, 3000));
    const currentYear = new Date().getFullYear();

    const detectedType: ArticleArchetype = normalizeArchetype(
      research.detectedType,
      inferArticleArchetype(cleanTopic).archetype
    );
    const meta = ARCHETYPE_METADATA[detectedType];
    const hasProducts = Boolean(
      research.includesProducts && Array.isArray(research.products) && research.products.length > 0
    );

    const skillBlock =
      writingSkill && typeof writingSkill === 'object'
        ? buildWritingSkillPromptBlock(writingSkill as WritingSkill)
        : '';

    const toneInstructions: Record<string, string> = {
      conversational_expert:
        'Write like a sharp, trustworthy journalist talking to a smart reader: clear, warm, direct, opinionated where warranted, zero fluff, zero stiff corporate jargon.',
      calm_editorial:
        'Write in a calm, considered magazine voice: unhurried, observant, attentive to nuance, craft, and practical real-world context.',
      practical_direct:
        'Write briskly and pragmatically: get straight to the point, highlight concrete takeaways, steps, trade-offs, and actionable advice without filler.',
    };

    const systemInstruction = `You are a veteran human magazine editor and SEO/GEO specialist writing a publish-ready ${meta.label} article in ${currentYear}.

HUMAN WRITING RULES (CRITICAL):
- NEVER use AI clichés or robotic filler words: "delve", "game-changer", "elevate", "unleash", "in today's fast-paced world", "navigating the world of", "testament to", "landscape", "seamless", "revolutionize", "bustling", "it is important to note", "whether you are a beginner or a pro".
- Vary sentence lengths naturally. Use plain, concrete English and real examples from the research dossier.
- NEVER invent fake laboratory test measurements, fake personal anecdotes, or fabricated star ratings.
- ${hasProducts ? 'Write honestly about every researched product, preserving real store URLs (Amazon, Flipkart, Best Buy, etc.) and real prices, including who should skip each item.' : 'This is NOT a product shopping article. Do NOT include any product_pick cards, prices, or store links unless explicitly present in research.products.'}
- If referencing a year in the title or body, use ${currentYear} (never past years like 2024 or 2025).
- Optimize naturally for Google SEO & AI Overviews (GEO): include a crisp 45-60 word direct answer early, weave semantic keywords naturally without stuffing, and write concise 2-3 sentence FAQ answers.
${skillBlock ? `\n${skillBlock}\n` : ''}
- Return ONLY valid JSON matching the requested schema.`;

    const writerPrompt = `Write a complete, human-sounding, SEO & GEO optimized blog article for ${currentYear} grounded strictly in the research dossier below.

TOPIC: "${cleanTopic}"
DETECTED ARTICLE TYPE: ${detectedType} (${meta.label})
INCLUDES PRODUCTS: ${hasProducts ? `YES (${research.products.length} products)` : 'NO — purely editorial / informational / practical article'}
TONE: ${toneInstructions[tone] || toneInstructions.conversational_expert}
TARGET LENGTH: ~${safeWordCount} words across rich, substantive sections.

LIVE RESEARCH DOSSIER:
${JSON.stringify(research, null, 2)}

REQUIRED ARTICLE ARCHITECTURE FOR "${meta.label}":
${meta.structurePrompt}

Return ONLY valid JSON matching this EXACT schema (include ONLY the fields relevant to each section's "type"):
{
  "title": "50-62 char natural, high-CTR SEO headline containing the primary keyword",
  "slug": "clean-lowercase-hyphen-slug",
  "category": "${String(research.category || meta.defaultCategory).replace(/"/g, '\\"')}",
  "description": "142-158 char compelling human meta description with primary keyword",
  "primaryKeyword": "${String(research.primaryKeyword || cleanTopic).replace(/"/g, '\\"')}",
  "secondaryKeywords": ["term 1", "term 2", "term 3", "term 4", "term 5", "term 6"],
  "editorialSummary": {
    "geoHook": "The crisp 45-word direct answer summary for Google AI Overviews",
    "seoHighlights": ["SEO strength 1", "SEO strength 2", "SEO strength 3"]
  },
  "sections": [
    {
      "id": "sec_1",
      "type": "key_takeaways" | "heading_text" | "comparison_table" | "product_pick" | "how_to_steps" | "pros_cons" | "callout" | "faq",
      "heading": "Clear, natural H2 heading",
      "body": "Rich multi-paragraph markdown prose (for heading_text and callout)",
      "takeaways": ["takeaway 1", "takeaway 2", "takeaway 3", "takeaway 4"],
      "calloutType": "tip" | "note" | "caution",
      "calloutTitle": "Callout Heading",
      "prosList": ["advantage 1", "advantage 2", "advantage 3"],
      "consList": ["limitation or trade-off 1", "limitation 2"],
      "productName": "Exact Product Name (ONLY for product_pick)",
      "productTag": "Award label (ONLY for product_pick)",
      "productPrice": "$XX (ONLY for product_pick)",
      "productUrl": "https://... (ONLY for product_pick)",
      "productButtonText": "Check Current Price ↗",
      "productVerdict": "Authentic 2-3 sentence human verdict (ONLY for product_pick)",
      "productPros": ["pro 1", "pro 2", "pro 3"],
      "productCons": ["con 1", "con 2"],
      "comparisonRows": [
        {
          "id": "cr_1",
          "item": "Option Name",
          "award": "Best Overall / Winner For...",
          "bestFor": "Specific use case",
          "price": "$XX or key metric",
          "specs": "Key traits or specs",
          "strength": "Main strength",
          "weakness": "Main trade-off",
          "verdict": "Short verdict",
          "url": "https://... (optional)"
        }
      ],
      "tutorialSteps": [
        {
          "id": "st_1",
          "stepNumber": 1,
          "title": "Step title",
          "instruction": "Clear, detailed practical instruction",
          "tip": "Helpful practical tip"
        }
      ],
      "faqItems": [
        {
          "id": "faq_1",
          "question": "Reader question?",
          "answer": "Concise, helpful 2-3 sentence answer."
        }
      ]
    }
  ]
}`;

    const aiResult = await generateTextWithActiveProvider({
      prompt: writerPrompt,
      systemInstruction,
      expectJson: true,
      useGoogleSearch: false,
      timeoutMs: isLocalProvider(activeProvider) ? 150000 : 60000,
      overrides,
    });

    const parsed = parseJsonSafely<any>(aiResult.text);
    if (!parsed || !Array.isArray(parsed.sections) || parsed.sections.length === 0) {
      return res.status(502).json({
        error: 'The writer returned an incomplete article. Please try again.',
      });
    }

    const nowDate = new Date().toISOString().slice(0, 10);
    const stamp = Date.now();

    // Filter out accidental product_pick blocks if this is a non-product article
    const rawSections = hasProducts
      ? parsed.sections
      : parsed.sections.filter((s: any) => s?.type !== 'product_pick');

    const cleanSections = rawSections.map((sec: any, idx: number) => {
      const normalized: any = {
        ...sec,
        id: sec.id || `auto_sec_${stamp}_${idx}`,
      };
      if (normalized.type === 'product_pick') {
        normalized.productUrl = sanitizeExternalHttpUrl(normalized.productUrl, normalized.productName);
        normalized.productButtonText = normalized.productButtonText || 'Check Current Price ↗';
        normalized.productPros = Array.isArray(normalized.productPros) ? normalized.productPros.map(String) : [];
        normalized.productCons = Array.isArray(normalized.productCons) ? normalized.productCons.map(String) : [];
      }
      if (normalized.type === 'pros_cons') {
        normalized.prosList = Array.isArray(normalized.prosList) ? normalized.prosList.map(String) : [];
        normalized.consList = Array.isArray(normalized.consList) ? normalized.consList.map(String) : [];
      }
      if (Array.isArray(normalized.comparisonRows)) {
        normalized.comparisonRows = normalized.comparisonRows.map((r: any, ri: number) => ({
          id: r.id || `auto_cr_${stamp}_${ri}`,
          item: String(r.item || `Option ${ri + 1}`),
          award: r.award ? String(r.award) : undefined,
          bestFor: String(r.bestFor || ''),
          price: String(r.price || ''),
          specs: r.specs ? String(r.specs) : undefined,
          strength: r.strength ? String(r.strength) : undefined,
          weakness: r.weakness ? String(r.weakness) : undefined,
          verdict: String(r.verdict || ''),
          url: hasProducts ? sanitizeExternalHttpUrl(r.url, r.item) : safeExternalUrl(r.url) || undefined,
        }));
      }
      if (Array.isArray(normalized.faqItems)) {
        normalized.faqItems = normalized.faqItems.map((f: any, fi: number) => ({
          id: f.id || `auto_faq_${stamp}_${fi}`,
          question: String(f.question || ''),
          answer: String(f.answer || ''),
        }));
      }
      if (Array.isArray(normalized.tutorialSteps)) {
        normalized.tutorialSteps = normalized.tutorialSteps.map((st: any, si: number) => ({
          id: st.id || `auto_st_${stamp}_${si}`,
          stepNumber: Number(st.stepNumber) || si + 1,
          title: String(st.title || `Step ${si + 1}`),
          instruction: String(st.instruction || ''),
          tip: st.tip ? String(st.tip) : undefined,
        }));
      }
      return normalized;
    });

    const combinedText = [
      parsed.title || '',
      parsed.description || '',
      ...cleanSections.map((s: any) =>
        [
          s.heading,
          s.body,
          s.productName,
          s.productVerdict,
          ...(s.takeaways || []),
          ...(s.prosList || []),
          ...(s.consList || []),
          ...(s.productPros || []),
          ...(s.productCons || []),
          ...(s.tutorialSteps || []).map((st: any) => `${st.title} ${st.instruction} ${st.tip || ''}`),
          ...(s.faqItems || []).map((f: any) => `${f.question} ${f.answer}`),
        ]
          .filter(Boolean)
          .join(' ')
      ),
    ].join(' ');
    const actualWordCount = combinedText.trim().split(/\s+/).filter(Boolean).length;
    const readMinutes = Math.max(3, Math.round(actualWordCount / 220));

    const cleanSlug = String(parsed.slug || research.primaryKeyword || cleanTopic)
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 75);

    const articleDraft = {
      id: `art_auto_${stamp}`,
      title: String(parsed.title || cleanTopic).trim(),
      slug: cleanSlug || 'editorial-guide',
      category: String(parsed.category || research.category || meta.defaultCategory).trim(),
      readTime: `${readMinutes} min read`,
      date: nowDate,
      updatedAt: nowDate,
      author: 'Found & Forward',
      description: String(parsed.description || '').trim(),
      heroLabel: 'The Found & Forward Journal',
      canonicalBase: 'https://foundnforward.42web.io',
      affiliateDisclosure: hasProducts,
      standaloneCss: false,
      showTableOfContents: true,
      tableOfContentsTitle: 'In This Guide',
      primaryKeyword: String(parsed.primaryKeyword || research.primaryKeyword || cleanTopic).trim(),
      secondaryKeywords: Array.isArray(parsed.secondaryKeywords)
        ? parsed.secondaryKeywords.map(String)
        : research.secondaryKeywords || [],
      searchIntent: research.searchIntent || (hasProducts ? 'commercial' : 'informational'),
      targetAudience: research.targetAudience || '',
      toneOfVoice: tone,
      frameworkType: meta.frameworkType,
      targetWordCount: safeWordCount,
      sections: cleanSections,
    };

    return res.json({
      article: articleDraft,
      wordCount: actualWordCount,
      editorialSummary: parsed.editorialSummary || null,
      engine: {
        provider: aiResult.providerUsed,
        model: aiResult.modelUsed,
      },
    });
  } catch (err: any) {
    console.error('[Auto-Blog Write Error]:', sanitizeError(err));
    return res.status(500).json({
      error: `Article generation failed: ${sanitizeError(err)}`,
    });
  }
});

// =========================================================================
// ARTICLE THEME STUDIO — LOCAL DISK STORAGE & HTML-TO-THEME CONNECTOR API
// =========================================================================

const THEMES_DATA_DIR = path.resolve(process.cwd(), 'data');
const THEMES_FILE_PATH = path.resolve(THEMES_DATA_DIR, 'themes.json');
const SAFE_THEME_ID_RE = /^[a-z0-9_-]{2,64}$/;

async function readSavedDiskThemes(): Promise<any[]> {
  try {
    const raw = await fs.readFile(THEMES_FILE_PATH, 'utf-8');
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

async function writeSavedDiskThemes(themes: any[]): Promise<void> {
  await fs.mkdir(THEMES_DATA_DIR, { recursive: true });
  await fs.writeFile(THEMES_FILE_PATH, JSON.stringify(themes.slice(0, 50), null, 2), 'utf-8');
}

app.get('/api/themes', async (req, res) => {
  try {
    const themes = await readSavedDiskThemes();
    return res.json({ themes });
  } catch (err: any) {
    return res.status(500).json({ error: sanitizeError(err), themes: [] });
  }
});

app.post('/api/themes', async (req, res) => {
  try {
    const body = req.body?.theme || req.body || {};
    const rawName = String(body.name || '').trim();
    if (!rawName || rawName.length < 2) {
      return res.status(400).json({ error: 'Please provide a theme name (at least 2 characters).' });
    }

    const rawHtml = String(body.htmlTemplate || '');
    const rawCss = String(body.customCss || '');
    if (rawHtml.length > 500_000 || rawCss.length > 150_000) {
      return res.status(400).json({ error: 'Theme HTML/CSS exceeds the maximum allowed size.' });
    }
    if (!rawHtml.trim() && !rawCss.trim()) {
      return res.status(400).json({ error: 'Provide either an HTML template or custom CSS for the theme.' });
    }

    const now = new Date().toISOString().slice(0, 10);
    const candidateId = String(body.id || '')
      .toLowerCase()
      .replace(/[^a-z0-9_-]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 60);
    const id =
      candidateId && SAFE_THEME_ID_RE.test(candidateId)
        ? candidateId
        : `theme_${Date.now()}`;

    const safeHex = (val: unknown, fallback: string) =>
      typeof val === 'string' && /^#[0-9a-fA-F]{3,8}$/.test(val.trim()) ? val.trim() : fallback;

    const cleanTheme = {
      id,
      name: rawName.slice(0, 80),
      description: String(body.description || 'Custom saved article theme').trim().slice(0, 240),
      isBuiltIn: false,
      htmlTemplate: sanitizeThemeHtml(rawHtml),
      customCss: sanitizeThemeCss(rawCss),
      fontSummary: String(body.fontSummary || 'Custom Typography').trim().slice(0, 80),
      swatches: {
        bg: safeHex(body.swatches?.bg, '#ffffff'),
        surface: safeHex(body.swatches?.surface, '#f8fafc'),
        ink: safeHex(body.swatches?.ink, '#202124'),
        accent: safeHex(body.swatches?.accent, '#1a73e8'),
      },
      createdAt: String(body.createdAt || now).slice(0, 20),
      updatedAt: now,
    };

    const existing = await readSavedDiskThemes();
    const filtered = existing.filter((t) => t && t.id !== id);
    const updated = [cleanTheme, ...filtered].slice(0, 50);
    await writeSavedDiskThemes(updated);

    return res.json({ theme: cleanTheme, themes: updated });
  } catch (err: any) {
    return res.status(500).json({ error: `Could not save theme: ${sanitizeError(err)}` });
  }
});

app.delete('/api/themes/:id', async (req, res) => {
  try {
    const id = String(req.params.id || '').trim();
    if (!SAFE_THEME_ID_RE.test(id)) {
      return res.status(400).json({ error: 'Invalid theme ID.' });
    }
    const existing = await readSavedDiskThemes();
    const updated = existing.filter((t) => t && t.id !== id);
    await writeSavedDiskThemes(updated);
    return res.json({ deleted: id, themes: updated });
  } catch (err: any) {
    return res.status(500).json({ error: `Could not delete theme: ${sanitizeError(err)}` });
  }
});

// Auto-convert pasted website HTML (or design prompt) into a connected Article Theme
app.post('/api/themes/convert-html', async (req, res) => {
  try {
    const { rawHtml = '', designPrompt = '', themeName = 'Custom Theme', useAi = false, aiConfig } = req.body || {};
    const trimmedHtml = String(rawHtml || '').trim();
    const trimmedPrompt = String(designPrompt || '').trim();

    if (!trimmedHtml && !trimmedPrompt) {
      return res.status(400).json({ error: 'Paste your website HTML or describe a theme design first.' });
    }
    if (trimmedHtml.length > 500_000) {
      return res.status(400).json({ error: 'Pasted HTML is too large (max 500KB).' });
    }

    // Mode A: Generate a brand-new HTML/CSS theme from a natural language description via active AI
    if (!trimmedHtml && trimmedPrompt) {
      const overrides = await resolveRequestAiOverrides(req.body);
      const aiRes = await generateTextWithActiveProvider({
        prompt: `Create a clean, modern, mobile-responsive HTML5 + CSS article theme named "${String(themeName).slice(0, 60)}" based on this design brief:
"${trimmedPrompt.slice(0, 800)}"

You MUST include these exact connector placeholders in the HTML:
{{TITLE}}, {{DESCRIPTION}}, {{CATEGORY}}, {{READ_TIME}}, {{AUTHOR}}, {{DATE}}, {{CANONICAL_URL}}, {{FEATURED_IMAGE}}, {{TOC}}, {{CONTENT}}, {{DISCLOSURE}}, {{JSON_LD}}, {{SITE_CSS}}.

Return ONLY a valid JSON object:
{
  "name": "Short Theme Name",
  "description": "1-sentence description",
  "fontSummary": "Font Pairing Name",
  "swatches": { "bg": "#...", "surface": "#...", "ink": "#...", "accent": "#..." },
  "htmlTemplate": "<!doctype html>...full HTML document with connectors and NO <script> tags...",
  "customCss": "CSS rules styling the layout and .article-content, .article-toc, .product-card, .comparison-table, .faq-section, .callout-box"
}`,
        systemInstruction:
          'You are a senior editorial web designer. Output ONLY valid JSON with clean HTML5 and CSS. Never include <script> tags or inline JS handlers.',
        expectJson: true,
        useGoogleSearch: false,
        timeoutMs: isLocalProvider(resolveActiveProvider(overrides.provider)) ? 120000 : 50000,
        overrides,
      });

      const parsed = parseJsonSafely<any>(aiRes.text);
      if (parsed && typeof parsed.htmlTemplate === 'string' && parsed.htmlTemplate.trim()) {
        return res.json({
          htmlTemplate: sanitizeThemeHtml(parsed.htmlTemplate),
          customCss: sanitizeThemeCss(String(parsed.customCss || '')),
          name: String(parsed.name || themeName).slice(0, 80),
          description: String(parsed.description || trimmedPrompt).slice(0, 220),
          fontSummary: String(parsed.fontSummary || 'Custom Typography').slice(0, 80),
          swatches: parsed.swatches || { bg: '#ffffff', surface: '#f8fafc', ink: '#202124', accent: '#1a73e8' },
          mode: 'ai_generated',
        });
      }
      return res.status(502).json({ error: 'Could not parse generated theme. Try pasting an HTML snippet or trying again.' });
    }

    // Mode B: Deterministic instant connector mapping for pasted HTML
    const deterministic = convertRawHtmlToTheme(trimmedHtml, String(themeName));

    // Optional AI refinement if explicitly requested and HTML is reasonably compact
    if (useAi && trimmedHtml.length <= 28_000) {
      try {
        const overrides = await resolveRequestAiOverrides(req.body);
        const aiRes = await generateTextWithActiveProvider({
          prompt: `Convert this website blog article HTML into a reusable template by replacing the article's title, description, category, date, author, featured image, table of contents, and main article body with these EXACT placeholders:
{{TITLE}}, {{DESCRIPTION}}, {{CATEGORY}}, {{READ_TIME}}, {{AUTHOR}}, {{DATE}}, {{CANONICAL_URL}}, {{FEATURED_IMAGE}}, {{TOC}}, {{CONTENT}}, {{DISCLOSURE}}, {{JSON_LD}}, {{SITE_CSS}}.
Preserve the website's exact CSS, fonts, header, footer, and visual design! Remove any <script> tags.
Return ONLY valid JSON: { "htmlTemplate": "<!doctype html>...", "fontSummary": "...", "swatches": { "bg": "#...", "surface": "#...", "ink": "#...", "accent": "#..." } }

SOURCE HTML:
${trimmedHtml.slice(0, 22000)}`,
          systemInstruction: 'Output ONLY valid JSON containing the converted HTML theme template with all connectors.',
          expectJson: true,
          useGoogleSearch: false,
          timeoutMs: isLocalProvider(resolveActiveProvider(overrides.provider)) ? 120000 : 45000,
          overrides,
        });
        const parsed = parseJsonSafely<any>(aiRes.text);
        if (parsed && typeof parsed.htmlTemplate === 'string' && parsed.htmlTemplate.includes('{{CONTENT}}')) {
          return res.json({
            htmlTemplate: sanitizeThemeHtml(parsed.htmlTemplate),
            customCss: '',
            swatches: parsed.swatches || deterministic.swatches,
            fontSummary: String(parsed.fontSummary || 'Custom Site Fonts').slice(0, 80),
            mappedConnectors: deterministic.mappedConnectors,
            mode: 'ai_mapped',
          });
        }
      } catch {
        // Gracefully fall back to deterministic conversion below
      }
    }

    return res.json({
      ...deterministic,
      mode: 'deterministic',
    });
  } catch (err: any) {
    return res.status(500).json({ error: `Theme conversion failed: ${sanitizeError(err)}` });
  }
});

// Health check
app.get('/api/health', (req, res) => {
  res.json({
    status: 'ok',
    hasGeminiKey: Boolean(process.env.GEMINI_API_KEY),
    defaultProvider: resolveActiveProvider(),
    lmStudioBaseUrl: resolveLmStudioBaseUrl(),
    ollamaBaseUrl: resolveOllamaBaseUrl(),
    webSurferReady: true,
    themesStorageReady: true,
  });
});

async function startServer() {
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      root: process.cwd(),
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static(path.join(__dirname, 'dist')));
    app.get('*', (req, res) => {
      res.sendFile(path.join(__dirname, 'dist', 'index.html'));
    });
  }

  // Fallback Express error handler to prevent crashing
  app.use((err: any, req: express.Request, res: express.Response, next: express.NextFunction) => {
    console.error('Express request error:', err);
    if (!res.headersSent) {
      res.status(500).json({ error: 'Internal server error', message: err?.message || 'Unknown' });
    }
  });

  const server = app.listen(PORT, HOST, () => {
    const displayHost = HOST === '0.0.0.0' ? 'localhost' : HOST;
    console.log(`Server running on http://${displayHost}:${PORT} (mode: ${process.env.NODE_ENV || 'development'}, ai: ${resolveActiveProvider()})`);
  });

  server.on('error', (err: any) => {
    if (err.code === 'EADDRINUSE') {
      console.error(`Port ${PORT} is already in use. Stop the other process or pass --port <num>.`);
    } else {
      console.error('Server listen error:', err);
    }
  });

  const shutdown = (signal: string) => {
    console.log(`Received ${signal}, shutting down cleanly...`);
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 4000).unref();
  };
  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));

  return server;
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
});
