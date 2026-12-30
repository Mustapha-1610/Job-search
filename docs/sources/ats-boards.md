# Company ATS job boards

Greenhouse (`boards-api.greenhouse.io/v1/boards/{token}/jobs`), Lever (`api.lever.co/v0/postings/{slug}`),
Ashby (`api.ashbyhq.com/posting-api/job-board/{name}`), SmartRecruiters
(`api.smartrecruiters.com/v1/companies/{id}/postings`), Workable and Recruitee.

- These are the vendors' public posting APIs, published so that companies' openings can be shown on
  other sites. No key; read-only.
- The curated list lives in `apps/desktop/data/companies.json`. The weekly live-sources workflow
  reports boards that stop answering, and they are removed.
- A search reads at most 1,000 boards. The chosen countries take turns, so a small country keeps its share.
- SmartRecruiters lists ads without their text; the text of an ad is read when it is graded.
- Applying: Auto (Greenhouse, Lever) fills the company's own public application form in the app's
  browser, after the user's review unless they turned review off. No CAPTCHA solving: if a form
  shows a CAPTCHA or bot check, the job falls back to Assisted.
- Checked: 2026-12-12.
