import { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useSearchParams } from 'react-router-dom';
import { AlertCircle, ArrowRight, CalendarPlus, Pencil, Plus } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { WeeklyReflection } from '@/components/reflection/WeeklyReflection';
import { StudyDialog } from '@/components/study/StudyDialog';
import { TopicDialog, type TopicAction } from '@/components/study/TopicDialog';
import { dateKey, displayDate, type Deadline, type Workspace, type CalendarEvent } from '@/features/study/model';
import { useToday } from '@/features/study/useToday';
import { views, priorityLabels, canComplete, completeEvent, inView, type PlannerView, eventDate, eventKind, eventTypes, saveEvent, removeEvent, type EventKind } from '@/features/study/planning';
import { useSave } from '@/features/study/useStudy';

const localTime = (row: CalendarEvent) => row.is_all_day ? '' : new Date(row.start_at).toTimeString().slice(0,5);
function minutes(row: CalendarEvent) {
  return row.end_at ? Math.round((Date.parse(row.end_at) - Date.parse(row.start_at)) / 60000) : null;
}

function EventEditor({ user, subjects, topics, row, task, onClose }: Workspace & {task:boolean; row?: CalendarEvent; onClose: () => void}) {
  const [params] = useSearchParams();
  const {save,busy,error} = useSave(user);
  const [operation] = useState(() => crypto.randomUUID());
  const linked = topics.find(t=>t.id===(row?.custom_syllabus_node_id ?? params.get('outcome')));
  const [outcome,setOutcome] = useState(linked?.id ?? '');
  const [priority,setPriority] = useState(row?.priority ?? 1);
  const [remind,setRemind] = useState(row?.reminder_enabled ?? true);
  const [lead,setLead] = useState(row?.reminder_minutes?.toString() ?? '');
  const [kind, setKind] = useState<EventKind>(row ? eventKind(row) : task ? 'task' : params.get('new') === 'exam' ? 'exam' : 'study');
  const [title,setTitle] = useState(row?.title ?? (linked ? ('Revise '+linked.mainTopic).slice(0,180) : ''));
  const [subject,setSubject] = useState(row ? row.user_subject_id ?? '' : linked?.node.user_subject_id ?? subjects.find(s => s.id === params.get('subject'))?.userSubjectId ?? '');
  const [date,setDate] = useState(row ? eventDate(row) : dateKey());
  const [time,setTime] = useState(row ? localTime(row) : '');
  const [duration,setDuration] = useState(row ? String(minutes(row) ?? '') : '');
  const [notes,setNotes] = useState(row?.description ?? '');
  return <StudyDialog title={row ? 'Edit event' : task ? 'Add task' : 'Add event'} onClose={onClose} busy={busy} error={error}
    description={'Times are shown in ' + Intl.DateTimeFormat().resolvedOptions().timeZone + '. Leave the time blank for an all-day event.'}
    submitLabel={task?'Save task':'Save event'} onSave={() => save(['events'], () => saveEvent(user, {
      title,subject,kind,date,time,priority,remind,outcome,lead:lead===''?undefined:Number(lead),duration: time && duration ? Number(duration) : undefined,notes,
    }, operation, row))} onRemove={row && (() => save(['events'], () => removeEvent(row)))} removeLabel="Delete event">
    <label className="field">{task?'Task title':'Event title'}<Input autoFocus value={title} required maxLength={180} onChange={e => setTitle(e.target.value)} /></label>
    <div className="grid gap-3 min-[360px]:grid-cols-2">
      <label className="field">Event type<select className="control" value={kind} disabled={!!row} onChange={e => setKind(e.target.value as EventKind)}>
        {Object.entries(eventTypes).map(([id,label]) => <option value={id} key={id}>{label}</option>)}
      </select></label>
      <label className="field">Subject<select className="control" value={subject} onChange={e => {setSubject(e.target.value); setOutcome('');}}>
        <option value="">General</option>
        {subjects.map(s => <option value={s.userSubjectId} key={s.id}>{s.name}</option>)}
      </select></label>
    </div>
    {subject && topics.some(t=>t.node.user_subject_id===subject) && <label className="field">Learning outcome (optional)
      <select className="control" value={outcome} onChange={e=>setOutcome(e.target.value)}>
        <option value="">Whole subject</option>
        {topics.filter(t=>t.node.user_subject_id===subject).map(t=>
          <option key={t.id} value={t.id}>{[t.mainTopic,t.subtopic,t.bulletText].filter(Boolean).join(' · ')}</option>)}
      </select>
    </label>}
    <label className="field">Date<Input type="date" required value={date} onChange={e => setDate(e.target.value)} /></label>
    <div className="grid grid-cols-2 gap-3">
      <label className="field">Start time<Input type="time" value={time} required={kind === 'study'} onChange={e => setTime(e.target.value)} /></label>
      <label className="field">Minutes<Input type="number" min={1} max={1440} required={kind === 'study'} disabled={!time}
        value={time ? duration : ''} onChange={e => setDuration(e.target.value)} /></label>
    </div>
    {kind === 'study' && <p className="text-xs text-muted-foreground">Study sessions require a start time and duration.</p>}
    <div className="grid gap-3 sm:grid-cols-2">
      <label className="field">Priority<select className="control" value={priority} onChange={e=>setPriority(Number(e.target.value))}>
        {priorityLabels.map((label,i)=><option key={label} value={i}>{label}</option>)}
      </select></label>
      <label className="field">Reminder<select className="control" value={remind?lead:'off'}
        onChange={e=>{setRemind(e.target.value!=='off');setLead(e.target.value==='off'?'':e.target.value);}}>
        <option value="off">Off</option><option value="">Use my settings</option>
        <option value="0">At start</option><option value="15">15 minutes before</option>
        <option value="60">1 hour before</option><option value="1440">1 day before</option>
      </select></label>
    </div>
    <p className="text-xs text-muted-foreground">Alerts require an enabled device and category in Settings. All-day reminders use 9 am in your reminder time zone.</p>
    <label className="field">Event notes<Textarea maxLength={4000} value={notes} onChange={e => setNotes(e.target.value)} /></label>
  </StudyDialog>;
}

