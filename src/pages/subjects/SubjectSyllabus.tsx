import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { CalendarDays, ChevronDown, FileUp, NotebookPen, Pencil, Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { ConfidenceBar } from '@/components/study/Summary';
import { CsvDialog } from '@/components/study/CsvDialog';
import { TopicDialog, type TopicAction } from '@/components/study/TopicDialog';
import { displayDate, normalize, stageOf, type SubjectWorkspace, type Topic } from '@/features/study/model';
import { rateTopic } from '@/features/study/syllabus';
import { useSave } from '@/features/study/useStudy';
import { cn } from '@/lib/utils';
import type { ConfidenceState } from '@/types/reminders';

const states = { not_started: 'Not started', in_progress: 'In progress', needs_revision: 'Needs revision', confident: 'Confident' };
function stateOf(row: Topic): ConfidenceState {
  return row.status === 'Green' ? 'confident' : row.status === 'Amber' ? 'in_progress' : row.status === 'Red' ? 'needs_revision' : 'not_started';
}
function Options() {
  return <>{Object.entries(states).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</>;
}
function Outcome({ row, focus, edit }: {row: Topic; focus: boolean; edit: (action: TopicAction) => void}) {
  const { save, busy, error } = useSave(row.node.user_id);
  return <li id={row.id} tabIndex={-1} className={cn('space-y-3 rounded-md px-2 py-4', focus && 'bg-secondary')}>
    <div className="flex items-start justify-between gap-2">
      <div className="min-w-0">
        {stageOf(row.node) && <span className="text-xs font-semibold text-muted-foreground">{stageOf(row.node)}</span>}
        {row.subtopic && <p className="mb-1 text-xs font-medium text-muted-foreground">{row.subtopic}</p>}
        <p className="whitespace-pre-wrap text-sm leading-relaxed">{row.outcomeNumber && row.outcomeNumber + ' · '}{row.bulletText}</p>
      </div>
      <Button variant="ghost" size="icon" className="shrink-0" aria-label={'Edit outcome ' + row.bulletText}
        onClick={() => edit({kind: 'edit', topic: row})}><Pencil /></Button>
    </div>
    <div className="flex flex-wrap items-center gap-2">
      <span aria-hidden className={cn('size-2.5 rounded-full', row.status === 'Green' ? 'bg-status-green' :
        row.status === 'Red' ? 'bg-status-red' : row.status === 'Amber' ? 'bg-status-amber' : 'bg-muted-foreground')} />
      <select aria-label={'Confidence for ' + row.bulletText} className="control !w-auto max-w-full" disabled={busy}
        value={stateOf(row)} onChange={e => {
          const next = e.target.value as ConfidenceState;
          void save(['progress'], () => rateTopic(row, next));
        }}><Options /></select>
      <Button variant="ghost" size="sm" onClick={() => edit({kind: 'note', topic: row})}>
        <NotebookPen />{row.note ? 'Edit note' : 'Add note'}
      </Button>
      {busy && <span role="status" className="text-sm">Saving…</span>}
    </div>
    {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    {row.comment && <p className="line-clamp-3 whitespace-pre-wrap border-l-2 pl-3 text-sm text-muted-foreground">{row.comment}</p>}
  </li>;
}

export default function SubjectSyllabus(props: SubjectWorkspace) {
  const { subject, data, topics } = props;
  const [params, setParams] = useSearchParams();
  const highlight = params.get('highlight');
  const [action, setAction] = useState<TopicAction | null>(null);
  const [csv, setCsv] = useState(false);
  const importing = params.get('import') === '1';
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [collapsed, setCollapsed] = useState(new Set<string>());
  const list = useMemo(() => topics.filter(t => t.subjectId === subject.id), [subject, topics]);
  const visible = useMemo(() => list.filter(t => (!status || stateOf(t) === status) &&
    (!search || normalize([t.mainTopic,t.subtopic,t.bulletText,t.comment].join(' ')).includes(normalize(search)))), [list,search,status]);
  const [limit, setLimit] = useState(() => Math.max(50, list.findIndex(t => t.id === highlight) + 1));
  const groups = new Map<string, Topic[]>();
  for (const topic of visible.slice(0, limit)) {
    if (!groups.has(topic.chapterId)) groups.set(topic.chapterId, []);
    groups.get(topic.chapterId).push(topic);
  }
  useEffect(() => {
    if (highlight) document.getElementById(highlight)?.focus();
  }, [highlight]);

  return <>
    <div className="action-row">
      <h2 className="section-title">Syllabus</h2>
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" onClick={() => setCsv(true)}><FileUp />Import CSV or PDF</Button>
        <Button onClick={() => setAction({kind: 'new'})}><Plus />Add outcome</Button>
      </div>
    </div>
    {!list.length ? <section className="panel space-y-2">
      <h3 className="font-semibold">Build your own syllabus</h3>
      <p className="max-w-2xl text-sm leading-relaxed text-muted-foreground">Use the syllabus for your exam year. Add a chapter and what you want to learn, or review a CSV or searchable PDF. There’s no preloaded official syllabus.</p>
    </section> : <>
      <div className="panel space-y-5">
        <ConfidenceBar topics={list} />
        <div className="grid gap-3 sm:grid-cols-[1fr_12rem]">
          <Input aria-label="Search syllabus" type="search" placeholder="Search outcomes or notes" value={search}
            onChange={e => {setSearch(e.target.value); setLimit(50); setCollapsed(new Set());}} />
          <select aria-label="Filter by confidence" className="control" value={status}
            onChange={e => {setStatus(e.target.value); setLimit(50); setCollapsed(new Set());}}>
            <option value="">All ratings</option><Options />
          </select>
        </div>
        <p role="status" className="text-sm text-muted-foreground">Showing {Math.min(limit,visible.length)} of {visible.length} matching outcomes</p>
      </div>
      {[...groups].map(([id, rows]) => {
        const first = rows[0];
        const current = data.deadlines.find(d => d.custom_syllabus_node_id === id);
        const open = !collapsed.has(id);
        return <section key={id} className="panel">
          <div className="action-row">
            <h3 className="min-w-0 flex-1 basis-48">
              <button className="flex min-h-10 items-center gap-2 text-left font-semibold" aria-expanded={open}
                onClick={() => { const next = new Set(collapsed); if (open) next.add(id); else next.delete(id); setCollapsed(next); }}>
                <ChevronDown aria-hidden className={cn('size-4 shrink-0', !open && '-rotate-90')} />{first.mainTopic}
              </button>
            </h3>
            <div className="flex flex-wrap gap-1">
              <Button size="sm" variant="outline" onClick={() => setAction({kind: 'deadline', topic: first, current})}>
                <CalendarDays />{current ? 'Due ' + displayDate(current.due_at) : 'Set deadline'}</Button>
              <Button variant="ghost" size="icon" aria-label={'Add outcome to ' + first.mainTopic} onClick={() => setAction({kind: 'new',chapter: first.mainTopic})}><Plus /></Button>
            </div>
          </div>
          {open && <ul className="mt-2 divide-y border-t">{rows.map(row => <Outcome key={row.id} row={row} focus={row.id === highlight} edit={setAction} />)}</ul>}
        </section>;
      })}
      {visible.length > limit && <Button variant="outline" onClick={() => setLimit(limit + 50)}>Show more outcomes</Button>}
    </>}
    {action && <TopicDialog {...props} action={action} onClose={() => setAction(null)} />}
    {(csv || importing) && <CsvDialog {...props} kind="syllabus" onClose={() => {setCsv(false); if(importing) setParams({}, {replace:true});}} />}
  </>;
}
