import { suggestedStages } from '@/features/study/stages';
import { useState } from 'react';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { stageOf, type Deadline, type SubjectWorkspace, type Topic, StudyError } from '@/features/study/model';
import { addTopics, removeOutcome, saveNote, setDeadline, updateOutcome } from '@/features/study/syllabus';
import { useSave } from '@/features/study/useStudy';
import { StudyDialog } from './StudyDialog';

export type TopicAction = {kind: 'new'; chapter?: string; level?: string} | {kind: 'note' | 'edit'; topic: Topic}
  | {kind: 'deadline'; topic: Topic; current?: Deadline};

export function TopicDialog({ user, subject, data, action, onClose }: SubjectWorkspace & {action: TopicAction; onClose: () => void}) {
  const { save, busy, error } = useSave(user);
  const topic = action.kind === 'new' ? null : action.topic;
  const [chapter, setChapter] = useState(action.kind === 'new' ? action.chapter ?? '' : topic.mainTopic);
  const [sub, setSub] = useState('');
  const [title, setTitle] = useState(topic?.bulletText ?? '');
  const [level, setLevel] = useState(action.kind === 'new' ? action.level ?? '' : stageOf(topic.node) ?? '');
  const stages = suggestedStages(subject);
  const [text, setText] = useState(topic?.comment ?? '');
  const [date, setDate] = useState(action.kind === 'deadline' ? action.current?.due_at.slice(0,10) ?? '' : '');
  const [reminder,setReminder] = useState(action.kind === 'deadline' && (action.current?.reminder_enabled ?? true));
  const [completed,setCompleted] = useState(action.kind === 'deadline' && action.current?.status === 'completed');
  const common = { busy, error, onClose };
  if (action.kind === 'deadline') return <StudyDialog {...common} title="Chapter deadline" description={chapter}
    onSave={() => save(['deadlines'], () => setDeadline(topic, date, action.current, reminder, completed))}
    onRemove={action.current && (() => save(['deadlines'], () => setDeadline(topic, '', action.current)))} removeLabel="Remove deadline">
    <label className="field">Due date<Input type="date" required value={date} onChange={e => setDate(e.target.value)} /></label>
    {action.current && <label className="flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" checked={completed}
      onChange={e=>setCompleted(e.target.checked)} />Chapter completed</label>}
    <label className="flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" checked={reminder}
      disabled={completed} onChange={e=>setReminder(e.target.checked)} />Use my deadline reminder settings</label>
    <p className="text-sm text-muted-foreground">This appears in your planner and dashboard. Reminders are in the app only.</p>
  </StudyDialog>;
  if (action.kind === 'note') return <StudyDialog {...common} title="Topic note" description={topic.bulletText}
    onSave={() => save(['notes'], async () => {
      if (!text.trim()) throw new StudyError('Add some text to save a note.');
      await saveNote(topic, text);
    })} submitLabel="Save note"
    onRemove={topic.note && (() => save(['notes'], () => saveNote(topic, '')))} removeLabel="Delete note">
    <div className="field"><label htmlFor="topic-notes">Your notes</label><Textarea id="topic-notes" rows={8} required maxLength={20000} value={text} onChange={e => setText(e.target.value)} /></div>
  </StudyDialog>;
  const add = () => save(['nodes'], () =>
    addTopics(user, subject.userSubjectId, data.nodes, [{ mainTopic: chapter, subtopic: sub, bulletText: title, level }], 'manual'));
  return <StudyDialog {...common} title={topic ? 'Edit outcome' : 'Add outcome'} description={topic ? chapter : subject.name}
    onSave={() => topic ? save(['nodes'], () => updateOutcome(topic, title, level)) : add()}
    onSaveAnother={topic ? undefined : async () => {
      const saved = await add();
      if (saved) setTitle('');
      return saved;
    }}
    submitLabel={topic ? 'Save changes' : 'Add outcome'} removeLabel="Delete outcome"
    removeMessage="This also removes this outcome’s confidence rating and note."
    onRemove={topic && (() => save(['nodes', 'progress', 'notes'], () => removeOutcome(topic)))}>
    {!topic && <>
      <label className="field">Chapter<Input required list="chapters" maxLength={250} value={chapter} onChange={e => setChapter(e.target.value)} /></label>
      <datalist id="chapters">{data.nodes.filter(n => n.user_subject_id === subject.userSubjectId && n.node_type === 'topic')
        .map(n => <option key={n.id} value={n.title} />)}</datalist>
      <label className="field">Subtopic (optional)<Input maxLength={250} value={sub} onChange={e => setSub(e.target.value)} /></label>
    </>}
    <label className="field">Stage or module (optional)
      <Input list="outcome-stages" placeholder="Unclassified" maxLength={100} value={level}
        onChange={e => setLevel(e.target.value)} />
    </label>
    <datalist id="outcome-stages">{stages.map(s => <option key={s} value={s} />)}</datalist>
    <label className="field">Learning outcome<Textarea data-next required maxLength={2000} rows={3} value={title} onChange={e => setTitle(e.target.value)} /></label>
  </StudyDialog>;
}
