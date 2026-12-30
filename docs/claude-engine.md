# Claude as the search and ranking engine

The recommended provider is **Claude (your subscription)**. The app starts the Claude Code
program that the user installed and signed in to, the way anyone can run `claude -p` in a
terminal. Searches and grades count against that person's own plan.

## Set up

1. Install Claude Code: <https://code.claude.com/docs/en/setup>.
2. Run `claude` once in a terminal and sign in with the account that has the plan.
3. In the app: Settings, AI model, choose "Claude (your subscription)", then "Save and test".

`JF_CLAUDE_PATH` points the app to a program in an unusual place.

## What the app does and doesn't do

- It never sees, stores or asks for Claude credentials. There is no Claude sign-in inside the app.
- It runs the unmodified program, at most three short tasks at a time, in an empty working folder with
  `--safe-mode`, so the user's own plugins, hooks and project files are not loaded.
- Grading and writing runs get no tools at all. Research runs get only web search and page
  reading; they can't touch files or run commands. Sites that forbid automated access are blocked for
  page reading (see [sources/claude-web.md](sources/claude-web.md)).
- Answers must match a JSON schema and are checked again in code.
- Sent to Claude when grading: the job ads, and the CV text without the name and contact details. Research
  rounds get only the skills lines, the country, where the user can work and the search filters.
- Sent to Claude in full: a PDF or DOCX CV when it is imported (to split it into sections), a page
  the user pastes, and, if applying in the app is turned on, what a letter or form needs.
- When the plan's limit is reached the run pauses, says when the limit resets and goes on by itself
  if the app stays open. Everything found so far is kept.

## Personal use only

This works because each person runs their own program with their own plan on their own computer.
If the app is ever offered to other people as a product, read Anthropic's current terms first and plan
for API keys instead ("Anthropic" in the provider list).

## How a search runs

1. **Research rounds** (`connectors/claude-web.ts`, prompt `web-search.md`). 5, 9 or 13 separate Claude runs
   (Settings: quick, normal, deep), each with its own sites and phrases in French or English.
2. **Free sources** run at the same time, as before.
3. **Code filters** remove what clearly breaks the filters.
4. **Grading** (`ai/tasks.ts`, prompt `rank.md`). Claude reads ads in batches and returns a score, reasons and
   facts: contract, work mode, years required, languages, whether the ad is open to the user.
   At most 120, 300 or 700 ads per search get a model grade; the rest keep a keyword score and the app says so.
5. **Filters again, on the facts** (`shared/match.ts`). An ad that turns out to be on-site, full-time or
   too senior is hidden, with a count and a "Show all" link. An ad that doesn't say is marked unclear.

## Tests

- Unit tests use a fake program; no quota is used.
- `JF_LIVE_CLAUDE=linkedin-fr,boards-fr npm run test:live -- claude-web` (in `apps/desktop`) runs those rounds for
  real and uses plan quota. `JF_LIVE_OUT=<file>` saves the results; `JF_LIVE_CV=<file>` uses a CV in the app's
  JSON format instead of the fixture. Never commit either file.
