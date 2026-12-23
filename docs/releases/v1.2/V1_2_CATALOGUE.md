# Cambridge catalogue • 22 December 2026

Reviewed the [advanced directory](https://www.cambridgeinternational.org/programmes-and-qualifications/cambridge-advanced/cambridge-international-as-and-a-levels/subjects/) and [IGCSE directory](https://www.cambridgeinternational.org/programmes-and-qualifications/cambridge-upper-secondary/cambridge-igcse/subjects/), all 165 linked course pages and the covers and selected availability and assessment pages of 165 reference syllabuses. The [snapshot](../../../src/features/subjects/cambridge.json) retains each subject URL and the reference PDF path on www.cambridgeinternational.org. The first and last years describe that specific PDF. They do not imply a course starts or ends in those years. Names, codes and exam routes are separate from our own subject categories and students' content stages.

## Reconciliation

The owner's 57 rows comprised 33 combined, 15 AS only and 9 A Level only. All 57 names, codes, levels and source URLs agreed with Cambridge, so zero identity corrections were needed. Eleven rows carried review flags. Of the 57, 40 remain current without special handling. We qualified the active flag for 17, including 7 restricted, 5 upcoming, 2 phasing out, 2 needing confirmation and 1 historical. We added Arabic 9865, Mathematics B M800/M900 (one directory entry with a combined code), US Government & Politics 8293 and 105 IGCSE entries. The 165 CAIE entries represent 120 distinct case-insensitive display names. IGCSE has 77 A*–G and 28 9–1 entries. Each code is text.

| Qualification availability | Entries |
| --- | ---: |
| AS & A Level | 35 |
| AS Level | 16 |
| A Level | 9 |
| IGCSE | 105 |

| Directory status | Entries |
| --- | ---: |
| current | 82 |
| phasing out | 6 |
| upcoming | 16 |
| restricted | 52 |
| review | 2 |
| historical | 7 |

| App category | Entries |
| --- | ---: |
| Business and Economics | 13 |
| Languages and Literature | 72 |
| Creative Arts and Media | 10 |
| Religion and Philosophy | 5 |
| Natural Sciences | 18 |
| Humanities and Social Sciences | 19 |
| Computing and IT | 7 |
| Design and Technology | 3 |
| Interdisciplinary Studies | 3 |
| Mathematics and Statistics | 9 |
| Health and Sport | 4 |
| Applied Studies | 2 |

## Availability

- The 2027 changes for 9484, 9487, 9488 and 9689 remove June and in some cases limit zones. The 8689 and 8686 pages confirm November in Mauritius only going forward. Their reference PDFs end in 2026, so ask the centre to confirm the current syllabus.
- Pakistan's 9686 ended in November 2026. Its successor is 9866 from June 2027. The last exams for 8680 and 9680 are planned for November 2028 before 9865.
- Business 0264 and 0774 replace 0450 and 0986. The retired set also includes 7184, 0524, 0444 and 0652. Check final dates before planning 0409, 0696, 0499 and 0480.
- The snapshot flags upcoming courses for planning and links restrictions to the source. A student must confirm exam entry with their centre. No automatic reassignment or exam registration occurs.
- Only 12 IGCSE courses with confirmed tier evidence have Core and Extended choices. Grade scales and AS availability never classify outcomes. Other boards and qualifications can use custom subjects.

## Maintenance and QA

Review changes against both directories and each affected syllabus page, update the dated snapshot and run `node scripts/cambridge.mjs`, then `node scripts/cambridge.mjs --check`. Review the SQL diff and run the database suite in isolation. The seed only inserts missing CAIE qualifications and subjects. Conflicts retain existing data, so a future update to an existing row needs separate review. Seven historical entries are initially inactive. No application-time scraping or student-data migration is needed.

The isolated QA run added one qualification and 162 subjects. A second execution inserted zero rows. The full row digest was identical across runs, all original IDs, names and slugs matched, and all 77 pgTAP assertions across eight files passed. This rehearsal did not alter hosted data.
