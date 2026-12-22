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

## Controlled comparison and resolution · 22 December, 17:18 UTC

Windows Edge at 1366 × 800, Node 24.24.0, local production builds on 4173 and the same isolated API on 55321. Start with the 1,200-row fixture above. Each of three runs per condition used a fresh account, the same prior three subject selections, a small import and confidence edits, then the same large sheet. Clear the user after each run. Use exact syllabus codes when choosing courses in the previous client. All nine runs and cleanup passed. An earlier build-startup timeout during login was excluded before measuring. The unused development server and its API services were paused after that failure to reduce memory pressure.

| Client and QA schema | Save to visible page, ms, three runs | Median | Review | Writes | Refresh | Post-refresh DOM | Click to DOM |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| v1.1, 20 | 6000 / 8845 / 6219 | 6219 | 197 | 5278 | 513 | 129 | 5642 |
| v1.2, 20 | 2812 / 3348 / 10658 | 3348 | 159 | 2703 | 107 | 139 | 2949 |
| v1.2, 21 | 1595 / 1844 / 3377 | 1844 | 151 | 1190 | 130 | 115 | 1435 |

All phases are independent medians in milliseconds. Review spans the file input change to the preview count. Record click time in capture phase and first page count via MutationObserver. Resource Timing separates click to last insert response, then last insert to last read response. Post-refresh includes client calculations, selectors and React updates until the count appears. The browser harness also includes actionability and locator waits. Individual stage, selection and accordion costs overlap these phases and were not independently isolated. All conditions used nine write batches, 13 REST calls through the save, no premature PDF load and bounded rendering. The UI bundle was unchanged between the two v1.2 conditions.

Database EXPLAIN ANALYZE under the authenticated role in rolled-back QA transactions isolated the recursive parent check. One 1,200-row statement spent 2,049.489 of 2,622.598 ms in that trigger. A cached indexed parent lookup with a visited-ID guard spent 239.040 of 880.088 ms. The function still checks the account and subject at every step, runs with invoker rights and rejects loops. Migration 20261222171405 is a separate function replacement after the rehearsed 17 to 20 transition. No student rows, policies, indexes or API contracts changed. The original migration files are unchanged. Keep the pre-change schema for a forward restoration if needed. QA passed 134 assertions including deep hierarchy, self-link, descendant cycle and privilege checks. Rehearse the additional step and verify the old client against 21 before hosted rollout.

The median observed wait fell 45% against the same v1.2 build before optimization. The earlier 1,500 ms baseline was a single observation on a different workload state. The measured click-to-DOM median is now 1,435 ms. The updated browser wait still exceeds that single older observation by 344 ms, but is much lower than the repeated v1.1 comparison. Host pressure varied materially, including less than 1 GB of available memory during startup. These sequential samples support the trigger fix but cannot predict production latency or guarantee the same timings on tablets.
