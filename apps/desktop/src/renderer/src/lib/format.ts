import i18n from '../i18n'

export function countryName(code: string): string {
  if (code === 'REMOTE') return i18n.t('country.remote')
  if (!code) return i18n.t('country.unknown')
  try {
    return new Intl.DisplayNames([i18n.language], { type: 'region' }).of(code) ?? code
  } catch {
    return code
  }
}

/** Name of a language code in the interface language; unknown values are shown as they are. */
export function languageLabel(code: string): string {
  try {
    return new Intl.DisplayNames([i18n.language], { type: 'language' }).of(code) ?? code
  } catch {
    return code
  }
}

export function relativeDate(iso: string | null): string {
  if (!iso) return ''
  const days = Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000)
  const rtf = new Intl.RelativeTimeFormat(i18n.language, { numeric: 'auto' })
  if (days < 1) return rtf.format(0, 'day')
  if (days < 30) return rtf.format(-days, 'day')
  return new Date(iso).toLocaleDateString(i18n.language)
}

export function shortDate(iso: string | null): string {
  return iso
    ? new Date(iso).toLocaleDateString(i18n.language, {
        day: 'numeric',
        month: 'short',
        year: 'numeric'
      })
    : ''
}
