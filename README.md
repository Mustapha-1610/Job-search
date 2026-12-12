# Job Finder (working name)

Desktop app for Windows and macOS that finds jobs on many platforms, ranks them
with the AI model you choose (local or your own API key), writes a tailored CV and
cover letter when you click Apply, and applies for you where that is allowed.

Status: Phase 0 (app skeleton). The full plan is in [CLAUDE.md](CLAUDE.md).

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

- `src/main`: Electron main process (database, IPC handlers, later AI, sources, apply)
- `src/preload`: the only bridge between the window and the main process
- `src/renderer`: React UI
- `src/shared`: types and schemas used on both sides (the IPC contract lives in `src/shared/ipc.ts`)
- `drizzle`: SQL migrations (generate with `npm run db:generate -w apps/desktop`)

## Run from source

Install [Git](https://git-scm.com) and [Node.js 22](https://nodejs.org), clone
this repository, then double-click `run-dev.bat` (Windows) or run `./run-dev.sh`
(macOS/Linux). Each start pulls the latest code, installs packages when they
changed and opens the app.