export default function Exams(props: Workspace) {
  const {user,subjects,topics,data} = props;
  const [params,setParams] = useSearchParams();
  const {hash} = useLocation();
  const [edit,setEdit] = useState<CalendarEvent | 'new' | 'task' | null>(params.get('new')==='task'?'task':params.has('new') ? 'new' : null);
  const [deadline,setDeadline] = useState<Extract<TopicAction, {kind:'deadline'}> | null>(null);
  const today = useToday();
  const anchor = data.events.find(item => item.id === hash.slice(1));
  const [view,setView] = useState<PlannerView>(() => anchor?.completed_at ? 'done' :
    anchor && eventDate(anchor) < today ? (canComplete(anchor) ? 'overdue' : 'history') : 'agenda');
  const [limit,setLimit] = useState(40);
  const {save,busy,error} = useSave(user);
  const latest = useRef(data.events);
  latest.current = data.events;
  // The tick shows at once. A slow connection must not look like a missed tap.
  const [ticked,setTicked] = useState<{id: string; done: boolean} | null>(null);
  const neighbour = useRef('');
  useEffect(() => {
    setTicked(null);
    // A finished task leaves the list. Keep a keyboard user at that place instead of the top of the page.
    if (neighbour.current && document.activeElement === document.body) {
      document.getElementById(neighbour.current)?.focus({ preventScroll: true });
    }
    neighbour.current = '';
  }, [data.events]);
  const subjectFor = (id: string) => subjects.find(s => s.userSubjectId === id);
  const events = data.events.filter(row => inView(row,today,view)).sort((a,b) => {
    if (view==='done') return b.completed_at.localeCompare(a.completed_at);
    const direction=view==='history'?-1:1;
    return direction * eventDate(a).localeCompare(eventDate(b)) ||
      b.priority - a.priority || direction * localTime(a).localeCompare(localTime(b));
  });
  const total = events.filter(e => e.event_type === 'study' && e.source_entity_type !== 'paper_plan')
    .reduce((sum,event) => sum + (minutes(event) || 0),0);
  const overdue = data.events.filter(row=>inView(row,today,'overdue')).length;
  const focusIndex = events.findIndex(e=>e.id===hash.slice(1));
  const pageStart = focusIndex >= 40 ? Math.floor(focusIndex / 40) * 40 : 0;
  const timeline = events.slice(pageStart, pageStart + limit);
  const outcomes = new Map(topics.map(topic => [topic.id, topic]));
  const changes = async (row: CalendarEvent, done: boolean) => {
    if (busy) return;
    setTicked({ id: row.id, done });
    if (!await save(['events'], () => completeEvent(row,done))) return setTicked(null);
    toast.success(done ? 'Task completed.' : 'Task reopened.', done ? { duration: 8000, action: { label: 'Undo',
      // The saved row has a newer version than the one that was ticked.
      onClick: () => void changes(latest.current.find(item => item.id === row.id) ?? row, false) } } : undefined);
  };
  const byChapter = new Map(topics.map(topic => [topic.chapterId, topic]));
  const listed = data.deadlines.filter(row => byChapter.has(row.custom_syllabus_node_id));
  const due = listed.filter(row => row.status === 'planned');
  const finished = listed.filter(row => row.status === 'completed').reverse();
  const deadlineRow = (current: Deadline) => {
    const topic = byChapter.get(current.custom_syllabus_node_id);
    const date = current.due_at.slice(0,10);
    return <div key={current.id} tabIndex={-1} id={current.id} className="action-row border-t pt-3 text-sm first:border-0 first:pt-0 focus:bg-secondary">
      <div><p className="font-semibold">{topic.mainTopic}</p>
        <p>{subjectFor(current.user_subject_id)?.name} · {current.status === 'completed' ? 'Completed · ' : date < today && 'Overdue · '}{displayDate(date)}</p></div>
      <Button variant="outline" size="sm" onClick={() => setDeadline({kind:'deadline', topic, current})}>Edit deadline</Button>
    </div>;
  };
  function switchView(next: PlannerView) {
    setView(next); setLimit(40);
    if (hash) setParams({}, { replace:true, preventScrollReset:true });
  }
  useEffect(() => {
    if (hash) document.getElementById(hash.slice(1))?.focus();
  }, [hash,focusIndex]);
  return <>
    <div className="action-row">
      <h1 className="page-title">Planner</h1>
      <div className="flex flex-wrap gap-2">
        <Button variant="ghost" asChild><Link to="/settings#reminders">Reminders</Link></Button>
        <Button variant="outline" onClick={() => setEdit('new')}><CalendarPlus />Add event</Button>
        <Button onClick={() => setEdit('task')}><Plus />Add task</Button>
      </div>
    </div>
    <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1.45fr)_minmax(0,1fr)]">
      <section className="panel min-w-0">
        <div className="action-row">
          <h2 className="section-title">{view==='agenda'?'Today and upcoming':views[view]}</h2>
          <select className="control sm:!w-auto" aria-label="Planner view" value={view}
            onChange={e=>switchView(e.target.value as PlannerView)}>
            {Object.entries(views).map(([key,label])=><option key={key} value={key}>
              {label}{key==='overdue' && overdue ? ' ('+overdue+')':''}
            </option>)}
          </select>
        </div>
        <p className="my-3 text-sm text-muted-foreground">{events.length>0 && <>
          {events.length} {events.length===1?'item':'items'}{total>0 && ' · ' + total + ' scheduled study minutes'}</>}</p>
        {overdue>0 && view!=='overdue' && view!=='done' &&
          <button type="button" onClick={()=>switchView('overdue')}
            className="mb-3 flex min-h-11 w-full items-center gap-2.5 rounded-lg border border-status-red/30 bg-status-red-bg px-3 text-left text-sm font-semibold hover:border-status-red/60">
            <AlertCircle aria-hidden className="size-4 shrink-0 text-status-red" />{overdue} overdue
            <span className="ml-auto inline-flex items-center gap-1 font-medium">Review<ArrowRight aria-hidden className="size-4" /></span>
          </button>}
        <p role="status" className="text-sm text-muted-foreground">{busy && 'Saving…'}</p>
        {error&&<p role="alert" className="text-sm text-destructive">{error}</p>}
        {!events.length && <p className="border-t pt-4 text-sm">
          {view==='done' ? 'Check a task or study session to see it here.' : view==='overdue' ? 'No overdue tasks.' :
            view==='history' ? 'No past events yet.' : 'Nothing scheduled. Add a task, study session or exam.'}
        </p>}
        {pageStart>0 && <Button variant="outline" onClick={()=>switchView(view)}>Back to start</Button>}
        <ol className="divide-y">{timeline.map((row,index) => {
          const subject = subjectFor(row.user_subject_id);
          const plan = row.source_entity_type === 'paper_plan';
          const linked = outcomes.get(row.custom_syllabus_node_id);
          const date = eventDate(row);
          const done = ticked?.id === row.id ? ticked.done : !!row.completed_at;
          return <li key={row.id} id={row.id} tabIndex={-1} className="space-y-1 py-3 focus:bg-secondary">
            <div className="action-row">
              <span className="text-sm font-medium text-muted-foreground">
                {date < today && !row.completed_at && canComplete(row) && 'Overdue · '}
                {date === today ? 'Today' : displayDate(date)}
                {localTime(row) && ' · ' + localTime(row)}{minutes(row) ? ' · ' + minutes(row) + ' min' : ''}</span>
              {plan && subject ? <Button variant="link" size="sm" asChild><Link to={'/' + subject.id + '/papers'}>Open papers</Link></Button> :
                <Button variant="ghost" size="sm" aria-label={'Edit event ' + row.title} onClick={() => setEdit(row)}><Pencil />Edit</Button>}
            </div>
            <h3 className="font-semibold [overflow-wrap:anywhere]">
              {canComplete(row) ? <label className="flex min-h-11 cursor-pointer items-center gap-3">
                <input className="size-5 shrink-0 accent-primary" type="checkbox" checked={done}
                  disabled={busy && ticked?.id !== row.id} onChange={e=>{
                    if (e.target.matches(':focus-visible')) neighbour.current = (timeline[index+1] ?? timeline[index-1])?.id ?? '';
                    void changes(row,e.target.checked);
                  }}
                  aria-label={(row.completed_at?'Reopen ':'Complete ')+row.title}/>
                <span className={done?'line-through':''}>{row.title}</span>
              </label> : row.title}
            </h3>
            <p className="flex flex-wrap items-center gap-2 text-sm">
              {subject&&<span aria-hidden className="size-2.5 rounded-full" style={{backgroundColor:subject.color}}/>}
              {plan ? 'Planned paper' : eventTypes[eventKind(row)]}{subject && ' · ' + subject.name}
              {row.priority!==1&&<span className="font-semibold">{priorityLabels[row.priority]} priority</span>}
            </p>
            {linked && subject && <Link className="inline-block py-2 text-sm text-primary underline underline-offset-4"
              to={'/'+subject.id+'/syllabus?highlight='+linked.id}>Review {linked.mainTopic}</Link>}
            {!plan && row.description && <p className="whitespace-pre-wrap text-sm text-muted-foreground [overflow-wrap:anywhere]">{row.description}</p>}
          </li>;
        })}</ol>
        {pageStart + limit < events.length &&
          <Button className="w-full" variant="outline" onClick={()=>setLimit(limit + 40)}>Show more dates</Button>}
      </section>
      <div className="min-w-0 space-y-5">
        <section className="panel space-y-3">
          <h2 className="section-title">Chapter deadlines</h2>
          {!due.length && <p className="text-sm text-muted-foreground">{finished.length ? 'All chapter deadlines are completed.' :
            'Set a deadline from the Syllabus tab of a subject.'}</p>}
          {due.map(deadlineRow)}
          {finished.length > 0 && <details className="border-t pt-3">
            <summary className="cursor-pointer text-sm font-medium">Completed ({finished.length})</summary>
            <div className="mt-3 space-y-3">{finished.map(deadlineRow)}</div>
          </details>}
        </section>
        <WeeklyReflection user={user} rows={data.reflections} />
      </div>
    </div>
    {edit && <EventEditor {...props} task={edit === 'task'} row={typeof edit === 'string' ? undefined : edit}
      onClose={() => { setEdit(null); if (params.has('new')) setParams({}, {replace:true}); }} />}
    {deadline && <TopicDialog {...props} action={deadline} subject={subjectFor(deadline.topic.node.user_subject_id)} onClose={() => setDeadline(null)} />}
  </>;
}
