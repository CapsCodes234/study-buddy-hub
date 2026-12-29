# Architecture

Study Buddy Hub is a React and TypeScript single-page app. Vercel serves the built files. Supabase provides sign-in, PostgreSQL and one Edge Function. This page describes the current system and points to the detail.

| Part | What it does | Detail |
| --- | --- | --- |
| App shell | One header, one loading screen and routes loaded on demand. The page keeps its place on Back, and a link to a section or chapter opens it below the header | [App.tsx](../src/App.tsx), [Header.tsx](../src/components/layout/Header.tsx) |
| Accounts | The session comes from Supabase Auth. Changing account clears all study data from memory | [Account boundary](architecture/V1.md#account-boundary) |
| Opening the app | The profile, subjects and study records share one rule for failed requests. A failure that can pass by itself is repeated once, a refusal isn't. Then the screen says what is wrong and the student can retry | [recovery.ts](../src/lib/recovery.ts) |
| Study records | Each query is limited to the signed-in student and checked again by row-level security. Changes go through functions that reject an outdated version | [Ownership table](architecture/V1.md#ownership-and-persistence) |
| Imports | CSV files and searchable PDFs are read on the device and reviewed before anything is saved | [Import design](releases/v1.2/V1_2_IMPORT_ARCHITECTURE.md) |
| Stages and long syllabuses | Outcomes keep their stage and page. The chapter list resolves the page first, then opens the chapter | [Academic stages](releases/v1.2/V1_2_ACADEMIC_STAGES.md) |
| Catalogue | Cambridge subject names and codes only. Students supply their own outcomes | [Catalogue](releases/v1.2/V1_2_CATALOGUE.md) |
| Reminders | A database job runs each minute and calls the function only when something is due. One alert covers everything due on a device and never names a subject or task | [Reminders](REMINDERS.md), [notification design](releases/v1.2/V1_2_NOTIFICATION_ARCHITECTURE.md) |
| Achievements | As the last step of each save that can affect them, the database works them out from the saved records and keeps each with the time of that save. A tab celebrates those that carry the time of one of its own saves. Reading them uses nothing up | [Achievements](MOTIVATION.md) |
| Study streaks | As the last step of a save, the database decides whether it was study and records the student's own date. Changes of one account that matter for this take that step one after the other. The app sends the time zone with each save. One summary feeds the header, the dashboard and the achievements | [Study streaks](MOTIVATION.md#study-streaks) |
| Installed app | The shell works offline, study records don't. An update waits until the student accepts it. `src/lib/install.ts` holds the browser's installation offer for the welcome page and Settings | [Caching](architecture/V1_1.md#caching-and-recovery) |
| Backups | Encrypted exports that the owner makes and tests | [Backup and recovery](BACKUP_AND_RECOVERY.md) |

## Rules that must hold

- The browser holds only the public key. Service, signing and encryption keys stay on the server.
- Row-level security and ownership constraints protect records even if a client filter is wrong. The [database tests](../supabase/tests/database) check this on every pull request.
- Text a student has typed isn't discarded without asking. A failed save keeps the form open. The app never repeats a save by itself.
- A lost connection never signs a student out or shows the guest pages while a sign-in is saved.
- An open workspace can keep the same student's data during a connection failure, with a warning. A refusal hides it until a successful refresh, but a form that is open keeps its text. Two kinds of refusal get a second look first: a 401 with both `PGRST303` and `JWT issued at future`, and a saved sign-in that differs from the expected one, because another tab can announce a new sign-in just before this tab can read it. The app never asks as a guest or for another account. [Supabase documents the clock fix in PostgREST 14.18](https://supabase.com/kb/troubleshooting/postgrest-error-pgrst303-jwt-issued-at-future-dc3630). A project upgrade needs separate approval and a verified backup.
- No study record goes to an AI provider or a tracking service.

## Shared interface parts

- Colours, the heading scale, focus ring and header height come from [theme.css](../src/styles/theme.css) and [index.css](../src/index.css). The ring is in a cascade layer and shows for keyboard users only.
- Use `PasswordInput` for every password, `StudyDialog` for every form that adds or edits a record, and `reveal()` to bring a section into view.

The documents under `docs/architecture/STUDY_BUDDY_HUB_*` and `docs/implementation` are earlier plans. Where they differ, the migrations, the code and this page are right.
