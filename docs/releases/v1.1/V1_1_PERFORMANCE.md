# Measurements

Windows, local Edge headless at 1366 × 800, Vite preview of the v1.0 production-mode QA build, Supabase on loopback. Single cold run during other validation. Navigation to first landing heading 1,016 ms, login submission to Get Started 3,971 ms (10 REST requests), selection to first dashboard button 560 ms (10), syllabus click to Import CSV 343 ms (8). The first dashboard paint was premature during multi-selection. These figures are a laboratory sample and include automation overhead.

Baseline production build precaches 59 entries totalling 983.67 KiB. Keep PDF processing out of initial page and shell transfers. Aim for a shell below 1.3 MiB, bounded preview DOM and responsive input during parsing. Measure the final build and record context before drawing conclusions.

First local import build, Edge 1366 × 800, isolated QA, one sample per file. Mathematics/Physics/IT CSV select to preview 262/207/169 ms. Submit through dialog closure including query refresh 801/1381/1274 ms. PDF selection to review 2010/2671/1480 ms. PDF.js 406 kB and worker 1071 kB uncompressed were separate lazy assets. Static shell 1011.09 KiB.

Second local build with navigation and update changes precached 63 assets and 988.54 KiB, below the 1.3 MiB budget. The planner follow-up built with 988.72 KiB. The original-source run measured a cold landing of 772 ms and login of 2049 ms on the first UI build. Final paired subject switching, larger data, theme and field checks remain unverified.
