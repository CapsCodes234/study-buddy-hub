import { Link } from 'react-router-dom';
import { ConfidenceBar } from '@/components/study/Summary';
import { summarize, type Workspace } from '@/features/study/model';

export default function Analytics({subjects,topics,data}:Workspace) {
  return <>
    <div><h1 className="page-title">Study progress</h1>
      <p className="mt-2 max-w-2xl text-sm text-muted-foreground">Confidence comes from your own ratings. The mean gives every marked paper equal weight, including repeats and zero scores. Plans are excluded.</p>
    </div>
    {!subjects.length&&<Link className="underline" to="/subjects">Add a subject to start tracking progress</Link>}
    {subjects.map(s=>{
      const list=topics.filter(t=>t.subjectId===s.id);
      const attempts=data.attempts.filter(a=>a.user_subject_id===s.userSubjectId);
      const {confident,rated,average,review}=summarize(list,attempts);
      return <article key={s.id} className="panel space-y-4">
        <h2 className="section-title"><Link to={'/'+s.id}>{s.name}</Link></h2>
        <div className="grid gap-4 text-sm sm:grid-cols-2">
          <div className="space-y-2">
            <Link className="font-semibold underline" to={'/'+s.id+'/syllabus'}>Syllabus confidence</Link>
            <p>{list.length?rated+' of '+list.length+' rated · '+confident+' confident · '+review.length+' to revise':'Add outcomes for a confidence breakdown.'}</p>
            {!!list.length&&<ConfidenceBar topics={list}/>}
          </div>
          <div className="space-y-2"><Link className="font-semibold underline" to={'/'+s.id+'/papers'}>Paper results</Link>
            <p>{average===null?'Log a marked paper to compare results.':attempts.length+' marked · '+average+'% mean'}</p>
            <p className="text-muted-foreground">{attempts.length?'Most recent scores · '+attempts.slice(0,5).map(a=>a.score+'/'+a.max_marks).join(' · '):''}</p>
          </div>
        </div>
      </article>;
    })}
  </>;
}
