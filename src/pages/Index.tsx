import { courseInfo, courseLabel } from '@/features/subjects/catalogue';
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { Header } from '@/components/layout/Header';
import { SubjectTabs } from '@/components/layout/SubjectTabs';
import { OnboardingModal } from '@/components/layout/OnboardingModal';
import { WorkspaceNotice } from '@/components/layout/WorkspaceNotice';
import { SubjectSelectionGate } from '@/components/subjects/SubjectSelectionGate';
import { AuthLoadingScreen } from '@/components/auth/AuthLoadingScreen';
import { Button } from '@/components/ui/button';
import { useCelebrations } from '@/features/achievements/useCelebrations';
import { useStreaks } from '@/features/streaks/useStreaks';
import { useAuth } from '@/features/auth/useAuth';
import { useResolvedSubjects } from '@/features/subjects/useResolvedSubjects';
import { useArchivedUserSubjects } from '@/features/subjects/useUserSubjects';
import { topicsFor, type Workspace } from '@/features/study/model';
import { useStudy } from '@/features/study/useStudy';
import { describeFailure, isRetryableRead } from '@/lib/recovery';
import { useOffline } from '@/lib/useOffline';

const Dashboard = lazy(() => import('@/components/dashboard/Dashboard'));
const Settings = lazy(() => import('@/components/settings/Settings'));
const Subjects = lazy(() => import('@/pages/Subjects'));
const Analytics = lazy(() => import('@/pages/Analytics'));
const Notes = lazy(() => import('@/pages/subjects/Notes'));
const Exams = lazy(() => import('@/pages/Exams'));
const SubjectOverview = lazy(() => import('@/pages/subjects/SubjectOverview'));
const SubjectSyllabus = lazy(() => import('@/pages/subjects/SubjectSyllabus'));
const SubjectPapers = lazy(() => import('@/pages/subjects/SubjectPapers'));

/** Holds the shape of a page while its code loads. */
function PageSkeleton() {
  return <div role="status" className="space-y-6 motion-safe:animate-pulse">
    <span className="sr-only">Opening your workspace…</span>
    <div className="h-9 w-56 max-w-full rounded-lg bg-muted" />
    <div className="h-28 rounded-xl bg-muted" />
    <div className="grid gap-6 lg:grid-cols-2"><div className="h-64 rounded-xl bg-muted" /><div className="h-64 rounded-xl bg-muted" /></div>
  </div>;
}

function ArchivedNotice() {
  const { data } = useArchivedUserSubjects();
  if (!data?.length) return null;
  return <div className="action-row panel text-sm">
    <p>You have {data.length} archived {data.length === 1 ? 'subject' : 'subjects'} with saved work.</p>
    <Button asChild variant="outline"><Link to="/subjects#manage">Restore a subject</Link></Button>
  </div>;
}

function WorkspacePage(props: Workspace) {
  const { subjectId } = useParams();
  const { pathname } = useLocation();
  const path = pathname.replace(/\/+$/, '');
  if (path === '/subjects') return <Subjects {...props} />;
  if (path === '/analytics') return <Analytics {...props} />;
  if (path === '/settings') return <Settings {...props} />;
  if (path === '/exams') return <Exams {...props} />;
  if (!subjectId) return <Dashboard {...props} />;

  const subject = props.subjects.find(item => item.id === subjectId);
  if (!subject) return <section className="panel space-y-4">
    <h1 className="page-title">Subject unavailable</h1>
    <p>Check the link or restore this subject from settings.</p>
    <Button asChild><Link to="/settings#subjects">Manage subjects</Link></Button>
  </section>;
  const Page = path.endsWith('/notes') ? Notes : path.endsWith('/syllabus') ? SubjectSyllabus : path.endsWith('/papers') ? SubjectPapers : SubjectOverview;
  return <>
    <div>
      <Link to="/subjects" className="text-sm text-muted-foreground hover:underline">All subjects</Link>
      <h1 className="page-title my-2 flex items-center gap-3"><span className="h-7 w-1.5 shrink-0 rounded dark:brightness-150" style={{ background: subject.color }} />{subject.name}</h1>
      {subject.catalogueCode && <p className="text-sm text-muted-foreground">{courseLabel(courseInfo(subject.catalogueSlug, subject.catalogueCode))} · {subject.catalogueCode}</p>}
      <SubjectTabs className="mt-4" subjectId={subject.id} />
    </div>
    <Page key={subject.userSubjectId} {...props} subject={subject} />
  </>;
}

