/**
 * Model-independent humanizer checks (CLAUDE.md §7.4, layer 2). Rules follow
 * blader/humanizer; word lists are per language and maintained here.
 */

export interface LintFlag {
  rule: string
  match: string
  message: string
}

const WORDS: Record<string, string[]> = {
  en: [
    'additionally',
    'align with',
    'bolstered',
    'crucial',
    'deep dive',
    'delve',
    'enduring',
    'enhance',
    'garner',
    'highlight',
    'interplay',
    'intricate',
    'intricacies',
    'landscape',
    'meticulous',
    'meticulously',
    'pivotal',
    'showcase',
    'showcasing',
    'tapestry',
    'testament',
    'underscore',
    'vibrant',
    'seamless',
    'seamlessly',
    'leverage',
    'leveraging',
    'synergy',
    'passionate',
    'thrilled',
    'excited to',
    'dynamic',
    'cutting-edge',
    'game-changer',
    'unparalleled',
    'esteemed',
    'furthermore',
    'moreover',
    "in today's",
    'fast-paced',
    'journey',
    'embark',
    'navigate the',
    'realm',
    'resonate',
    'invaluable',
    'paramount',
    'holistic',
    'robust solutions'
  ],
  fr: [
    'en outre',
    'de plus',
    'par ailleurs',
    'il convient de noter',
    "n'hésitez pas",
    'crucial',
    'cruciale',
    'essentiel',
    'essentielle',
    'primordial',
    'incontournable',
    'dynamique',
    'passionné',
    'passionnée',
    'véritable',
    'riche expérience',
    'force de proposition',
    'au cœur de',
    'mettre en lumière',
    'témoigne',
    "à l'ère de",
    'dans un monde',
    'synergie',
    'je suis convaincu',
    'je suis convaincue',
    'parfaitement',
    'sans nul doute'
  ],
  it: [
    'inoltre',
    'fondamentale',
    'cruciale',
    'essenziale',
    'dinamico',
    'dinamica',
    'appassionato',
    'appassionata',
    'sinergia',
    'non esiti',
    'vale la pena notare',
    'nel panorama',
    'testimonia',
    "all'avanguardia",
    'imprescindibile',
    'sono fermamente convinto',
    'sono fermamente convinta',
    'straordinario',
    'straordinaria',
    'perfettamente'
  ]
}

const CONTRAST: Record<string, RegExp[]> = {
  en: [
    /\bnot (just|only|merely)\b[^.]{0,80}\bbut\b/i,
    /\bit'?s not\b[^.]{0,60}\bit'?s\b/i,
    /\bnot because\b[^.]{0,80}\bbut because\b/i
  ],
  fr: [/\bnon (seulement|pas)\b[^.]{0,80}\bmais\b/i, /\bce n'est pas\b[^.]{0,60}\bc'est\b/i],
  it: [/\bnon (solo|soltanto)\b[^.]{0,80}\bma\b/i, /\bnon è\b[^.]{0,60}\bè\b/i]
}

const CLOSERS: Record<string, RegExp> = {
  en: /\b(i look forward to|looking forward to)\b/gi,
  fr: /\b(dans l'attente de|je reste à votre disposition)\b/gi,
  it: /\b(in attesa di un|resto a disposizione)\b/gi
}

function sentences(text: string): string[] {
  return text
    .split(/(?<=[.!?])\s+|\n+/)
    .map((s) => s.trim())
    .filter(Boolean)
}

export function lintText(text: string, lang: string): LintFlag[] {
  const l = WORDS[lang] ? lang : 'en'
  const flags: LintFlag[] = []
  const lower = text.toLowerCase()

  for (const w of WORDS[l]!) {
    const re = new RegExp(
      `(^|[^\\p{L}])${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?=$|[^\\p{L}])`,
      'iu'
    )
    if (re.test(lower)) flags.push({ rule: 'ai-word', match: w, message: `Stock AI word: "${w}"` })
  }
  for (const re of CONTRAST[l] ?? []) {
    const m = text.match(re)
    if (m) flags.push({ rule: 'contrast', match: m[0], message: 'Not-X-but-Y contrast' })
  }
  const dash = text.match(/\s[—–]\s|—/)
  if (dash) flags.push({ rule: 'dash', match: dash[0].trim(), message: 'Dash used as a connector' })
  if (/[“”‘’]/.test(text) && l === 'en') {
    flags.push({ rule: 'curly-quotes', match: '“”', message: 'Curly quotation marks' })
  }
  if (/\*\*[^*]+\*\*|^#{1,6}\s/m.test(text))
    flags.push({ rule: 'markdown', match: '**', message: 'Markdown formatting' })
  if (/!/.test(text)) flags.push({ rule: 'exclamation', match: '!', message: 'Exclamation mark' })

  const sents = sentences(text)
  for (let i = 2; i < sents.length; i++) {
    const first = (s: string): string =>
      s
        .split(/\s+/)[0]!
        .toLowerCase()
        .replace(/[^\p{L}]/gu, '')
    const w = first(sents[i]!)
    if (w && w === first(sents[i - 1]!) && w === first(sents[i - 2]!)) {
      flags.push({
        rule: 'repeated-opening',
        match: w,
        message: `Three sentences in a row start with "${w}"`
      })
      break
    }
  }
  let triads = 0
  for (const s of sents) {
    if (
      /\b[\p{L}-]+(?: [\p{L}-]+)?, [\p{L}-]+(?: [\p{L}-]+)?,? (and|et|e|or|ou|o) [\p{L}-]+/iu.test(
        s
      )
    )
      triads++
    else triads = 0
    if (triads >= 2) {
      flags.push({
        rule: 'triads',
        match: s.slice(0, 60),
        message: 'Lists of three in consecutive sentences'
      })
      break
    }
  }
  const closers = text.match(CLOSERS[l]!)
  if (closers && closers.length > 1)
    flags.push({ rule: 'closer', match: closers[0]!, message: 'Repeated closing formula' })
  // Short dramatic fragment as the last line before the sign-off.
  const paras = text.split(/\n{2,}/).map((p) => p.trim())
  const fragment = paras.find(
    (p, i) => i > 0 && i < paras.length - 2 && p.split(/\s+/).length <= 4 && /[.!]$/.test(p)
  )
  if (fragment)
    flags.push({ rule: 'fragment', match: fragment, message: 'One-line dramatic fragment' })
  return flags
}

/** Deterministic clean-ups that never change meaning. */
export function autoFix(text: string): string {
  return text
    .replace(/\s*—\s*/g, ', ')
    .replace(/\s–\s/g, ', ')
    .replace(/[“”]/g, '"')
    .replace(/[‘’]/g, "'")
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/!/g, '.')
    .replace(/,\s*,/g, ',')
}
