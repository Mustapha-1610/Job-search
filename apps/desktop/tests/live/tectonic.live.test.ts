import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { applyLatexEdits } from '../../src/main/cv/latex'
import { compileLatex } from '../../src/main/cv/tectonic'

/**
 * Spec Phase 3: both fixture LaTeX CVs compile with Tectonic, compile again with
 * no network once the packages are cached, and round-trip with no edits to the
 * same PDF text. Run with JF_TECTONIC=1 (CI does, on Linux).
 */
const fixtures = join(__dirname, '../fixtures/cv')
const tools = mkdtempSync(join(tmpdir(), 'jf-tools-'))

async function pdfText(path: string): Promise<string> {
  const { extractText, getDocumentProxy } = await import('unpdf')
  const { text } = await extractText(await getDocumentProxy(new Uint8Array(readFileSync(path))), {
    mergePages: true
  })
  return text
}

describe.runIf(process.env.JF_TECTONIC)('Tectonic', () => {
  for (const name of ['swe', 'support']) {
    it(
      `compiles the ${name} CV, offline the second time, and round-trips`,
      { timeout: 600_000 },
      async () => {
        const source = readFileSync(join(fixtures, `${name}.tex`), 'utf8')
        const work = mkdtempSync(join(tmpdir(), `jf-${name}-`))
        const first = await compileLatex(tools, work, 'base', source)
        expect(first.pages).toBeGreaterThanOrEqual(1)

        // Second run with every proxy pointing nowhere: only the package cache can help.
        const saved = { ...process.env }
        Object.assign(process.env, {
          HTTPS_PROXY: 'http://127.0.0.1:9',
          HTTP_PROXY: 'http://127.0.0.1:9',
          https_proxy: 'http://127.0.0.1:9',
          http_proxy: 'http://127.0.0.1:9'
        })
        try {
          const again = await compileLatex(tools, work, 'roundtrip', applyLatexEdits(source, []))
          expect(again.pages).toBe(first.pages)
          expect(await pdfText(again.pdfPath)).toBe(await pdfText(first.pdfPath))
        } finally {
          process.env = saved
        }
      }
    )
  }
})
