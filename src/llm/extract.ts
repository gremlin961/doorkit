/**
 * Pure completion-text utilities, ported from BarneySplat v1's proven
 * patterns (server/llm.ts): robust JSON extraction and censored-refusal
 * detection. Both are pure text functions — no I/O, no state — shared by
 * every Layer 1 content service.
 *
 * `extractJSON` tolerates the shapes models actually emit: a bare JSON
 * object, one wrapped in a reasoning (think) block, one in a code fence,
 * or one embedded in surrounding prose. It tries a direct parse first,
 * then a balanced-brace scan for the first JSON object, and reports
 * absence as `undefined` — never an error; judging the text is the
 * caller's job.
 *
 * `isRefusal` is consulted only when extraction found no JSON: the model
 * is up but won't comply. Refusals are content judgments, not transport
 * failures — callers decline the attempt rather than report degradation.
 */

/** Heuristics for "the model refused" — first-person declinations. */
export const REFUSAL_RE =
  /\b(i can'?t|i cannot|i'?m unable|i am unable|i won'?t|i will not|cannot assist|can'?t assist|unable to (help|assist|comply|fulfill)|against my (guidelines|principles|values)|not appropriate for me)\b/i;

/** Whether a completion text reads as a model refusal. */
export function isRefusal(text: string): boolean {
  return REFUSAL_RE.test(text);
}

/**
 * Reasoning-block delimiters some models emit around their thinking,
 * built from escaped angle brackets so the delimiters never appear as
 * literal tags in this source.
 */
const THINK_OPEN = '\x3Cthink\x3E';
const THINK_CLOSE = '\x3C/think\x3E';

/**
 * Extracts the first JSON object from a completion text: strips reasoning
 * (think) blocks and code fences, tries a direct parse, then falls back
 * to a balanced-brace scan. Returns `undefined` when no JSON object can
 * be extracted — absence, not an error.
 */
export function extractJSON(text: string): unknown {
  let t = text.trim();
  t = t.replace(new RegExp(THINK_OPEN + '[\\s\\S]*?' + THINK_CLOSE, 'gi'), '').trim();
  const fence = t.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fence) t = fence[1].trim();
  try {
    return JSON.parse(t);
  } catch {
    // fall through to the brace scan
  }
  const start = t.indexOf('{');
  if (start === -1) return undefined;
  let depth = 0;
  let inStr = false;
  let esc = false;
  for (let i = start; i < t.length; i++) {
    const c = t[i];
    if (esc) {
      esc = false;
      continue;
    }
    if (c === '\\') {
      esc = true;
      continue;
    }
    if (c === '"') {
      inStr = !inStr;
      continue;
    }
    if (inStr) continue;
    if (c === '{') depth++;
    else if (c === '}') {
      depth--;
      if (depth === 0) {
        try {
          return JSON.parse(t.slice(start, i + 1));
        } catch {
          return undefined;
        }
      }
    }
  }
  return undefined;
}
