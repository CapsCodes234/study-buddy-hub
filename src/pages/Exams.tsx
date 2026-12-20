import { useEffect, useState } from 'react';
import { Link, useLocation, useSearchParams } from 'react-router-dom';
import { CalendarPlus, Pencil } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { WeeklyReflection } from '@/components/reflection/WeeklyReflection';
import { StudyDialog } from '@/components/study/StudyDialog';
import { TopicDialog, type TopicAction } from '@/components/study/TopicDialog';
import { dateKey, displayDate, type Workspace, type CalendarEvent } from '@/features/study/model';
import { useToday } from '@/features/study/useToday';
import { eventDate, eventKind, eventTypes, saveEvent, removeEvent, type EventKind } from '@/features/study/planning';
import { useSave } from '@/features/study/useStudy';

const localTime = (row: CalendarEvent) => row.is_all_day ? '' : new Date(row.start_at).toTimeString().slice(0,5);
function minutes(row: CalendarEvent) {
  return row.end_at ? Math.round((Date.parse(row.end_at) - Date.parse(row.start_at)) / 60000) : null;
}

function EventEditor({ user, subjects, row, onClose }: Workspace & {row?: CalendarEvent; onClose: () => void}) {
  const [params] = useSearchParams();
  const {save,busy,error} = useSave(user);
  const [operation] = useState(() => crypto.randomUUID());
  const [kind, setKind] = useState<EventKind>(row ? eventKind(row) : params.get('new') === 'exam' ? 'exam' : 'study');
  const [title,setTitle] = useState(row?.title ?? '');
  const [subject,setSubject] = useState(row ? row.user_subject_id ?? '' : subjects.find(s => s.id === params.get('subject'))?.userSubjectId ?? '');
  const [date,setDate] = useState(row ? eventDate(row) : dateKey());
  const [time,setTime] = useState(row ? localTime(row) : '');
  const [duration,setDuration] = useState(row ? String(minutes(row) ?? '') : '');
  const [notes,setNotes] = useState(row?.description ?? '');
  return <StudyDialog title={row ? 'Edit event' : 'Add event'} onClose={onClose} busy={busy} error={error}
    description={'Times are shown in ' + Intl.DateTimeFormat().resolvedOptions().timeZone + '. Leave the time blank for an all-day event.'}
    submitLabel="Save event" onSave={() => save(['events'], () => saveEvent(user, {
      title,subject,kind,date,time,duration: time && duration ? Number(duration) : undefined,notes,
    }, operation, row))} onRemove={row && (() => save(['events'], () => removeEvent(row)))} removeLabel="Delete event">
    <label className="field">Event type<select className="control" value={kind} disabled={!!row} onChange={e => setKind(e.target.value as EventKind)}>
      {Object.entries(eventTypes).map(([id,label]) => <option value={id} key={id}>{label}</option>)}
    </select></label>
    <label className="field">Event title<Input value={title} required maxLength={180} onChange={e => setTitle(e.target.value)} /></label>
    <label className="field">Subject<select className="control" disabled={!!row} value={subject} onChange={e => setSubject(e.target.value)}>
      <option value="">General</option>
      {subjects.map(s => <option value={s.userSubjectId} key={s.id}>{s.name}</option>)}
    </select></label>
    <label className="field">Date<Input type="date" required value={date} onChange={e => setDate(e.target.value)} /></label>
    <div className="grid grid-cols-2 gap-3">
      <label className="field">Start time<Input type="time" value={time} required={kind === 'study'} onChange={e => setTime(e.target.value)} /></label>
      <label className="field">Minutes<Input type="number" min={1} max={1440} required={kind === 'study'} disabled={!time}
        value={time ? duration : ''} onChange={e => setDuration(e.target.value)} /></label>
    </div>
    {kind === 'study' && <p className="text-xs text-muted-foreground">Study sessions require a start time and duration.</p>}
    <label className="field">Event notes<Textarea maxLength={4000} value={notes} onChange={e => setNotes(e.target.value)} /></label>
  </StudyDialog>;
}

