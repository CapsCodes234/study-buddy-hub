# Defect and interaction inventory

| ID | Severity | Reproduction and observation | Expected result and cause | Resolution and evidence |
| --- | --- | --- | --- | --- |
| NAV1 | High | Select IT, Maths and Physics and open the dashboard syllabus action. Edge followed /it/syllabus. | Offer a choice. CTA uses array index zero and the first insert refreshes the dashboard mid-selection. | Pending route picker and selection gate fix |
| NAV2 | Medium | Visit /subjects. Edge showed Subject unavailable. All subjects link opens dashboard. | Dedicated overview. Only parameterized route and settings fragment exist. | Pending |
| NAV3 | Medium | New account without subjects gets the selection gate for nearly every route. | Preserve global context and recovery. Gate replaces the workspace. | Pending |
| IMP1 | High | Choose each supplied CSV. All three show Remove duplicate headers in Edge and parser. | Ignore blank separators. Header set includes empty names. | Pending indexed mapping |
| IMP2 | High | Read combined data without empty separators. | Independent component and outcome streams. Parser currently chooses one and rejects percentages. | Pending |
| APP1 | Medium | Open a catalogue workspace or subject colour settings. | Preserve global theme. Route provider currently writes document-wide properties for three IDs. | Pending |
| PWA1 | Medium | Owner saw an old version after release. | Verifiable update action. Existing prompt depends on tab state and transient notification. Historical cause unproven. | Pending two-build test |

The baseline browser walkthrough exercised public entry, login, zero subjects, initial multi-selection, dashboard shortcut, syllabus file picker, cancellation, invalid subject and settings. Rerun full student journeys and add route, import, update and accessibility probes before merge.

## Evidence at b3096f1 and follow-up

- NAV1 and NAV2 fixed. Edge confirmed multiple selections, explicit target choice, history and global papers. The dashboard's conditional shortcut handles one subject. Subjects has its own protected route, active course links and manager.
- NAV3 fixed for the dashboard and subject picker. First run through /exams found the empty planner lacked onboarding tabs. A follow-up restores the selector alongside the planner. Check V1_1_VALIDATION.md for retest status.
- IMP1 and IMP2 fixed. All original rows reconciled. Tested ambiguous columns, conflict acknowledgement, independent components, failure between sections, retry and owner isolation. The corrected PDF test uses the accessible textbox role for prefilled text.
- APP1 fixed. Former global subject overrides are inactive. Unknown global appearance preferences fall back to system. Edge exercised historical Physics storage with dark system mode. Verify final accent contrast visually before sign-off.
- PWA1 mitigated. A real v1.0 to v1.1 upgrade passed without cache clearing. A second worker transition preserved another tab's input. The original user's browser cause cannot be established retrospectively.

## Candidate review · f33a34b

Edge covered widths of 320, 375, 390, 768, 1024, 1440 and 1920 CSS pixels. The selected axe rules reported zero violations on landing, dashboard, syllabus, dark Settings and the import dialog. Reviewed rendered screenshots including the planner, paper entry, syllabus, dashboard and appearance. Keyboard activation followed the revision link to one focused outcome. The large import dialog had no horizontal overflow at 320 px. These samples provide no screen-reader or full conformance certification.

Retuned custom subject colors after finding insufficient separation from dark surfaces. Across all 12 swatches, calculated indicator contrast was 3.39–6.49 on the tested light surface and 3.49–7.74 on the dark surface with the display adjustment. The accent is an indicator. Subject names remain text. Regression tests cover both palettes. Same-file reselection works after a file choice. Formula-like academic content in the advanced CSV now round trips through the explicitly marked protection scheme.
