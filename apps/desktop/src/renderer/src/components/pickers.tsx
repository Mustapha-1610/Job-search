import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react'
import { Check, ChevronDown, X } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import {
  AsYouType,
  getCountries,
  getCountryCallingCode,
  parsePhoneNumberFromString
} from 'libphonenumber-js/min'
import type { CountryCode } from 'libphonenumber-js/min'
import { cn } from '../lib/cn'

export interface Option {
  value: string
  label: string
  /** Shown on the right of the option, e.g. "+39". */
  hint?: string
  /** Other words that find this option ("Italia", "IT", "39"). */
  keywords?: string[]
}

const fold = (s: string): string => s.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').trim()

/** Options matching the typed text: prefix matches first, then anywhere. */
export function filterOptions(options: Option[], query: string, limit = 50): Option[] {
  const q = fold(query)
  if (!q) return options.slice(0, limit)
  const scored: [number, Option][] = []
  for (const o of options) {
    const hay = [o.label, o.value, o.hint ?? '', ...(o.keywords ?? [])].map(fold)
    const best = Math.min(
      ...hay.map((h) =>
        h === q
          ? 0
          : h.startsWith(q)
            ? 1
            : h.split(/[\s/(),-]+/).some((w) => w.startsWith(q))
              ? 2
              : h.includes(q)
                ? 3
                : 9
      )
    )
    if (best < 9) scored.push([best, o])
  }
  return scored
    .sort((a, b) => a[0] - b[0])
    .slice(0, limit)
    .map(([, o]) => o)
}

const field =
  'w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-accent-500 focus:outline-none focus:ring-2 focus:ring-accent-500/20 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100'

function Listbox({
  id,
  options,
  active,
  selected,
  onPick,
  onHover,
  footer
}: {
  id: string
  options: Option[]
  active: number
  selected?: string
  onPick: (o: Option) => void
  onHover: (i: number) => void
  footer?: ReactNode
}) {
  const ref = useRef<HTMLUListElement>(null)
  useEffect(() => {
    ref.current
      ?.querySelector<HTMLElement>(`[data-index="${active}"]`)
      ?.scrollIntoView({ block: 'nearest' })
  }, [active])
  return (
    <div className="absolute top-full right-0 left-0 z-30 mt-1 overflow-hidden rounded-lg border border-slate-200 bg-white shadow-lg dark:border-slate-700 dark:bg-slate-900">
      <ul ref={ref} id={id} role="listbox" className="max-h-64 overflow-y-auto py-1">
        {options.map((o, i) => (
          <li
            key={o.value}
            id={`${id}-${i}`}
            data-index={i}
            role="option"
            aria-selected={o.value === selected}
            className={cn(
              'flex cursor-pointer items-center gap-2 px-3 py-1.5 text-sm',
              i === active && 'bg-slate-100 dark:bg-slate-800'
            )}
            onMouseDown={(e) => {
              e.preventDefault()
              onPick(o)
            }}
            onMouseEnter={() => onHover(i)}
          >
            <span className="min-w-0 flex-1 truncate">{o.label}</span>
            {o.hint && <span className="text-xs text-slate-500 dark:text-slate-400">{o.hint}</span>}
            {o.value === selected && <Check className="size-3.5 text-accent-600" aria-hidden />}
          </li>
        ))}
      </ul>
      {footer}
    </div>
  )
}

/**
 * Searchable single choice. Typing filters the list; Enter or a click picks.
 * With allowCustom, text that matches no option is kept as typed.
 */
