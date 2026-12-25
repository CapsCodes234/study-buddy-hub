import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { FileUp, Pencil, Plus, Repeat2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { CsvDialog } from '@/components/study/CsvDialog';
import { ComponentDialog, PaperDialog } from '@/components/study/PaperDialog';
import { attemptInput, readPlan, sessions } from '@/features/study/papers';
import { displayDate, marksPercentage, meanScore, normalize, type Attempt, type CalendarEvent, type Component, type SubjectWorkspace } from '@/features/study/model';

type Action = { kind: 'paper'; attempt?:Attempt; repeat?:Attempt; plan?: CalendarEvent }
  | { kind: 'component'; component?:Component } | { kind: 'csv' };

function scoreOf(row: Attempt) { return marksPercentage(row.score, row.max_marks); }

export default function SubjectPapers(props: SubjectWorkspace) {
  const { data, subject } = props;
  const [action, setAction] = useState<Action | null>(null);
  const [params] = useSearchParams();
  const highlight = params.get('highlight');
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState('');
  const inSubject = (row: {user_subject_id: string}) => row.user_subject_id === subject.userSubjectId;
  const components = data.components.filter(inSubject);
  const plans = data.events.filter(row => inSubject(row) && readPlan(row));
  const history = data.attempts.filter(inSubject);
  const [limit, setLimit] = useState(() => Math.max(30, history.findIndex(a => a.id === highlight) + 1));
  const groups = new Map<string, string>();
  const groupOf = (row: Attempt) => row.custom_component_id || normalize(attemptInput(row).name);
  for (const row of history) {
    const label = components.find(c => c.id === row.custom_component_id)?.name ?? attemptInput(row).name;
    groups.set(groupOf(row), label);
  }
  const rows = history.filter(row => {
    const input = attemptInput(row);
    return (!filter || groupOf(row) === filter) && normalize([input.name,input.year,sessions[input.session],input.variant,input.notes].join(' ')).includes(normalize(search));
  });
  const compared = rows.length > 1 && (filter || groups.size === 1);
  const delta = compared ? Number((scoreOf(rows[0]) - scoreOf(rows[1])).toFixed(2)) : null;
  const close = () => setAction(null);
  useEffect(() => { if (highlight) document.getElementById(highlight)?.focus(); }, [highlight]);
  return <>
    <div className="action-row">
      <h2 className="section-title">Past papers</h2>
      <Button onClick={() => setAction({kind:'paper'})}><Plus />Log a paper</Button>
    </div>
    <details className="panel">
      <summary className="cursor-pointer font-semibold">Components ({components.length})</summary>
      <p className="my-3 text-sm text-muted-foreground">Set your own paper codes, marks and durations to reuse when logging attempts.</p>
      {components.map(component => <div key={component.id} className="action-row border-t py-2 text-sm">
        <p>{[component.name,component.paper_code,component.total_marks && component.total_marks + ' marks',
          component.duration_minutes && component.duration_minutes + ' min', component.weighting_percent != null && component.weighting_percent + '% weighting'].filter(Boolean).join(' · ')}</p>
        <Button variant="ghost" size="sm" onClick={() => setAction({kind:'component', component})}><Pencil />Edit component</Button>
      </div>)}
      <div className="mt-2 flex flex-wrap gap-2">
        <Button variant="outline" onClick={() => setAction({kind:'component'})}><Plus />Add component</Button>
        <Button variant="outline" onClick={() => setAction({kind:'csv'})}><FileUp />Import CSV or PDF</Button>
      </div>
    </details>
    {!!plans.length && <section className="panel">
      <h3 className="section-title">Unmarked papers</h3>
      {plans.map(plan => <div className="action-row mt-3 border-t pt-3" key={plan.id} id={plan.id} tabIndex={-1}>
        <div><p className="font-medium">{plan.title}</p><p className="text-sm text-muted-foreground">{displayDate(plan.start_at)} · {readPlan(plan)?.maximum} marks</p></div>
        <Button variant="outline" onClick={() => setAction({kind:'paper',plan})}>Review plan</Button>
      </div>)}
    </section>}
    <section className="panel space-y-4">
      <h3 className="section-title">Marked attempts</h3>
      {!history.length ? <p className="text-sm text-muted-foreground">Enter marks to start comparing results. You can also plan a paper and add your score later.</p> : <>
        <div className="grid gap-3 sm:grid-cols-2">
          <Input aria-label="Search papers" type="search" placeholder="Paper, session, year, variant or notes" value={search} onChange={e => setSearch(e.target.value)} />
          <select className="control" value={filter} aria-label="Compare a component" onChange={e => setFilter(e.target.value)}>
            <option value="">All papers</option>
            {[...groups].map(([key,name]) => <option key={key} value={key}>{name}</option>)}
          </select>
        </div>
        {rows.length ? <div className="space-y-2 rounded-lg bg-secondary p-4 text-secondary-foreground" role="status">
          <p className="font-semibold tabular-nums">{meanScore(rows)}% mean · {rows.length} {rows.length === 1 ? 'attempt' : 'attempts'}</p>
          <p className="text-sm">Each matching attempt counts equally. {compared ?
            'Latest change vs. previous attempt, ' + (delta > 0 ? '+' : '') + delta + ' percentage points.' :
            'Select a paper with two attempts to compare results.'}</p>
        </div> : <p role="status">No attempts match your filters.</p>}
        <ol className="divide-y">{rows.slice(0, limit).map(row => {
          const paper = attemptInput(row);
          return <li key={row.id} tabIndex={-1} id={row.id} className="space-y-3 py-5">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="font-semibold">{paper.name}</p>
                <p className="text-sm text-muted-foreground">{sessions[paper.session]} {paper.year}{paper.variant && ' · Variant ' + paper.variant}</p>
                <p className="text-sm text-muted-foreground">{displayDate(paper.date)}{paper.duration && ' · ' + paper.duration + ' min'}</p>
              </div>
              <span className="shrink-0 font-semibold tabular-nums sm:text-lg">{row.score}/{row.max_marks} · {scoreOf(row)}%</span>
            </div>
            <div className="h-2 overflow-hidden rounded-full bg-muted" aria-hidden><div className="subject-progress-indicator h-full bg-accent" style={{width: scoreOf(row) + '%'}} /></div>
            {row.notes && <p className="whitespace-pre-wrap text-sm">{row.notes}</p>}
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="outline" onClick={() => setAction({kind:'paper',attempt: row})}><Pencil />Edit attempt</Button>
              <Button size="sm" variant="ghost" onClick={() => setAction({kind:'paper',repeat: row})}><Repeat2 />Repeat paper</Button>
            </div>
          </li>;
        })}</ol>
        {rows.length > limit && <Button variant="outline" onClick={() => setLimit(limit + 30)}>Show more attempts</Button>}
      </>}
    </section>
    {action?.kind === 'paper' && <PaperDialog {...props} {...action} onClose={close} />}
    {action?.kind === 'component' && <ComponentDialog {...props} component={action.component} onClose={close} />}
    {action?.kind === 'csv' && <CsvDialog {...props} kind="components" onClose={close} />}
  </>;
}
