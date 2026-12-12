import { BrowserWindow } from 'electron'
import { writeFileSync } from 'node:fs'
import { fillScript, type FillReport, type FillValues } from './filler'

export interface SubmitResult {
  submitted: boolean
  report: FillReport
  reason: string
  screenshotPath: string
}

const wait = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))

async function setFiles(
  win: BrowserWindow,
  report: FillReport,
  files: { resume: string; letter: string }
): Promise<void> {
  const dbg = win.webContents.debugger
  if (!dbg.isAttached()) dbg.attach('1.3')
  const { root } = (await dbg.sendCommand('DOM.getDocument', { depth: -1 })) as {
    root: { nodeId: number }
  }
  for (const entry of report.fileInputs) {
    const [id, kind] = entry.split('|') as [string, 'resume' | 'letter']
    const file = kind === 'letter' ? files.letter : files.resume
    if (!file) continue
    const { nodeId } = (await dbg.sendCommand('DOM.querySelector', {
      nodeId: root.nodeId,
      selector: `#${id}`
    })) as { nodeId: number }
    if (nodeId) await dbg.sendCommand('DOM.setFileInputFiles', { nodeId, files: [file] })
  }
}

/**
 * Opens the application page in an app window and prefills it. With
 * `submit`, also clicks Submit when nothing blocks it (no CAPTCHA, no empty
 * required fields). Otherwise the window stays open for the user to finish.
 */
export async function openAndFill(opts: {
  url: string
  values: FillValues
  files: { resume: string; letter: string }
  submit: boolean
  screenshotPath: string
  title: string
}): Promise<SubmitResult> {
  const win = new BrowserWindow({
    width: 1100,
    height: 860,
    show: true,
    title: opts.title,
    webPreferences: {
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      partition: 'persist:apply'
    }
  })
  await win.loadURL(opts.url)
  await wait(2500)
  // Some ATS pages show the form behind an "Apply" button.
  await win.webContents.executeJavaScript(
    `(() => { const b = Array.from(document.querySelectorAll('a,button')).find(e => /^(apply|apply for this job|postuler|candidati)/i.test((e.textContent||'').trim()) && !document.querySelector('input[type=email]')); if (b) b.click(); })()`
  )
  await wait(1500)
  const report = (await win.webContents.executeJavaScript(fillScript(opts.values))) as FillReport
  try {
    await setFiles(win, report, opts.files)
  } catch {
    // File upload is best effort; the user can attach files in the window.
  }
  const blockers: string[] = []
  if (report.hasCaptcha) blockers.push('captcha')
  if (report.requiredEmpty.length > 0) blockers.push(`required:${report.requiredEmpty.length}`)
  if (!report.submitSelector) blockers.push('nosubmit')
  if (!opts.submit || blockers.length > 0) {
    return { submitted: false, report, reason: blockers.join(','), screenshotPath: '' }
  }
  const before = win.webContents.getURL()
  await win.webContents.executeJavaScript(
    `document.querySelector(${JSON.stringify(report.submitSelector)}).click()`
  )
  let confirmed = false
  for (let i = 0; i < 20 && !confirmed; i++) {
    await wait(1000)
    const text = (await win.webContents
      .executeJavaScript('document.body.innerText.slice(0, 4000)')
      .catch(() => '')) as string
    confirmed =
      win.webContents.getURL() !== before &&
      /thank|merci|grazie|received|submitted|confirmation/i.test(text + win.webContents.getURL())
    confirmed ||=
      /application (has been )?(submitted|received)|thank you for (applying|your application)|candidature (a été )?envoyée|candidatura (è stata )?inviata/i.test(
        text
      )
  }
  if (confirmed) {
    const image = await win.webContents.capturePage()
    writeFileSync(opts.screenshotPath, image.toPNG())
    win.close()
    return { submitted: true, report, reason: '', screenshotPath: opts.screenshotPath }
  }
  return { submitted: false, report, reason: 'noconfirm', screenshotPath: '' }
}
