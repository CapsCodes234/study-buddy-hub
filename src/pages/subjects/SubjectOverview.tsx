import { useState } from 'react';
import { StageFilter } from '@/components/study/StageFilter';
import { filterStage } from '@/features/study/stages';
import { Link } from 'react-router-dom';
import { ArrowRight, CalendarPlus, FilePenLine } from 'lucide-react';
import { Agenda, ConfidenceBar, Priorities, RecentAttempts } from '@/components/study/Summary';
import { Button } from '@/components/ui/button';
import { summarize, type SubjectWorkspace } from '@/features/study/model';

export default function SubjectOverview({ subject, topics, data }: SubjectWorkspace) {
  const [stage, setStage] = useState('');
  const all = topics.filter(t => t.subjectId === subject.id);
  const list = filterStage(all, stage);
  const attempts = data.attempts.filter(row => row.user_subject_id === subject.userSubjectId);
  const {confident, total, average} = summarize(list, attempts);
  const base = '/' + subject.id;
  return <>
    <div className="action-row">
      <h2 className="section-title">Subject overview</h2>
      <Button asChild variant="outline"><Link to={'/exams?new=exam&subject=' + subject.id}><CalendarPlus />Add exam</Link></Button>
    </div>
    <StageFilter rows={all} value={stage} onChange={setStage} />
    {stage && <p className="text-sm text-muted-foreground">Confidence and revision priorities cover {stage} only. Papers and scheduled work cover the whole subject.</p>}
    <div className="grid gap-5 md:grid-cols-2">
      <section className="panel flex flex-col items-start gap-4">
        <h3 className="text-sm font-medium text-muted-foreground">Syllabus confidence</h3>
        {total ? <div className="w-full space-y-3">
          <p className="text-2xl font-semibold tabular-nums">{confident} of {total} confident</p>
          <ConfidenceBar topics={list} />
        </div> : <p className="text-sm">Add your first learning outcome or review a CSV or searchable PDF.</p>}
        <Button asChild className="mt-auto"><Link to={base + '/syllabus' + (stage ? '?stage=' + encodeURIComponent(stage) : '')}>Open syllabus <ArrowRight /></Link></Button>
      </section>
      <section className="panel flex flex-col items-start gap-4">
        <h3 className="text-sm font-medium text-muted-foreground">Past-paper performance</h3>
        {average !== null ? <div><p className="text-2xl font-semibold tabular-nums">{average}% mean</p>
          <p className="text-sm text-muted-foreground">{attempts.length} marked {attempts.length === 1 ? 'attempt' : 'attempts'} · each attempt counts equally</p>
        </div> : <p className="text-sm">Plan a paper, enter your marks or review your mistakes.</p>}
        <Button asChild className="mt-auto" variant="outline"><Link to={base + '/papers'}><FilePenLine />Open papers</Link></Button>
      </section>
      <Priorities subjects={[subject]} topics={list} deadlines={data.deadlines} />
      <Agenda subjects={[subject]} topics={all} data={{ ...data, events: data.events.filter(e => e.user_subject_id === subject.userSubjectId) }} />
    </div>
    <RecentAttempts attempts={attempts} subjects={[subject]} />
  </>;
}
