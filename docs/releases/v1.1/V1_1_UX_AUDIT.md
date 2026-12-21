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