export default function Index() {
  const { pathname, hash, search } = useLocation();
  const previousPath = useRef(pathname);
  const navigate = useNavigate();
  const { user, profile, profileLoading, profileRetrying, profileError, completeOnboarding, refreshProfile, signOut } = useAuth();
  const { subjects, data: selections, isPending, failureCount, error: subjectsError, refetch } = useResolvedSubjects();
  const userId = user?.id ?? '';
  const study = useStudy(userId, subjects);
  const topics = useMemo(() => topicsFor(study.data, subjects), [study.data, subjects]);
  const [onboardingSaving, setOnboardingSaving] = useState(false);
  const [onboardingError, setOnboardingError] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const [deniedUser, setDeniedUser] = useState('');
  const offline = useOffline();
  const wasOffline = useRef(offline);

  const pending = !user || profileLoading || isPending || study.pending;
  const errors = [profileError, subjectsError, ...study.errors].filter(error => !!error);
  const failed = errors.length > 0;
  const failure = describeFailure(errors);
  // Only a connection problem can leave this account's open workspace on screen.
  // A rejected refresh can still have cached data, including the name in the header and tab.
  // Loading again or a network failure on Retry doesn't undo a refusal. Only a successful refresh does.
  const restricted = failure !== 'connection' || (!!userId && deniedUser === userId && (failed || pending));
  useEffect(() => { setDeniedUser(restricted ? userId : ''); }, [restricted, userId]);
  const loaded = !!(profile && selections && !study.missing);
  const available = loaded && !restricted;
  const settled = available && !failed && !pending;
  // Optional and asked for last, so it never delays the workspace.
  const { data: streaks, take } = useStreaks(userId, settled);
  useCelebrations({ loaded: available, ready: settled }, { user: userId, subjects, topics, data: study.data }, streaks, take);
  const picking = !subjects.length && (pathname === '/' || /^\/exams\/?$/.test(pathname));
  const title = restricted ? undefined : subjects.find(subject => subject.id === pathname.split('/')[1])?.name;
  useEffect(() => {
    document.title = (title || (pathname === '/' ? 'Dashboard' : pathname === '/exams' ? 'Planner' : pathname === '/subjects' ? 'Subjects' : pathname === '/analytics' ? 'Progress' : 'Settings')) + ' · Study Buddy Hub';
    return () => { document.title = 'Study Buddy Hub'; };
  }, [pathname, title]);
  useEffect(() => {
    if (pending) return;
    if (previousPath.current !== pathname && !hash && !new URLSearchParams(search).has('highlight')) document.getElementById('workspace')?.focus({ preventScroll: true });
    previousPath.current = pathname;
  }, [pathname, pending, hash, search]);

  async function refresh() {
    if (refreshing) return;
    setRefreshing(true);
    await Promise.all([refreshProfile(), refetch(), study.refresh()]);
    setRefreshing(false);
  }
  useEffect(() => {
    // Whatever failed without a connection loads once when the device is back online.
    if (wasOffline.current && !offline && failed && errors.every(isRetryableRead)) void refresh();
    wasOffline.current = offline;
  });

  if (pending) return <AuthLoadingScreen retrying={profileRetrying || (isPending && failureCount > 0) || study.retrying} />;
  async function signInAgain() {
    await signOut().catch(() => undefined);
    navigate('/login', { replace: true });
  }
  async function onboarding(action: () => Promise<unknown>) {
    if (onboardingSaving) return;
    setOnboardingSaving(true);
    setOnboardingError('');
    try {
      await action();
    } catch {
      setOnboardingError('Check your connection and try again.');
    } finally {
      setOnboardingSaving(false);
    }
  }

  return <div className="min-h-screen bg-background">
    {!restricted && <Header user={userId} subjects={subjects} />}
    <main id="workspace" tabIndex={-1} className="mx-auto max-w-7xl space-y-6 px-4 py-6 focus:outline-none sm:px-6 sm:py-8 lg:px-8">
      {(failed || offline) && <WorkspaceNotice failure={offline ? 'offline' : failure} open={available}
        refreshing={refreshing} onRetry={() => void refresh()} onSignIn={() => void signInAgain()} />}
      {available && profile.onboarding_status !== 'completed' &&
        <OnboardingModal open onComplete={() => onboarding(completeOnboarding)} onSignOut={() => onboarding(signOut)}
          completing={onboardingSaving} errorMessage={onboardingError} />}
      {/* Hidden rather than removed after a refusal, so a form that is open keeps its text. */}
      {loaded && profile.onboarding_status === 'completed' && <div hidden={restricted} className="space-y-6">
        {picking ? <>
          <ArchivedNotice />
          {pathname !== '/' && <Suspense fallback={<PageSkeleton />}>
            <Exams user={user.id} subjects={subjects} topics={topics} data={study.data} />
          </Suspense>}
          <SubjectSelectionGate bullets={[]} pastPapers={[]} onComplete={() => void refetch()} />
        </>
        : <Suspense fallback={<PageSkeleton />}>
            <WorkspacePage user={user.id} subjects={subjects} topics={topics} data={study.data} />
          </Suspense>}
      </div>}
    </main>
  </div>;
}
