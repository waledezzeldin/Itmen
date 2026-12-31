/** Normalize common phone/name variants at the model boundary. Stored records are untouched. */
function normalize(text: string): string {
  return text.normalize('NFKC')
    .replace(/[\p{Cf}\u0640\u064B-\u065F\u0670]/gu, '')
    .replace(/[٠-٩۰-۹]/g, (digit) => String(digit.charCodeAt(0) & 0x0f));
}

const IDENTITY_LABEL = /(^|[^\p{L}\p{N}])(my name is|(?:patient|doctor|relative|full) name\s*[:=]|اسمي|(?:اسم المريض|اسم الطبيب|الاسم الكامل|الاسم)\s*[:=])[ \t]*([^\n,،.؛;!?؟]+)/giu;
const EMAIL = /[\p{L}\p{N}._%+-]+@[\p{L}\p{N}.-]+\.[\p{L}]{2,}/gu;
// Keep ISO dates used for clinical citations. Phone-like sequences may use Unicode digits
// (normalized above), spaces, parentheses, plus signs, dots, or dash variants.
const DATE_OR_PHONE = /(?<!\d)(?:((?:19|20)\d{2}-(?:0[1-9]|1[0-2])-(?:0[1-9]|[12]\d|3[01]))(?![\d-])|\+?\(?\d(?:[\p{Zs}\t().\-\u2010-\u2015]*\d){6,})(?!\d)/gu;
const NAME_PARTICLES = new Set(['ابن', 'بن', 'بنت', 'عبد', 'ال', 'دكتور', 'doctor', 'dr', 'mr', 'mrs', 'ms']);

/** Mask known names, their parts, labelled names and contact details before calling AI. */
export function serverRedactor(knownNames: readonly unknown[] = []) {
  const terms = new Set<string>();
  for (const value of knownNames) {
    if (typeof value !== 'string') continue;
    const name = normalize(value).trim().replace(/\s+/g, ' ');
    if (name.length < 2 || name.length > 160) continue;
    terms.add(name);
    for (const part of name.split(/[^\p{L}\p{M}]+/u)) {
      if (part.length >= 2 && !NAME_PARTICLES.has(part.toLowerCase())) terms.add(part);
    }
  }
  const variants = [...terms].sort((a, b) => b.length - a.length).map((term) =>
    term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
      .replace(/ +/g, '\\s+')
      .replace(/[اأإآٱ]/g, '[اأإآٱ]')
      .replace(/[يى]/g, '[يى]')
  );
  const names = variants.length
    ? new RegExp(`(?<![\\p{L}\\p{M}\\p{N}])(?:${variants.join('|')})(?![\\p{L}\\p{M}\\p{N}])`, 'giu')
    : undefined;

  return (value: unknown, limit = 2000): string => {
    if (typeof value !== 'string') return '';
    let text = normalize(value)
      .replace(EMAIL, '[EMAIL]')
      .replace(DATE_OR_PHONE, (_match, date) => date || '[PHONE]');
    if (names) text = text.replace(names, '[PERSON]');
    return text.replace(IDENTITY_LABEL, (match, prefix, label, value: string) =>
      value.trimStart().startsWith('[PERSON]') ? match : `${prefix}${label} [PERSON]`
    ).trim().slice(0, limit);
  };
}

/**
 * Reversible masking for clinician-authored text (e.g. grammar enhancement of private notes).
 * Raw emails, phones (never ISO dates), and known patient/doctor names are replaced with
 * stable placeholders before leaving the server and restored afterwards.
 */
export function maskWithRestore(knownNames: readonly unknown[] = []) {
  const terms = new Set<string>();
  for (const value of knownNames) {
    if (typeof value !== 'string') continue;
    const name = normalize(value).trim().replace(/\s+/g, ' ');
    if (name.length < 2 || name.length > 160) continue;
    terms.add(name);
    for (const part of name.split(/[^\p{L}\p{M}]+/u)) {
      if (part.length >= 2 && !NAME_PARTICLES.has(part.toLowerCase())) terms.add(part);
    }
  }
  const variants = [...terms].sort((a, b) => b.length - a.length).map((term) =>
    term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
      .replace(/ +/g, '\\s+')
      .replace(/[اأإآٱ]/g, '[اأإآٱ]')
      .replace(/[يى]/g, '[يى]')
  );
  const names = variants.length
    ? new RegExp(`(?<![\\p{L}\\p{M}\\p{N}])(?:${variants.join('|')})(?![\\p{L}\\p{M}\\p{N}])`, 'giu')
    : undefined;

  return (rawInput: string): { masked: string; restore: (text: string) => string; count: number } => {
    const tokens = new Map<string, string>();
    let seq = 0;
    const stash = (prefix: string, original: string): string => {
      seq += 1;
      const key = `__${prefix}_${seq}__`;
      tokens.set(key, original);
      return key;
    };

    let masked = rawInput
      .replace(EMAIL, (m) => stash('EMAIL', m))
      .replace(DATE_OR_PHONE, (m, date) => (date ? date : stash('PHONE', m)));
    if (names) {
      masked = masked.replace(names, (m) => stash('NAME', m));
    }

    const restore = (text: string): string => {
      let out = text;
      for (const [key, original] of tokens.entries()) {
        out = out.split(key).join(original);
      }
      return out;
    };

    return { masked, restore, count: tokens.size };
  };
}

