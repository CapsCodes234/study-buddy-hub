import { byChapter, filterStage, outcomeWindow, stageName, stagesIn, unclassified } from '@/features/study/stages';
import { StageFilter } from '@/components/study/StageFilter';
import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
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
  return <li id={row.id} tabIndex={-1} className={cn('scroll-mt-32 space-y-3 rounded-md px-2 py-4', focus && 'bg-secondary')}>
    <div className="flex items-start justify-between gap-2">
      <div className="min-w-0">
        {stageOf(row.node) && <span className="text-xs font-semibold text-muted-foreground">{stageOf(row.node)}</span>}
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
      <Button variant="ghost" size="sm" asChild><Link to={'/exams?new=task&outcome='+row.id}>
        <CalendarDays />Plan revision</Link></Button>
      {busy && <span role="status" className="text-sm">Saving…</span>}
    </div>
    {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    {row.comment && <p className="line-clamp-3 whitespace-pre-wrap border-l-2 pl-3 text-sm text-muted-foreground">{row.comment}</p>}
  </li>;
}

function OutcomeGroups({ rows, highlight, edit }: {
  rows: Topic[]; highlight: string | null; edit: (action: TopicAction) => void;
}) {
  const groups = new Map<string, Topic[]>();
  for (const row of rows) {
    const key = row.subtopic ? row.node.parent_id : '';
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(row);
  }
  return <div className="animate-in mt-2 divide-y border-t">
    {[...groups].map(([id, items]) => {
      const outcomes = <ul key={id} className="divide-y">
        {items.map(row => <Outcome key={row.id} row={row} focus={row.id === highlight} edit={edit} />)}
      </ul>;
      if (!id) return outcomes;
      return <details key={id} open className="py-1">
        <summary className="cursor-pointer rounded-md px-2 py-3 text-sm font-medium hover:bg-muted">
          {items[0].subtopic}
          <span className="ml-2 text-xs text-muted-foreground">
            {items.filter(t => t.status === 'Green').length}/{items.length} confident on this page
          </span>
        </summary>
        {outcomes}
      </details>;
    })}
  </div>;
}

function reveal(element?: HTMLElement | null) {
  if (!element) return;
  element.focus({ preventScroll: true });
  element.scrollIntoView?.({ block: 'start', behavior: 'auto' });
}

