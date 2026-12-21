# Measurements

Windows, local Edge headless at 1366 × 800, Vite preview of the v1.0 production-mode QA build, Supabase on loopback. Single cold run during other validation. Navigation to first landing heading 1,016 ms, login submission to Get Started 3,971 ms (10 REST requests), selection to first dashboard button 560 ms (10), syllabus click to Import CSV 343 ms (8). The first dashboard paint was premature during multi-selection. These figures are a laboratory sample and include automation overhead.

Baseline production build precaches 59 entries totalling 983.67 KiB. Keep PDF processing out of initial page and shell transfers. Aim for a shell below 1.3 MiB, bounded preview DOM and responsive input during parsing. Measure the final build and record context before drawing conclusions.
