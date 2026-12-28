import { byChapter, filterStage, outcomeWindow, stageName, stagesIn, unclassified } from '@/features/study/stages';
import { StageFilter } from '@/components/study/StageFilter';
import { useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ArrowDown, CalendarDays, ChevronDown, FileUp, NotebookPen, Pencil, Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { ConfidenceBar } from '@/components/study/Summary';
import { CsvDialog } from '@/components/study/CsvDialog';
import { TopicDialog, type TopicAction } from '@/components/study/TopicDialog';
import { displayDate, normalize, stageOf, type SubjectWorkspace, type Topic } from '@/features/study/model';
import { claimRating, claimStudy } from '@/features/achievements/claims';
import { rateTopic } from '@/features/study/syllabus';
import { useSave } from '@/features/study/useStudy';
import { reveal } from '@/lib/reveal';
import { cn } from '@/lib/utils';
import type { ConfidenceState } from '@/types';

const states = { not_started: 'Not started', in_progress: 'In progress', needs_revision: 'Needs revision', confident: 'Confident' };
function stateOf(row: Topic): ConfidenceState {
  return row.status === 'Green' ? 'confident' : row.status === 'Amber' ? 'in_progress' : row.status === 'Red' ? 'needs_revision' : 'not_started';
}
function Options() {
  return <>{Object.entries(states).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</>;
}
/**
 * Shows a rating as soon as it is chosen. If the student changes it again while the first choice is
 * being saved, only the newest one is sent next. A failed save returns to the stored rating.
 */
function useRating(row: Topic) {
  const { save, busy, error } = useSave(row.node.user_id);
  const [choice, setChoice] = useState<ConfidenceState | null>(null);
  const next = useRef<ConfidenceState | null>(null);
  const saving = useRef(false);
  useEffect(() => { if (!saving.current) setChoice(null); }, [row.progress]);

  async function rate(state: ConfidenceState) {
    setChoice(state);
    next.current = state;
    if (saving.current) return;
    saving.current = true;
    let { progress } = row;
    let saved = true;
    while (saved && next.current) {
      const sending = next.current;
      next.current = null;
      const send = () => rateTopic({ ...row, progress }, sending);
      saved = await save(['progress'], async () => {
        progress = await (sending === 'confident' ? claimRating(row.node.user_id, row.id, send)
          : sending === 'not_started' ? send() : claimStudy(row.node.user_id, send));
      });
    }
    saving.current = false;
    next.current = null;
    if (!saved) setChoice(null);
  }
  return { rate, state: choice ?? stateOf(row), busy, error };
}

const dots: Record<ConfidenceState, string> = {
  not_started: 'bg-muted-foreground', in_progress: 'bg-status-amber', needs_revision: 'bg-status-red', confident: 'bg-status-green',
};

function Outcome({ row, focus, edit }: {row: Topic; focus: boolean; edit: (action: TopicAction) => void}) {
  const { rate, state, busy, error } = useRating(row);
  return <li id={row.id} tabIndex={-1} className={cn('space-y-3 rounded-md px-2 py-4', focus && 'bg-secondary')}>
    <div className="flex items-start justify-between gap-2">
      <div className="min-w-0">
        {stageOf(row.node) && <span className="text-xs font-semibold text-muted-foreground">{stageOf(row.node)}</span>}
        <p className="whitespace-pre-wrap text-sm leading-relaxed">{row.outcomeNumber && row.outcomeNumber + ' · '}{row.bulletText}</p>
      </div>
      <Button variant="ghost" size="icon" className="shrink-0" aria-label={'Edit outcome ' + row.bulletText}
        onClick={() => edit({kind: 'edit', topic: row})}><Pencil /></Button>
    </div>
    <div className="flex flex-wrap items-center gap-2">
      <span aria-hidden className={cn('size-2.5 rounded-full', dots[state])} />
      {/* Never disabled while saving: that would throw a keyboard user back to the top of the page. */}
      <select aria-label={'Confidence for ' + row.bulletText} className="control !w-auto max-w-full"
        value={state} onChange={e => void rate(e.target.value as ConfidenceState)}><Options /></select>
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
  // Typed letters show at once. The list follows when the browser has time for it.
  const term = normalize(useDeferredValue(search));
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
  const awaiting = useRef<string | null>(null);
  const stepping = useRef(false);

  // A link to one outcome shows it whatever the filters were. They're cleared once, not hidden while the
  // link is open, because letters typed before the address changes would be lost.
  useLayoutEffect(() => {
    if (highlight) { setSearch(''); setStatus(''); }
  }, [highlight]);
  useEffect(() => {
    if (highlight) {
      const outcome = document.getElementById(highlight);
      const details = outcome?.closest('details');
      if (details) details.open = true;
      reveal(outcome);
    }
  }, [highlight]);
  // The router renders a new address in a transition, some time after navigate() returns. Until that
  // render is on the page, the old chapter is still open and a chapter from another page of the list
  // doesn't exist. So wait for the exact address that was asked for, whichever render brings it.
  useLayoutEffect(() => {
    if (awaiting.current === null || awaiting.current !== params.toString()) return;
    awaiting.current = null;
    reveal(document.getElementById('chapter-' + active));
  });

  function navigate(chapter = '', page = 0, nextStage = stage, replace = false) {
    const query = new URLSearchParams();
    if (nextStage) query.set('stage', nextStage);
    if (chapter) query.set('chapter', chapter);
    if (page) query.set('page', String(page));
    const address = query.toString();
    const opening = !!chapter && chapter !== 'closed';
    if (opening && address === params.toString()) return reveal(document.getElementById('chapter-' + active));
    awaiting.current = opening ? address : null;
    // Typing in the search box asks for the same address with every key.
    if (address !== params.toString()) setParams(query, { replace, preventScrollReset: true });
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
        <ConfidenceBar topics={scoped} />
        <div className="flex flex-wrap items-end gap-3 [&>.field]:min-w-0 [&>.field]:flex-1 [&>.field]:basis-32 lg:[&>.field]:max-w-44">
          <Input aria-label="Search syllabus" type="search" placeholder="Search topics, outcomes or notes" className="basis-full lg:flex-1 lg:basis-0"
            value={search} onChange={e => { setSearch(e.target.value); navigate('', 0, stage, true); }} />
          <StageFilter rows={list} value={stage} onChange={value => navigate('', 0, value)} />
          <label className="field">Confidence
            <select aria-label="Filter by confidence" className="control" value={status}
              onChange={e => { setStatus(e.target.value); navigate('', 0, stage, true); }}>
              <option value="">All ratings</option><Options />
            </select>
          </label>
        </div>
        <div className="flex items-end gap-2">
          <label className="field flex-1">Jump to topic
            <select className="control" value={active} disabled={!chapters.length}
              // Arrow keys change a closed list one step at a time. Open each topic, but leave focus here until the student is done.
              onKeyDown={e => { stepping.current = !['Enter', ' '].includes(e.key); }}
              onPointerDown={() => { stepping.current = false; }}
              onChange={e => {
                navigate(e.target.value || 'closed');
                if (stepping.current) awaiting.current = null;
              }}>
              <option value="">Choose a topic</option>
              {chapters.map((key,index) => <option key={key} value={key}>
                {index+1}. {groups.get(key)[0].mainTopic} ({groups.get(key).length})
              </option>)}
            </select>
          </label>
          <Button variant="outline" disabled={!active} aria-label="Go to the open topic" onClick={() => navigate(active, window.page)}>
            <ArrowDown aria-hidden />Go</Button>
        </div>
        <div className="flex min-h-9 flex-wrap items-center justify-between gap-x-3 text-sm text-muted-foreground">
          <p role="status">{visible.length === list.length ? list.length + ' outcomes' :
            visible.length + ' of ' + list.length + ' outcomes'} in {groups.size} {groups.size === 1 ? 'topic' : 'topics'}</p>
          {(search || status) && <Button variant="ghost" size="sm" onClick={() => {
            setSearch(''); setStatus(''); navigate('', 0, stage, true);
          }}>Clear filters</Button>}
        </div>
      </div>
      {!chapters.length && <section className="panel space-y-2">
        <h3 className="font-semibold">No outcomes match</h3>
        <p className="text-sm text-muted-foreground">Try a shorter search, or choose all ratings and all content.</p>
      </section>}
      {chapters.slice(firstChapter, firstChapter + 12).map(id => {
        const rows = groups.get(id);
        const first = rows[0];
        const deadlines = data.deadlines.filter(d => d.custom_syllabus_node_id === id);
        const current = deadlines.find(d => d.status === 'planned') ?? deadlines[deadlines.length - 1];
        const open = active === id;
        return <section key={id} className={cn('panel', open && 'border-primary/40')}>
          <div className="action-row">
            <h3 className="min-w-0 flex-1 basis-48">
              <button id={'chapter-' + id} className="flex min-h-11 w-full items-center gap-2 text-left font-semibold"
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