export default function SubjectSyllabus(props: SubjectWorkspace) {
  const { subject, data, topics } = props;
  const [params, setParams] = useSearchParams();
  const [action, setAction] = useState<TopicAction | null>(null);
  const [csv, setCsv] = useState(false);
  const importing = params.get('import') === '1';
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const list = useMemo(() => topics.filter(t => t.subjectId === subject.id), [subject.id, topics]);
  const target = list.find(t => t.id === params.get('highlight'));
  const highlight = target?.id;
  const requestedStage = params.get('stage') ?? '';
  const stage = target ? (stageOf(target.node) ? stageName(stageOf(target.node)) : '') :
    (requestedStage && stagesIn(list).includes(requestedStage) ? requestedStage : '');
  const scoped = useMemo(() => filterStage(list, stage), [list, stage]);
  const term = normalize(search);
  const visible = useMemo(() => scoped.filter(t => target || ((!status || stateOf(t) === status) &&
    (!term || normalize([t.mainTopic,t.subtopic,t.outcomeNumber,t.bulletText,t.comment].join(' ')).includes(term)))),
    [scoped,term,status,target]);
  const groups = useMemo(() => byChapter(visible), [visible]);
  const chapters = [...groups.keys()];
  const requested = target?.chapterId ?? params.get('chapter');
  const active = requested === 'closed' ? '' : groups.has(requested) ? requested : chapters[0] ?? '';
  const window = outcomeWindow(groups.get(active) ?? [], highlight, Number.parseInt(params.get('page'), 10) || 0);
  const firstChapter = Math.max(0, Math.floor(chapters.indexOf(active) / 12) * 12);
  const defaultLevel = stage === unclassified ? '' : stage;
  const [revealChapter, setRevealChapter] = useState('');

  useEffect(() => {
    if (highlight) {
      const outcome = document.getElementById(highlight);
      const details = outcome?.closest('details');
      if (details) details.open = true;
      reveal(outcome);
    }
  }, [highlight]);
  useEffect(() => {
    if (revealChapter) {
      reveal(document.getElementById('chapter-' + revealChapter));
      setRevealChapter('');
    }
  }, [revealChapter]);

  function navigate(chapter = '', page = 0, nextStage = stage, replace = false) {
    const query = new URLSearchParams();
    if (nextStage) query.set('stage', nextStage);
    if (chapter) query.set('chapter', chapter);
    if (page) query.set('page', String(page));
    setParams(query, { replace, preventScrollReset: true });
    if (chapter && chapter !== 'closed') setRevealChapter(chapter);
  }

  return <>
    <div className="action-row">
      <h2 className="section-title">Syllabus</h2>
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" onClick={() => setCsv(true)}><FileUp />Import CSV or PDF</Button>
        <Button onClick={() => setAction({kind: 'new', level: defaultLevel})}><Plus />Add outcome</Button>
      </div>
    </div>
    {!list.length ? <section className="panel space-y-2">
      <h3 className="font-semibold">Build your own syllabus</h3>
      <p className="max-w-2xl text-sm leading-relaxed text-muted-foreground">Use the syllabus for your exam year. Add a chapter and what you want to learn, or review a CSV or searchable PDF. There’s no preloaded official syllabus.</p>
    </section> : <>
      <div className="panel space-y-4">
        <div className="grid items-end gap-3 sm:grid-cols-2">
          <StageFilter rows={list} value={stage} onChange={value => navigate('', 0, value)} />
          <p className="text-sm font-medium">{stage || 'All content'} · {scoped.length} of {list.length} outcomes</p>
        </div>
        <ConfidenceBar topics={scoped} />
        <div className="grid gap-3 sm:grid-cols-[1fr_12rem]">
          <Input aria-label="Search syllabus" type="search" placeholder="Search topics, outcomes or notes" value={target ? '' : search}
            onChange={e => { setSearch(e.target.value); if (target) setStatus(''); navigate('', 0, stage, true); }} />
          <select aria-label="Filter by confidence" className="control" value={target ? '' : status}
            onChange={e => { setStatus(e.target.value); if (target) setSearch(''); navigate('', 0, stage, true); }}>
            <option value="">All ratings</option><Options />
          </select>
        </div>
        <label className="field">Jump to topic
          <select className="control" value={active} disabled={!chapters.length} onChange={e => navigate(e.target.value || 'closed')}>
            <option value="">Choose a topic</option>
            {chapters.map((key,index) => <option key={key} value={key}>
              {index+1}. {groups.get(key)[0].mainTopic} ({groups.get(key).length})
            </option>)}
          </select>
        </label>
        <div className="action-row text-sm text-muted-foreground">
          <p role="status">{visible.length} matching outcomes across {groups.size} {groups.size === 1 ? 'topic' : 'topics'}</p>
          {(!target && (search || status)) && <Button variant="ghost" size="sm" onClick={() => {
            setSearch(''); setStatus(''); navigate('', 0, stage, true);
          }}>Clear filters</Button>}
        </div>
      </div>
      {chapters.slice(firstChapter, firstChapter + 12).map(id => {
        const rows = groups.get(id);
        const first = rows[0];
        const current = data.deadlines.find(d => d.custom_syllabus_node_id === id);
        const open = active === id;
        return <section key={id} className={cn('panel', open && 'border-primary/40')}>
          <div className="action-row">
            <h3 className="min-w-0 flex-1 basis-48">
              <button id={'chapter-' + id} className="flex min-h-11 w-full scroll-mt-32 items-center gap-2 text-left font-semibold"
                aria-expanded={open} onClick={() => navigate(open ? 'closed' : id)}>
                <ChevronDown aria-hidden className={cn('size-4 shrink-0 motion-safe:transition-transform', !open && '-rotate-90')} />
                <span className="min-w-0 break-words">{first.mainTopic}</span>
                <span className="ml-auto text-xs font-medium tabular-nums text-muted-foreground">{rows.length}</span>
              </button>
            </h3>
            {open && <div className="flex flex-wrap gap-1">
              <Button size="sm" variant="outline" onClick={() => setAction({kind: 'deadline', topic: first, current})}>
                <CalendarDays />{current?.status==='completed'?'Completed':current ? 'Due ' + displayDate(current.due_at) : 'Set deadline'}</Button>
              <Button variant="ghost" size="icon" aria-label={'Add outcome to ' + first.mainTopic}
                onClick={() => setAction({kind: 'new', chapter: first.mainTopic, level: defaultLevel})}><Plus /></Button>
            </div>}
          </div>
          {open && <>
            <OutcomeGroups key={JSON.stringify([stage, term, status, window.page, highlight])}
              rows={window.rows} highlight={highlight} edit={setAction} />
            {rows.length > window.rows.length && <div className="action-row mt-3 border-t pt-3">
              <Button variant="outline" disabled={!window.page} onClick={() => navigate(id, window.page - 1)}>Previous outcomes</Button>
              <span className="text-sm tabular-nums">{window.start + 1}–{window.start + window.rows.length} of {rows.length}</span>
              <Button variant="outline" disabled={window.start + window.rows.length >= rows.length}
                onClick={() => navigate(id, window.page + 1)}>Next outcomes</Button>
            </div>}
          </>}
        </section>;
      })}
      {chapters.length > 12 && <div className="action-row">
        <Button variant="outline" disabled={!firstChapter} onClick={() => navigate(chapters[firstChapter-12])}>Previous topics</Button>
        <Button variant="outline" disabled={firstChapter + 12 >= chapters.length} onClick={() => navigate(chapters[firstChapter+12])}>Next topics</Button>
      </div>}
    </>}
    {action && <TopicDialog {...props} action={action} onClose={() => setAction(null)} />}
    {(csv || importing) && <CsvDialog {...props} kind="syllabus" onClose={() => {
      setCsv(false);
      if (importing) navigate('', 0, stage, true);
    }} />}
  </>;
}