export default function Exams(props: Workspace) {
  const {user,subjects,topics,data} = props;
  const [params,setParams] = useSearchParams();
  const {hash} = useLocation();
  const [edit,setEdit] = useState<CalendarEvent | 'new' | null>(params.has('new') ? 'new' : null);
  const [deadline,setDeadline] = useState<Extract<TopicAction, {kind:'deadline'}> | null>(null);
  const today = useToday();
  const [history,setHistory] = useState(false);
  const events = data.events.filter(row => history ? eventDate(row) < today : eventDate(row) >= today)
    .sort((a,b) => (history ? -1 : 1) * ((eventDate(a) + localTime(a)).localeCompare(eventDate(b) + localTime(b))));
  const total = events.filter(e => e.event_type === 'study' && e.source_entity_type !== 'paper_plan').reduce((s,e) => s + (minutes(e) || 0),0);
  const subjectFor = (id: string) => subjects.find(s => s.userSubjectId === id);
  useEffect(() => {
    if (hash) document.getElementById(hash.slice(1))?.focus();
  }, [hash]);
  return <>
    <div className="action-row">
      <h1 className="page-title">Planner</h1>
      <Button onClick={() => setEdit('new')}><CalendarPlus />Add event</Button>
    </div>
    <p className="text-sm text-muted-foreground">See dates and reminders here and on your dashboard. No email or push alerts are sent.</p>
    <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1.45fr)_minmax(0,1fr)]">
      <section className="panel">
        <div className="action-row">
          <h2 className="section-title">{history ? 'Past dates' : 'Today and upcoming'}</h2>
          <Button variant="outline" size="sm" onClick={() => setHistory(!history)}>{history ? 'Upcoming' : 'View history'}</Button>
        </div>
        <p className="my-3 text-sm text-muted-foreground">{total} scheduled study minutes in this list. Actual study time may differ.</p>
        {!events.length && <p className="border-t pt-4 text-sm">{history ? 'No past events yet.' : 'Add a study session, exam or reminder to get started.'}</p>}
        <ol className="divide-y">{events.map(row => {
          const subject = subjectFor(row.user_subject_id);
          const plan = row.source_entity_type === 'paper_plan';
          return <li key={row.id} id={row.id} tabIndex={-1} className="space-y-2 py-4 focus:bg-secondary">
            <div className="action-row">
              <span className="text-sm font-medium text-muted-foreground">{eventDate(row) === today ? 'Today' : displayDate(eventDate(row))}
                {localTime(row) && ' · ' + localTime(row)}{minutes(row) ? ' · ' + minutes(row) + ' min' : ''}</span>
              {plan && subject ? <Button variant="link" size="sm" asChild><Link to={'/' + subject.id + '/papers'}>Open papers</Link></Button> :
                <Button variant="ghost" size="sm" aria-label={'Edit event ' + row.title} onClick={() => setEdit(row)}><Pencil />Edit</Button>}
            </div>
            <h3 className="font-semibold">{row.title}</h3>
            <p className="text-sm">{plan ? 'Planned paper' : eventTypes[eventKind(row)]}{subject && ' · ' + subject.name}</p>
            {!plan && row.description && <p className="whitespace-pre-wrap text-sm text-muted-foreground">{row.description}</p>}
          </li>;
        })}</ol>
      </section>
      <div className="min-w-0 space-y-5">
        <section className="panel space-y-3">
          <h2 className="section-title">Chapter deadlines</h2>
          {!data.deadlines.length && <p className="text-sm text-muted-foreground">Set a deadline from the Syllabus tab of a subject.</p>}
          {data.deadlines.map(current => {
            const topic = topics.find(t => t.chapterId === current.custom_syllabus_node_id);
            const date = current.due_at.slice(0,10);
            return topic ? <div key={current.id} tabIndex={-1} id={current.id} className="action-row border-t pt-3 text-sm focus:bg-secondary">
              <div><p className="font-semibold">{topic.mainTopic}</p>
                <p>{subjectFor(current.user_subject_id)?.name} · {date < today && 'Overdue · '}{displayDate(date)}</p></div>
              <Button variant="outline" size="sm" onClick={() => setDeadline({kind:'deadline', topic, current})}>Edit deadline</Button>
            </div> : null;
          })}
        </section>
        <WeeklyReflection user={user} rows={data.reflections} />
      </div>
    </div>
    {edit && <EventEditor {...props} row={edit === 'new' ? undefined : edit}
      onClose={() => { setEdit(null); if (params.has('new')) setParams({}, {replace:true}); }} />}
    {deadline && <TopicDialog {...props} action={deadline} subject={subjectFor(deadline.topic.node.user_subject_id)} onClose={() => setDeadline(null)} />}
  </>;
}
