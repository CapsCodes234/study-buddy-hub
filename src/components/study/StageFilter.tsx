import { stagesIn } from '@/features/study/stages';
import type { Topic } from '@/features/study/model';

export function StageFilter({ rows, value, onChange }: {
  rows: Topic[]; value: string; onChange: (value: string) => void;
}) {
  const stages = stagesIn(rows);
  return stages.length < 2 && !value ? null : <label className="field">
    Academic stage
    <select className="control" value={value} onChange={e => onChange(e.target.value)}>
      <option value="">All content</option>
      {stages.map(stage => <option key={stage}>{stage}</option>)}
    </select>
  </label>;
}
