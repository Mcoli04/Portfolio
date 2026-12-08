const STOPWORDS = new Set(
  `a about above after again against all also am an and any are as at be because been before being below between both but by
can could did do does doing down during each etc few for from further had has have having he her here hers him his how i if in
into is it its itself just me more most my no nor not now of off on once only or other our ours out over own per same she should
so some such than that the their theirs them then there these they this those through to too under until up very was we were
what when where which while who whom why will with within without would you your yours us via`.split(/\s+/)
);

/** Words common to almost every job ad, which carry no signal about what a role actually needs. */
const GENERIC_JOB_WORDS = new Set(
  `ability able across activities apply applicant applicants applications based benefits best candidate candidates company competitive
day days daily degree desirable environment ensure equal excellent experience experienced global good great help high highly ideal
include including job join key knowledge level looking make malta must new offer opportunity opportunities part people plus position
preferred proven provide related requirements required responsibilities responsible role salary skills strong successful support
team teams time tools understanding use using we're well within work working world year years you'll
need needs needed seeking seek want wants require requires essential`.split(/\s+/)
);

const TOKEN = /[a-z][a-z0-9+#.]*[a-z0-9+#]|[a-z]/g;

export function tokenize(text: string): string[] {
  return (text.toLowerCase().match(TOKEN) ?? []).map((t) => t.replace(/\.+$/, ""));
}

function isSignal(token: string): boolean {
  return token.length > 1 && !STOPWORDS.has(token) && !GENERIC_JOB_WORDS.has(token) && !/^\d+$/.test(token);
}

/**
 * The terms a job description emphasises: single words ranked by how often
 * they appear (ties broken by first appearance), plus two-word phrases that
 * appear more than once ("project management", "customer service").
 * Deterministic — the same input always gives the same keywords.
 */
export function extractKeywords(text: string, limit = 20): string[] {
  const tokens = tokenize(text);
  const counts = new Map<string, { count: number; first: number }>();
  const bump = (term: string, index: number) => {
    const entry = counts.get(term);
    if (entry) entry.count++;
    else counts.set(term, { count: 1, first: index });
  };

  tokens.forEach((token, i) => {
    if (isSignal(token)) bump(token, i);
  });

  const phrases = new Map<string, { count: number; first: number }>();
  for (let i = 0; i < tokens.length - 1; i++) {
    const [a, b] = [tokens[i], tokens[i + 1]];
    if (!isSignal(a) || !isSignal(b)) continue;
    const phrase = `${a} ${b}`;
    const entry = phrases.get(phrase);
    if (entry) entry.count++;
    else phrases.set(phrase, { count: 1, first: i });
  }

  const byRank = (x: [string, { count: number; first: number }], y: [string, { count: number; first: number }]) =>
    y[1].count - x[1].count || x[1].first - y[1].first;

  const repeatedPhrases = [...phrases.entries()].filter(([, v]) => v.count > 1).sort(byRank).map(([p]) => p);
  const phraseWords = new Set(repeatedPhrases.flatMap((p) => p.split(" ")));
  const words = [...counts.entries()]
    .sort(byRank)
    .map(([w]) => w)
    .filter((w) => !phraseWords.has(w));

  return [...repeatedPhrases, ...words].slice(0, limit);
}

/** Whether `term` appears in `text` as whole word(s), case-insensitively. */
export function containsTerm(text: string, term: string): boolean {
  const tokens = tokenize(text);
  const parts = term.split(" ");
  for (let i = 0; i <= tokens.length - parts.length; i++) {
    if (parts.every((p, j) => tokens[i + j] === p)) return true;
  }
  return false;
}
