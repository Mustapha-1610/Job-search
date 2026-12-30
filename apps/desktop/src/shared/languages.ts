// Languages a job ad can ask for: codes, names as people type them, and a small
// detector for the language an ad is written in.

export const AD_LANGUAGES = ['en', 'fr', 'it', 'de', 'es', 'nl', 'pt', 'pl', 'sv', 'ar'] as const
export type AdLanguage = (typeof AD_LANGUAGES)[number]

const NAMES: Record<AdLanguage, RegExp> = {
  en: /^(en|eng|english|anglais|inglese|englisch|ingl[ée]s)\b/i,
  fr: /^(fr|fra|french|fran[çc]ais|francese|franz[öo]sisch|franc[ée]s)\b/i,
  it: /^(it|ita|italian|italiano|italien|italienisch)\b/i,
  de: /^(de|deu|ger|german|deutsch|allemand|tedesco|alem[áa]n)\b/i,
  es: /^(es|spa|spanish|espa[ñn]ol|espagnol|spagnolo|spanisch)\b/i,
  nl: /^(nl|nld|dut|dutch|nederlands|n[ée]erlandais|olandese|flemish)\b/i,
  pt: /^(pt|por|portuguese|portugu[êe]s|portugais|portoghese)\b/i,
  pl: /^(pl|pol|polish|polski|polonais|polacco)\b/i,
  sv: /^(sv|swe|swedish|svenska|su[ée]dois|svedese)\b/i,
  ar: /^(ar|ara|arabic|arabe|arabo|العربية)/i
}

/** ISO code for a language as typed ("Français (B2)" -> "fr"), or null when unknown. */
export function languageCode(name: string): string | null {
  const s = name.trim()
  for (const [code, re] of Object.entries(NAMES)) if (re.test(s)) return code
  return null
}

const STOPWORDS: Partial<Record<AdLanguage, string[]>> = {
  en: ['the', 'and', 'you', 'with', 'our', 'your', 'will', 'are', 'for', 'have'],
  fr: ['les', 'des', 'vous', 'nous', 'avec', 'votre', 'dans', 'pour', 'une', 'est'],
  it: ['della', 'sono', 'nel', 'per', 'con', 'che', 'una', 'del', 'gli', 'siamo'],
  de: ['und', 'der', 'die', 'mit', 'wir', 'für', 'sie', 'eine', 'das', 'bei'],
  es: ['los', 'las', 'para', 'con', 'una', 'por', 'del', 'que', 'en', 'nuestro'],
  nl: ['het', 'een', 'van', 'wij', 'voor', 'met', 'jij', 'ons', 'bij', 'zijn'],
  pt: ['para', 'com', 'uma', 'você', 'dos', 'nossa', 'não', 'são', 'em', 'da'],
  pl: ['oraz', 'jest', 'dla', 'się', 'nie', 'praca', 'na', 'nas', 'lub', 'pracy'],
  sv: ['och', 'att', 'för', 'vi', 'med', 'som', 'du', 'är', 'till', 'av']
}

/** Language a text is written in, or null when it is too short or unclear. */
export function detectLanguage(text: string): string | null {
  const words = text
    .slice(0, 6000)
    .toLowerCase()
    .split(/[^\p{L}]+/u)
    .filter(Boolean)
  if (words.length < 40) return null
  const counts = new Map<string, number>()
  for (const w of words) counts.set(w, (counts.get(w) ?? 0) + 1)
  const ranked = Object.entries(STOPWORDS)
    .map(([lang, list]) => ({
      lang,
      hits: list.reduce((n, w) => n + (counts.get(w) ?? 0), 0) / words.length
    }))
    .sort((a, b) => b.hits - a.hits)
  const [first, second] = ranked
  if (!first || first.hits < 0.05) return null
  return first.hits > (second?.hits ?? 0) * 1.4 ? first.lang : null
}
