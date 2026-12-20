import { useMemo, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useSave } from '@/features/study/useStudy';
import { studyError, type Workspace } from '@/features/study/model';
import { importLegacy, parseBackup, selectedRecords, type Legacy } from '@/features/study/legacy';

export function LegacyImport(props: Workspace) {
  const { save, error, busy, clearError } = useSave(props.user);
  const [backup,setBackup] = useState<Legacy | null>(null);
  const [source,setSource] = useState('');
  const [target,setTarget] = useState('');
  const [issue,setIssue] = useState('');
  const [confirmed,setConfirmed] = useState(false);
  const [result,setResult] = useState('');
  const current = useRef(0);
  const subject = props.subjects.find(s => s.userSubjectId === target);
  const preview = useMemo(() => {
    if (!backup || !source) return null;
    try {
      const {bullets,papers} = selectedRecords(backup,source);
      return {outcomes:bullets.length,notes:bullets.filter(b => b.comment.trim()).length,papers:papers.length};
    } catch (reason) { return {error:studyError(reason)}; }
  }, [backup,source]);
  async function read(file?:File) {
    const id = ++current.current;
    setConfirmed(false); setBackup(null); clearError(); setResult(''); setIssue(''); setSource(''); setTarget('');
    if (!file) return;
    if (file.size > 5_000_000) return setIssue('Choose a file smaller than 5 MB.');
    try {
      const data = parseBackup(await file.text());
      if (current.current === id) setBackup(data);
    } catch (reason) { if (current.current === id) setIssue(studyError(reason)); }
  }
  async function submit() {
    if (!subject || !backup || !confirmed || preview?.error) return;
    setResult('');
    const ok = await save(['nodes','notes','progress','attempts','events'], () => importLegacy(props,subject,backup,source));
    if (ok) {
      setResult('Import finished for ' + subject.name + '. Review the syllabus and papers before moving on.');
      setConfirmed(false);
    }
  }
  return <details className="space-y-3">
    <summary className="cursor-pointer font-medium">Import an earlier backup</summary>
    <p>Choose your own pre-v1 JSON file. The app leaves shared browser storage untouched. Select one subject at a time. Outcomes, ratings, notes, attempts and planned papers are supported. Settings, components and reminders stay in the original file.</p>
    <fieldset className="min-w-0 space-y-3" disabled={busy}>
      <label className="field">Earlier JSON backup<Input type="file" accept="application/json,.json" onChange={e => void read(e.target.files?.[0])} /></label>
      {backup && <>
        <label className="field">Backup subject<select className="control" value={source}
          onChange={e => { setSource(e.target.value); setConfirmed(false); clearError(); setResult(''); }}>
          <option value="">Choose a subject</option>{backup.subjects.map(s => <option value={s.id} key={s.id}>{s.name}</option>)}
        </select></label>
        <label className="field">Destination subject<select className="control" value={target}
          onChange={e => { setTarget(e.target.value); setConfirmed(false); clearError(); setResult(''); }}>
          <option value="">Choose a destination</option>{props.subjects.map(s => <option value={s.userSubjectId} key={s.id}>{s.name}</option>)}
        </select></label>
        {preview && !preview.error && <p>{preview.outcomes} outcomes · {preview.notes} notes · {preview.papers} papers in file</p>}
        <p>Saved records stay intact. Imports run in steps. If interrupted, reload and retry the same file and destination to skip already imported records. Keep the original backup.</p>
        <label className="flex items-start gap-2"><input className="mt-1 size-4 shrink-0" type="checkbox" checked={confirmed} onChange={e => setConfirmed(e.target.checked)} />These records are mine and I want them added to this account.</label>
        <Button disabled={!confirmed || !subject || !preview || !!preview.error || busy} onClick={() => void submit()}>{busy ? 'Importing…' : 'Import selected records'}</Button>
      </>}
    </fieldset>
    {(issue || preview?.error || error) && <p role="alert" className="text-destructive">{issue || preview?.error || error}</p>}
    {result && <p role="status">{result}</p>}
  </details>;
}