export function Combobox({
  value,
  onChange,
  options,
  placeholder,
  allowCustom = false,
  className,
  inputClassName,
  ariaLabel,
  display
}: {
  value: string
  onChange: (value: string, option?: Option) => void
  options: Option[]
  placeholder?: string
  allowCustom?: boolean
  className?: string
  inputClassName?: string
  ariaLabel?: string
  /** Text shown in the closed box; defaults to the option's label or the raw value. */
  display?: (value: string) => string
}) {
  const { t } = useTranslation()
  const id = useId()
  const current = options.find((o) => o.value === value)
  const shown = display ? display(value) : (current?.label ?? value)
  const [draft, setDraft] = useState<string | null>(null)
  // True once the user types after focusing, so the list filters by the text.
  const [filtering, setFiltering] = useState(false)
  const open = draft !== null
  const text = draft ?? shown
  const [active, setActive] = useState(0)
  const typed = open && filtering
  const setOpen = (o: boolean): void => setDraft(o ? (draft ?? shown) : null)
  const setText = (v: string): void => setDraft(v)
  const list = useMemo(() => filterOptions(options, typed ? text : ''), [options, text, typed])

  const pick = (o: Option): void => {
    onChange(o.value, o)
    setDraft(null)
    setFiltering(false)
  }
  const commit = (): void => {
    setDraft(null)
    setFiltering(false)
    if (!typed) return
    const exact = options.find((o) => fold(o.label) === fold(text) || fold(o.value) === fold(text))
    if (exact) pick(exact)
    else if (allowCustom) onChange(text.trim())
  }

  return (
    <div className={cn('relative', className)}>
      <input
        role="combobox"
        aria-expanded={open}
        aria-controls={`${id}-list`}
        aria-autocomplete="list"
        aria-activedescendant={open && list[active] ? `${id}-list-${active}` : undefined}
        aria-label={ariaLabel}
        className={cn(field, 'h-9 pr-8', inputClassName)}
        placeholder={placeholder}
        value={text}
        onFocus={(e) => {
          setDraft(shown)
          setActive(0)
          e.currentTarget.select()
        }}
        onChange={(e) => {
          setText(e.target.value)
          setFiltering(true)
          setActive(0)
          // Free text counts right away, so buttons that need a value enable while typing.
          if (allowCustom) onChange(e.target.value)
        }}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') {
            e.preventDefault()
            setOpen(true)
            setActive((a) => Math.min(a + 1, list.length - 1))
          } else if (e.key === 'ArrowUp') {
            e.preventDefault()
            setActive((a) => Math.max(a - 1, 0))
          } else if (e.key === 'Enter') {
            e.preventDefault()
            if (open && list[active] && (typed || !allowCustom)) pick(list[active]!)
            else commit()
          } else if (e.key === 'Escape') {
            setDraft(null)
            setFiltering(false)
          }
        }}
      />
      <ChevronDown
        className="pointer-events-none absolute top-1/2 right-2.5 size-4 -translate-y-1/2 text-slate-400"
        aria-hidden
      />
      {open && (list.length > 0 || (allowCustom && typed && text.trim())) && (
        <Listbox
          id={`${id}-list`}
          options={list}
          active={active}
          selected={value}
          onPick={pick}
          onHover={setActive}
          footer={
            allowCustom &&
            typed &&
            text.trim() &&
            !list.some((o) => fold(o.label) === fold(text)) ? (
              <p className="border-t border-slate-100 px-3 py-1.5 text-xs text-slate-500 dark:border-slate-800">
                {t('picker.custom', { text: text.trim() })}
              </p>
            ) : undefined
          }
        />
      )}
    </div>
  )
}

/** Several values with suggestions; free text allowed unless suggestionsOnly. */
export function TagPicker({
  value,
  onChange,
  suggestions = [],
  placeholder,
  ariaLabel
}: {
  value: string[]
  onChange: (v: string[]) => void
  suggestions?: Option[]
  placeholder?: string
  ariaLabel?: string
}) {
  const id = useId()
  const [text, setText] = useState('')
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(-1)
  const list = useMemo(
    () =>
      filterOptions(
        suggestions.filter((o) => !value.some((v) => fold(v) === fold(o.value))),
        text,
        30
      ),
    [suggestions, text, value]
  )
  const add = (v: string): void => {
    const s = v.trim()
    if (s && !value.some((x) => fold(x) === fold(s))) onChange([...value, s])
    setText('')
    setActive(-1)
  }
  return (
    <div className="relative">
      <div className="flex min-h-9 flex-wrap items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2 py-1.5 focus-within:border-accent-500 focus-within:ring-2 focus-within:ring-accent-500/20 dark:border-slate-700 dark:bg-slate-950">
        {value.map((v) => (
          <span
            key={v}
            className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-2 py-0.5 text-xs dark:bg-slate-800"
          >
            {suggestions.find((o) => o.value === v)?.label ?? v}
            <button
              type="button"
              aria-label={`× ${v}`}
              className="text-slate-500 hover:text-slate-900 dark:hover:text-slate-100"
              onClick={() => onChange(value.filter((x) => x !== v))}
            >
              <X className="size-3" aria-hidden />
            </button>
          </span>
        ))}
        <input
          role="combobox"
          aria-expanded={open && list.length > 0}
          aria-controls={`${id}-list`}
          aria-label={ariaLabel}
          aria-activedescendant={active >= 0 ? `${id}-list-${active}` : undefined}
          className="min-w-24 flex-1 bg-transparent text-sm outline-none placeholder:text-slate-400"
          placeholder={placeholder}
          value={text}
          onFocus={() => setOpen(true)}
          onChange={(e) => {
            setText(e.target.value)
            setOpen(true)
            setActive(e.target.value ? 0 : -1)
          }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') {
              e.preventDefault()
              setOpen(true)
              setActive((a) => Math.min(a + 1, list.length - 1))
            } else if (e.key === 'ArrowUp') {
              e.preventDefault()
              setActive((a) => Math.max(a - 1, -1))
            } else if (e.key === 'Enter' || e.key === ',') {
              if (!text.trim() && active < 0) return
              e.preventDefault()
              const o = active >= 0 ? list[active] : undefined
              add(o ? o.value : text)
            } else if (e.key === 'Backspace' && !text && value.length) {
              onChange(value.slice(0, -1))
            } else if (e.key === 'Escape') {
              setOpen(false)
            }
          }}
          onBlur={() => {
            setOpen(false)
            if (text.trim()) add(text)
          }}
        />
      </div>
      {open && list.length > 0 && (
        <Listbox
          id={`${id}-list`}
          options={list}
          active={active}
          onPick={(o) => add(o.value)}
          onHover={setActive}
        />
      )}
    </div>
  )
}

