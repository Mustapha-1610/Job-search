# Job Finder (working name)

Desktop app for Windows and macOS that searches many job sites, checks every ad
against your filters and grades it against your CV. You apply on the original site;
writing tailored documents and filling forms is an option in Settings, off by default.

The full plan is in [CLAUDE.md](CLAUDE.md).

## Search with your Claude plan

1. Install [Claude Code](https://code.claude.com/docs/en/setup), run `claude` once and sign in.
2. In the app, open Settings, choose "Claude (your subscription)" and click "Save and test".
3. Fill in Profile (country, languages, where you can work) and add your CV and a job target.
4. Search. Claude looks through LinkedIn, Indeed, StepStone, French job boards and career
   pages while the free sources run.

How it works, and its limits: [docs/claude-engine.md](docs/claude-engine.md).

## Develop

Requires Node.js 22.12+.

```bash
npm install
npm run dev          # start the app with hot reload
npm test             # unit tests
npm run test:e2e     # build, then launch the real app and test it
npm run lint && npm run typecheck && npm run format:check
npm run dist         # build an installer for the current OS (unsigned)
```

The code lives in `apps/desktop`:

- `src/main`: Electron main process (database, IPC handlers, AI, job sources, apply)
- `src/preload`: the only bridge between the window and the main process
- `src/renderer`: React UI
- `src/shared`: types and schemas used on both sides (the IPC contract lives in `src/shared/ipc.ts`)
- `drizzle`: SQL migrations (generate with `npm run db:generate -w apps/desktop`)

## Run from source

Install [Git](https://git-scm.com) and [Node.js 22](https://nodejs.org), clone
this repository, then double-click `run-dev.bat` (Windows) or run `./run-dev.sh`
(macOS/Linux). Each start pulls the latest code, installs packages when they
changed and opens the app.
