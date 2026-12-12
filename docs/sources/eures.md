# EURES (European Commission)

- Endpoint: `POST https://europa.eu/eures/api/jv-searchengine/public/jv-search/search`, the same public
  endpoint the EURES portal calls. No authentication.
- Terms: europa.eu legal notice. Commission content may be reused with acknowledgement of the source
  (Commission Decision 2011/833/EU). Job ads come from national employment services.
- Caveats: the endpoint is undocumented and rate limited (401 when exceeded, wait about 60 s). The
  connector backs off, and a failure only shows a warning on the results page.
- What the app does: shows "via EURES" with a link to the ad on europa.eu; applying is Manual or
  Assisted through the employer's own link.
- Checked: 2026-12-12.