// ---- countries and phone numbers ----

export function useCountryOptions(withDialCode = false): Option[] {
  const { i18n } = useTranslation()
  return useMemo(() => {
    const names = new Intl.DisplayNames([i18n.language], { type: 'region' })
    const en = new Intl.DisplayNames(['en'], { type: 'region' })
    const local = new Intl.DisplayNames(['fr', 'it'], { type: 'region' })
    return getCountries()
      .map((c) => {
        const dial = `+${getCountryCallingCode(c)}`
        return {
          value: c,
          label: names.of(c) ?? c,
          hint: withDialCode ? dial : undefined,
          keywords: [c, en.of(c) ?? '', local.of(c) ?? '', dial, dial.slice(1)]
        }
      })
      .sort((a, b) => a.label.localeCompare(b.label, i18n.language))
  }, [i18n.language, withDialCode])
}

/**
 * Country stored by its English name (what forms and the model expect), picked
 * from a searchable list in the UI language.
 */
export function CountryPicker({
  value,
  onChange,
  placeholder,
  ariaLabel
}: {
  value: string
  onChange: (name: string, code?: string) => void
  placeholder?: string
  ariaLabel?: string
}) {
  const options = useCountryOptions()
  const en = useMemo(() => new Intl.DisplayNames(['en'], { type: 'region' }), [])
  const code = countryCodeFor(value, options)
  return (
    <Combobox
      value={code ?? value}
      options={options}
      allowCustom
      placeholder={placeholder}
      ariaLabel={ariaLabel}
      onChange={(v, o) => (o ? onChange(en.of(o.value) ?? o.label, o.value) : onChange(v))}
    />
  )
}

/** ISO code for a stored country name or code, in any language we list. */
export function countryCodeFor(value: string, options: Option[]): string | undefined {
  const v = fold(value)
  if (!v) return undefined
  return options.find(
    (o) => fold(o.value) === v || o.keywords?.some((k) => fold(k) === v) || fold(o.label) === v
  )?.value
}

/** Phone number with a searchable country code ("Italy +39") and live formatting. */
export function PhoneInput({
  value,
  onChange,
  defaultCountry
}: {
  value: string
  onChange: (v: string) => void
  /** ISO code used when the number has no country code yet. */
  defaultCountry?: string
}) {
  const { t } = useTranslation()
  const options = useCountryOptions(true)
  const parsed = value ? parsePhoneNumberFromString(value) : undefined
  const [picked, setCountry] = useState<string | null>(null)
  const country =
    parsed?.country ??
    picked ??
    (defaultCountry && options.some((o) => o.value === defaultCountry) ? defaultCountry : 'IT')
  const dial = `+${getCountryCallingCode(country as CountryCode)}`
  const fromValue = (): string =>
    parsed ? parsed.formatNational() : value.replace(/^\+\d+\s*/, '')
  const [draft, setDraft] = useState<string | null>(null)
  const local = draft ?? fromValue()
  // Stored in international form ("+39 333 123 4567") so forms in any country read it.
  const save = (text: string, cc = country): void => {
    const clean = text.replace(/[^\d\s().-]/g, '')
    if (!clean.trim()) return onChange('')
    const p = parsePhoneNumberFromString(clean, cc as CountryCode)
    onChange(
      p?.isPossible()
        ? p.formatInternational()
        : `+${getCountryCallingCode(cc as CountryCode)} ${new AsYouType(cc as CountryCode).input(clean)}`
    )
  }
  const valid = !value || parsePhoneNumberFromString(value)?.isPossible()
  return (
    <div>
      <div className="flex gap-2">
        <Combobox
          className="w-36 shrink-0"
          value={country}
          options={options}
          ariaLabel={t('picker.dialCode')}
          display={(c) => `${c} +${getCountryCallingCode(c as CountryCode)}`}
          onChange={(c) => {
            setCountry(c)
            if (local.trim()) save(local, c)
          }}
        />
        <input
          type="tel"
          aria-label={t('picker.phoneNumber')}
          inputMode="tel"
          autoComplete="tel-national"
          className={cn(field, 'h-9 flex-1')}
          placeholder={t('picker.phonePlaceholder')}
          value={local}
          onFocus={() => setDraft(fromValue())}
          onBlur={() => setDraft(null)}
          onChange={(e) => {
            setDraft(e.target.value)
            save(e.target.value)
          }}
        />
      </div>
      {!valid && (
        <p className="mt-1 text-xs text-amber-700 dark:text-amber-400">
          {t('picker.phoneCheck', { dial })}
        </p>
      )}
    </div>
  )
}
