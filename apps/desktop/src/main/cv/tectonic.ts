import { execFile } from 'node:child_process'
import { createWriteStream, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { pipeline } from 'node:stream/promises'
import { Readable } from 'node:stream'
import { promisify } from 'node:util'

const run = promisify(execFile)
export const TECTONIC_VERSION = '0.17.0'

function assetName(): string {
  const v = TECTONIC_VERSION
  if (process.platform === 'win32') return `tectonic-${v}-x86_64-pc-windows-msvc.zip`
  if (process.platform === 'darwin') {
    return `tectonic-${v}-${process.arch === 'arm64' ? 'aarch64' : 'x86_64'}-apple-darwin.tar.gz`
  }
  return `tectonic-${v}-${process.arch === 'arm64' ? 'aarch64' : 'x86_64'}-unknown-linux-musl.tar.gz`
}

export function tectonicPath(toolsDir: string): string {
  return join(toolsDir, 'tectonic', process.platform === 'win32' ? 'tectonic.exe' : 'tectonic')
}

/** Downloads Tectonic from its official GitHub release on first use. */
export async function ensureTectonic(toolsDir: string): Promise<string> {
  // End-to-end tests run offline and use the HTML fallback instead.
  if (process.env.JF_DISABLE_LATEX) throw new Error('LaTeX is disabled (JF_DISABLE_LATEX)')
  const bin = tectonicPath(toolsDir)
  if (existsSync(bin)) return bin
  const dir = join(toolsDir, 'tectonic')
  mkdirSync(dir, { recursive: true })
  const name = assetName()
  const url = `https://github.com/tectonic-typesetting/tectonic/releases/download/tectonic%40${TECTONIC_VERSION}/${name}`
  const res = await fetch(url)
  if (!res.ok || !res.body) throw new Error(`Could not download the LaTeX engine (${res.status})`)
  const archive = join(dir, name)
  await pipeline(Readable.fromWeb(res.body as never), createWriteStream(archive))
  // bsdtar ships with macOS and Windows 10+, and extracts both .tar.gz and .zip.
  // Full path on Windows: a Git for Windows GNU tar earlier on PATH cannot read .zip.
  const tar =
    process.platform === 'win32'
      ? join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'tar.exe')
      : 'tar'
  await run(tar, ['-xf', archive, '-C', dir])
  if (!existsSync(bin))
    throw new Error('The LaTeX engine archive did not contain the expected program')
  return bin
}

export interface CompileResult {
  pdfPath: string
  pages: number
  log: string
}

/** Real page count: Tectonic packs page objects into compressed streams, so a text scan finds none. */
export async function countPdfPages(pdf: Buffer): Promise<number> {
  const { getDocumentProxy } = await import('unpdf')
  return (await getDocumentProxy(new Uint8Array(pdf))).numPages
}

/** Compiles LaTeX source to PDF. The first run downloads TeX packages once. */
export async function compileLatex(
  toolsDir: string,
  workDir: string,
  baseName: string,
  source: string
): Promise<CompileResult> {
  const bin = await ensureTectonic(toolsDir)
  mkdirSync(workDir, { recursive: true })
  const tex = join(workDir, `${baseName}.tex`)
  writeFileSync(tex, source)
  try {
    const { stdout, stderr } = await run(bin, ['--outdir', workDir, '--chatter', 'minimal', tex], {
      timeout: 180_000,
      maxBuffer: 10 * 1024 * 1024
    })
    const pdfPath = join(workDir, `${baseName}.pdf`)
    return {
      pdfPath,
      pages: await countPdfPages(readFileSync(pdfPath)),
      log: `${stdout}\n${stderr}`
    }
  } catch (err) {
    const e = err as { stderr?: string; message: string }
    throw new Error(`LaTeX failed to compile: ${(e.stderr ?? e.message).slice(-1500)}`, {
      cause: err
    })
  }
}
