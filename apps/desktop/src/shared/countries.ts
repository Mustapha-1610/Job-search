// Country codes the app offers, grouped by region. Display names come from
// Intl.DisplayNames in the UI language, so nothing here needs translating.

export type RegionId = 'remote' | 'europe' | 'north_america' | 'mena' | 'asia_pacific' | 'latam'

export const REGIONS: { id: RegionId; countries: string[] }[] = [
  { id: 'remote', countries: ['REMOTE'] },
  {
    id: 'europe',
    countries: [
      'IT',
      'FR',
      'BE',
      'DE',
      'NL',
      'LU',
      'ES',
      'PT',
      'IE',
      'AT',
      'CH',
      'GB',
      'SE',
      'DK',
      'NO',
      'FI',
      'IS',
      'PL',
      'CZ',
      'SK',
      'HU',
      'RO',
      'BG',
      'GR',
      'HR',
      'SI',
      'EE',
      'LV',
      'LT',
      'MT',
      'CY',
      'LI'
    ]
  },
  { id: 'north_america', countries: ['US', 'CA'] },
  { id: 'mena', countries: ['AE', 'QA', 'SA', 'OM', 'KW', 'BH', 'TN', 'MA', 'EG', 'JO'] },
  { id: 'asia_pacific', countries: ['SG', 'JP', 'HK', 'AU', 'NZ', 'IN', 'MY'] },
  { id: 'latam', countries: ['MX', 'BR', 'AR', 'CL', 'CO'] }
]

export const ALL_COUNTRIES = REGIONS.flatMap((r) => r.countries)

/** EU/EEA + Switzerland: countries covered by EURES. */
export const EURES_COUNTRIES = new Set([
  'AT',
  'BE',
  'BG',
  'HR',
  'CY',
  'CZ',
  'DK',
  'EE',
  'FI',
  'FR',
  'DE',
  'GR',
  'HU',
  'IS',
  'IE',
  'IT',
  'LV',
  'LI',
  'LT',
  'LU',
  'MT',
  'NL',
  'NO',
  'PL',
  'PT',
  'RO',
  'SK',
  'SI',
  'ES',
  'SE',
  'CH'
])

/** Main language of job ads per country, used as a hint for letters. */
export const COUNTRY_LANGUAGE: Record<string, string> = {
  IT: 'it',
  FR: 'fr',
  BE: 'fr',
  LU: 'fr',
  CH: 'de',
  DE: 'de',
  AT: 'de',
  NL: 'nl',
  ES: 'es',
  PT: 'pt',
  SE: 'sv',
  DK: 'da',
  NO: 'no',
  FI: 'fi',
  PL: 'pl',
  CZ: 'cs',
  TN: 'fr',
  MA: 'fr'
}

/** Rough match of free-text locations to a country code. */
const ALIASES: Record<string, string> = {
  italy: 'IT',
  italia: 'IT',
  france: 'FR',
  belgium: 'BE',
  belgique: 'BE',
  belgië: 'BE',
  germany: 'DE',
  deutschland: 'DE',
  netherlands: 'NL',
  'the netherlands': 'NL',
  spain: 'ES',
  españa: 'ES',
  portugal: 'PT',
  ireland: 'IE',
  austria: 'AT',
  switzerland: 'CH',
  schweiz: 'CH',
  suisse: 'CH',
  'united kingdom': 'GB',
  uk: 'GB',
  england: 'GB',
  london: 'GB',
  sweden: 'SE',
  denmark: 'DK',
  norway: 'NO',
  finland: 'FI',
  poland: 'PL',
  czechia: 'CZ',
  'czech republic': 'CZ',
  hungary: 'HU',
  romania: 'RO',
  greece: 'GR',
  luxembourg: 'LU',
  'united states': 'US',
  usa: 'US',
  'u.s.': 'US',
  us: 'US',
  canada: 'CA',
  'united arab emirates': 'AE',
  uae: 'AE',
  dubai: 'AE',
  'abu dhabi': 'AE',
  qatar: 'QA',
  doha: 'QA',
  'saudi arabia': 'SA',
  riyadh: 'SA',
  oman: 'OM',
  muscat: 'OM',
  kuwait: 'KW',
  bahrain: 'BH',
  tunisia: 'TN',
  tunis: 'TN',
  morocco: 'MA',
  egypt: 'EG',
  singapore: 'SG',
  japan: 'JP',
  australia: 'AU',
  india: 'IN',
  mexico: 'MX',
  brazil: 'BR',
  milan: 'IT',
  milano: 'IT',
  rome: 'IT',
  roma: 'IT',
  paris: 'FR',
  brussels: 'BE',
  bruxelles: 'BE',
  berlin: 'DE',
  munich: 'DE',
  amsterdam: 'NL',
  madrid: 'ES',
  barcelona: 'ES',
  lisbon: 'PT',
  dublin: 'IE',
  vienna: 'AT',
  zurich: 'CH',
  geneva: 'CH',
  stockholm: 'SE',
  toronto: 'CA',
  montreal: 'CA',
  vancouver: 'CA',
  'new york': 'US',
  'san francisco': 'US'
}

export function guessCountry(location: string): string | null {
  const text = location.toLowerCase()
  if (!text.trim()) return null
  for (const [alias, code] of Object.entries(ALIASES)) {
    const re = new RegExp(`(^|[^a-zà-ÿ])${alias.replace(/[.]/g, '\\.')}([^a-zà-ÿ]|$)`)
    if (re.test(text)) return code
  }
  const iso = location.match(/\b([A-Z]{2})\b/)
  if (iso && ALL_COUNTRIES.includes(iso[1]!)) return iso[1]!
  return null
}
