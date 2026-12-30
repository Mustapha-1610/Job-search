# CLAUDE.md: Job Finder (working name)

A desktop app for Windows and macOS that finds jobs on many platforms, ranks them
against the user's profile with an AI model the user chooses (their own Claude
plan, a local model or an API key). Applying from the app (tailored CV, cover
letter, form filling) exists but is off by default since Dec 2026: the owner uses
the app to search only, on one computer (see "Implementation notes (Claude engine)").

The app ships the UI, the prompts and the features. The intelligence comes from
the user's own model. We never host a model and never see user data.

This file is the source of truth for scope and build order. Build phase by phase.
Do not start a phase until the previous phase's acceptance criteria pass.

---

## 1. Product rules (never break these)

1. **Local first.** All user data (profile, CVs, jobs, applications, API keys)
   stays on the user's machine. API keys live in the OS keychain, never in plain
   files or the database.
2. **Bring your own model.** The default is the user's own Claude plan through their
   installed Claude Code program. Every AI feature except the web research source must
   also work with any other configured provider: a local server (Ollama, LM Studio, llama.cpp) or a hosted API key
   (OpenAI, Anthropic, Google Gemini, Moonshot/Kimi, DeepSeek, Mistral, xAI,
   OpenRouter, or any OpenAI-compatible endpoint).
3. **One model does everything.** Ranking, extraction and writing (EN/FR/IT and
   other languages) use the same configured model. An optional "second model for
   writing" setting may be added later, but nothing may require it.
4. **Lazy generation.** Never generate a cover letter or tailored CV during
   search. Generate only after the user clicks Apply (or Apply to all).
5. **Review setting decides approval.** Settings has one checkbox, "Review each
   application before it is sent", **on by default**. On: every tailored CV and
   cover letter opens in a review screen and nothing is sent until the user
   approves it. Off: the app tailors, checks and submits without asking. Even
   when it is off, a job is moved to review instead of sent if any automatic
   check in section 7.5 fails.
6. **Never invent facts.** Tailored CVs and cover letters may reorder, shorten,
   reword and emphasise what is in the user's CV and profile. They may never
   add an employer, title, date, degree, skill, tool, number or result that is
   not in the source. This is enforced in code (7.5), not only in the prompt.
7. **Humanizer on all generated prose.** Every CV bullet, summary, cover letter
   and form answer the app writes goes through the humanizer rules (7.4), with
   any model.
8. **Never apply twice.** A job the user already applied to cannot be applied to
   again without an explicit override.
9. **No keys for job sources.** Job search must work with zero sign-ups or
   API keys. (The only key a user may enter is for their own AI model, and only
   if they choose a hosted model.)
10. **Respect platform rules.** No automated applying on platforms whose terms
   forbid it (LinkedIn, Indeed at minimum). No scraping of sites that forbid it.
   Those platforms are "Manual" only (see 4.3). Finding their ads through a search
   engine's index (Claude's web search) and reading what the user pastes is allowed;
   opening, logging in to or crawling them from the app is not. No CAPTCHA solving, no bot-check
   evasion.
11. **Honest capability labels.** Every job shows exactly one apply badge
   (Auto, Assisted, Manual). Never show Auto if we are not sure we can submit.

---

## 2. Tech stack

| Area | Choice | Why |
|---|---|---|
| Desktop shell | **Electron** (latest stable) + electron-builder | Node in-process runs Playwright, the AI SDK and SQLite in one language. Installer size is irrelevant next to a multi-GB local model. |
| UI | React + TypeScript + Vite, Tailwind CSS, shadcn/ui (Radix), lucide icons | Web-quality, accessible, consistent components. |
| State / data fetching | TanStack Query + Zustand | |
| Database | SQLite via better-sqlite3 + Drizzle ORM (migrations checked in) | Single local file, fast, no server. |
| AI layer | **Vercel AI SDK** (`ai` package) with official providers (`@ai-sdk/openai`, `@ai-sdk/anthropic`, `@ai-sdk/google`, `@ai-sdk/moonshotai`, `@ai-sdk/deepseek`, `@ai-sdk/mistral`, `@ai-sdk/xai`) and `@ai-sdk/openai-compatible` for local servers and anything else | One interface (`generateText`, `generateObject` with Zod schemas, streaming) across all providers. |
| Browser automation | Playwright (bundled Chromium, persistent profile per user) | Form filling on company ATS pages. |
| HTML parsing | cheerio; JSON-LD `JobPosting` extraction | |
| i18n | i18next + react-i18next. UI languages: English, French (Italian later) | |
| Secrets | keytar or Electron `safeStorage` | |
| CV input | LaTeX (.tex), PDF, DOCX |
| LaTeX to PDF | **Tectonic** (self-contained TeX engine, bundled per OS; downloads needed packages once, then works offline from its cache) |
| PDF/DOCX output | LaTeX CVs stay LaTeX and compile with Tectonic. PDF/DOCX CVs are rebuilt from a built-in LaTeX template. Cover letters: PDF from a LaTeX letter template matching the CV font, plus plain text for paste fields |
| Humanizer | `blader/humanizer` SKILL.md (MIT) vendored in `prompts/humanizer/` with its licence and attribution | |
| Tests | Vitest (unit), Playwright Test (E2E against the built app and against recorded fixture pages) | |
| Lint/format | ESLint + Prettier, `tsc --noEmit` in CI | |
| CI/CD | GitHub Actions: lint, typecheck, test, build Win (NSIS) + macOS (dmg, universal) on tag | |

