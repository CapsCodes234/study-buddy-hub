# Import review and compatibility

On 22 December 2026 an isolated Edge session under a disposable local QA account opened the three original CSV and PDF pairs. Its browser requests were restricted to the loopback application and QA API. CSV review times were 261, 214 and 203 ms on that run. All persisted outcomes retained the sheet-wide A2 label. Replaying the files added nothing. The account was removed after verification.

| Subject | CSV outcomes | Components | PDF proposals | PDF component proposals | Stage evidence |
| --- | ---: | ---: | ---: | ---: | --- |
| Mathematics | 65 | 2 | 157 | 6 | No unambiguous stage headings |
| Physics | 199 | 2 | 317 | 5 | Separate AS and later A Level content |
| Information Technology | 195 | 2 | 272 | 4 | Separate AS and later A Level topics |

The PDF counts are proposals for manual review, not an assertion that every line is correct or equivalent to the A2-only CSVs. The browser reads searchable PDFs locally with the bundled PDF.js worker. Repeated margins are filtered, layout heuristics distinguish adjacent columns, and page numbers remain available. Check formula layout, continuation lines, column order, omitted examples and assessment weightings. Scans require local OCR or a CSV. Never send private material to a conversion service without permission.

## Student workflow

1. Choose a subject and open **Syllabus → Import CSV or PDF**. Both CSV templates now include an optional Level. The advanced template includes Syllabus Code. Keep codes as text. A three-column legacy sheet still works.
2. Check the destination, code, qualification and mapped fields. The preview can switch to another active subject before the first write. Resolve source differences or acknowledge the displayed mismatch. Changing source details never renames an existing subject.
3. Review proposed stages. Blank stages stay unclassified. The legacy sparse course block with one Level on the first outcome applies to the sheet with a notice. When an A Level content heading follows an AS section, A2 is a suggestion to check. Topic numbers alone do not supply a stage.
4. Use search, stage and issue filters. Stage, topic and subtopic boxes apply to matching rows on all preview pages. A mixed checkbox means only part of the group is selected. Hidden selections remain intact. Bulk stage changes affect included matches. Edit any single row or deselect it. Assessments are independent.
5. Check the new and skipped counts. A reviewed CSV includes selected duplicates, while saving skips exact matches. The reader supports protected v1.1 and v1.2 exports. The app writes batches of 150 with per-destination operation identifiers. After a connection failure, review reconciled counts and retry only remaining rows.

Twenty-nine focused automated checks passed across the parser, PDF, selection and persistence suites. The 1,000-row selection test checks grouping across preview pages. No original academic files, text or account identifiers are included here.
