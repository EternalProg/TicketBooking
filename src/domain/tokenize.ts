// Tokenizer for recommendation text matching (lexical, not semantic).
// Lowercases, splits on non-alphanumeric runs (Unicode-aware, so Cyrillic
// words survive as single tokens), drops stop-words, dedupes preserving
// first-seen order.

// Small Ukrainian stop-word list: only high-frequency function words.
// Kept deliberately small — lexical Jaccard matching, not semantic analysis.
const UKRAINIAN_STOP_WORDS: ReadonlySet<string> = new Set([
  "і",
  "й",
  "та",
  "а",
  "але",
  "або",
  "чи",
  "в",
  "у",
  "на",
  "з",
  "із",
  "зі",
  "до",
  "від",
  "для",
  "про",
  "по",
  "за",
  "при",
  "над",
  "під",
  "між",
  "без",
  "через",
  "о",
  "об",
  "як",
  "що",
  "це",
  "то",
  "не",
  "же",
  "ж",
  "би",
  "б",
  "так",
  "також",
  "вже",
  "ще",
  "все",
  "всі",
  "його",
  "її",
  "їх",
  "там",
  "тут",
  "коли",
  "де",
  "хто",
  "the",
  "and",
  "or",
  "of",
  "in",
  "on",
  "a",
  "an",
]);

export function tokenize(text: string): string[] {
  const tokens = text
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);
  const seen = new Set<string>();
  const result: string[] = [];
  for (const token of tokens) {
    if (UKRAINIAN_STOP_WORDS.has(token)) continue;
    if (seen.has(token)) continue;
    seen.add(token);
    result.push(token);
  }
  return result;
}

export function isStopWord(word: string): boolean {
  return UKRAINIAN_STOP_WORDS.has(word.toLowerCase());
}