Process layout: **main** process owns DB, keychain, AI calls, connectors and
Playwright. **Renderer** is UI only and talks to main through a typed IPC bridge
(`contextIsolation: true`, no `nodeIntegration`).

Proposed folders:

```
apps/desktop/
  src/main/            # Electron main: ipc/, db/, ai/, connectors/, apply/, platform-check/
  src/preload/         # typed IPC bridge
  src/renderer/        # React app: routes/, components/, features/, i18n/
  src/shared/          # types + Zod schemas shared by main and renderer
  prompts/             # versioned prompt templates (rank, extract, cv-review, tailor-cv, cover-letter, form-answer, humanize)
  prompts/humanizer/   # vendored humanizer SKILL.md + compact rule cards + per-language word lists
  src/main/writing/    # CV parser, tailoring, letter writer, humanizer linter, fact guard, LaTeX compile
  tests/fixtures/      # recorded job pages and API responses
```

---

## 3. AI provider layer

### 3.1 Do we need an adapter per API key?
No hand-written adapter per key. The AI SDK already normalizes providers. We keep
a **provider preset table**: id, display name, SDK package, default base URL,
whether a key is needed, and suggested models. Adding a new provider is a new row,
not new code, as long as it is OpenAI-compatible.

```ts
type ProviderPreset = {
  id: 'ollama'|'lmstudio'|'llamacpp'|'openai'|'anthropic'|'google'|'moonshot'
      |'deepseek'|'mistral'|'xai'|'openrouter'|'custom-openai-compatible';
  kind: 'local'|'hosted';
  sdk: 'openai'|'anthropic'|'google'|'moonshotai'|'deepseek'|'mistral'|'xai'|'openai-compatible';
  defaultBaseUrl?: string;   // e.g. http://localhost:11434/v1, http://localhost:1234/v1, http://localhost:8080/v1
  needsKey: boolean;
};
```

### 3.2 Requirements
- `getModel(settings)` returns an AI SDK `LanguageModel`. All features call
  through `ai/tasks/*.ts`, never a provider directly.
- All structured tasks (ranking, extraction, form answers) use `generateObject`
  with a Zod schema, plus a repair/retry step (max 2) for small local models that
  return invalid JSON.
- "Test connection" button: sends a tiny prompt, checks a JSON round-trip, shows
  latency and tokens/sec.
- Local discovery: probe the default ports of Ollama, LM Studio and llama.cpp
  and list their loaded models.
- Hardware hint (local only): read GPU VRAM and system RAM, show a recommended
  model tier (see 3.3). It is a hint, never a block.
- Concurrency limit per provider (local default 1, hosted default 4) and a
  token/cost counter for hosted providers.
- Prompts are versioned files in `prompts/`, with the output language passed as
  a variable. Prompt changes require a fixture test update.

### 3.3 Recommended local models (shown in onboarding)
| Machine | Suggestion |
|---|---|
| 8 GB GPU + 32 GB RAM (e.g. RTX 4070 laptop) | Gemma 4 26B A4B, Q4_K_M (~17 GB, split GPU/RAM) |
| 8 to 12 GB GPU + 16 GB RAM | Gemma 4 12B, Q4 |
| No dedicated GPU / 8 to 16 GB RAM | Gemma 4 E4B, or use an API key |
| Big machines (24 GB+ VRAM or 64 GB RAM) | User's choice; larger Qwen/Gemma models |

