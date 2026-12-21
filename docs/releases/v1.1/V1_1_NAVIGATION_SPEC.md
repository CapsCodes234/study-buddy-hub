# Navigation acceptance

Keep / public for guests and a dashboard for students. /subjects should list active workspaces and give access to creation and management. Global syllabus, notes and papers must require a choice with multiple subjects. A single active subject can be opened directly. With none, present creation and restore. Explicit /:subjectId, syllabus and papers links must resolve only current active selections. /exams is the planner. /settings preserves existing management fragments. Verify browser history, highlights, archive, refresh, mobile and identity changes.

Implemented /subjects with ?open=syllabus, notes, papers or import. /analytics compares active subjects. /:subjectId/notes lists saved notes. /:subjectId/syllabus?import=1 opens reviewed file entry. Priorities and papers link by record ID. Unknown or archived IDs never select a fallback. Settings retains subject management and legacy transfer.
