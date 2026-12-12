# Himalayas

- Endpoint: `GET https://himalayas.app/jobs/api`. No key for public use.
- Terms (https://himalayas.app/terms#api, section 113): personal and commercial integrations are
  allowed without asking, provided that (a) every Apply action uses the `applicationLink` from the
  API, (b) Himalayas is visibly credited with a link, (c) jobs are shown only in our own app and not
  passed to third parties, (d) we cache and remove expired jobs.
- What the app does: the job URL and Apply both use `applicationLink` (the connector never swaps in
  a direct employer link); every card shows "via Himalayas"; data stays local.
- Checked: 2026-12-12.
