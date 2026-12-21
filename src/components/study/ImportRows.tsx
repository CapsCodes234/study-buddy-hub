import { useState } from 'react';
import { Button } from '@/components/ui/button';
import type { Assessment, Draft, Outcome } from '@/lib/csvImport';
import type { ImportPlan } from '@/features/study/importPlan';

type Props={draft:Draft;plan:ImportPlan; update:(draft:Draft)=>void; kind:'components'|'syllabus'};
const pageSize=6;
export function ImportRows({draft,plan,update,kind}:Props) {
  const [page,setPage]=useState(0);
  const [filter,setFilter]=useState('all');
  const [editing,setEditing]=useState<number>();
  const list=kind==='syllabus'?draft.syllabus:draft.components;
  const identity=(r:Outcome|Assessment)=>kind[0]+r.row;
  const rows=list.filter(r=>filter==='all'||(filter==='issues'?plan.errors.has(identity(r)):
    filter==='duplicates'?plan.duplicates.has(identity(r)):r.excluded));
  const current=Math.max(0,Math.min(page,Math.ceil(rows.length/pageSize)-1));
  function change(item:Outcome|Assessment,values:Partial<Outcome & Assessment>) {
    update({...draft,[kind]:list.map(r=>r===item?{...r,...values}:r)});
  }
  const name=kind==='syllabus'?'Outcomes':'Components';
  return <section className="min-w-0 space-y-2">
    <div className="action-row">
      <h3 className="font-semibold">{name} ({list.length})</h3>
      <select className="control sm:!w-auto" aria-label={name+' to review'} value={filter} onChange={e=>{setFilter(e.target.value);setPage(0);}}>
        <option value="all">All rows</option><option value="issues">Needs attention</option>
        <option value="duplicates">Duplicates</option><option value="excluded">Excluded</option>
      </select>
    </div>
    <ul className="divide-y rounded-lg border">
      {!rows.length&&<li className="p-3 text-muted-foreground">No matching rows</li>}
      {rows.slice(current*pageSize,(current+1)*pageSize).map(r=>{
        const outcome='bulletText' in r;
        const id=identity(r),issue=plan.errors.get(id);
        const label=(outcome?'outcome ':'component ')+r.row;
        const expanded=editing===r.row;
        const input=(title:string,k:keyof (Outcome & Assessment))=>{
          const value=String(r[k as keyof typeof r]??'');
          return <label className="field">{title}
            <input className="control" value={value} onChange={e=>change(r,{[k]:e.target.value})} /></label>;
        };
        return <li key={id} className="min-w-0 space-y-2 px-3 py-3 text-sm [overflow-wrap:anywhere]">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-medium text-muted-foreground">{r.page?'Page '+r.page+' · ':''}Record {r.row}
              {r.excluded?' · Excluded':plan.duplicates.has(id)?' · Duplicate, skipped':issue?' · Check this row':' · New'}</span>
            <div className="flex items-center gap-2">
              <button className="min-h-8 font-semibold hover:underline" aria-label={'Edit '+label} aria-expanded={expanded}
                onClick={()=>setEditing(expanded?undefined:r.row)}>{expanded?'Done':'Edit'}</button>
              <label className="flex min-h-8 cursor-pointer items-center gap-1"><input type="checkbox" className="size-4"
                aria-label={'Include '+label} checked={!r.excluded} onChange={()=>change(r,{excluded:!r.excluded})} />Include</label>
            </div>
          </div>
          {expanded?outcome?<div className="space-y-2">
            <div className="grid gap-2 sm:grid-cols-2">{input('Main topic','mainTopic')}{input('Subtopic','subtopic')}</div>
            <label className="field">Learning outcome<textarea className="control min-h-24" value={r.bulletText} onChange={e=>change(r,{bulletText:e.target.value})}/></label>
            <div className="grid gap-2 sm:grid-cols-3">{input('Level','level')}{input('Topic number','topicNumber')}{input('Outcome number','outcomeNumber')}</div>
          </div>:<div className="grid gap-2 sm:grid-cols-2">
            {input('Component name','componentName')}{input('Paper code','paperCode')}{input('Duration in minutes','duration')}{input('Total marks','marks')}{input('Weighting (%)','weight')}
          </div>:outcome?<><p className="text-xs font-semibold">{[r.level,r.topicNumber,r.mainTopic,r.subtopic,r.outcomeNumber].filter(Boolean).join(' / ')}</p>
            <p className="whitespace-pre-wrap">{r.bulletText}</p></>:<p>{[r.componentName,r.paperCode,r.marks&&r.marks+' marks',r.duration&&r.duration+' min',r.weight&&r.weight.replace(/%$/,'')+'%'].filter(Boolean).join(' · ')}</p>}
          {issue&&<p className="text-destructive">{issue}</p>}
        </li>;
      })}
    </ul>
    {rows.length>pageSize&&<div className="flex flex-wrap items-center justify-between gap-2">
      <Button size="sm" variant="outline" disabled={!current} onClick={()=>setPage(current-1)}>Previous</Button>
      <span className="text-sm" role="status">{current+1} / {Math.ceil(rows.length/pageSize)}</span>
      <Button size="sm" variant="outline" disabled={(current+1)*pageSize>=rows.length} onClick={()=>setPage(current+1)}>Next</Button>
    </div>}
  </section>;
}
