/// <reference lib="dom" />
/**
 * Form filling script injected into ATS pages. It must be self-contained:
 * it is serialized with Function.prototype.toString and run in the page.
 */
export interface FillValues {
  firstName: string
  lastName: string
  fullName: string
  email: string
  phone: string
  city: string
  linkedin: string
  github: string
  website: string
  coverLetter: string
  answers: { question: string; answer: string }[]
}

export interface FillReport {
  filled: string[]
  requiredEmpty: string[]
  fileInputs: string[]
  hasCaptcha: boolean
  submitSelector: string | null
}

export function fillForm(v: FillValues): FillReport {
  const filled: string[] = []
  const norm = (s: string | null | undefined): string =>
    (s ?? '').toLowerCase().replace(/\s+/g, ' ').trim()
  const labelOf = (el: HTMLElement): string => {
    const id = el.getAttribute('id')
    const byFor = id ? document.querySelector(`label[for="${CSS.escape(id)}"]`) : null
    const wrap = el.closest(
      'label, .field, .application-question, .form-group, [class*="question"], li'
    )
    return norm(
      [
        byFor?.textContent,
        el.getAttribute('aria-label'),
        el.getAttribute('placeholder'),
        el.getAttribute('name'),
        el.getAttribute('autocomplete'),
        wrap?.querySelector('label, .application-label, legend')?.textContent ?? ''
      ]
        .filter(Boolean)
        .join(' ')
    )
  }
  const setValue = (el: HTMLInputElement | HTMLTextAreaElement, value: string): void => {
    const proto =
      el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype
    Object.getOwnPropertyDescriptor(proto, 'value')?.set?.call(el, value)
    el.dispatchEvent(new Event('input', { bubbles: true }))
    el.dispatchEvent(new Event('change', { bubbles: true }))
    el.dispatchEvent(new Event('blur', { bubbles: true }))
  }
  const rules: [RegExp, string, string][] = [
    [/first.?name|given.?name|prénom|nome(?!.*cognome)/, v.firstName, 'firstName'],
    [/last.?name|family.?name|surname|nom de famille|cognome/, v.lastName, 'lastName'],
    [/^(full )?name\b|full.?name|nom complet|nome e cognome|\bname\b/, v.fullName, 'fullName'],
    [/e-?mail/, v.email, 'email'],
    [/phone|téléphone|telefono|mobile/, v.phone, 'phone'],
    [/linkedin/, v.linkedin, 'linkedin'],
    [/github/, v.github, 'github'],
    [/website|portfolio|site web|personal site/, v.website, 'website'],
    [/city|location|ville|città|current location/, v.city, 'city']
  ]
  const inputs = Array.from(
    document.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('input, textarea')
  ).filter(
    (el) =>
      !el.disabled &&
      el.type !== 'hidden' &&
      el.type !== 'file' &&
      el.type !== 'checkbox' &&
      el.type !== 'radio' &&
      el.type !== 'submit'
  )
  for (const el of inputs) {
    if (el.value) continue
    const label = labelOf(el)
    if (
      el instanceof HTMLTextAreaElement &&
      /cover|lettre|motivazion|additional information|comments|message/.test(label)
    ) {
      if (v.coverLetter) {
        setValue(el, v.coverLetter)
        filled.push('coverLetter')
      }
      continue
    }
    const rule = rules.find(([re, val]) => val && re.test(label))
    if (rule) {
      setValue(el, rule[1])
      filled.push(rule[2])
      continue
    }
    const answer = v.answers.find(
      (a) =>
        a.answer && norm(a.question).length > 8 && label.includes(norm(a.question).slice(0, 40))
    )
    if (answer) {
      setValue(el, answer.answer)
      filled.push(`answer:${answer.question}`)
    }
  }
  const requiredEmpty = Array.from(
    document.querySelectorAll<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>(
      'input[required], textarea[required], select[required], [aria-required="true"]'
    )
  )
    .filter(
      (el) =>
        (el as HTMLInputElement).type !== 'file' &&
        (el as HTMLInputElement).type !== 'hidden' &&
        !(el as HTMLInputElement).value
    )
    .map((el) => labelOf(el as HTMLElement).slice(0, 80))
  const fileInputs = Array.from(
    document.querySelectorAll<HTMLInputElement>('input[type=file]')
  ).map((el, i) => {
    const label = labelOf(el)
    if (!el.id) el.id = `jf-file-${i}`
    return `${el.id}|${/cover|lettre|motivazion/.test(label) ? 'letter' : 'resume'}`
  })
  const hasCaptcha = !!document.querySelector(
    'iframe[src*="recaptcha"]:not([src*="invisible"]), iframe[src*="hcaptcha"], .h-captcha, .g-recaptcha:not([data-size="invisible"])'
  )
  const submit = document.querySelector<HTMLElement>(
    '#submit_app, #btn-submit, button[type=submit], input[type=submit]'
  )
  if (submit && !submit.id) submit.id = 'jf-submit'
  return {
    filled,
    requiredEmpty,
    fileInputs,
    hasCaptcha,
    submitSelector: submit ? `#${CSS.escape(submit.id)}` : null
  }
}

export function fillScript(values: FillValues): string {
  return `(${fillForm.toString()})(${JSON.stringify(values)})`
}
