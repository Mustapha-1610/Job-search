# Claude web search

Finds ads on LinkedIn, Indeed, StepStone, Welcome to the Jungle, HelloWork, Glassdoor and other large boards,
plus company career pages, through the web search built into Claude. Source id: `claude-web`.

- Key: none in the app. Needs the user's own Claude plan ([claude-engine.md](../claude-engine.md)).
- **What is read:** the titles, addresses and text that the search engine returns.
- **What is never opened:** the sites in `NEVER_OPEN` (`src/main/connectors/claude-web.ts`), because their terms
  forbid automated access. Page reading is blocked for them on the command line, not only in the prompt.
  The app doesn't request them either, never signs in to them and never works around a bot check.
- **What may be opened:** other pages, mostly company hiring pages, to check that an ad is still online.
  The full text is fetched only from the public posting pages of known hiring systems (ATS).
- **Invented links:** every returned address is compared with the addresses the searches really returned.
  An address that isn't among them is dropped.
- Apply mode: Manual. The user opens the ad on the original site.
- Credit: each job shows the site it was found on, with a link.

## Limits

- The index holds a part of what these sites list, and many results are lists or old ads without a date.
  The app marks what it couldn't check instead of guessing.
- To cover a site fully: search on the site yourself, select the page, copy it and paste it under
  "LinkedIn & Indeed", "Import a results page". The app reads only the pasted text (source id `pasted`). Job alert
  emails work the same way.

Checked: 2026-12-30. Re-check the sites' terms and Claude's terms before any public release.
