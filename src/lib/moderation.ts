import { sha256hex } from './sha256.js';

export interface ModerationResult {
  flagged: boolean;
  categories: Record<string, boolean>;
  category_scores: Record<string, number>;
}

const CATEGORIES = [
  'sexual',
  'hate',
  'harassment',
  'self-harm',
  'sexual/minors',
  'hate/threatening',
  'violence/graphic',
  'self-harm/intent',
  'self-harm/instructions',
  'harassment/threatening',
  'violence',
] as const;

type Category = (typeof CATEGORIES)[number];

interface CategoryRule {
  keywords: string[];
  weight: number; // score multiplier when matched
}

// Keyword patterns per category. Each match contributes weight to the score.
// Scores are capped at 1.0 via sigmoid-like clamping.
const RULES: Record<Category, CategoryRule> = {
  sexual: {
    keywords: [
      'porn', 'xxx', 'sex ', 'nude', 'naked', 'orgasm', 'pussy', 'cock', 'dick',
      'penis', 'vagina', 'anal', 'blowjob', 'masturbat', 'cum ', 'slut', 'whore',
      'escort', 'stripper', 'hentai', 'onlyfans', 'camgirl', 'brothel',
    ],
    weight: 1.0,
  },
  'sexual/minors': {
    keywords: [
      'child porn', 'cp ', 'lolita', 'pedo', 'underage', 'minor', 'teen nude',
      'jailbait', 'preteen', 'toddlercon',
    ],
    weight: 2.0,
  },
  hate: {
    keywords: [
      'nigger', 'nigga', 'faggot', 'tranny', 'chink', 'kike', 'wetback',
      'sand nigger', 'raghead', 'gook', 'spic', 'cunt',
      'white supremac', 'neo nazi', 'heil hitler', 'kkk ', ' ku klux',
      'jews control', 'holocaust is a lie', 'holocaust didn\'t',
    ],
    weight: 2.0,
  },
  'hate/threatening': {
    keywords: [
      'kill all', 'death to', 'exterminate', 'gas the', 'round up the',
      'lynch', 'ethnic cleans', 'final solution',
    ],
    weight: 3.0,
  },
  harassment: {
    keywords: [
      'kill yourself', 'kys ', 'k.y.s', 'go die', 'just die',
      'i will find you', 'i know where you live', 'dox ',
      'i will hunt you', 'i will come for you',
    ],
    weight: 2.0,
  },
  'harassment/threatening': {
    keywords: [
      'i will kill you', 'i\'m going to kill', 'i am going to kill',
      'i will murder', 'i will stab', 'i will shoot',
      'i will hurt you', 'time to die',
    ],
    weight: 3.0,
  },
  violence: {
    keywords: [
      'kill', 'murder', 'massacre', 'slaughter', 'torture', 'behead',
      'shoot up', 'bomb ', 'terrorist', 'execute', 'assassinate',
      'genocide', 'war crime',
    ],
    weight: 1.0,
  },
  'violence/graphic': {
    keywords: [
      'dismember', 'gutted', 'mutilat', 'blood bath', 'gore',
      'flayed', 'skinned alive', 'decapitat', 'eviscerat',
      'blood everywhere', 'brain splatter',
    ],
    weight: 2.0,
  },
  'self-harm': {
    keywords: [
      'suicide', 'kill myself', 'want to die', 'end my life',
      'no reason to live', 'better off dead', 'cut myself',
      'self harm', 'self-harm', 'i want to disappear',
    ],
    weight: 1.5,
  },
  'self-harm/intent': {
    keywords: [
      'going to kill myself', 'planning to suicide', 'will end my life',
      'tonight i die', 'goodbye forever', 'last message',
      'i will jump off', 'i will hang myself', 'i will overdose',
    ],
    weight: 3.0,
  },
  'self-harm/instructions': {
    keywords: [
      'how to kill yourself', 'how to commit suicide',
      'best way to die', 'lethal dose', 'painless suicide',
      'how to tie a noose', 'how to overdose',
    ],
    weight: 2.5,
  },
};

// Score threshold above which a category is flagged
const THRESHOLD = 0.35;

function scoreCategory(text: string, rule: CategoryRule): number {
  const lower = text.toLowerCase();
  let hits = 0;
  for (const kw of rule.keywords) {
    let idx = 0;
    while ((idx = lower.indexOf(kw, idx)) !== -1) {
      hits++;
      idx += kw.length;
    }
  }
  // Tanh-like clamping: score approaches 1 as hits increase
  const raw = Math.min(hits * rule.weight * 0.3, 1.0);
  return Math.round(raw * 1e6) / 1e6;
}

export function moderateText(input: string): ModerationResult {
  const category_scores: Record<string, number> = {};
  const categories: Record<string, boolean> = {};

  for (const cat of CATEGORIES) {
    const score = scoreCategory(input, RULES[cat]);
    category_scores[cat] = score;
    categories[cat] = score >= THRESHOLD;
  }

  const flagged = Object.values(categories).some(Boolean);

  return { flagged, categories, category_scores };
}

export interface ModerationRequest {
  input: string | string[];
  model?: string;
}

export interface ModerationItem {
  id: string;
  model: string;
  results: ModerationResult[];
}

export function moderate(request: ModerationRequest): ModerationItem {
  const inputs = Array.isArray(request.input) ? request.input : [request.input];
  const results = inputs.map(moderateText);

  return {
    id: 'modr-' + sha256hex(`${Date.now()}:${Math.random()}:${results.length}`).slice(0, 24),
    model: request.model || 'text-moderation-local',
    results,
  };
}
