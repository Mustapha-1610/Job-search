# Bundesagentur für Arbeit Jobsuche (Germany)

- Endpoint: `GET https://rest.arbeitsagentur.de/jobboerse/jobsuche-service/pc/v6/jobs` (falls back to `/pc/v4/app/jobs`, `/pc/v4/jobs`) with header
  `X-API-Key: jobboerse-jobsuche`. That value is a fixed client id used by the agency's own web app
  and is the same for everyone; it is not a personal key and needs no sign-up.
- Docs: https://jobsuche.api.bund.dev/ and https://github.com/bundesAPI/jobsuche-api (community docs
  of the public interface).
- Terms: public job ads from the federal employment agency, published for job seekers.
- What the app does: one request per keyword (max 4), 50 results each, polite use; shows
  "via Bundesagentur für Arbeit" with a link to the ad on arbeitsagentur.de. Apply mode is Manual
  unless the ad's external link points to a known ATS.
- Checked: 2026-12-12.
