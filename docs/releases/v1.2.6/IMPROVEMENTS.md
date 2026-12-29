# What changed in v1.2.6

v1.2.6 brings back study streaks and the Study Momentum card, now for the account instead of one browser. It needs one [database migration](MIGRATION.md). There is no new package, paid service or tracking. Reminders, imports, sign-in and updates are unchanged.

## For students

- **Your study streak is in the header.** Select it to see your best streak, all your study days and the last 30 days.
- **Study momentum** on the dashboard shows the last week at a glance.
- **A study day** is a day on which you rate an outcome, record a marked paper or finish a planner task. Opening the app isn't enough, and work in an archived subject doesn't count.
- **You have until the end of the next day** to continue a streak. If it ends, your best streak and total stay.
- **Streaks of 7, 14, 30, 60 and 100 days are celebrated.** Each length counts once for your account.
- **It follows your account.** Study on your phone and see it on your computer. An achievement is stored once for your account and stays, also if you change the rating later. If the database can't store it at that moment, it normally does so with a later save. The message appears on the device where you earned it. It can happen that it is left out, or that two devices show it.

Counting starts with this version. Your earlier work isn't included, because its dates can't be known reliably.

[Achievements and study streaks](../../MOTIVATION.md) has the exact rules.

## Compared with the original

| Before accounts | Now |
| --- | --- |
| Counted in the browser | Counted by the database, together with the saved work |
| Days in UTC | The student's own date, from the server's clock and the time zone of the device |
| "Don't lose your streak!" with a pulsing warning | "A little study today will keep your streak going." |
| A "30-day rate" that could pass 100% | The number of study days in the last 30 |
| Activity "Strong", "Moderate" or "Low" in green, amber and red | Study days, without a verdict |
| Milestones checked whenever a page was drawn | Recorded once for the account |

## Also changed

On phones narrower than 350 pixels the header shows the logo without the name, so everything still fits in two rows.
