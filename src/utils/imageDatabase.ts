/**
 * Curated high-resolution image database and search helper
 * Ensures every auto-generated blog post has verified, beautiful, relevant photography.
 */

export interface CuratedImage {
  url: string;
  alt: string;
  caption: string;
  keywords: string[];
}

export const CURATED_IMAGE_DATABASE: Record<string, CuratedImage[]> = {
  headphones: [
    {
      url: 'https://images.unsplash.com/photo-1505740420928-5e560c06d30e?auto=format&fit=crop&w=1200&q=80',
      alt: 'Over-ear premium black headphones on warm wooden surface',
      caption: 'Over-ear headphones engineered for acoustic clarity and tactile comfort.',
      keywords: ['headphones', 'headphone', 'audio', 'sony', 'bose', 'earphones', 'wireless', 'over-ear']
    },
    {
      url: 'https://images.unsplash.com/photo-1546435770-a3e426bf472b?auto=format&fit=crop&w=1200&q=80',
      alt: 'Minimalist wireless silver headphones on cream backdrop',
      caption: 'Understated aesthetics combined with active noise cancellation.',
      keywords: ['silver', 'apple', 'airpods', 'sennheiser', 'focus', 'music']
    },
    {
      url: 'https://images.unsplash.com/photo-1484704849700-f032a568e944?auto=format&fit=crop&w=1200&q=80',
      alt: 'Studio monitor headphones resting beside vintage notebook',
      caption: 'Tactile leather headbands and memory foam earcups designed for all-day focus.',
      keywords: ['studio', 'monitor', 'leather', 'desk', 'workspace', 'audio-technica']
    },
    {
      url: 'https://images.unsplash.com/photo-1583394838336-acd977736f90?auto=format&fit=crop&w=1200&q=80',
      alt: 'Matte dark wireless headphones on minimalist oak desk',
      caption: 'A distraction-free audio companion for daily creative rituals.',
      keywords: ['matte', 'dark', 'earcups', 'bluetooth']
    }
  ],
  workspace: [
    {
      url: 'https://images.unsplash.com/photo-1497366216548-37526070297c?auto=format&fit=crop&w=1200&q=80',
      alt: 'Clean minimalist workspace with warm wood desk and natural light',
      caption: 'A quiet perimeter for deep, sustained focus.',
      keywords: ['workspace', 'desk', 'office', 'setup', 'mat', 'lamp']
    },
    {
      url: 'https://images.unsplash.com/photo-1587829741301-dc798b83add3?auto=format&fit=crop&w=1200&q=80',
      alt: 'Tactile wool felt desk mat and mechanical keyboard',
      caption: 'Natural Merino wool dampens acoustic noise while imparting organic warmth.',
      keywords: ['keyboard', 'mat', 'mouse', 'wool', 'felt', 'mechanical']
    },
    {
      url: 'https://images.unsplash.com/photo-1527864550417-7fd91fc51a46?auto=format&fit=crop&w=1200&q=80',
      alt: 'Brass desk pen, stoneware vessel, and linen notebook',
      caption: 'Deliberate desk tools crafted from solid brass and tactile ceramics.',
      keywords: ['pen', 'brass', 'pencil', 'notebook', 'clock', 'accessories']
    }
  ],
  coffee: [
    {
      url: 'https://images.unsplash.com/photo-1514432324607-a09d9b4aefdd?auto=format&fit=crop&w=1200&q=80',
      alt: 'Ceramic pour over dripper and glass carafe with slow coffee brew',
      caption: 'The tactile grounding of a slow morning pour-over ritual.',
      keywords: ['coffee', 'brewer', 'pour-over', 'kinto', 'chemex', 'dripper', 'v60', 'espresso']
    },
    {
      url: 'https://images.unsplash.com/photo-1517256064527-09c73fc73e38?auto=format&fit=crop&w=1200&q=80',
      alt: 'Handmade ceramic coffee mug with warm earthy glaze',
      caption: 'Matte unglazed porcelain offers a deeply satisfying tactile hold.',
      keywords: ['mug', 'cup', 'ceramic', 'porcelain', 'hasami', 'tea', 'tumbler']
    },
    {
      url: 'https://images.unsplash.com/photo-1495474472287-4d71bcdd2085?auto=format&fit=crop&w=1200&q=80',
      alt: 'Manual burr coffee grinder and whole roast beans',
      caption: 'Stainless steel burrs preserve volatile coffee aromatics.',
      keywords: ['grinder', 'beans', 'burr', 'kettle', 'fellow']
    }
  ],
  kitchen: [
    {
      url: 'https://images.unsplash.com/photo-1590794056226-79ef3a8147e1?auto=format&fit=crop&w=1200&q=80',
      alt: 'Seasoned cast iron skillet and end-grain cutting board',
      caption: 'Heirloom cookware that builds a natural non-stick patina with age.',
      keywords: ['kitchen', 'cast iron', 'skillet', 'pan', 'cookware', 'knife', 'board']
    },
    {
      url: 'https://images.unsplash.com/photo-1556911220-e15b29be8c8f?auto=format&fit=crop&w=1200&q=80',
      alt: 'Minimalist kitchen counter with ceramic storage and wooden utensils',
      caption: 'Selecting fewer, better tools that endure for decades.',
      keywords: ['cooking', 'utensil', 'wood', 'knife', 'linen']
    }
  ],
  travel: [
    {
      url: 'https://images.unsplash.com/photo-1553062407-98eeb64c6a62?auto=format&fit=crop&w=1200&q=80',
      alt: 'Durable canvas backpack and minimalist carry essentials',
      caption: 'Thoughtfully constructed bags built for years of quiet journeys.',
      keywords: ['travel', 'bag', 'backpack', 'carry-on', 'luggage', 'edc', 'wallet']
    },
    {
      url: 'https://images.unsplash.com/photo-1627123424574-724758594e93?auto=format&fit=crop&w=1200&q=80',
      alt: 'Full-grain leather passport wallet and brass pen',
      caption: 'Full-grain vegetable-tanned leather that oxidizes gracefully with use.',
      keywords: ['leather', 'passport', 'organizer', 'packing', 'case']
    }
  ],
  general: [
    {
      url: 'https://images.unsplash.com/photo-1513519245088-0e12902e5a38?auto=format&fit=crop&w=1200&q=80',
      alt: 'Warm minimalist living room with natural linen textures and soft sunlight',
      caption: 'An intentional home built around tactile materials and calm proportions.',
      keywords: ['minimalist', 'lifestyle', 'home', 'living', 'objects', 'design']
    },
    {
      url: 'https://images.unsplash.com/photo-1544816155-12df9643f363?auto=format&fit=crop&w=1200&q=80',
      alt: 'Curated lifestyle objects arranged on neutral linen surface',
      caption: 'Choosing objects that bring quiet utility to daily living.',
      keywords: ['curated', 'choices', 'quality', 'guide']
    }
  ]
};

