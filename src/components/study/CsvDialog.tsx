import { useEffect, useMemo, useRef, useState } from 'react';
import { Download, FileUp, Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { fields, keys, mappingIssue, extractSheet, metaKeys, type Draft, type Field, type Mapping, type Sheet } from '@/lib/csvImport';
import { readAcademicCSV } from '@/lib/readAcademic';
import { reviewedCSV } from '@/lib/importGuide';
import { sourceConflicts, destinationLabel } from '@/features/study/importReview';
import { suggestedStages } from '@/features/study/stages';
import { type SubjectWorkspace } from '@/features/study/model';
import { operationIds, commitImport, planImport } from '@/features/study/importPlan';
import { useSave } from '@/features/study/useStudy';
import { checked } from '@/features/study/syllabus';
import { supabase } from '@/integrations/supabase/client';
import { downloadCSV, ImportHelp } from './ImportHelp';
import { ImportRows } from './ImportRows';

type Props=SubjectWorkspace & {onClose:()=>void; kind:'syllabus'|'components'};
const defaults={syllabus:true,components:true};
export function CsvDialog({user,subject:initial,subjects,data,onClose,kind}:Props){
  const [destination,setDestination]=useState(initial.userSubjectId);
  const subject=subjects.find(s=>s.userSubjectId===destination);
  const unavailable=!subject;
  const {save,busy,error,clearError}=useSave(user);
  const [sheet,setSheet]=useState<Sheet>();
  const [file,setFile]=useState<File>();
  const [mapping,setMapping]=useState<Mapping>([]);
  const [review,setReview]=useState<Draft>();
  const [source,setSource]=useState<string[]>([]);
  const [page,setPage]=useState(1);
  const [scope,setScope]=useState(defaults);
  const [issue,setIssue]=useState('');
  const [reading,setReading]=useState('');
  const [progress,setProgress]=useState('');
  const [approved,setApproved]=useState(false);
  const [changed,setChanged]=useState(false);
  const [confirmMap,setConfirmMap]=useState(false);
  const [confirmClose,setConfirmClose]=useState(false);
  const [ids]=useState(operationIds);
  const request=useRef<AbortController>();
  const dialog=useRef<HTMLDivElement>(null);
  useEffect(()=>()=>request.current?.abort(),[]);
  const mapError=sheet?mappingIssue(mapping):'';
  const pendingMap=!!sheet && mapping.some((v,i)=>v!==sheet.mapping[i]);
  const plan=useMemo(()=>review && subject && planImport(user,destination,data.nodes,data.components,review,scope,
    key=>ids(destination+'/'+key)),
    [user,subject,destination,data.nodes,data.components,review,scope,ids]);
  const conflicts=review && subject ? sourceConflicts(review.metadata,subject) : [];
  const conflict=conflicts.length>0;
  function reset(){
    request.current?.abort(); setIssue('');clearError();setReading('');setProgress('');setSource([]);setPage(1);
    setSheet(undefined);setReview(undefined);setMapping([]);setScope(defaults);setApproved(false);
    setConfirmMap(false);setChanged(false);setFile(undefined);setConfirmClose(false);
  }
  function close(){
    if(busy) return;
    if(changed&&!confirmClose){setConfirmClose(true);dialog.current?.scrollTo(0,0);return;}
    onClose();
  }
  function map(current:Sheet,values:Mapping){
    if(changed && !confirmMap){setConfirmMap(true);return;}
    const next=extractSheet(current,values);
    setSheet({...current,mapping:values});
    setReview(next);setScope(defaults);setApproved(false);setChanged(false);setConfirmMap(false);
    dialog.current?.scrollTo(0,0);
  }
  function update(next:Draft){setReview(next);setChanged(true);setConfirmClose(false);setConfirmMap(false);}
  async function choose(f?:File,separator?:string){
    if(!f) return;
    reset();
    setFile(f);
    const controller=new AbortController();
    request.current=controller;
    const {signal}=controller;
    const timer=setTimeout(()=>{controller.abort();setReading('');setIssue('Reading took too long. Try a shorter section.');},90000);
    setReading('Opening file…');
    try{
      if(/\.pdf$/i.test(f.name)){
        const {extractDocument}=await import('@/lib/pdfReader');
        if(signal.aborted) return;
        const result=await extractDocument(f,signal,(n,total)=>{if(!signal.aborted)setReading('Reading page '+n+' of '+total);});
        if(signal.aborted) return;
        setSource(result.source);setReview(result.draft);
      }else if(/\.csv$/i.test(f.name)){
        const next=await readAcademicCSV(f,signal,separator);
        if(signal.aborted) return;
        setSheet(next);setMapping(next.mapping);
        if(!mappingIssue(next.mapping)) map(next,next.mapping);
      }else throw Error('Choose a .csv or .pdf file. Export spreadsheets as CSV first.');
    }catch(e){
      if(!signal.aborted) setIssue(e instanceof Error?e.message:'Check the selected file.');
    }finally{
      clearTimeout(timer);
      if(!signal.aborted) setReading('');
    }
  }
  async function commit(){
    if(!subject || !plan || !plan.total || plan.errors.size || pendingMap || mapError || (conflict&&!approved)) return;
    const ok=await save(['nodes','components'],()=>commitImport(plan,
      rows=>checked(supabase.from('custom_syllabus_nodes').insert(rows)),
      rows=>checked(supabase.from('custom_components').insert(rows)),
      (n,total)=>setProgress(n+' of '+total+' records saved, including headings')));
    if(ok){
      toast.success('Added to '+subject.name,{description:plan.outcomeCount+' outcomes · '+plan.components.length+
        ' components · '+plan.duplicates.size+' duplicates skipped',duration:8000});
      onClose();
    }
  }
  const components=!!review?.components.length, syllabus=!!review?.syllabus.length;
  const blocked=unavailable||busy||!!reading||!plan?.total||!!plan.errors.size||pendingMap||!!mapError||(conflict&&!approved);
  return <Dialog open onOpenChange={v=>{if(!v)close();}}>
    <DialogContent ref={dialog} className="max-w-3xl gap-4 p-4 sm:p-6 [overflow-wrap:anywhere]" onInteractOutside={e=>e.preventDefault()}
      // Without this, a file dropped here replaces the app in this tab and loses the review.
      onDragOver={e=>e.preventDefault()}
      onDrop={e=>{e.preventDefault();if(!sheet&&!review&&!reading&&!busy)void choose(e.dataTransfer.files[0]);}}>
      <DialogHeader className="min-w-0 pr-6 text-left">
        <DialogTitle>{review?'Review import':'Import syllabus or components'}</DialogTitle>
        <DialogDescription>Adding to <strong>{subject ? destinationLabel(subject) : 'Unavailable subject'}</strong>. Existing work stays in place. Files are read on this device.</DialogDescription>
      </DialogHeader>
      {confirmClose&&<div role="alert" className="action-row rounded-lg border p-3 text-sm">
        <span>Discard your edits to this preview?</span>
        <Button variant="outline" onClick={()=>setConfirmClose(false)}>Keep reviewing</Button>
        <Button variant="destructive" onClick={onClose}>Discard edits</Button>
      </div>}
      <fieldset disabled={busy} className="min-w-0 space-y-4">
        {review && <label className="field">Destination subject
          <select className="control" value={destination} disabled={!!progress}
            onChange={e=>{setDestination(e.target.value); setApproved(false); setChanged(true);}}>
            {unavailable && <option value={destination}>Unavailable</option>}
            {subjects.map(s=><option value={s.userSubjectId} key={s.userSubjectId}>{destinationLabel(s)}</option>)}
          </select>
        </label>}
        {unavailable && <p role="alert">This subject is no longer active. Choose an active subject before importing.</p>}
        {!sheet&&!review&&!reading&&<>
          <label className="flex cursor-pointer flex-col items-center gap-2 rounded-xl border-2 border-dashed bg-muted/30 p-5 text-center hover:border-primary/50 has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring">
            <FileUp className="size-6" aria-hidden/>
            <span className="font-semibold">Choose a CSV or PDF</span>
            <span className="text-sm text-muted-foreground">CSV up to 5 MB or a searchable PDF up to 15 MB and 120 pages. Scans need OCR first. You can also drop the file here.</span>
            <input type="file" className="mt-2 max-w-full text-sm outline-none file:mr-3 file:rounded-md file:border-0 file:bg-primary file:px-3 file:py-2 file:font-medium file:text-primary-foreground"
              accept=".csv,.pdf,text/csv,application/pdf" onChange={e=>{void choose(e.target.files?.[0]);e.target.value='';}}/>
          </label>
          <ImportHelp/>
        </>}
        {reading&&<p role="status" className="flex items-center gap-2"><Loader2 className="size-4 animate-spin"/>{reading}</p>}
        {(sheet||review)&&<div className="action-row rounded-lg bg-muted/60 px-3 py-2 text-sm">
          <strong className="min-w-0">{file?.name}</strong>
          <Button variant="outline" size="sm" onClick={()=>{if(!changed || window.confirm('Discard your preview changes and choose a different file?'))reset();}}>Change file</Button>
        </div>}
        {sheet&&<details open={!review||pendingMap||undefined} className="rounded-lg border px-3 py-2 text-sm">
          <summary className="cursor-pointer py-1 font-semibold">Map columns ({sheet.columns.length})</summary>
          <p className="my-2">Match columns using the example from each one. Outcomes need a topic and an outcome. Assessments need a name and marks. Other fields are optional.</p>
          <label className="field">Separator<select className="control" value={sheet.delimiter} onChange={e=>{
            if(!changed||window.confirm('Reset this preview with a new separator?'))void choose(file,e.target.value);
          }}>{[',',';','\t','|'].map((s,i)=><option key={s} value={s}>{['Comma','Semicolon','Tab','Pipe'][i]}</option>)}</select></label>
          <div className="my-3 max-h-72 overflow-auto">{sheet.columns.map((name,i)=>
            <label key={i} className="grid min-w-0 items-center gap-2 border-b py-2 sm:grid-cols-2">
              <span className="min-w-0">{i+1}. {name||'Unnamed'}<span className="block truncate text-xs text-muted-foreground">{sheet.examples[i]||'Empty column'}</span></span>
              <select className="control" aria-label={'Column '+(i+1)+' '+name} value={mapping[i]} onChange={e=>{
                setMapping(mapping.map((v,j)=>i===j?e.target.value as Field|'':v));setConfirmMap(false);
              }}>
                <option value="">Ignore</option>{keys.map(k=><option key={k} value={k}>{fields[k][0]}</option>)}
              </select>
            </label>)}</div>
          {mapError&&<p role="alert" className="mb-2 text-destructive">{mapError}</p>}
          {confirmMap&&<p role="alert">Applying a new mapping replaces preview edits. Saved records stay unchanged.</p>}
          <div className="flex flex-wrap gap-2">
            <Button disabled={!!mapError||(!pendingMap&&!!review)} onClick={()=>map(sheet,mapping)}>{confirmMap?'Replace preview':'Apply mapping'}</Button>
            {pendingMap&&review&&<Button variant="outline" onClick={()=>{setMapping(sheet.mapping);setConfirmMap(false);}}>Keep previous mapping</Button>}
          </div>
        </details>}
        {review&&plan&&!pendingMap&&<>
          <div className="space-y-2">
            <p role="status" className="text-lg font-semibold">{plan.total} new · {plan.duplicates.size} duplicates skipped</p>
            <p className="text-sm text-muted-foreground">{plan.topics} topics · {plan.subtopics} subtopics · {review.syllabus.length} outcomes · {review.components.length} components</p>
            {syllabus&&components&&<div className="flex flex-wrap gap-4 text-sm font-medium">
              {(['syllabus','components'] as const).map(k=><label key={k} className="flex min-h-9 items-center gap-2">
                <input type="checkbox" className="size-4" checked={scope[k]} onChange={()=>setScope({...scope,[k]:!scope[k]})}/>
                {k==='syllabus'?'Import outcomes':'Import components'}</label>)}
            </div>}
            {components&&scope.components&&<p className="text-sm">Weights are percentages of the source qualification. Partial weights stay as given. Check the assessment stage before saving.</p>}
            {kind==='components'&&!components&&<p>No components detected. Check your columns or choose a different file.</p>}
            {sheet&&<p className="text-xs text-muted-foreground">{review.blanks} blank records · {review.headers} headers set aside
              {review.ignored.length?' · Ignored columns: '+review.ignored.join(', '):''}</p>}
          </div>
          {(source.length>0 || Object.values(review.metadata).some(Boolean))&&<details className="rounded-lg border p-3 text-sm">
            <summary className="cursor-pointer font-medium">Source details · {Object.values(review.metadata).filter(Boolean).join(' · ')||'Review'}</summary>
            <p className="my-3 text-muted-foreground">For checking and CSV export only. These details never rename your subject. Use the stage controls below to change outcome stages.</p>
            <div className="grid gap-2 sm:grid-cols-2">{metaKeys.map(k=><label key={k} className="field">{fields[k][0]}
              <input className="control" value={review.metadata[k]} onChange={e=>{
                const value=e.target.value;
                setApproved(false);
                update({...review,metadata:{...review.metadata,[k]:value}});
              }}/></label>)}</div>
          </details>}
          {conflict&&<label className="flex items-start gap-3 rounded-lg border border-current p-3 text-sm">
            <input type="checkbox" className="mt-0.5 size-4 shrink-0" checked={approved} onChange={e=>setApproved(e.target.checked)}/>
            <span>The file says <strong>{conflicts.join(' · ')}</strong>. I checked the differences and want to import into <strong>{destinationLabel(subject)}</strong> anyway.</span>
          </label>}
          {review.warnings.length>0&&<details className="rounded-lg bg-muted/50 p-3 text-sm">
            <summary className="cursor-pointer font-semibold">Check {review.warnings.length} import {review.warnings.length===1?'notice':'notices'}</summary>
            <ul className="max-h-40 list-disc space-y-1 overflow-auto pl-5">{review.warnings.slice(0,100).map((w,i)=><li key={i}>{w}</li>)}</ul>
            {review.warnings.length>100&&<p>Showing the first 100 notices. Review the original sheet or split it into smaller sections.</p>}
          </details>}
          {!!source.length&&<>
            <p className="text-sm">PDF extraction is approximate. Check formulas, column order, headings and missing lines against the original. You can edit each row or leave it out.</p>
            <details className="rounded-lg border p-3 text-sm">
              <summary className="cursor-pointer font-semibold">Source pages and manual entry</summary>
              <label className="field my-2">Source page<select className="control" value={page} onChange={e=>setPage(+e.target.value)}>
                {source.map((_,i)=><option key={i} value={i+1}>Page {i+1}</option>)}
              </select></label>
              <textarea aria-label="Extracted page text" className="control min-h-40" readOnly value={source[page-1]}/>
              <Button variant="outline" className="mt-2" onClick={()=>{
                setScope({...scope,syllabus:true});
                update({...review,syllabus:[...review.syllabus,{mainTopic:'',subtopic:'',bulletText:'',row:review.syllabus.length+1,page}]});
              }}>Add an outcome from this page</Button>
              <p className="mt-2">Copy a passage above, add a row, then choose Needs attention and edit it.</p>
            </details>
          </>}
          {plan.errors.size>0&&<p role="alert" className="text-sm font-medium text-destructive">{plan.errors.size} rows need attention. Edit or exclude them before importing.</p>}
          {syllabus&&scope.syllabus&&<ImportRows kind="syllabus" stages={suggestedStages(subject)} draft={review} update={update} plan={plan}/>}
          {components&&scope.components&&<ImportRows kind="components" draft={review} update={update} plan={plan}/>}
          {!plan.total&&!plan.errors.size&&<p role="status">No new records selected. Check the sections and duplicates above.</p>}
          <div className="space-y-2">
            <Button size="sm" variant="outline" disabled={!!plan.errors.size||(!plan.total&&!plan.duplicates.size)} onClick={()=>{
              const output=reviewedCSV(review,scope.syllabus,scope.components);
              if(new Blob([output]).size>5000000 || plan.total+plan.duplicates.size>10000) return setIssue('For a smaller download, select one section at a time.');
              downloadCSV('reviewed-study-data',output);
            }}><Download/>Download reviewed CSV</Button>
            <p className="text-xs text-muted-foreground">The download includes selected rows, including duplicates. Formula-like cells get a protective apostrophe. Keep the protection column to restore the original text on reimport.</p>
          </div>
        </>}
      </fieldset>
      {issue&&<p role="alert" className="text-sm text-destructive">{issue}</p>}
      {progress&&<p role="status" className="text-sm">{progress}</p>}
      {error&&<p role="alert" className="text-sm text-destructive">{error} Some batches may have saved. Check the refreshed counts, then retry the remaining rows. Keep the original file.</p>}
      <div className="sticky -bottom-4 flex flex-wrap items-center justify-end gap-2 border-t bg-card py-3 sm:-bottom-6">
        {plan && <span className="mr-auto text-xs font-medium">{plan.outcomeCount} new outcomes · {plan.components.length} new components</span>}
        <Button variant="outline" disabled={busy} onClick={close}>Cancel</Button>
        <Button disabled={blocked} onClick={()=>void commit()}>{busy?'Saving…':'Import rows'}</Button>
      </div>
    </DialogContent>
  </Dialog>;
}
