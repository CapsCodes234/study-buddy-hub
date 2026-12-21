# Measurements

Windows, local Edge headless at 1366 × 800, Vite preview of the v1.0 production-mode QA build, Supabase on loopback. Single cold run during other validation. Navigation to first landing heading 1,016 ms, login submission to Get Started 3,971 ms (10 REST requests), selection to first dashboard button 560 ms (10), syllabus click to Import CSV 343 ms (8). The first dashboard paint was premature during multi-selection. These figures are a laboratory sample and include automation overhead.

Baseline production build precaches 59 entries totalling 983.67 KiB. Keep PDF processing out of initial page and shell transfers. Aim for a shell below 1.3 MiB, bounded preview DOM and responsive input during parsing. Measure the final build and record context before drawing conclusions.

First local import build, Edge 1366 × 800, isolated QA, one sample per file. Mathematics/Physics/IT CSV select to preview 262/207/169 ms. Submit through dialog closure including query refresh 801/1381/1274 ms. PDF selection to review 2010/2671/1480 ms. PDF.js 406 kB and worker 1071 kB uncompressed were separate lazy assets. Static shell 1011.09 KiB.

Second local build with navigation and update changes precached 63 assets and 988.54 KiB, below the 1.3 MiB budget. The planner follow-up built with 988.72 KiB. The original-source run measured a cold landing of 772 ms and login of 2049 ms on the first UI build. Final paired subject switching, larger data, theme and field checks remain unverified.

## f33a34b · 21 December 2026

Windows Edge headless, 1366 × 800, production build served at 127.0.0.1:4173 with isolated Supabase on 55321. Fresh account, three catalogue subjects. Wall time from navigation or input to a visible target, including browser automation. Two samples during concurrent work. The first stopped after filtering because the measurement used the wrong selector for Theme. The complete run used the accessible combobox role. Cleanup verified in both cases.

| Interaction | First sample (ms) | Complete run (ms) |
| --- | ---: | ---: |
| Landing heading | 1574 | 2182 |
| Submit login to Get Started | 2306 | 1884 |
| Confirm three courses to dashboard action | 1596 | 984 |
| Open subject chooser | 232 | 163 |
| Choose Mathematics to syllabus action | 487 | 216 |
| Revisit dashboard | 209 | 126 |
| All subjects | 455 | 421 |
| Switch to Physics syllabus | 303 | 127 |
| Select 1,200-row CSV to preview | 422 | 218 |
| Confirm to first 50 saved results | 5704 | 1486 |
| Search for case 1200 | 292 | 63 |

Use one Mechanics topic, 40 subtopics of 30 distinct objectives and a numbered suffix on each objective. Six edit controls in the initial preview, 0 px dialog overflow at 320 px, 13 REST calls for save and refresh. Warm navigation to the populated syllabus took 1,149 ms with 12 REST calls. Dark, light and system took 17, 210 and 246 ms to reach the expected root class with no REST calls. No PDF asset appeared in the warm navigation resource timing list. Final shell 63 entries / 989.31 KiB, up 5.64 KiB from baseline. PDF parser and worker remain separate.

Both samples showed slower landing and faster login than the one baseline observation. The corrected dashboard waits for all selections, so the earlier partial result is not equivalent. No field latency, cache hit rate or general speedup inferred.
