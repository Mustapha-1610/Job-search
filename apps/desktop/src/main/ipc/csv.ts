import type { ApplicationWithJob } from '@shared/types'

const cell = (v: string | number | null | undefined): string => {
  let s = String(v ?? '')
  // Job data comes from the web: a title like "=HYPERLINK(...)" must not run as
  // a formula when the file is opened in Excel, Numbers or LibreOffice.
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`
  return /[",\r\n;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

/** CSV with a UTF-8 BOM so Excel and Numbers open accents correctly. */
export function applicationsCsv(apps: ApplicationWithJob[]): string {
  const header = [
    'Date',
    'Company',
    'Job title',
    'Country',
    'City',
    'Status',
    'Apply mode',
    'Job link',
    'CV file',
    'Cover letter file',
    'Notes'
  ]
  const rows = apps.map((a) => [
    (a.submittedAt ?? a.createdAt).slice(0, 10),
    a.job.company,
    a.job.title,
    a.job.country,
    a.job.city,
    a.status,
    a.applyMode,
    a.job.url,
    a.pdfPath,
    a.coverLetterPdfPath,
    a.notes
  ])
  return '﻿' + [header, ...rows].map((r) => r.map(cell).join(',')).join('\r\n') + '\r\n'
}