Re-check this table before each release; local models change monthly.

---

## 4. Job sources

### 4.1 Connector interface
```ts
interface SourceConnector {
  id: string; name: string; homepage: string;
  regions: CountryCode[] | 'global';
  capabilities: { search: boolean; applyMode: 'auto'|'assisted'|'manual' };
  search(q: SearchQuery, signal: AbortSignal): AsyncIterable<RawJob>;
  normalize(raw: RawJob): Job;           // common Job shape
}
```
Each connector has fixture tests with recorded responses. Rate limits and polite
delays are per connector. A failing connector never breaks a search; it shows a
warning on the results page.

### 4.2 Starting connectors: keyless only
Rule: **no source may need an API key or sign-up from the user.** The app must
work right after install. Every source below answers without a personal key
(checked Dec 2026). Before building each connector, record its terms in
`docs/sources/<id>.md`; drop it if the terms forbid our use.

**Europe-wide (EU/EEA + Switzerland, 31 countries)**
- **EURES** (European Commission job portal): public JSON endpoints used by the
  portal itself (`POST https://europa.eu/eures/api/jv-searchengine/public/jv-search/search`,
  detail at `/jv-searchengine/public/jv/id/{id}`), no auth. Covers Italy, France,
  Belgium and the rest of the EU via national employment services. Unofficial
  docs: github.com/rorar/EURES-API-Documentation. Rate limited (returns 401 when
  exceeded, wait ~60 s). Undocumented, so wrap it behind a health check.

**National public employment services (keyless or shared public key)**
- Germany: Bundesagentur für Arbeit Jobsuche API (fixed public client id
  `jobboerse-jobsuche`, same for everyone; see github.com/bundesAPI/jobsuche-api).
- Sweden: JobTech JobSearch (shared public key; JobTech dropped personal keys in 2022).
- Canada: Job Bank open data (bulk files on open.canada.ca).
- To verify: Norway (NAV), Switzerland (job-room), UK (Find a Job), Gulf
  government portals.

**Remote-job feeds (worldwide, remote only)**. All require a visible credit
and link back to the source on every job card:
- Remotive (`remotive.com/api/remote-jobs`; max 2 requests/min, 24 h delay,
  must not re-publish to other job sites)
- Himalayas (`himalayas.app/jobs/api`), Jobicy (`jobicy.com/api/v2/remote-jobs`),
  RemoteOK (`remoteok.com/api`), Working Nomads, We Work Remotely (RSS)
- Arbeitnow (`arbeitnow.com/api/job-board-api`, DE/EU): its licence may limit
  commercial use; get written OK before public release.

**Company ATS boards (public JSON, no auth; best source for Auto apply)**
Greenhouse (`boards-api.greenhouse.io/v1/boards/{token}/jobs`), Lever
(`api.lever.co/v0/postings/{slug}?mode=json`, EU: `api.eu.lever.co`), Ashby
(`api.ashbyhq.com/posting-api/job-board/{name}`), SmartRecruiters
(`api.smartrecruiters.com/v1/companies/{id}/postings`), Workable
(`apply.workable.com/api/v1/widget/accounts/{account}`), Recruitee
(`{company}.recruitee.com/api/offers/`), Personio
(`{company}.jobs.personio.de/xml`), Teamtailor (public career-site feeds).
Each needs a company slug, so we ship a **curated company list per country**
(`data/companies/<country>.json`: company, ATS, slug, sectors), updated with app
releases, and also learn slugs from apply links found in other sources.

**Any careers page:** schema.org `JobPosting` JSON-LD read from public pages the
user adds (Phase 10), respecting robots.txt.

**Manual-only (the app never opens or applies on them; ads are found only through
Claude's web search or the user's own paste):** LinkedIn,
Indeed, Glassdoor, and boards with no open feed whose terms forbid automation
(e.g. Bayt, GulfTalent, Naukrigulf in the Gulf; Tanitjobs, Keejob in Tunisia).
The user can paste a job URL from these; we open it in the app browser and build
the copy-paste pack.

