import { Check } from 'lucide-react';
import { describeStreak, lastDays, plural } from '@/features/streaks/streaks';
import { useStreaks } from '@/features/streaks/useStreaks';
import { cn } from '@/lib/utils';
import { StreakFlame } from './StreakCounter';

const weekday = (date: string, style: 'narrow' | 'long') => new Date(date).toLocaleDateString(undefined, { weekday: style, timeZone: 'UTC' });

/** How regularly the student studies, on the dashboard. It counts days and says nothing about results. */
export function StudyMomentum({ user }: { user: string }) {
  const { streaks, pending } = useStreaks(user);
  // Holds the place of the card, so nothing jumps when it arrives.
  if (pending) return <div aria-hidden className="panel h-48 motion-safe:animate-pulse" />;
  if (!streaks) return null;
  const { title, message } = describeStreak(streaks);
  const month = lastDays(streaks, 30);
  const week = month.slice(-7);
  const count = (days: typeof month) => days.filter(day => day.studied).length;
  return <section className="panel space-y-4" aria-labelledby="momentum">
    <div className="flex items-center gap-2"><StreakFlame streaks={streaks} className="size-5" />
      <h2 id="momentum" className="section-title">Study momentum</h2></div>
    <div>
      <p className="font-semibold">{title}</p>
      <p className="text-sm text-muted-foreground">{message}</p>
    </div>
    <ol className="grid grid-cols-7 gap-1.5 text-center text-xs text-muted-foreground" aria-label="The last 7 days">
      {week.map(day => <li key={day.date}>
        <span aria-hidden>{weekday(day.date, 'narrow')}</span>
        <span className={cn('mx-auto mt-1 grid size-7 place-items-center rounded-full', day.studied ? 'bg-status-green text-background' : 'bg-muted',
          day.date === streaks.today && 'ring-2 ring-foreground ring-offset-2 ring-offset-card')}>
          {day.studied && <Check aria-hidden className="size-4" />}
        </span>
        <span className="sr-only">{weekday(day.date, 'long')}: {day.studied ? 'studied' : 'no study'}</span>
      </li>)}
    </ol>
    {streaks.total > 0 && <p className="text-sm">{plural(count(week), 'day')} of the last 7 · {plural(count(month), 'day')} of the last 30</p>}
  </section>;
}
