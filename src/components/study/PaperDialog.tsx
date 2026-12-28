import { useState } from 'react';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { claimPaper } from '@/features/achievements/claims';
import { useSave } from '@/features/study/useStudy';
import { dateKey, StudyError, type Attempt, type CalendarEvent, type Component, type SubjectWorkspace } from '@/features/study/model';
import { attemptInput, readPlan, removeAttempt, removeComponent, saveComponent, savePaper, sessions, type PaperInput } from '@/features/study/papers';
import { removeEvent } from '@/features/study/planning';
import { StudyDialog } from './StudyDialog';

type Props = SubjectWorkspace & { onClose: () => void };
const numberOrNull = (value: string) => value === '' ? null : Number(value);

export function PaperDialog({ user, data, subject, onClose, attempt, plan, repeat }: Props & {
  attempt?: Attempt; plan?: CalendarEvent; repeat?: Attempt;
}) {
  const { save, error, busy } = useSave(user);
  const [operation] = useState(() => crypto.randomUUID());
  const initial: PaperInput = attempt ? attemptInput(attempt) : plan ? readPlan(plan) :
    repeat ? { ...attemptInput(repeat), score: null, date: dateKey(), notes: '', duration: null } : null;
  const [name, setName] = useState(initial?.name ?? '');
  const [component, setComponent] = useState(initial?.componentId ?? '');
  const [maximum, setMaximum] = useState(String(initial?.maximum ?? ''));
  const [duration, setDuration] = useState(String(initial?.duration ?? ''));
  const [year, setYear] = useState(String(initial?.year ?? new Date().getFullYear()));
  const [session, setSession] = useState<PaperInput['session']>(initial?.session ?? 'may_jun');
  const [variant, setVariant] = useState(initial?.variant ?? '');
  const [date, setDate] = useState(initial?.date ?? dateKey());
  const [score, setScore] = useState(String(initial?.score ?? ''));
  const [notes, setNotes] = useState(initial?.notes ?? '');
  const components = data.components.filter(c => c.user_subject_id === subject.userSubjectId);
  function select(id: string) {
    setComponent(id);
    const chosen = components.find(c => c.id === id);
    if (chosen) {
      setName(chosen.name);
      setMaximum(String(chosen.total_marks ?? ''));
      setDuration(String(chosen.duration_minutes ?? ''));
    }
  }
  async function submit() {
    return save(['attempts', 'events'], async () => {
      const input: PaperInput = { name, componentId: component || null, maximum: Number(maximum),
        year: Number(year), session, variant: variant.trim(), date, score: numberOrNull(score), duration: numberOrNull(duration), notes };
      if (plan && data.attempts.some(row => row.client_operation_id === plan.id)) {
        throw new StudyError('This paper has already been marked. Remove the remaining plan to finish.');
      }
      const send = (): Promise<unknown> => savePaper(user, subject.userSubjectId, input, operation, attempt, plan);
      // Correcting a marked attempt isn't another paper.
      await (attempt || input.score === null ? send() : claimPaper(user, plan?.id ?? operation, send));
      if (plan && input.score !== null) {
        try { await removeEvent(plan); }
        catch { throw new StudyError('Your marks were saved. The plan changed or could not be removed. Close and refresh, then review the plan.'); }
      }
    });
  }
  return <StudyDialog title={attempt ? 'Edit attempt' : plan ? 'Review planned paper' : repeat ? 'Repeat paper' : 'Log a paper'}
    description={attempt ? 'You can correct the marks, date, duration or notes.' : 'Leave the mark blank to plan a paper. A zero counts as an attempt.'}
    busy={busy} error={error} onClose={onClose} onSave={submit} submitLabel={!attempt && score === '' ? 'Save plan' : 'Save attempt'}
    removeLabel={plan ? 'Delete plan' : 'Delete attempt'}
    onRemove={attempt ? () => save(['attempts'], () => removeAttempt(attempt)) : plan ? () => save(['events'], () => removeEvent(plan)) : undefined}>
    {!attempt && components.length > 0 && <label className="field">Component
      <select className="control" value={component} onChange={e => select(e.target.value)}>
        <option value="">Enter a paper manually</option>
        {components.map(c => <option key={c.id} value={c.id}>{c.name} {c.paper_code}</option>)}
      </select>
    </label>}
    <label className="field">Paper name<Input value={name} disabled={!!attempt} onChange={e => setName(e.target.value)} required maxLength={160} placeholder="e.g. Pure Mathematics 1" /></label>
    <div className="grid grid-cols-2 gap-3">
      <label className="field">Paper year<Input type="number" required min={1900} max={new Date().getFullYear()} disabled={!!attempt} value={year} onChange={e => setYear(e.target.value)} /></label>
      <label className="field">Session<select className="control" value={session} disabled={!!attempt} onChange={e => setSession(e.target.value as PaperInput['session'])}>
        {Object.entries(sessions).map(([id, label]) => <option value={id} key={id}>{label}</option>)}
      </select></label>
      <label className="field">Variant<Input disabled={!!attempt} maxLength={16} value={variant} onChange={e => setVariant(e.target.value)} placeholder="Optional" /></label>
      <label className="field">Minutes<Input type="number" min={1} max={1440} value={duration} onChange={e => setDuration(e.target.value)} placeholder="Optional" /></label>
      <label className="field">Mark scored<Input type="number" min={0} step="0.01" inputMode="decimal" value={score} required={!!attempt} onChange={e => setScore(e.target.value)} /></label>
      <label className="field">Maximum marks<Input type="number" min={0.01} max={999999.99} step="0.01" inputMode="decimal" value={maximum} required onChange={e => setMaximum(e.target.value)} /></label>
    </div>
    <label className="field">{score === '' ? 'Planned date' : 'Attempt date'}<Input type="date" required max={score ? dateKey() : undefined} value={date} onChange={e => setDate(e.target.value)} /></label>
    <label className="field">Mistakes and notes<Textarea rows={3} maxLength={20000} value={notes} onChange={e => setNotes(e.target.value)} /></label>
  </StudyDialog>;
}

