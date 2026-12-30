# Simplify internships and new-grad lists

- Endpoint: `GET https://raw.githubusercontent.com/SimplifyJobs/{Summer<year>-Internships,New-Grad-Positions}/dev/.github/scripts/listings.json`. Key: No.
- Terms: Community-maintained public GitHub repos; no licence file. We only read facts (company, title, place, link) and credit Simplify. Links go to the company's own posting.
- What the app does: Tries the coming season first (from July: next year's list) and falls back to the previous one. Cached 3 h, only active listings, only when internships or new-grad jobs are searched.
- Checked: 2026-12-13.
