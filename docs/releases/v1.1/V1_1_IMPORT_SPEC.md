# Import contract and historical evidence

Use one review pipeline with indexed columns and independent outcome, metadata and component records. A topic and outcome form the simplest hierarchy. Preserve text and distinguish blank from zero. Explicitly review conflicts, exclusions and source weights. Save only account-owned additions. Keep JSON transfer separate. Process documents locally and keep original fixtures private.

| Source | Data records | Width | Outcomes | Components | Other |
| --- | ---: | ---: | ---: | ---: | --- |
| Mathematics | 83 | 25 | 65 | 2 | 17 blank and one shifted header expected |
| Physics | 199 | 14 | 199 | 2 | Multiline and Unicode text |
| Information Technology | 195 | 16 | 195 | 2 | Sparse metadata |

Baseline normalizes unnamed headers into identical empty strings. All files fail before row validation. Neither 2 MB nor 1,000 data rows is reached. The existing PDF.js dependency read the supplied 73, 68 and 62 page files. Inspected page images confirm bullet, numbered and mathematical layouts.

## Implementation

See [the guide](IMPORTING.md). src/lib/csvImport.ts parses records by position, then maps and validates each stream. CSV beyond 80,000 bytes uses a worker. Bound input to 5 MB, 10,000 data records, 350,000 cells and 100 columns. The editable preview renders six records per section at a time. CSV and PDF share the same draft and plan. Reuse operation IDs during one review. Refresh queries after partial failure. Match outcome text, parent, codes and stage exactly after trimming and NFC normalization. Component code conflicts need review. Batches of 150 are separate commits.

PDF.js is a pre-existing dependency. Its parser and worker load on demand. Text-only extraction bounds document size to 15 MB and 120 pages, 100,000 text spans and 750,000 characters. Proposals retain page numbers and use horizontal position, heading hierarchy, numbering and repeated margin patterns. Formula layout and mixed columns need manual review. No scripts, inference, uploaded PDFs or OCR. Scans have a local OCR or CSV fallback. OCR models and uncertain device costs do not justify bundling for this release. Reviewed metadata does not overwrite subject identity. The level is stored in the outcome description. The CSV export protects formula-like cells, without mutating stored text.

All three supplied sheets contain Subject, Exam Board, Qualification and Level in one sparse row (CAIE, A-Level, A2). Independent assessment fields include name, code, minutes, marks and source percentages. Weights observed in order were 30/20, 38.50/11.50 and 25/25. Confirmed all counts in the table, including the shifted labels in Maths. No meaningful academic rows were excluded in the local verification.
