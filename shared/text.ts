// Robust text matching used to tie quotes back to the PDF (server: offsets; client: highlighting).
// Text is normalised to lowercase [a-z0-9] only, so differences in spacing, hyphenation,
// ligatures and curly quotes between the PDF extraction and the model's quote don't matter.

export interface NormalizedText { norm: string; map: number[] } // map[i] = index in the original string

export function normalize(text: string): NormalizedText {
  let norm = '';
  const map: number[] = [];
  for (let i = 0; i < text.length; i++) {
    const n = text[i].normalize('NFKD').toLowerCase();
    for (const ch of n) {
      if ((ch >= 'a' && ch <= 'z') || (ch >= '0' && ch <= '9')) {
        norm += ch;
        map.push(i);
      }
    }
  }
  return { norm, map };
}

/** Find `quote` inside `text`. Returns original-string offsets [start, end) or null. */
export function locateQuote(text: string, quote: string, pre?: NormalizedText): { start: number; end: number } | null {
  const hay = pre ?? normalize(text);
  const needle = normalize(quote).norm;
  if (needle.length < 12 || hay.norm.length === 0) return null;

  const toRange = (p: number, len: number) => {
    const endIdx = Math.min(p + len, hay.norm.length) - 1;
    return { start: hay.map[p], end: hay.map[endIdx] + 1 };
  };

  let p = hay.norm.indexOf(needle);
  if (p >= 0) return toRange(p, needle.length);

  // Model quotes sometimes drift at the end or the start: try a long prefix, then a long suffix.
  for (const size of [120, 70, 40]) {
    if (needle.length <= size) continue;
    p = hay.norm.indexOf(needle.slice(0, size));
    if (p >= 0) return toRange(p, needle.length);
    const suffix = needle.slice(-size);
    p = hay.norm.indexOf(suffix);
    if (p >= 0) {
      const start = Math.max(0, p + size - needle.length);
      return toRange(start, p + size - start);
    }
  }
  return null;
}

const STOP = new Set(
  'a an the and or but if of to in on at by for with from as is are was were be been being it its this that these those you your we our us they their them i me my he she his her not no do does did can could may might will would shall should what which who whom how when where why about into than then so such any all also other more most some only own same too very just there here over under again further once out up down off per via'.split(' '),
);

export function tokenize(text: string): string[] {
  return (text.toLowerCase().match(/[a-z0-9]+/g) ?? []).filter((t) => t.length > 1 && !STOP.has(t));
}
