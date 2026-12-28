import { Check, Flame } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { describeStreak, lastDays, plural, streakGoals, studiedToday, type Streaks } from '@/features/streaks/streaks';
import { useStreaks } from '@/features/streaks/useStreaks';
import { displayDate } from '@/features/study/model';
import { cn } from '@/lib/utils';

export function StreakFlame({ streaks, className }: { streaks: Streaks; className?: string }) {
  return <Flame aria-hidden className={cn('size-4 shrink-0 text-status-amber', studiedToday(streaks) && 'fill-current', className)} />;
}

function Details({ streaks }: { streaks: Streaks }) {
  const { title, message } = describeStreak(streaks);
  const month = lastDays(streaks, 30);
  const studied = month.filter(day => day.studied);
  const goals = streakGoals(streaks);
  const done = studiedToday(streaks);
  return <div className="space-y-5">
    <div className="flex items-center gap-4 rounded-xl bg-muted p-4">
      <StreakFlame streaks={streaks} className="size-10" />
      <div className="min-w-0">
        <p className="text-xl font-semibold tracking-tight">{title}</p>
        <DialogDescription>{message}</DialogDescription>
      </div>
    </div>
    <dl className="grid grid-cols-3 gap-2 text-center">
      {[['Best streak', plural(streaks.best, 'day')], ['Study days', String(streaks.total)], ['Today', done ? 'Done' : 'Not yet']].map(([name, value]) =>
        <div key={name} className="flex flex-col-reverse rounded-lg border p-3">
          <dt className="text-xs text-muted-foreground">{name}</dt><dd className="font-semibold tabular-nums">{value}</dd>
        </div>)}
    </dl>
    <div>
      <p className="mb-2 text-sm font-medium">{plural(studied.length, 'study day')} in the last 30 days</p>
      <div role="img" className="grid grid-cols-10 gap-1.5" aria-label={studied.length ? 'Studied on ' + studied.map(day => displayDate(day.date)).join(', ') : 'No study days yet'}>
        {month.map(day => <span key={day.date} title={displayDate(day.date)}
          className={cn('grid aspect-square place-items-center rounded-md', day.studied ? 'bg-status-green text-background' : 'bg-muted',
            day.date === streaks.today && 'ring-2 ring-foreground ring-offset-2 ring-offset-card')}>
          {day.studied && <Check aria-hidden className="size-3.5" />}
        </span>)}
      </div>
      <p aria-hidden className="mt-2 flex justify-between text-xs text-muted-foreground"><span>{displayDate(month[0].date)}</span><span>{month[29].date === streaks.today ? 'Today' : displayDate(month[29].date)}</span></p>
    </div>
    {goals.length > 0 && <p className="text-sm"><span aria-hidden>🏅 </span>Streaks reached: {goals.join(', ')} days</p>}
    <p className="text-xs leading-relaxed text-muted-foreground">A day counts when you change a confidence rating, record a marked paper or finish a planner task.
      Study from before streaks were added isn’t included.</p>
  </div>;
}

/** The current streak in the header, with details behind it. It stays away while there is nothing certain to show. */
export function StreakCounter({ user }: { user: string }) {
  const { data } = useStreaks(user);
  if (!data) return null;
  return <Dialog>
    <DialogTrigger asChild>
      <Button variant="ghost" className="gap-1 px-2 tabular-nums"
        aria-label={'Study streak: ' + plural(data.current, 'day') + (studiedToday(data) ? ', today is done' : '')}>
        <StreakFlame streaks={data} />{data.current}
      </Button>
    </DialogTrigger>
    <DialogContent className="max-w-sm">
      <DialogHeader><DialogTitle>Study streak</DialogTitle></DialogHeader>
      <Details streaks={data} />
    </DialogContent>
  </Dialog>;
}
