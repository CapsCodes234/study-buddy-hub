import { useState } from 'react';
import { Button } from '@/components/ui/button';
import type { Assessment, Draft, Outcome } from '@/lib/csvImport';
import type { ImportPlan } from '@/features/study/importPlan';

import { reviewGroups, reviewPath, updateSelection, type ReviewRow } from '@/features/study/importReview';
import { stageName, unclassified } from '@/features/study/stages';
import { normalize } from '@/features/study/model';

function Selection({rows, label, change}:{
  rows:ReviewRow[]; label:string; change:(rows:ReviewRow[], value:boolean)=>void;
}) {
  const included = rows.filter(row=>!row.excluded).length;
  return <label className="flex min-h-10 cursor-pointer items-center gap-2 text-sm">
    <input type="checkbox" className="size-4 shrink-0 accent-primary" aria-label={label}
      ref={node=>{if(node) node.indeterminate=included>0 && included<rows.length;}}
      disabled={!rows.length} checked={!!rows.length && included===rows.length}
      onChange={e=>change(rows,e.target.checked)} />
    <span className="min-w-0 break-words">{label}</span>
    <span className="ml-auto text-xs tabular-nums text-muted-foreground">{included}/{rows.length}</span>
  </label>;
}

type Props={stages?:string[];draft:Draft;plan:ImportPlan; update:(draft:Draft)=>void; kind:'components'|'syllabus'};
const pageSize=6;
export function ImportRows({draft,plan,update,kind,stages=[]}:Props) {
  const [query,setQuery]=useState('');
  const [stage,setStage]=useState('');
  const [assignment,setAssignment]=useState('');
  const [page,setPage]=useState(0);
  const [filter,setFilter]=useState('all');
  const [editing,setEditing]=useState<number>();
  const list:ReviewRow[]=kind==='syllabus'?draft.syllabus:draft.components;
  const identity=(r:ReviewRow)=>kind[0]+r.row;
  const term=normalize(query);
  const rows=list.filter(r=>{
    if(editing===r.row) return true;
    if(stage && 'bulletText' in r && stageName(r.level)!==stage) return false;
    const search='bulletText' in r ? [r.mainTopic,r.subtopic,r.bulletText,r.topicNumber,r.outcomeNumber,r.level] :
      [r.componentName,r.paperCode];
    return (!term || normalize(search.join(' ')).includes(term)) &&
      (filter==='all'||(filter==='issues'?plan.errors.has(identity(r)):
       filter==='duplicates'?plan.duplicates.has(identity(r)):r.excluded));
  });
  const groups=reviewGroups(rows);
  const stageNames=[...new Set(draft.syllabus.map(o=>stageName(o.level)))];
  if (stage && !stageNames.includes(stage)) stageNames.push(stage);
  const bulk=(subset:ReviewRow[],include:boolean)=>update({...draft,[kind]:updateSelection(list,subset,include)});
  const current=Math.max(0,Math.min(page,Math.ceil(rows.length/pageSize)-1));
  function change(item:Outcome|Assessment,values:Partial<Outcome & Assessment>) {
    update({...draft,[kind]:list.map(r=>r===item?{...r,...values}:r)});
  }
  const name=kind==='syllabus'?'Outcomes':'Components';
  return <section className="min-w-0 space-y-2">
    <div className="action-row">
      <h3 className="font-semibold">{name} ({list.length})</h3>
      <select className="control sm:!w-auto" aria-label={name+' to review'} value={filter} onChange={e=>{setFilter(e.target.value);setPage(0);setEditing(undefined);}}>
        <option value="all">All rows</option><option value="issues">Needs attention</option>
        <option value="duplicates">Duplicates</option><option value="excluded">Excluded</option>
      </select>
    </div>
    <div className="grid gap-2 sm:grid-cols-2">
      <input type="search" className="control" aria-label={'Search '+name.toLowerCase()} placeholder={'Search '+name.toLowerCase()}
        value={query} onChange={e=>{setQuery(e.target.value);setPage(0);setEditing(undefined);}}/>
      {kind==='syllabus'&&<select className="control" aria-label="Filter preview by stage" value={stage}
        onChange={e=>{setStage(e.target.value);setPage(0);setEditing(undefined);}}>
        <option value="">All stages</option>{stageNames.map(s=><option key={s}>{s}</option>)}
      </select>}
    </div>
    <div className="rounded-md bg-muted/50 px-3 py-2">
      <Selection rows={rows} label={'Include all matching '+name.toLowerCase()} change={bulk} />
      <p className="text-xs text-muted-foreground">{list.filter(r=>!r.excluded).length} of {list.length} selected overall.
        Changes apply to matching rows across all pages. Hidden rows keep their selection.</p>
      {kind==='syllabus'&&<details className="mt-2 text-sm">
        <summary className="cursor-pointer py-2 font-medium">Change stage for selected matches</summary>
        <div className="flex flex-wrap items-end gap-2 pb-2">
          <label className="field min-w-0 flex-1">New stage
            <input className="control" list="review-stages" placeholder="Stage or module" maxLength={100}
              value={assignment} onChange={e=>setAssignment(e.target.value)} /></label>
          <datalist id="review-stages">{[...new Set([...stages,...stageNames,unclassified])].map(s=><option key={s} value={s}/>)}</datalist>
          <Button type="button" variant="outline" disabled={!assignment.trim()||!rows.some(r=>!r.excluded)}
            onClick={()=>{
              const matches=new Set(rows.filter(r=>!r.excluded).map(r=>r.row));
              const level=stageName(assignment)===unclassified?'':assignment.trim();
              update({...draft,syllabus:draft.syllabus.map(row=>matches.has(row.row)?{...row,level}:row)});
              setAssignment('');setStage('');setEditing(undefined);setPage(0);
            }}>Apply to {rows.filter(r=>!r.excluded).length}</Button>
        </div>
      </details>}
    </div>
    <ul className="divide-y rounded-lg border">
      {!rows.length&&<li className="p-3 text-muted-foreground">No matching rows</li>}
      {rows.slice(current*pageSize,(current+1)*pageSize).map((r,index)=>{
        const outcome='bulletText' in r;
        const id=identity(r),issue=plan.errors.get(id);
        const label=(outcome?'outcome ':'component ')+r.row;
        const expanded=editing===r.row;
        const input=(title:string,k:keyof (Outcome & Assessment))=>{
          const value=String(r[k as keyof typeof r]??'');
          return <label className="field">{title}
            <input className="control" list={k==='level'?'review-stages':undefined} value={value} onChange={e=>change(r,{[k]:e.target.value})} /></label>;
        };
        return <li key={id} className="min-w-0 space-y-2 px-3 py-3 text-sm [overflow-wrap:anywhere]">
          {outcome && reviewPath(r).map((part,depth)=>{
            if(!part) return null;
            const path=JSON.stringify(reviewPath(r).slice(0,depth+1));
            const previous=rows[current*pageSize+index-1];
            if(index && previous && 'bulletText' in previous &&
              JSON.stringify(reviewPath(previous).slice(0,depth+1))===path) return null;
            const title=[stageName(r.level),[r.topicNumber,r.mainTopic].filter(Boolean).join(' ')||'Untitled',r.subtopic][depth];
            return <div key={path} className={['font-semibold','pl-2 font-medium','pl-4'][depth]}>
              <Selection label={['Stage · ','Topic · ','Subtopic · '][depth]+title} rows={groups.get(path)!} change={bulk} />
            </div>;
          })}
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
      <Button size="sm" variant="outline" disabled={!current} onClick={()=>{setEditing(undefined);setPage(current-1);}}>Previous</Button>
      <span className="text-sm" role="status">{current+1} / {Math.ceil(rows.length/pageSize)}</span>
      <Button size="sm" variant="outline" disabled={(current+1)*pageSize>=rows.length} onClick={()=>{setEditing(undefined);setPage(current+1);}}>Next</Button>
    </div>}
  </section>;
}
