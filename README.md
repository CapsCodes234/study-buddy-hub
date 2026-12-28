# Study Buddy Hub

[Open Study Buddy Hub](https://study-buddy-hub.vercel.app/) · [First session guide](docs/releases/v1.2/V1_2_PILOT_GUIDE.md) · [Architecture](docs/ARCHITECTURE.md) · [Operations](docs/OPERATIONS.md) · [Backup and recovery](docs/BACKUP_AND_RECOVERY.md) · [Releases](https://github.com/CapsCodes234/study-buddy-hub/releases)

Study Buddy Hub helps students plan revision, from school subjects and A Levels to university modules and independent courses. Bring your own syllabus, record confidence as you study, and compare marks across practice papers. Students on other courses can create their own subjects.

![Study dashboard with three example subjects, what to revise next, recent papers and coming dates](docs/releases/v1.2.1/dashboard.png)

## What's new in v1.2.4

The welcome page offers to install the app, with one button where the browser allows it and short steps elsewhere. Not now is respected, and Settings keeps the option. [What changed and why](docs/releases/v1.2.4/IMPROVEMENTS.md)

From v1.2.3: reminders that are due together arrive as one notification, and none of them expires because it had to wait for the others. [More about v1.2.3](docs/releases/v1.2.3/IMPROVEMENTS.md)

From v1.2.2: the app opens more dependably. If your account can't be loaded at first, it tries again by itself and says what is wrong if that doesn't help. A first visit downloads about 80% less. [More about v1.2.2](docs/releases/v1.2.2/IMPROVEMENTS.md)

From v1.2.1: show what you type in password fields. Choose a chapter and land on it. Ratings and finished tasks show at once, with an undo for a slip. Forms ask before they discard typed work, and Back returns to where you were. [More about v1.2.1](docs/releases/v1.2.1/IMPROVEMENTS.md)

From v1.2: find Cambridge AS & A Level and IGCSE courses by name, code or category. Organize outcomes by stage and jump to any topic in a large syllabus. Turn an outcome into a task in **Planner** and, if you choose, [get a private reminder](docs/releases/v1.2/V1_2_NOTIFICATION_ARCHITECTURE.md) on the devices you connect.

## Find your way around

The dashboard summarizes your work. Use **Subjects → All subjects** to select or manage a course. A global shortcut opens the only active course or asks you to choose. Open a course for its overview, syllabus, notes and papers. **Study progress** compares real ratings and scores across subjects. A stable accent identifies each subject while light, dark, device, contrast and motion preferences stay global.

[Read the student import guide](docs/releases/v1.1/IMPORTING.md) for templates, CSV column mapping, searchable PDF review and an optional external conversion prompt. The app reads files locally and saves confirmed academic records to your account. Save before choosing **Update now**. Other tabs can wait until their work is saved.

![Mathematics syllabus with search, filters, a topic list and confidence ratings](docs/releases/v1.2.1/syllabus.png)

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
npm run test:smoke
node --test scripts/*.test.mjs
npm audit --omit=dev
npm audit
npx supabase test db --local
npx supabase db lint --local --schema public,private --level warning --fail-on error
git diff --check
```

`npm run test:smoke` opens the production build in Chrome against an in-memory backend, so it needs no account or database. Set `SBH_BROWSER=msedge` to use Edge. The longer journeys in `npm run test:e2e` need the [isolated QA setup](docs/qa/V1_OPERATIONS.md) with synthetic accounts, a disposable database and a local mail catcher. CI needs no production credentials. [Operations](docs/OPERATIONS.md#which-checks-run-where) lists what CI covers and what it doesn't.

## Architecture and deployment

React 18 and TypeScript run in a Vite SPA with React Router, TanStack Query, Tailwind and Radix UI. Supabase Auth supplies the session. PostgreSQL policies, ownership constraints and version-aware database functions protect study records. The browser uses the typed public client. Vercel serves the built `dist` directory and rewrites deep links. The app shell can be installed. Network access is needed to retrieve or change academic records.

Start with [Architecture](docs/ARCHITECTURE.md) and [Operations](docs/OPERATIONS.md), which covers releases, rollback and pausing reminders. The [first operator guide](docs/qa/V1_OPERATIONS.md) still describes the Vercel configuration, callback URLs and account deletion. Earlier design and revival documents are historical planning material. The code, the migrations and these guides take precedence.

## Data and limitations

- **Settings → Export study data** creates an unencrypted JSON archive of active study records. Restore archived subjects first if needed. Keep the file private.
- **Import an earlier backup** reads a student-selected pre-v1 backup. Recheck the source and destination before confirming. Earlier browser storage is left untouched. The v1 archive is for reading and portability, not one-click restore.
- Confidence is self-reported. Mean paper scores weight each attempt equally. Rule-based recommendations run without an AI provider. No private study records are sent to an inference service.
- Notifications depend on your browser, connection and device settings, so some can arrive late or not at all. Keep your own record of exam dates.
- Full offline editing, remote file storage, live generative AI and complete official curriculum content are outside v1. Sign out before handing a shared device to someone else.

## License

No project license has been declared. Third-party packages retain their own licenses.