export function ComponentDialog({ user, subject, onClose, component, data }: Props & {component?: Component}) {
  const { save, busy, error } = useSave(user);
  const [operation] = useState(() => crypto.randomUUID());
  const [name, setName] = useState(component?.name ?? '');
  const [code, setCode] = useState(component?.paper_code ?? '');
  const [marks, setMarks] = useState(String(component?.total_marks ?? ''));
  const [minutes, setMinutes] = useState(String(component?.duration_minutes ?? ''));
  const [weight, setWeight] = useState(String(component?.weighting_percent ?? ''));
  return <StudyDialog title={component ? 'Edit component' : 'Add component'}
    description="Set defaults for new papers. Weight is for reference only. Saved attempts keep their original marks."
    onClose={onClose} busy={busy} error={error} submitLabel="Save component"
    onRemove={component && (() => save(['components'], async () => {
      if (data.events.some(row => readPlan(row)?.componentId === component.id))
        throw new StudyError('Update the planned papers using this component first.');
      await removeComponent(component);
    }))} removeLabel="Delete component"
    onSave={() => save(['components'], () => saveComponent(user, subject.userSubjectId, {
      name: name.trim(), paper_code: code.trim() || null, duration_minutes: numberOrNull(minutes),
      total_marks: numberOrNull(marks), weighting_percent: numberOrNull(weight),
    }, operation, component))}>
    <label className="field">Component name<Input required maxLength={160} value={name} onChange={e => setName(e.target.value)} /></label>
    <label className="field">Paper code<Input value={code} maxLength={32} onChange={e => setCode(e.target.value)} /></label>
    <label className="field">Total marks<Input type="number" min={0.01} max={999999.99} step="0.01" value={marks} onChange={e => setMarks(e.target.value)} /></label>
    <label className="field">Duration in minutes<Input type="number" min={1} max={1440} value={minutes} onChange={e => setMinutes(e.target.value)} /></label>
    <label className="field">Weight (%)<Input type="number" min={0} max={100} step="0.01" value={weight} onChange={e => setWeight(e.target.value)} /></label>
  </StudyDialog>;
}