export interface FlatCuratedImage {
  id: string;
  category: string;
  label: string;
  url: string;
  caption: string;
  keywords: string[];
}

export const CURATED_IMAGES: FlatCuratedImage[] = Object.entries(CURATED_IMAGE_DATABASE).flatMap(([cat, items]) => 
  items.map((item, idx) => ({
    id: `${cat}_${idx}`,
    category: cat,
    label: item.alt,
    url: item.url,
    caption: item.caption,
    keywords: item.keywords
  }))
);

export function getCuratedImage(searchTerm: string = '', categoryHint: string = ''): CuratedImage {
  const term = (searchTerm + ' ' + categoryHint).toLowerCase();

  // 1. Check categories
  for (const [catKey, list] of Object.entries(CURATED_IMAGE_DATABASE)) {
    if (term.includes(catKey)) {
      // Find matching item in this category
      const matched = list.find(img => img.keywords.some(k => term.includes(k)));
      if (matched) return matched;
      return list[0];
    }
  }

  // 2. Scan all keywords across all categories
  for (const list of Object.values(CURATED_IMAGE_DATABASE)) {
    const matched = list.find(img => img.keywords.some(k => term.includes(k)));
    if (matched) return matched;
  }

  // 3. Fallback to general aesthetic image
  return CURATED_IMAGE_DATABASE.general[0];
}
