import { Link } from 'react-router-dom';
import { ArrowUpRight, BookOpen, CalendarPlus, FileText, Plus } from 'lucide-react';
import { useAuth } from '@/features/auth/useAuth';
import { StudyMomentum } from '@/components/streaks/StudyMomentum';
import { Agenda, ConfidenceBar, Priorities, RecentAttempts } from '@/components/study/Summary';
import { Button } from '@/components/ui/button';
import { displayDate, summarize, type Workspace } from '@/features/study/model';
import { destination } from '@/features/subjects/destinations';
import { useToday } from '@/features/study/useToday';

export default function Dashboard({ user, subjects, topics, data }: Workspace) {
  const { profile } = useAuth();
  const today = useToday();
  const summary = summarize(topics, data.attempts);
  const first = profile?.display_name?.trim().split(/\s+/)[0];
  return <>
    <div className="action-row">
      <div>
        <p className="mb-1 text-sm font-medium text-muted-foreground">{displayDate(today)}</p>
        <h1 className="page-title">{first ? 'Welcome, ' + first : 'Study dashboard'}</h1>
      </div>
      <Button asChild><Link to="/exams?new=study"><CalendarPlus />Plan a session</Link></Button>
    </div>
    {topics.length || data.attempts.length ?
      <dl className="grid grid-cols-2 gap-y-5 rounded-xl bg-primary px-5 py-6 text-primary-foreground dark:border dark:bg-card dark:text-card-foreground sm:grid-cols-4 sm:px-7">
        {[
          ['Outcomes rated', summary.rated + ' / ' + summary.total],
          ['Confident', summary.total ? summary.percent + '%' : '—'],
          ['To revise', summary.review.length],
          ['Mean paper score', summary.average === null ? '—' : summary.average + '%'],
        ].map(([name, value]) => <div key={name} className="min-w-0 sm:border-l sm:border-current/25 sm:pl-6 sm:first:border-0 sm:first:pl-0">
          <dt className="text-xs dark:text-muted-foreground sm:text-sm">{name}</dt>
          <dd className="mt-1 text-2xl dark:text-primary font-semibold tabular-nums tracking-tight sm:text-3xl">{value}</dd>
        </div>)}
      </dl> :
      <section className="flex flex-wrap items-center justify-between gap-4 rounded-xl bg-primary p-6 text-primary-foreground dark:border dark:bg-card dark:text-card-foreground">
        <div className="max-w-xl">
          <h2 className="text-xl font-semibold tracking-tight">Start with your first outcome</h2>
          <p className="mt-2 text-sm leading-relaxed">Add the topics from your syllabus and rate your confidence. You can also log a paper straight away.</p>
        </div>
        <Button variant="secondary" className="max-w-full" asChild><Link to={destination(subjects,'syllabus')}><BookOpen />Open syllabus</Link></Button>
      </section>}
    <nav aria-label="Quick actions" className="flex flex-wrap gap-2">
      {(['syllabus','papers','notes','import'] as const).map((action,i)=>
        <Button key={action} size="sm" variant="outline" asChild><Link to={destination(subjects,action)}>
          {['Syllabus','Past papers','Notes','Import CSV or PDF'][i]}</Link></Button>)}
      <Button size="sm" variant="outline" asChild><Link to="/analytics">Study progress</Link></Button>
    </nav>
    <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
      <div className="min-w-0 space-y-5">
        <section className="panel">
          <div className="action-row">
            <h2 className="section-title"><Link to="/subjects">My subjects</Link></h2>
            <Button asChild variant="link" size="sm"><Link to="/subjects"><Plus />Manage</Link></Button>
          </div>
          <ul className="divide-y">{subjects.map(subject => {
            const list = topics.filter(t => t.subjectId === subject.id);
            const papers = data.attempts.filter(a => a.user_subject_id === subject.userSubjectId);
            const { confident, average } = summarize(list, papers);
            return <li key={subject.id} className="space-y-3 py-5 last:pb-1">
              <Link className="group flex items-center justify-between gap-2" to={'/' + subject.id}>
                <h3 className="flex min-w-0 items-center gap-2 font-semibold group-hover:underline">
                  <span className="h-5 w-1.5 shrink-0 rounded-sm dark:brightness-150" style={{ background: subject.color }} />{subject.name}
                </h3><ArrowUpRight aria-hidden className="size-4 shrink-0 text-muted-foreground" />
              </Link>
              {list.length > 0 && <ConfidenceBar topics={list} />}
              <div className="flex flex-wrap gap-x-5 gap-y-2 text-sm">
                <Link to={'/' + subject.id + '/syllabus'} className="inline-flex min-h-8 items-center gap-1.5 font-medium hover:underline">
                  <BookOpen aria-hidden className="size-4 text-muted-foreground" />
                  {list.length ? confident + '/' + list.length + ' confident' : 'Add outcomes'}
                </Link>
                <Link to={'/' + subject.id + '/papers'} className="inline-flex min-h-8 items-center gap-1.5 font-medium hover:underline">
                  <FileText aria-hidden className="size-4 text-muted-foreground" />
                  {average === null ? 'Log a paper' : papers.length + (papers.length === 1 ? ' paper' : ' papers') + ' · ' + average + '% mean'}
                </Link>
              </div>
            </li>;
          })}</ul>
        </section>
        <RecentAttempts attempts={data.attempts} subjects={subjects} />
      </div>
      <div className="min-w-0 space-y-5">
        <StudyMomentum user={user} />
        <Priorities topics={topics} subjects={subjects} deadlines={data.deadlines} />
        <Agenda data={data} topics={topics} subjects={subjects} />
      </div>
    </div>
    <p className="text-xs leading-relaxed text-muted-foreground">Confidence comes from your own ratings across all listed outcomes. Each marked attempt counts equally in the mean, including repeats.</p>
  </>;
}
