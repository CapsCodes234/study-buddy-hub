# Performance evidence

Baseline 22 December 2026. One headless Edge sample at 1366 × 800 on Windows, Node 24, v1.1.0 production-mode build served on 127.0.0.1:4173 with local isolated API 55321. No artificial throttling. Includes automation overhead during other local work. The synthetic account was removed.

| Visible target | Milliseconds | REST calls |
| --- | ---: | ---: |
| Landing | 928 | 0 |
| Submit login to onboarding | 3090 | 10 |
| Select three courses to dashboard | 2048 | 14 |
| Subject chooser | 250 | 1 |
| Syllabus | 240 | 0 |
| Dashboard revisit | 123 | 0 |
| Subject list | 380 | 0 |
| Switch course | 114 | 0 |
| Preview 1200 objectives | 236 | 0 |
| Save and first 50 outcomes | 1500 | 13 |
| Unique search hit | 154 | 0 |
| Warm navigation with 1200 | 1250 | 12 |

One Mechanics topic with 40 subtopics of 30 objectives. Six preview controls, zero horizontal overflow at 320 px, no PDF traffic on warm navigation. Dark, light and system took 150, 227 and 290 ms. Measure the same actions after changes. Keep heavy parsers lazy. No field performance inference.