**Region coverage at launch**
| Region | Main keyless sources |
|---|---|
| Italy, France, Belgium, rest of EU/EEA, CH | EURES + national services (DE, SE) + ATS company lists + remote feeds |
| UK | ATS company lists + remote feeds (Find a Job to verify) |
| USA, Canada | ATS company lists (Greenhouse/Lever/Ashby dominate tech) + Canada Job Bank + remote feeds |
| Gulf (QA, AE, SA, OM, KW, BH) | ATS company lists (SmartRecruiters, Workable, Greenhouse) + remote feeds; local boards Manual |
| Tunisia / North Africa | ATS company lists + remote feeds; local boards Manual |
| Remote worldwide | Remote feeds + ATS remote roles |

### 4.3 Apply modes (badge on every job)
- **Auto** (green): known ATS form we can fill and submit after approval.
- **Assisted** (amber): we open the page in the app's browser, prefill what we
  can, the user checks and clicks Submit.
- **Manual** (grey): we give a copy-paste pack (name, contact, answers, CV file,
  cover letter) and the link.

### 4.4 Region packs
A region pack is a list of connectors + company lists for a set of countries.
v1 packs: Europe (EU + UK, CH, NO), North America (US, CA), Gulf (QA, AE, SA,
OM, KW, BH), North Africa (TN, MA). The user can disable any source and add
their own (see Phase 10).

---

## 5. Data model (SQLite, first draft)
- `profile` (name, contacts, location, work permits, languages, links, salary expectations)
- `cv` (id, label, language, format: latex|pdf|docx, source text, parsed JSON, review JSON)
- `job_target` (id, label e.g. "Software engineer", keywords, seniority, cv_id)
- `source` (id, enabled, config, added_by_user)
- `search_run` (id, filters JSON, started_at, finished_at, status)
- `job` (id, source_id, source_job_id, url, apply_url, company, title, country,
  city, remote_type, employment_type, posted_at, salary_min/max/currency/period,
  description, ats_type, apply_mode, fingerprint UNIQUE)
- `job_score` (job_id, job_target_id, score 0-100, grade A-E, reasons JSON, model, prompt_version)
- `application` (id, job_id, cv_id, tailored_cv_tex, tailored_cv_pdf_path,
  cover_letter_text, cover_letter_pdf_path, check_results JSON, reviewed: bool,
  status: draft|needs_review|approved|submitted|failed|manual_done, submitted_at, notes)
- `settings` (review_before_send default true, ui_language, letter_tone, letter_length, ...)
- `saved_job` (job_id, saved_at)

**Duplicate key:** `fingerprint` = hash of (source + source_job_id) when present,
plus a secondary match on normalized (company, title, city) and on canonical
apply URL, so the same job from two sources is caught.

---

## 6. Build plan

### Phase 0: Repository and skeleton
- Electron + Vite + React + TS app that opens a window on Windows and macOS.
- Lint, typecheck, Vitest, Playwright Test wired in GitHub Actions.
- SQLite with Drizzle migrations; typed IPC bridge.
**Done when:** `npm run dev` opens the app on both OSes, CI is green, an IPC
round-trip test passes, a migration creates the DB.

### Phase 1: Design system, shell and languages
- Layout: left sidebar (Search, Results, Saved, Applications, Sources, Profile,
  Settings), top bar with search status.
- Theme: neutral palette (slate/zinc greys + one accent colour), light and dark,
  Inter font, 8px spacing grid, shadcn/ui components.
- i18n EN/FR with language switcher; no hardcoded UI strings.
**Done when:** every screen exists as a placeholder, switching language changes
all visible text, light/dark both pass WCAG AA contrast, a lint rule fails on
hardcoded strings.

### Phase 2: Connect a model (onboarding)
- Provider presets (3.1), key stored in keychain, local server discovery,
  Test connection, hardware hint with recommended tier.
- `ai/tasks` module with `generateObject` + retry.
**Done when:** the same smoke task returns valid JSON with Ollama, LM Studio,
OpenAI, Anthropic, Gemini and one custom OpenAI-compatible URL (mocked in CI,
real in a manual checklist); keys are never written to disk in plain text.

### Phase 3: Profile, CVs and job targets
- Profile screen, fully editable by the user at any time (no onboarding-only
  fields): name, email, phone, address, nationality, links, start date
  ("immediately" allowed), notice period and salary expectation (both optional,
  may be left empty; the letter and forms then omit them or answer "negotiable"
  / "immediately"), and **work authorization per country**:
  `can_work: full | student_part_time | remote_only | internship_only | none`,
  with an optional hours cap (e.g. student permit hours).
