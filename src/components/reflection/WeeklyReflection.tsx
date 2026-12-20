import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { displayDate, weekStart, type Reflection } from '@/features/study/model';
import { saveReflection, removeReflection } from '@/features/study/planning';
import { useSave } from '@/features/study/useStudy';
import { StudyDialog } from '@/components/study/StudyDialog';

function ReflectionEditor({ user, existing, onClose }: {user: string; existing?: Reflection; onClose: () => void}) {
  const { save, busy, error } = useSave(user);
  const [week] = useState(() => existing?.week_start ?? weekStart());
  const [operation] = useState(() => crypto.randomUUID());
  const [wins,setWins] = useState(existing?.wins ?? '');
  const [challenges,setChallenges] = useState(existing?.challenges ?? '');
  const [next,setNext] = useState(existing?.next_steps ?? '');
  const [rating,setRating] = useState(String(existing?.rating ?? ''));
  return <StudyDialog busy={busy} error={error} onClose={onClose} title="Weekly reflection"
    description={'Week beginning ' + displayDate(week)} submitLabel="Save reflection" removeLabel="Delete reflection"
    onRemove={existing && (() => save(['reflections'], () => removeReflection(existing)))}
    onSave={() => save(['reflections'], () => saveReflection(user,week,{
      wins, challenges, next_steps: next, rating: rating ? Number(rating) : null,
    }, operation, existing))}>
    <label className="field">How did the week go?<select value={rating} className="control" onChange={e => setRating(e.target.value)}>
      <option value="">Choose a rating (optional)</option>
      {[1,2,3,4,5].map(i => <option value={i} key={i}>{i} / 5</option>)}
    </select></label>
    <label className="field">What went well?<Textarea value={wins} maxLength={4000} onChange={e => setWins(e.target.value)} /></label>
    <label className="field">What was difficult?<Textarea value={challenges} maxLength={4000} onChange={e => setChallenges(e.target.value)} /></label>
    <label className="field">Next steps<Textarea value={next} maxLength={4000} onChange={e => setNext(e.target.value)} /></label>
  </StudyDialog>;
}

export function WeeklyReflection({user, rows}: {user:string; rows:Reflection[]}) {
  const [editing, setEditing] = useState<Reflection | 'new' | null>(null);
  const current = rows.find(row => row.week_start === weekStart());
  return <section className="panel space-y-4">
    <h2 className="section-title">Weekly reflection</h2>
    <p className="text-sm text-muted-foreground">Record what worked and what you want to change next week.</p>
    <Button variant="outline" onClick={() => setEditing(current ?? 'new')}>{current ? 'Edit this week' : 'Reflect on this week'}</Button>
    {rows.map(row => <details key={row.id} className="space-y-3 border-t pt-4 text-sm">
      <summary className="cursor-pointer font-medium">{displayDate(row.week_start)} {row.rating && ' · ' + row.rating + '/5'}</summary>
      {row.wins && <p className="whitespace-pre-wrap"><strong>Wins</strong><br />{row.wins}</p>}
      {row.challenges && <p className="whitespace-pre-wrap"><strong>Challenges</strong><br />{row.challenges}</p>}
      {row.next_steps && <p className="whitespace-pre-wrap"><strong>Next steps</strong><br />{row.next_steps}</p>}
      <Button variant="outline" onClick={() => setEditing(row)}>Edit reflection</Button>
    </details>)}
    {editing && <ReflectionEditor user={user} existing={editing === 'new' ? undefined : editing} onClose={() => setEditing(null)} />}
  </section>;
}
