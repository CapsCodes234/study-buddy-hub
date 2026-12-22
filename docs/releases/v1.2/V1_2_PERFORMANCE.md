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

## Intermediate v1.2 result

22 December, 08:43 UTC. One sample at development commit 2aff4db in the same Edge and local QA setup, using the same synthetic data with the new qualification picker and pagination labels. The synthetic user was removed. Background workload varied between runs.

| Visible target | Milliseconds | REST calls |
| --- | ---: | ---: |
| Landing | 1095 | 0 |
| Submit login to onboarding | 1900 | 10 |
| Select three courses to dashboard | 1031 | 14 |
| Subject chooser | 206 | 1 |
| Syllabus | 264 | 0 |
| Dashboard revisit | 155 | 0 |
| Subject list | 618 | 0 |
| Switch course | 259 | 0 |
| Preview 1200 objectives | 339 | 0 |
| Save and first 50 outcomes | 3049 | 13 |
| Unique search hit | 256 | 0 |
| Warm navigation with 1200 | 1350 | 12 |

Dark, light and system changes took 92, 301 and 279 ms. Six preview row controls, one focused priority, zero horizontal overflow at 320 px and zero unrequested PDF loads. Raw JavaScript assets excluding .mjs rose from 1,318,663 to 1,408,730 bytes. The entry file remained 5,715 bytes. The account workspace chunk rose from 67,217 to 121,397 bytes. Device controls include a deferred 6,031-byte push module.

The 1,200-item save and render took about double the initial sample despite the same request count. Subject switching and search also took longer. Repeat these samples under comparable load and separate batch write time from client rendering before release. One observation cannot establish a trend.
