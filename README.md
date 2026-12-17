# ATS Resume Scanner

A 100% client-side, zero-cost **Applicant Tracking System (ATS) Resume Scanner & Tailoring Workbench**. Upload a `.pdf`, `.docx`, or `.txt` resume—or paste raw text—alongside any target job posting to get a transparent, deterministic ATS score and actionable diagnostic breakdown without paywalls, accounts, or server uploads.

## Core ATS Metrics & Diagnostic Pillars

| Pillar | Weight | What It Audits |
| :--- | :---: | :--- |
| **Hard Skills & Keyword Alignment** | `35%` | Exact vs. synonym/alias matches (e.g., `K8s` ↔ `Kubernetes`, `SIEM` ↔ `Splunk/Sentinel`), required vs. preferred section priority, JD × Resume frequency, and contextual placement inside Experience bullets vs. flat Skills lists. |
| **ATS Parseability & Structure** | `20%` | Binary PDF text-layer & multi-column reading-order geometry (via self-hosted `PDF.js`), DOCX internal OOXML checks (`<w:tbl>` tables, `<w:txbxContent>` floating text boxes, and header/footer contact traps), email/phone/URL extraction, standard ATS section headings, and Month/Year chronology consistency. |
| **Measurable Impact & Style** | `20%` | Quantified achievement rate (`%`, `$`, multipliers, latency/scale counts vs. `45%+` target), strong action verb openers vs. passive phrasing (`"Responsible for..."`), bullet conciseness, first-person pronouns, clichés, and keyword stuffing. |
| **Role, Tenure & Semantic Fit** | `15%` | Target job title alignment, merged employment tenure vs. required years of experience, degree & certification gates, and stemmed TF-IDF unigram/bigram cosine similarity. |
| **Soft Skills & Competencies** | `10%` | Interpersonal, leadership, and operational competencies requested in the job posting (with EEO/benefits footer boilerplate automatically stripped). |

### Simulated ATS Vendor Compatibility
Estimates how three distinct ATS generations evaluate your submission:
- **Taleo / Legacy Strict ATS** — Exact string matching, single-column linear parsing, and strict section/header rules.
- **Workday / iCIMS Enterprise** — Structured field extraction, tenure duration math, and qualification gates.
- **Greenhouse / Lever Modern** — Synonym normalization, contextual relevance, and impact-oriented recruiter review.

## Workflow Features
- **Live Side-by-Side Resume Tailoring Editor**: Edit your resume draft next to a live score inspector (`<15ms` recalculation), copy or `Shift+Click` to insert missing required keywords, and watch your score delta climb in real time.
- **Instant Sample Benchmarks**: Built-in Cybersecurity SOC Analyst, Senior Full-Stack Engineer, and Product Data Analyst presets calibrated across realistic match bands.
- **Local Scan History**: Compare scores across multiple job postings privately using browser `localStorage`.
- **Printable PDF & JSON Audit Exports**: Dedicated `@media print` audit report stylesheet plus structured JSON summary and `.txt` tailored draft download.

## Running Locally

Because all dependencies (`vendor/pdf.min.mjs`, `vendor/pdf.worker.min.mjs`, and `vendor/mammoth.browser.min.js`) are self-hosted with zero build step required, serve the root directory over any static HTTP server:

```bash
python3 -m http.server 8080
```

Then open `http://localhost:8080`.
