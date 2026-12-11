export type SectionType = 
  | 'heading_text' 
  | 'product_pick' 
  | 'callout' 
  | 'faq' 
  | 'key_takeaways' 
  | 'image_caption'
  | 'comparison_table'
  | 'how_to_steps'
  | 'pros_cons';

export interface FaqItem {
  id: string;
  question: string;
  answer: string;
}

export interface ComparisonRow {
  id: string;
  item: string;
  bestFor: string;
  price: string;
  verdict: string;
  url?: string;
  imageUrl?: string;
  award?: string;
  awardRationale?: string;
  specs?: string;
  rating?: string;
  strength?: string;
  weakness?: string;
}

export type WorkspaceViewMode = 'guided' | 'split' | 'editor' | 'preview';

export interface TutorialStep {
  id: string;
  stepNumber: number;
  title: string;
  instruction: string;
  tip?: string;
}

export interface Section {
  id: string;
  type: SectionType;
  heading?: string;
  body?: string;
  
  // Product pick fields
  productName?: string;
  productTag?: string; // e.g. "Best Overall", "Curator's Choice", "Best Value"
  productPrice?: string;
  productUrl?: string;
  productButtonText?: string;
  productImageUrl?: string;
  productVerdict?: string;
  productPros?: string[];
  productCons?: string[];
  productRating?: string;

  // Standalone Pros & Cons
  prosList?: string[];
  consList?: string[];

  // How-To Steps
  tutorialSteps?: TutorialStep[];

  // Callout fields
  calloutType?: 'note' | 'tip' | 'quote' | 'caution';
  calloutTitle?: string;

  // FAQ fields
  faqItems?: FaqItem[];

  // Key Takeaways fields
  takeaways?: string[];

  // Image & Caption fields
  imageUrl?: string;
  imageAlt?: string;
  imageCaption?: string;

  // Comparison Table
  comparisonRows?: ComparisonRow[];
}

export interface ArticleData {
  id: string;
  title: string;
  slug: string;
  category: string;
  readTime: string;
  date: string;
  author: string;
  description: string;
  heroLabel: string;
  canonicalBase: string;
  featuredImageUrl?: string;
  tags?: string[];
  sections: Section[];
  affiliateDisclosure: boolean;
  standaloneCss: boolean; // whether to inline CSS in exported HTML
  showTableOfContents: boolean; // Clickable numbered index navigation
  tableOfContentsTitle?: string;
  floatingAffiliateBar?: boolean; // Floating bottom conversion buy bar on scroll
  affiliateTag?: string; // e.g. "foundforward-20" or user associate ID
  primaryKeyword?: string;
  secondaryKeywords?: string[];
  targetAudience?: string;
  searchIntent?: 'commercial' | 'informational' | 'transactional' | 'navigational';
  targetWordCount?: number;
  toneOfVoice?: string;
  frameworkType?: 'roundup' | 'review' | 'versus' | 'howto' | 'listicle' | 'pillar';
  updatedAt: string;

  // SEM & Keyword Strategy (Backward-compatible, optional fields)
  semStrategy?: SemStrategy;
  searchVolumeBucket?: SearchVolumeBucket;
  keywordDifficulty?: number; // 0 - 100
  keywordDifficultyTier?: KeywordDifficultyTier;
  cpcTier?: CpcTier;
  estimatedCpc?: string;
  keywordDataSource?: KeywordDataSource;
  isKeywordVerified?: boolean;

  // Article Research Brief & Editorial Strategy (Phase 2)
  researchBrief?: ArticleResearchBrief;
}

export interface EvidenceStatus {
  verifiedInformation: string[]; // Supported directly by source material or extracted data
  reasonedAnalysis: string[];    // Logical inferences and reasoned interpretations based on facts
  needsVerification: string[];   // Important claims lacking conclusive evidence
  unknownInformation: string[];  // Known unknowns, unretrieved metrics, unverified specs
}

export interface BriefSectionPlan {
  sectionTitle: string;
  purpose: string;
  keyPoints: string[];
}

export interface ArticleResearchBrief {
  id?: string;
  topic: string;
  primaryKeyword: string;
  secondaryKeywords?: string[];
  category?: string;
  readerIntent: string; // What the reader is trying to accomplish or decide
  audience: {
    targetReader: string;
    existingKnowledge: string;
    primaryGoal: string;
  };
  coreQuestions: string[]; // Most important questions the article must answer early and thoroughly
  requiredCoverage: string[]; // Subjects, explanations, comparisons, practical advice
  differentiation: string; // What makes this piece authoritative and valuable compared to generic AI slop
  evidenceStatus: EvidenceStatus;
  potentialMisconceptions: string[]; // Assumptions/myths that must be checked
  recommendedStructure: BriefSectionPlan[]; // Logical progression from initial question to conclusion
  affiliateOpportunities: string[]; // Natural, unforced integration points for products/tools
  summaryTakeaway?: string;
  createdAt?: string;
}

export type KeywordDataSource = 
  | 'verified_provider'      // Direct API data from Google Ads / Ahrefs / SEMrush
  | 'ai_estimated'           // Heuristic AI model estimations (Gemini)
  | 'deterministic_fallback' // Rule-based local heuristic matrix
  | 'manual_entry';          // Manually entered by author

export type SearchVolumeBucket = 
  | '0-100'
  | '100-1K'
  | '1K-10K'
  | '10K-50K'
  | '50K+'
  | string;

export type KeywordDifficultyTier = 'easy' | 'medium' | 'hard' | 'very_hard';

export type CpcTier = 'low' | 'moderate' | 'high' | 'very_high';

export interface KeywordMetric {
  keyword: string;
  intent?: 'commercial' | 'informational' | 'transactional' | 'navigational';
  volumeBucket?: SearchVolumeBucket;
  difficulty?: number; // 0 - 100 score
  difficultyTier?: KeywordDifficultyTier;
  cpcTier?: CpcTier;
  estimatedCpc?: string; // e.g. "$1.50 - $3.20"
  source: KeywordDataSource;
  verified: boolean; // True ONLY if connected to a verified third-party keyword data provider
}

export interface SemStrategy {
  primaryKeyword?: string;
  primaryMetric?: KeywordMetric;
  secondaryKeywords?: string[];
  secondaryMetrics?: KeywordMetric[];
  searchIntent?: 'commercial' | 'informational' | 'transactional' | 'navigational';
  dataSource?: KeywordDataSource;
  notes?: string;
}

export interface BlogFrameworkInfo {
  id: string;
  name: string;
  badge: string;
  description: string;
  bestFor: string;
  estimatedWords: string;
  intent: 'commercial' | 'informational' | 'transactional' | 'navigational';
  frameworkType: 'roundup' | 'review' | 'versus' | 'howto' | 'listicle' | 'pillar';
}

export type PreviewDevice = 'desktop' | 'tablet' | 'mobile';
export type PreviewMode = 'desktop' | 'mobile' | 'card' | 'serp' | 'audit' | 'code';

export interface ArticleTheme {
  id: string;
  name: string;
  description: string;
  isBuiltIn?: boolean;
  htmlTemplate: string;
  customCss: string;
  fontSummary?: string;
  swatches: {
    bg: string;
    surface: string;
    ink: string;
    accent: string;
  };
  createdAt: string;
  updatedAt: string;
}


