# NAV arbeidsplassen (NO)

- Endpoint: `GET https://pam-stilling-feed.nav.no/api/v1/feed (token from /api/publicToken)`. Key: Shared public token.
- Terms: NAV publishes a public token "for testing"; production use asks for a free token by email. Before public release, request one or keep the public token and accept it may rotate.
- What the app does: Reads up to 10 feed pages, newest first, only when Norway is chosen.
- Checked: 2026-12-13.
