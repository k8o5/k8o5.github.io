# K8O5 Search DNA / Research Commons

A local-first research workbench hosted by GitHub Pages. No account, wallet, API key, server, tracking or paid service is necessary. It routes user-selected queries to external source websites; it does not fetch, rank or verify their results.

## Three included lenses (v1.0.0)

* **Local AI / CPU:** Hugging Face model files, repository implementations, llama.cpp benchmark discussion, papers and HN discovery.
* **Tech / Primary:** research papers, implementations, specifications, patents and disclosures.
* **Claim / Evidence:** original records, datasets and methodology, research literature and counter-evidence.

Date labels on recipes indicate the recipe version date, not the date of any document. Year/context and exclusion terms are query hints; the independent providers determine actual results. Evidence dates, claims and assessments are entered by users, not verified by K8O5. Search links use fixed HTTPS provider URLs and URLSearchParams.

## Portable recipe

Click **Fork / edit lens** to inspect and change the JSON. Schema `k8o5.lens.v1` has a version, date, textual scope/noise policy, four default query fields and 1–10 routes. Route provider IDs are limited to hf, github, arxiv, pubmed, patents, hn and web. Templates support {{topic}}, {{focus}}, {{year}}, {{exclude}}. Exclusions expand only on web routes.

Public JSON exports contain the lens only. Review the content before sharing: recipe defaults are public. Share fragments use UTF-8 base64url and a bounded schema. Current query fields require explicit opt-in; private notebook records and questions never enter share URLs or public lens exports. Receiving a link stages a preview before acceptance.

The notebook is localStorage-backed on this browser/origin. It contains evidence URLs, source titles, publication dates if known, saved dates, assessments, freeform observations and unresolved/resolved questions. A private backup uses `k8o5.notebook.v1`; restoring it replaces the current local notebook only after review. Markdown citation briefs and private backups contain user data: inspect them before sharing. Local data can be lost when browser storage is cleared, so keep a private backup. Local app operation needs no third-party service after loading, but external source results require a network connection. No claim of offline page caching.

Use GitHub Issues to propose a public recipe voluntarily or submit a pull request. Never publish personal research notes with a proposal. Community / holder-related packs are separately linked at /packs/; Search DNA has no token paywall and does not request wallet access.

## Tests

Run `node research/test.cjs` (Node 18+). Core assertions cover 15 query routes, UTF-8 encoding, HTTPS allowlists, malformed and oversized fragments, import schemas, unsafe evidence URLs, duplicate IDs, and private/public export envelopes. Browser/device QA is separate.
