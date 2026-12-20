# ATS Resume Scanner

A 100% client-side, zero-cost **Applicant Tracking System (ATS) Resume Scanner, Parser Inspector & Tailoring Workbench**. Upload a `.pdf`, `.docx`, or `.txt` resume—or paste raw text—alongside any target job posting to get a transparent, deterministic ATS score, inspect the exact database fields an ATS parser extracts, edit with live inline highlights, and export a clean single-column `.docx` or PDF resume without paywalls, accounts, or server uploads.

## Core ATS Metrics & Diagnostic Pillars

| Pillar | Weight | What It Audits |
| :--- | :---: | :--- |
| **Hard Skills & Keyword Alignment** | `35%` | 145+ canonical technical skills across Software Engineering, Cybersecurity, AI/ML/LLMs, Cloud/SRE, Data Engineering, and Product Delivery—plus requirement-clause dynamic extraction for niche tools & frameworks, exact vs. synonym matching (`K8s` ↔ `Kubernetes`, `SIEM` ↔ `Splunk/Sentinel`), and contextual Experience placement. |
| **ATS Parseability & Structure** | `20%` | Binary PDF text-layer & multi-column reading-order geometry (via self-hosted `PDF.js`), DOCX internal OOXML checks (`<w:tbl>` tables, `<w:txbxContent>` floating text boxes, and header/footer contact traps), email/phone/URL extraction, standard ATS section headings, and Month/Year chronology consistency. |
| **Measurable Impact & Style** | `20%` | Quantified achievement rate (`%`, `$`, multipliers, latency/scale counts vs. `45%+` target), strong action verb openers vs. passive phrasing (`"Responsible for..."`), bullet conciseness, first-person pronouns, clichés, and keyword stuffing. |
| **Role, Tenure & Semantic Fit** | `15%` | Target job title alignment, merged employment tenure vs. required years of experience, degree & 24 certification family gates, and stemmed TF-IDF unigram/bigram cosine similarity. |
| **Soft Skills & Competencies** | `10%` | Interpersonal, leadership, and operational competencies requested in the job posting (with EEO/benefits footer boilerplate automatically stripped). |

### Interactive Simulated ATS Vendor Compatibility
Click any simulated ATS platform card to inspect the exact scoring factors and deductions affecting your submission:
- **Taleo / Legacy Strict ATS** — Literal string matching, single-column linear stream integrity, and strict section dictionary rules.
- **Workday / iCIMS Enterprise** — Structured field extraction, Month/Year tenure duration math, and required qualification gates.
- **Greenhouse / Lever Modern** — Synonym normalization, skills proven inside Experience bullets, and quantified impact scorecards.

## Three-View Diagnostic & Tailoring Workspace
1. **Full ATS Audit Report**: Interactive 5-pillar jump navigation, clickable ATS vendor breakdowns, prioritized score boosters, and a searchable, category-filterable Keyword & Synonym Matrix.
2. **What the ATS Sees (Structured Parser Preview)**: Inspects your auto-extracted Candidate Profile, ATS section bucket mapping (flagging unmapped custom headings), structured Work History timeline with employment gap/overlap alerts and per-role demonstrated skills, Education/Certifications inventory, and raw linear text stream.
3. **Live Resume Tailoring Editor**: Synchronized inline backdrop highlighting for exact JD skills, synonym aliases, passive bullet openers, pronouns, and clichés—paired with a live color-coded Target Job Posting reference and 1-click cursor keyword insertion.

## Clean Single-Column Resume & Audit Exports
- **ATS-Safe `.docx` & Formatted PDF Resume Export**: Converts your tailored plain-text draft into a classic single-column Harvard / Jake's-Resume layout (zero tables, zero floating text boxes, body-level contact header, right-aligned dates, and bold skill categories) with a **Standard Spacing** vs. **Compact 1-Page** live preview toggle.
- **Light & Dark Editorial Themes**: Persisted theme toggle with `prefers-color-scheme` support and print-isolated white-paper stylesheets for both the Audit Report and Formatted Resume PDF.
- **Auto-Saved Session Recovery & Scan History**: Automatic `localStorage` draft persistence prevents data loss on accidental refreshes alongside a multi-scan comparison history drawer.

## Running Locally

All dependencies (`vendor/pdf.min.mjs`, `vendor/pdf.worker.min.mjs`, and `vendor/mammoth.browser.min.js`) are self-hosted with zero build step required. Serve the root directory over any static HTTP server:

```bash
python3 -m http.server 8080
```

Then open `http://localhost:8080`.
