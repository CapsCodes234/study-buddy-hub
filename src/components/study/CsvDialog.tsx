import { useMemo, useRef, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { normalize, prepareTopics, studyError, StudyError, type SubjectWorkspace } from '@/features/study/model';
import { useSave } from '@/features/study/useStudy';
import { checked } from '@/features/study/syllabus';
import { parseCSV } from '@/lib/csvImport';
import { StudyDialog } from './StudyDialog';
import { Input } from '@/components/ui/input';

type Props = SubjectWorkspace & { kind: 'syllabus' | 'components'; onClose: () => void };

export function CsvDialog({ user, subject, data, kind, onClose }: Props) {
  const { save, busy, error, clearError } = useSave(user);
  const [content, setContent] = useState('');
  const [issue, setIssue] = useState('');
  const read = useRef(0);
  const syllabus = kind === 'syllabus';
  const template = syllabus ? 'Main Topic,Subtopic,Learning Outcome\nAlgebra,Graphs,Sketch a quadratic graph' :
    'Component Name,Paper Code,Total Marks,Duration Min,Weighting Percent\nPractice 1,P1,60,90,30';
  const preview = useMemo(() => {
    if (!content) return null;
    const parsed = parseCSV(content, subject.id);
    if (parsed.errors.length) return { issue: parsed.errors.slice(0, 3).join(' ') };
    if (!parsed[kind].length) return { issue: 'Use the columns from the example file for this import.' };
    try {
      if (syllabus) {
        const { rows, outcomes, skipped } = prepareTopics(user, subject.userSubjectId, data.nodes, parsed.syllabus, 'csv');
        return { count: outcomes.length, skipped, examples: parsed.syllabus.slice(0,3).map(r =>
          [r.mainTopic, r.subtopic, r.bulletText].filter(Boolean).join(' / ')),
          write: () => checked(supabase.from('custom_syllabus_nodes').insert(rows)) };
      }
      const key = (name: string, code: string) => JSON.stringify([normalize(name), normalize(code || '')]);
      const seen = new Set(data.components.filter(c => c.user_subject_id === subject.userSubjectId).map(c => key(c.name, c.paper_code)));
      const rows = parsed.components.filter(row => {
        const identity = key(row.componentName, row.paperCode);
        if (seen.has(identity)) return false;
        seen.add(identity);
        return true;
      }).map(row => ({ user_id: user, user_subject_id: subject.userSubjectId, client_operation_id: crypto.randomUUID(),
        name: row.componentName, paper_code: row.paperCode || null, total_marks: row.totalMarks,
        duration_minutes: row.durationMin || null, weighting_percent: row.weightingPercent || null }));
      return { count: rows.length, skipped: parsed.components.length - rows.length,
        examples: rows.slice(0,3).map(r => r.name + ' · ' + r.total_marks + ' marks'),
        write: () => checked(supabase.from('custom_components').insert(rows)) };
    } catch (reason) { return { issue: studyError(reason) }; }
  }, [user, subject, content, data.nodes, data.components, kind, syllabus]);

  async function choose(file?: File) {
    const id = ++read.current;
    clearError();
    setContent('');
    setIssue('');
    if (!file) return;
    if (file.size > 2_000_000) return setIssue('Use a CSV smaller than 2 MB.');
    try {
      const value = await file.text();
      if (id === read.current) {
        if (!value.trim()) setIssue('Choose a CSV containing data.');
        else setContent(value);
      }
    } catch { if (id === read.current) setIssue('Couldn’t read the selected file.'); }
  }

  return <StudyDialog title={syllabus ? 'Import syllabus' : 'Import components'}
    description={'Review the rows before adding them to ' + subject.name + '. Existing entries stay unchanged.'}
    onClose={onClose} error={issue || preview?.issue || error} busy={busy} submitLabel="Import rows"
    onSave={() => save([syllabus ? 'nodes' : 'components'], async () => {
      if (!preview?.count) throw new StudyError('Choose a valid CSV with new rows first.');
      await preview.write();
    })}>
    <p className="text-sm">Use a UTF-8 CSV with up to 1,000 rows. {syllabus && 'All levels are included. Only chapters, subtopics, outcomes and their numbers are imported. '}
      <a href={'data:text/csv;charset=utf-8,' + encodeURIComponent(template)} className="underline" download={kind + '.csv'}>Download example</a>
    </p>
    <label className="field">CSV file<Input type="file" accept=".csv,text/csv" onChange={e => void choose(e.target.files?.[0])} /></label>
    {preview?.count !== undefined && <div role="status" className="space-y-2 rounded-lg border p-3 text-sm">
      <p className="font-semibold">{preview.count} new · {preview.skipped} duplicates skipped</p>
      {preview.examples.map((item, i) => <p className="line-clamp-3" key={i}>{item}</p>)}
    </div>}
  </StudyDialog>;
}