- A "Saved answers" list for recurring form questions (e.g. "Do you need
  sponsorship?"), editable; the AI proposes answers for new questions, which the
  user can save for reuse.
- Ranking and search use work authorization: jobs the user can't legally take
  (e.g. on-site full-time where they are `remote_only`) are hidden or marked,
  never silently applied to.
- Add CVs as LaTeX (paste or .tex file), PDF or DOCX. LaTeX is the preferred
  format: the app keeps the user's own layout and only edits content.
- LaTeX import: split the file into the preamble/layout (never edited) and a
  content map (sections, entries, dates, bullet items, skills lines) with source
  positions, so edits can be written back exactly. Compile with Tectonic and
  show the PDF preview.
- PDF/DOCX import: extract text, parse to structured JSON with the model, user
  checks it, then it renders through the built-in LaTeX template.
- **CV review** (7.2): after import, the model grades the CV and lists concrete
  improvements; the user accepts or rejects each one into the base CV.
- Job targets: the user creates targets (e.g. "Software engineer", "Customer
  support") and links each to one CV.
**Done when:** both sample LaTeX CVs (RenderCV style, in `tests/fixtures/cv/`
with fake personal details) import, show a content map, compile to PDF with
Tectonic offline after first run, and round-trip with no edits to a PDF that
matches the original; a PDF CV imports and renders; every profile field can be
edited after setup; an on-site job in a `remote_only` country is marked "Not
eligible"; two targets map to two CVs;
deleting a CV in use is blocked with a clear message.

### Phase 4: Sources and connectors
- Connector interface, registry, Sources screen (enable/disable, per-region view).
- Implement EURES first, then the remote feeds (Remotive, Himalayas, Jobicy,
  RemoteOK), then ATS boards (Greenhouse, Lever, Ashby, Workable,
  SmartRecruiters, Recruitee, Personio, Teamtailor) with the first curated
  company lists (IT, FR, BE, DE, NL, ES, UK, US, CA, AE, QA), then Germany BA and
  Sweden JobTech.
- Source credit: every job card shows "via <source>" with a link, as the feeds
  require.
- ATS detection on any apply URL, which sets `ats_type` and `apply_mode`.
**Done when:** each connector has fixture tests; a live smoke run with no keys
configured returns jobs for IT, FR, BE and US; no connector reads a key from settings; disabling a source removes it from the next search.

### Phase 5: Search with filters
- Filters: job targets (multi), countries (multi, **max 10**, with the note "Fewer
  countries means faster, better results"), work mode (remote, hybrid, on-site),
  employment type (full-time, part-time, internship, contract), posted within
  (24 h, 3 days, 7 days, 14 days, 30 days, any), keywords include/exclude.
- Run sources in parallel with progress per source, cancel button, normalize,
  dedupe, store.
**Done when:** selecting an 11th country is blocked with the message; a search
for 2 targets x 3 countries completes, stores jobs once each (dedupe test with
the same job from two sources), and can be cancelled mid-run.

### Phase 6: AI ranking
- For each new job x matching target: score 0-100, grade A-E, 3 short reasons
  (fit, gaps, red flags), extracted salary if mentioned, language of the ad.
- Cheap pre-filter first (keyword, country, work mode rules) so the model only
  sees plausible jobs. Batch and cache by job fingerprint + prompt version.
**Done when:** ranking 50 jobs runs on a local model with a progress bar and
can be paused; scores are stable within ±10 on re-run of the same fixtures;
no job is ranked twice for the same target and prompt version.

### Phase 7: Results and job details
- Results grouped **by country** (tabs or segmented control), sorted by score,
  with filters and search inside results.
- Job card: title, company, location, work mode, posted date, salary (or "not
  stated"), score/grade, apply badge (Auto/Assisted/Manual), "Already applied"
  marker, Save button, checkbox for multi-select.
- Detail panel: full description, reasons, link to the original posting.
**Done when:** switching country tabs is instant with 500 jobs; applied jobs are
marked; saved jobs appear in Saved.

### Phase 8: Apply flow
- On Apply (single or selected): run the writing pipeline (7.1): tailored CV
  from the target's CV, cover letter in the ad's language, answers to known
  screening questions, humanizer and checks. Build the writing engine and its
  eval (7.6) before wiring the submit step.
- Run the checks in 7.5. Then, if "Review each application" is on (default) or
  any check failed: open the review screen (side-by-side diff of the tailored CV
  against the base CV, PDF preview, editable letter, check results, Approve /
  Regenerate / Skip). If it is off and all checks passed: submit directly.
- Auto: Playwright fills and submits the ATS form, takes a screenshot of the
  confirmation, stores it.
- Assisted: open the page in the app browser, prefill, the user submits, then
  marks it done.
- Manual: copy-paste pack with copy buttons per field, file download, link.
- **Apply to all / Apply to selected:** queue that runs sequentially with live
  status. With review on, each job waits in a "Needs review" list the user can
  work through quickly. With review off, jobs that pass all checks are sent and
  the rest wait in "Needs review". Failures fall back to Assisted or Manual,
  never silently skipped.
- Duplicate guard before any generation or submit.
**Done when:** E2E against recorded Greenhouse and Lever fixture forms submits
correctly with review on and with review off; with review off, a job whose
letter fails the fact guard is held for review instead of sent; nothing is
generated before Apply is clicked; a second Apply on the
same job is blocked; a failed Auto apply ends in Assisted/Manual with a visible
reason.

### Phase 9: Applications and Saved tabs
- Applications table: job, company, country, date, CV used, status, letter,
  screenshot, notes; status editable (applied, interview, offer, rejected).
- Saved tab; export to CSV.
**Done when:** every submitted or manually marked application appears with its
documents; CSV export opens correctly in Excel and Numbers.

### Phase 10: Add a platform by URL
- The user pastes a URL (e.g. `https://www.linkedin.com/jobs/`).
- Check in order: known connector registry by domain -> known ATS -> blocked list
  (LinkedIn, Indeed, etc. with the reason) -> robots.txt and terms page hint ->
  presence of JSON-LD `JobPosting`, RSS feed, or public JSON API.
- Result shown as one of: "Search and apply", "Search only (you apply)",
  "Manual only", "Not supported", each with a plain explanation. Supported ones
  can be added to the user's sources.
**Done when:** LinkedIn returns "Manual only" with the reason; a Greenhouse board
URL returns "Search and apply"; a site with JSON-LD job pages returns "Search
only"; an unknown site returns "Not supported" without crashing.

### Phase 11: Release
- Code signing (Windows certificate, Apple Developer ID + notarization),
  auto-update, crash reporting opt-in only, privacy policy, first-run tour,
  in-app "report a broken source".
**Done when:** signed installers install cleanly on fresh Windows 11 and macOS
(Apple silicon and Intel) machines and auto-update from one version to the next.

### Later
More UI languages (IT, ES, AR), more region packs (Asia, LatAm), interview
tracking, email follow-ups, optional separate writing model.

---

## Repo commands and conventions (Phase 0)
- `npm run dev | test | test:e2e | lint | typecheck | format:check | dist` from the repo root.
- New IPC channel: add its Zod request schema and response type in
  `apps/desktop/src/shared/ipc.ts`, then a handler in `src/main/ipc/handlers.ts`.
  The main process validates every request; the renderer only calls `window.api.invoke`.
- New table: edit `src/main/db/schema.ts`, run `npm run db:generate -w apps/desktop`,
  commit the generated SQL in `apps/desktop/drizzle/`. Migrations run at startup.
- better-sqlite3 ships N-API prebuilds that work in both Node and Electron, so
  there is no native rebuild step (`npmRebuild: false`). Keep it that way when
  adding native modules, or document the rebuild.
- Electron is pinned to an exact version (electron-builder needs it).

## Implementation notes (v0.2)
- Apply automation uses an Electron `BrowserWindow` (session `persist:apply`)
  with an injected form-fill script and CDP file upload, not a separate
  Playwright Chromium. Playwright is used for E2E tests only.
- Work rights add `remote_or_internship` (the default for unlisted countries).
- Curated company boards live in `apps/desktop/data/companies.json`; slugs are
  checked by the live-sources CI job and pruned when they 404.
- Tectonic is downloaded from GitHub releases on first compile into
  `<userData>/tools`; if LaTeX fails, CV and letter PDFs fall back to an HTML
  template printed by Chromium and the "pdf" check is marked failed.
- Test env vars: `JF_USER_DATA` (profile folder), `JF_DB_PATH`,
  `JF_DISABLE_LATEX=1`, `JF_SCREENSHOTS=<dir>` (E2E screenshots). The E2E suite
  runs the whole apply pipeline against a fake OpenAI-compatible server
  (`tests/e2e/fake-llm.ts`).
- UI strings: `src/renderer/src/i18n/{en,fr}.json`; ESLint
  `i18next/no-literal-string` fails on JSX text.

## Implementation notes (sources, Dec 2026)
- About 60 keyless sources. Simple RSS/Atom boards are one row in
  `src/main/connectors/feeds.ts` (engine in `feed.ts`); JSON APIs live in `apis.ts`;
  Workable's public job search is in `aggregators.ts`. Niche boards set `relevant()` so
  they only run for matching targets, and `covers()` limits national boards to their countries.
- Company hiring pages: `data/companies.json` (about 2,600 boards with job counts per
  country) is rebuilt by the "Board census" workflow from the curated list,
  `data/board-candidates.json` and SmartRecruiters discovery. A search reads at most
  1,000 boards; the chosen countries take turns, busiest boards first (`pickBoards`).
- Sources page groups sources by region/niche (`src/shared/source-sections.ts`), with a
  country filter and bulk on/off (`sources:toggleMany`).
- Sites checked and rejected, with reasons, are listed in `docs/sources/README.md`.

## Implementation notes (Claude engine, Dec 2026)
- Provider `claude` (`src/main/ai/claude-code.ts`) runs the user's installed `claude` program
  as a subprocess. The app never handles Claude credentials. Read `docs/claude-engine.md`
  before changing it. Personal use only; a public release needs API keys instead.
- Source `claude-web` (`src/main/connectors/claude-web.ts`) runs research rounds ("lanes") in
  French and English. Sites in `NEVER_OPEN` are found through the search index and never
  opened. Links that no search returned are dropped. Terms: `docs/sources/claude-web.md`.
- Filters are strict and live in code: once before grading and again on the facts the model
  read in the ad (`src/shared/match.ts`). The model never decides whether a filter matches.
- Ranking prompt `rank-v2` grades in batches and returns facts (contract, work mode, years,
  languages, open to the user). Changing it means bumping `RANK_PROMPT_VERSION`.
- Paste import (`src/main/search/paste.ts`): a copied results page or alert email becomes jobs.
- Settings `applyInApp` (default off) shows the apply features; `claudeSearchDepth` sets rounds
  and how many ads get a model grade.
- Test env vars: `JF_CLAUDE_PATH` (program to run), `JF_LIVE_CLAUDE=<round ids>` with
  `npm run test:live -- claude-web` (uses plan quota), `JF_LIVE_OUT`, `JF_LIVE_CV`.

---

## 7. Writing engine: CV review, tailoring, cover letters, humanizer

All writing runs through `src/main/writing/` and works with any configured
model. Bigger models give better text, but every model gets the same
structure, rules and code checks.

### 7.1 Pipeline for one application
1. **Read the job:** extract requirements, must-haves, nice-to-haves, tone,
   language of the ad, company facts stated in the ad (structured JSON).
2. **Match:** map each requirement to evidence in the CV content map (bullet
   ids) or mark it "not in CV". Unmatched items are never filled in.
3. **Tailor the CV** (7.2), **write the letter** (7.3).
4. **Humanize** (7.4) both.
5. **Check** (7.5). If anything fails: one automatic repair pass with the exact
   failures listed; if it still fails, hold for review.
6. **Render:** write edits back into the LaTeX, compile with Tectonic, check
   page count (must not grow beyond the base CV's pages).

### 7.2 CV review and tailoring
- **Review (once per base CV):** grade 0-100 with concrete fixes: weak verbs,
  missing numbers the user may know, unclear bullets, inconsistent dates,
  overlapping roles to explain, typos, length, ATS-unfriendly elements. Each fix
  is a proposed edit the user accepts or rejects. Fixes that need a fact the CV
  doesn't have become questions to the user, not invented text.
- **Tailoring (per job):** the model returns a JSON edit list, never a whole
  new CV: `reorder_bullets`, `rewrite_bullet {id, text}`, `drop_bullet {id}`,
  `reorder_skills`, `set_summary {text}`, `translate {lang}`. The app applies the
  edits to the content map. The preamble and layout are never touched.
- Language: tailor in the language of the ad when the user's settings allow it
  (EN/FR/IT first). Translation must keep every fact.
- Spoken-language levels, dates, employers, titles and degrees are locked
  fields: the model cannot change them.

### 7.3 Cover letters (the app writes them; users give no samples)
Built-in guide in `prompts/cover-letter/` that every model receives:
- Structure: greeting to a named person if the ad names one, else a neutral
  greeting in the ad's language; opening that names the role and one specific
  reason this company or role (from the ad, not invented); 1-2 paragraphs that
  link 2-3 requirements to concrete evidence from the CV with numbers; a short
  close with availability and a plain call to action; sign-off.
- Length: 180-300 words (setting: short / standard). One page as PDF.
- Country conventions: per-language templates for EN, FR (formal "Madame,
  Monsieur" style, "Je vous prie d'agréer..." only if the setting is formal),
  IT ("Gentile..."), with date and address formats per country.
- Tone setting: formal / neutral / warm. Default neutral.
- Must not repeat the CV line by line, flatter the company with generic praise,
  or claim skills the CV doesn't show.

### 7.4 Humanizer, for any model
Source: `blader/humanizer` SKILL.md (MIT, v4.0.0 at time of writing), vendored
with attribution. Three layers, because small local models won't follow a 33 KB
guide reliably:
1. **Prompt layer.** Large hosted models get the full SKILL.md in "embedded
   mode" (return only final text). Local or small models get a compact rule
   card (~1 KB) with the strongest patterns: no "not X but Y" contrasts, no
   one-line closers, no staged run-ups, no forced triads, no dash chains, no
   stacked qualifiers, no stock AI words, no inflated significance, no sales
   language, no bold, no chatbot residue, vary sentence length, every sentence
   adds a fact. Model size tier picks the version automatically; the user can
   override.
2. **Linter layer (code, model-independent).** Deterministic checks on the
   output: banned-word lists per language (EN list from §12 of the skill, plus
   FR and IT lists we maintain, e.g. "en outre", "il convient de noter",
   "n'hésitez pas", "inoltre", "fondamentale"), em/en dashes, curly quotes,
   bold/markdown, "not just X but Y" and equivalent regexes per language,
   sentences starting with the same word three times in a row, three-item lists
   in consecutive sentences, closers like "I look forward to..." used more than
   once, exclamation marks.
3. **Rewrite layer.** If the linter flags anything, send the text back to the
   same model with only the flagged spans and the matching rule cards (max 2
   rounds). Remaining flags are shown to the user in review as hints.
Humanizer edits must still pass the fact guard (7.5): a rewrite that drops or
changes a fact is rejected.

### 7.5 Automatic checks before anything is sent
- **Fact guard:** every number, date, employer, title, degree, tool and skill
  in the output must exist in the base CV or profile (normalized matching, per
  language). Anything new = fail.
- **Locked fields unchanged** (dates, employers, titles, degrees, contact data).
- **LaTeX compiles**, page count not above base CV, no overfull boxes beyond a
  threshold.
- **Letter:** right language, word count in range, company and role names match
  the ad, no placeholder text like "[Company]", humanizer linter score under
  threshold.
- **Form answers:** required fields filled, values match the profile.
Results are stored on the application and shown on the review screen.

### 7.6 Quality evaluation
A fixed eval set of 10 real job ads (EN/FR/IT) and the two fixture CVs. For each
model and prompt version, record: fact-guard failures, linter flags, length,
and a blind human score. Run before changing prompts or recommended models.

---

## 8. Working rules for Claude in this repo
- Work one phase at a time; open a PR per feature slice with tests.
- Never add a source without checking its terms; record the check in
  `docs/sources/<source>.md` (API terms URL, date checked, allowed uses).
- Never commit API keys, CVs or personal data. Test data is fake: fixture CVs
  keep the owner's LaTeX layout with invented names and contacts.
- Any change to writing prompts must pass the eval in 7.6 with no new
  fact-guard failures.
- Every AI task has a fixture test with a mocked model, and a manual eval set of
  10 real job ads (EN/FR/IT) to compare models and prompt versions.
- Keep UI strings in i18n files; keep prompts in `prompts/`.
- Prefer small, typed modules; shared types live in `src/shared`.

## 9. Inputs and decisions from the owner
- GitHub repository: github.com/Mustapha-1610/Job-search.
- Product name: decided last; use the working name "Job Finder" until then.
- CVs: two LaTeX CVs (software engineering, customer service), given in the
  project chat. Fixtures must use fake personal data.
- No sample cover letters: the app writes them (7.3).
- Profile and form answers: the owner fills them in the app (Phase 3), not here.
- Job boards: no preferences; we pick the best keyless sources per country (4.2).
- No API keys for job sources (rule 9).
- Later, for release: Apple Developer account and a Windows code-signing certificate.
