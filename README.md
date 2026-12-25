# Study Buddy Hub

[Open Study Buddy Hub](https://study-buddy-hub.vercel.app/) · [First session guide](docs/releases/v1.2/V1_2_PILOT_GUIDE.md) · [Architecture and privacy](docs/architecture/V1_1.md) · [Operations and testing](docs/qa/V1_1_OPERATIONS.md) · [v1.2 release report](docs/releases/v1.2/V1_2_RELEASE_REPORT.md)

Study Buddy Hub helps students plan revision, from school subjects and A Levels to university modules and independent courses. Bring your own syllabus, record confidence as you study, and compare marks across practice papers. Students on other courses can create their own subjects.

![Study dashboard with three example subjects and a prioritized revision list](docs/qa/dashboard-v1-1.png)

## What's new in v1.2

Find Cambridge AS & A Level and IGCSE courses by name, code or category. Organize outcomes by stage and jump to any topic in a large syllabus. Turn an outcome into a task in **Planner** and, if you choose, [get a private reminder](docs/releases/v1.2/V1_2_NOTIFICATION_ARCHITECTURE.md) on the devices you connect.

## Find your way around

The dashboard summarizes your work. Use **Subjects → All subjects** to select or manage a course. A global shortcut opens the only active course or asks you to choose. Open a course for its overview, syllabus, notes and papers. **Study progress** compares real ratings and scores across subjects. A stable accent identifies each subject while light, dark, device, contrast and motion preferences stay global.

[Read the student import guide](docs/releases/v1.1/IMPORTING.md) for templates, CSV column mapping, searchable PDF review and an optional external conversion prompt. The app reads files locally and saves confirmed academic records to your account. Save before choosing **Update now**. Other tabs can wait until their work is saved.

![Mathematics syllabus showing sample outcomes, confidence ratings and filters](docs/qa/syllabus-v1-1.png)

## A typical revision week

1. Create an account and choose up to seven active subjects. The catalogue covers Cambridge International AS & A Level and IGCSE. Add a custom subject for other courses. Archiving a subject hides it without losing its study records.
2. Open **Syllabus** and add a chapter, optional subtopic and learning outcome. Or choose **Import CSV or PDF** to review your material and download an example. Check your exam year and use material you have permission to import. The catalogue provides subject labels. You supply your own outcomes.
3. Add notes, set a chapter deadline and mark outcomes **Needs revision**, **In progress** or **Confident**. The dashboard suggests unfinished work using those ratings and dates.
4. Use **Papers** to enter a score and maximum, or leave the mark blank to plan an attempt. Compare results for one component. A score of zero counts. Repeated attempts count separately. No examination papers, grade thresholds or forecasts are supplied.
5. Add sessions, exams and reminders in **Planner**. Scheduled minutes describe your plan. Record what went well and what to do next in your weekly reflection. Reminders appear inside the app. Connect a device to get them as notifications too.

## Local development

Use Git, Docker Desktop with Linux containers, Node.js 24 and npm. The repository pins the Supabase CLI in the lockfile. On Windows, use `npm.cmd` and `npx.cmd` if PowerShell restricts script execution.

```sh
git clone https://github.com/CapsCodes234/study-buddy-hub.git
cd study-buddy-hub
npm ci
npm run db:start
npx supabase status
```

Keep the CLI output private. Copy `.env.example` to `.env.local`. Set `VITE_SUPABASE_URL` to the local API URL (normally `http://127.0.0.1:54321`) and `VITE_SUPABASE_PUBLISHABLE_KEY` to its **publishable** key or legacy **anon** key. Never put a secret, service role, or AI provider key in a browser variable. Restart Vite whenever configuration changes.

```sh
npm run dev
```

Open [127.0.0.1:8080](http://127.0.0.1:8080/). A fresh local stack applies the migrations and seed. Local development needs no hosted project link. The default reduced stack omits optional Studio, Realtime, Edge Runtime, image proxy and Postgres Meta to reduce startup load. Leave Docker running while you work.

## Checks

```sh
npm run lint
npm run typecheck
npm test
npm run build
npm audit --omit=dev
npm audit
npx supabase test db --local
npx supabase db lint --local --schema public,private --level warning --fail-on error
git diff --check
```

For browser tests, follow the [isolated QA setup](docs/qa/V1_OPERATIONS.md) first. The suite uses synthetic accounts, a disposable database and a local mail catcher. The ordinary unit suite and CI build require no production credentials.

## Architecture and deployment

React 18 and TypeScript run in a Vite SPA with React Router, TanStack Query, Tailwind and Radix UI. Supabase Auth supplies the session. PostgreSQL policies, ownership constraints and version-aware database functions protect study records. The browser uses the typed public client. Vercel serves the built `dist` directory and rewrites deep links. The app shell can be installed. Network access is needed to retrieve or change academic records.

Use the [operator guide](docs/qa/V1_OPERATIONS.md) for Vercel configuration, previews, callback URLs, database migration gates, smoke checks, rollbacks and account deletion. The original design and revival documents remain historical planning material. The current implementation, versioned SQL and linked v1 guides supersede proposed functionality.

## Data and limitations

- **Settings → Export study data** creates an unencrypted JSON archive of active study records. Restore archived subjects first if needed. Keep the file private.
- **Import an earlier backup** reads a student-selected pre-v1 backup. Recheck the source and destination before confirming. Earlier browser storage is left untouched. The v1 archive is for reading and portability, not one-click restore.
- Confidence is self-reported. Mean paper scores weight each attempt equally. Rule-based recommendations run without an AI provider. No private study records are sent to an inference service.
- Notifications depend on your browser, connection and device settings, so some can arrive late or not at all. Keep your own record of exam dates.
- Full offline editing, remote file storage, live generative AI and complete official curriculum content are outside v1. Sign out before handing a shared device to someone else.

## License

No project license has been declared. Third-party packages retain their own licenses.
