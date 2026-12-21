import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { TopicDialog } from '@/components/study/TopicDialog';
import { type SubjectWorkspace, type Topic, normalize } from '@/features/study/model';

export default function Notes(props:SubjectWorkspace) {
  const [find,setFind]=useState('');
  const [editing,setEditing]=useState<Topic>();
  const [count,setCount]=useState(20);
  const items=props.topics.filter(t=>t.subjectId===props.subject.id&&t.comment&&
    normalize([t.mainTopic,t.subtopic,t.bulletText,t.comment].join(' ')).includes(normalize(find)));
  const syllabus='/'+props.subject.id+'/syllabus';
  return <>
    <div className="action-row"><h2 className="section-title">Notes</h2>
      <Button asChild><Link to={syllabus}>Choose an outcome to annotate</Link></Button>
    </div>
    <Input type="search" placeholder="Search your notes" aria-label="Search your notes" value={find}
      onChange={e=>{setFind(e.target.value);setCount(20);}}/>
    {!items.length&&<p className="panel">{find?'No matching notes. Try a shorter search.':'Open an outcome in your syllabus and choose Add note. Your notes will appear here.'}</p>}
    {items.slice(0,count).map(t=><article key={t.id} className="panel space-y-3">
      <h3 className="font-semibold">{t.mainTopic}{t.subtopic?' / '+t.subtopic:''}</h3>
      <Link className="block text-sm underline" to={syllabus+'?highlight='+t.id}>{t.bulletText}</Link>
      <p className="whitespace-pre-wrap">{t.comment}</p>
      <Button variant="outline" size="sm" onClick={()=>setEditing(t)}>Edit note</Button>
    </article>)}
    {items.length>count&&<Button variant="outline" onClick={()=>setCount(count+20)}>More notes</Button>}
    {editing&&<TopicDialog {...props} action={{kind:'note',topic:editing}} onClose={()=>setEditing(undefined)}/>}
  </>;
}
