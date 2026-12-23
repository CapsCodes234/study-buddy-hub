import { ArrowRight, CalendarDays, CheckCircle2, Circle, CircleDot, ListChecks } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import {
  dayDistance, displayDate, marksPercentage, studyPriorities, summarize,
  type ActiveSubject, type Attempt, type Deadline, type Topic, type Workspace,
} from '@/features/study/model';
import { canComplete, eventDate, eventKind, eventTypes } from '@/features/study/planning';
import { useToday } from '@/features/study/useToday';

export function ConfidenceBar({ topics }: {topics: Topic[]}) {
  const { confident, review, rated, total } = summarize(topics, []);
  const practising = rated - confident - review.length;
  return <div className="space-y-2">
    <div className="flex h-2.5 overflow-hidden rounded-full bg-muted" aria-hidden>
      {total > 0 && <>
        <div className="bg-status-green" style={{ width: confident / total * 100 + '%' }} />
        <div className="bg-status-amber" style={{ width: practising / total * 100 + '%' }} />
        <div className="bg-status-red" style={{ width: review.length / total * 100 + '%' }} />
      </>}
    </div>
    <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground">
      <span className="inline-flex items-center gap-1"><CheckCircle2 className="size-3.5 text-status-green" aria-hidden />{confident} confident</span>
      <span className="inline-flex items-center gap-1"><CircleDot className="size-3.5 text-status-amber" aria-hidden />{practising} in progress</span>
      <span className="inline-flex items-center gap-1"><Circle className="size-3.5 text-status-red" aria-hidden />{review.length} to revise</span>
      <span>{total - rated} new</span>
    </div>
  </div>;
}

export function Priorities({ topics, deadlines, subjects }: {topics: Topic[]; deadlines: Deadline[]; subjects: ActiveSubject[]}) {
  const picks = studyPriorities(topics, deadlines);
  return <section className="panel">
    <div className="mb-2 flex items-center gap-2"><ListChecks aria-hidden className="size-5 text-accent" />
      <h2 className="section-title">What to revise next</h2></div>
    {picks.length > 0 ? <>
      <p className="text-sm text-muted-foreground">Needs revision comes first, then work in progress and new outcomes. Earlier deadlines break ties.</p>
      <ul className="mt-3 divide-y">{picks.map(topic => <li key={topic.id}>
        <Link className="group flex items-center justify-between gap-3 py-3 text-sm" to={'/' + topic.subjectId + '/syllabus?highlight=' + topic.id}>
          <div className="min-w-0">
            <p className="mb-1 text-xs text-muted-foreground">{subjects.find(s => s.id === topic.subjectId)?.name} · {topic.mainTopic}</p>
            <p className="line-clamp-3 font-medium group-hover:underline">{topic.bulletText}</p>
            <p className="mt-1 text-xs text-muted-foreground">{topic.status === 'Red' ? 'Needs revision' : topic.status ? 'In progress' : 'Not started'}</p>
          </div>
          <ArrowRight aria-hidden className="size-4 shrink-0" />
        </Link>
      </li>)}</ul>
    </> : <p className="mt-3 text-sm text-muted-foreground">
      {topics.length ? 'You’ve rated all outcomes confident. Try a timed paper to check your understanding.' :
        'Add your learning outcomes to see suggestions based on your confidence ratings and deadlines.'}
    </p>}
  </section>;
}

export function Agenda({ data, subjects, topics }: Omit<Workspace, 'user'>) {
  const today = useToday();
  const subjectFor = (id: string | null) => subjects.find(s => s.userSubjectId === id);
  const chapterIds = new Set(topics.map(t => t.chapterId));
  const upcoming = [
    ...data.events.filter(row => !row.completed_at && (!row.user_subject_id || subjectFor(row.user_subject_id)) && (canComplete(row) || eventDate(row) >= today)).map(event => ({
      id: event.id, title: event.title, subject: subjectFor(event.user_subject_id),
      kind: event.source_entity_type === 'paper_plan' ? 'Paper' : eventTypes[eventKind(event)],
      date: eventDate(event), time: event.is_all_day ? '' : new Date(event.start_at).toLocaleTimeString([], {hour: '2-digit', minute: '2-digit'}),
    })),
    ...data.deadlines.filter(row => row.status === 'planned' && chapterIds.has(row.custom_syllabus_node_id)).map(row => ({
      id: row.id, title: row.title_override ?? 'Chapter deadline', kind: 'Deadline',
      date: row.due_at.slice(0, 10), time: '', subject: subjectFor(row.user_subject_id),
    })),
  ].sort((a,b) => a.date.localeCompare(b.date));
  const nextExam = upcoming.find(item => item.kind === 'Exam' || item.kind === 'Mock exam');
  const entries = upcoming.slice(0, 4);
  if (nextExam && !entries.includes(nextExam)) entries.push(nextExam);
  return <section className="panel">
    <div className="action-row">
      <h2 className="section-title flex items-center gap-2"><CalendarDays className="size-5 text-accent" aria-hidden />Coming up</h2>
      <Button variant="link" size="sm" asChild><Link to="/exams">Planner <ArrowRight /></Link></Button>
    </div>
    {entries.length ? <ul className="mt-2 divide-y">{entries.map(entry => {
      const days = dayDistance(entry.date, today);
      const when = days < 0 ? 'Overdue' : days === 0 ? 'Today' : days === 1 ? 'Tomorrow' : 'In ' + days + ' days';
      return <li key={entry.id}>
        <Link to={entry.kind === 'Paper' && entry.subject ? '/' + entry.subject.id + '/papers?highlight=' + entry.id : '/exams#' + entry.id}
          className="group flex flex-wrap items-center justify-between gap-2 py-3 text-sm">
          <div className="min-w-0 flex-1 basis-40"><p className="font-medium group-hover:underline">{entry.title}</p>
            <p className="text-xs text-muted-foreground">{entry.kind}{entry.subject && ' · ' + entry.subject.name}</p></div>
          <div><p className="font-medium">{when}</p><p className="text-xs text-muted-foreground">{displayDate(entry.date)} {entry.time}</p></div>
        </Link>
      </li>;
    })}</ul> : <p className="mt-3 text-sm text-muted-foreground">No upcoming items. Add an exam date or plan a study session to see it here.</p>}
  </section>;
}

export function RecentAttempts({ attempts, subjects }: {attempts: Attempt[]; subjects: ActiveSubject[]}) {
  return <section className="panel">
    <h2 className="section-title">Recent papers</h2>
    {attempts.length ? <ul className="mt-2 divide-y">{attempts.slice(0, 5).map(row => {
      const subject = subjects.find(item => item.userSubjectId === row.user_subject_id);
      return <li key={row.id}><Link className="group flex flex-wrap items-center justify-between gap-3 py-3 text-sm" to={'/' + subject?.id + '/papers?highlight=' + row.id}>
        <div className="min-w-0 flex-1 basis-36">
          <p className="font-medium group-hover:underline">{row.component_name_snapshot || row.paper_code_snapshot || 'Paper'}</p>
          <p className="text-xs text-muted-foreground">{subject?.name} · {displayDate(row.attempt_date)}</p>
        </div>
        <span className="font-semibold tabular-nums">{row.score}/{row.max_marks} · {marksPercentage(row.score, row.max_marks)}%</span>
      </Link></li>;
    })}</ul> : <p className="mt-2 text-sm text-muted-foreground">Log a marked attempt in a subject’s Papers tab. Unmarked papers stay out of the average.</p>}
  </section>;
}
