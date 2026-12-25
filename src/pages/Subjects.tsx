import { useEffect } from 'react';
import { Link, useLocation, useSearchParams } from 'react-router-dom';
import { ChevronRight } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { SubjectManageSection } from '@/components/subjects/SubjectManageSection';
import { ConfidenceBar } from '@/components/study/Summary';
import { type Workspace, summarize } from '@/features/study/model';
import { reveal } from '@/lib/reveal';

import { actions, type Action } from '@/features/subjects/destinations';

export default function Subjects({subjects,data,topics}:Workspace){
  const [params]=useSearchParams();
  const {hash,key:visit}=useLocation();
  useEffect(()=>{ if(hash==='#manage') reveal(document.getElementById('manage')); },[hash,visit]);
  const key=params.get('open') as Action;
  const action=Object.prototype.hasOwnProperty.call(actions,key)?actions[key]:undefined;
  return <>
    <div className="action-row">
      <div>
        <h1 className="page-title">{action?'Choose a subject':'Subjects'}</h1>
        <p className="mt-2 text-sm text-muted-foreground">{action?'Select a workspace for '+action.label.toLowerCase()+'.':
          'Open a workspace to study, or manage the subjects in your account.'}</p>
      </div>
      {action?<Button asChild variant="outline"><Link to="/subjects">All subjects</Link></Button>:
        <Button asChild variant="outline"><Link to="#manage">Manage subjects</Link></Button>}
    </div>
    {!subjects.length&&<section className="panel space-y-2">
      <h2 className="section-title">No active subjects yet</h2>
      <p className="text-sm">Use Add subject below to choose a course or create your own. You can also restore an archived subject.</p>
    </section>}
    <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
      {subjects.map(s=>{
        const list=topics.filter(t=>t.subjectId===s.id);
        const papers=data.attempts.filter(t=>t.user_subject_id===s.userSubjectId);
        const {confident,average}=summarize(list,papers);
        return <li key={s.id} className="panel flex min-w-0 flex-col gap-4">
          <Link to={'/'+s.id+(action?.path||'')} className="group flex min-h-10 items-center gap-3 font-semibold hover:underline">
            <span aria-hidden className="h-9 w-1.5 shrink-0 rounded-full dark:brightness-150" style={{background:s.color}}/>
            <span className="min-w-0 flex-1">{s.name}<span className="block text-xs font-normal text-muted-foreground">
              {action?'Open '+action.label.toLowerCase():s.catalogueCode||'Personal course'}</span></span><ChevronRight className="size-4" aria-hidden/>
          </Link>
          <div className="space-y-2 text-sm text-muted-foreground">
            <p>{list.length?confident+' of '+list.length+' confident':'No outcomes yet'}</p>
            {list.length>0&&<ConfidenceBar topics={list}/>}
            {average!==null&&<p>{papers.length} marked · {average}% mean</p>}
          </div>
          {!action&&<div className="mt-auto flex flex-wrap gap-x-4 border-t pt-2">
            {Object.values(actions).map(({path,icon:Icon,label})=><Link key={path} to={'/'+s.id+path} className="inline-flex min-h-10 items-center gap-1.5 text-sm font-medium hover:underline">
              <Icon aria-hidden className="size-4"/>{label}
            </Link>)}
          </div>}
        </li>;
      })}
    </ul>
    <section id="manage" tabIndex={-1}><SubjectManageSection/></section>
  </>;
}
