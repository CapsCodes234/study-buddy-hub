import { componentIssue, outcomeIssue, percent, type Draft, type Assessment } from '@/lib/csvImport';
import { normalize, prepareTopics, type Component, type Insert, type Node } from './model';

type ComponentInsert = Insert<'custom_components'>;
type NodeInsert = Insert<'custom_syllabus_nodes'>;
export type Scope = { syllabus:boolean; components:boolean };
export type ImportPlan = ReturnType<typeof planImport>;

// Reuse operation IDs through edits, lost responses and reconciliation. Keep IDs in this review only.
export function operationIds() {
  const ids = new Map<string,string>();
  return (key:string) => {
    if (!ids.has(key)) ids.set(key,crypto.randomUUID());
    return ids.get(key)!;
  };
}

const numeric = (c:Assessment) => ({
  total_marks:+c.marks, duration_minutes:c.duration ? +c.duration : null,
  weighting_percent:c.weight ? percent(c.weight) : null,
});

export function planImport(user:string, subject:string, nodes:Node[], components:Component[],
  draft:Draft, scope:Scope, id:(key:string)=>string) {
  const errors = new Map<string,string>(), duplicates = new Set<string>();
  const outcomes = scope.syllabus ? draft.syllabus.filter(o=>{
    if(o.excluded) return false;
    const issue = outcomeIssue(o);
    if(issue) errors.set('s'+o.row,issue);
    return !issue;
  }) : [];
  const prepared = prepareTopics(user,subject,nodes,outcomes,'csv',id,true);
  for (const i of prepared.duplicates) duplicates.add('s'+outcomes[i].row);

  const rows: ComponentInsert[] = [];
  const seen = new Map<string,ComponentInsert>();
  const identity = (name:string, code?:string|null) => code?.trim() ? 'code/'+normalize(code) : 'name/'+normalize(name);
  for(const c of components) if(c.user_id===user && c.user_subject_id===subject && !c.deleted_at) {
    seen.set(identity(c.name,c.paper_code),c);
  }
  if(scope.components) for(const c of draft.components) {
    if(c.excluded) continue;
    const key='c'+c.row, issue=componentIssue(c);
    if (issue) { errors.set(key,issue); continue; }
    const name=c.componentName.trim(), code=c.paperCode.trim();
    const token=identity(name,code), existing=seen.get(token);
    const values=numeric(c);
    if(existing) {
      if(normalize(name)===normalize(existing.name) && existing.total_marks===values.total_marks &&
        existing.duration_minutes===values.duration_minutes && existing.weighting_percent===values.weighting_percent) duplicates.add(key);
      else errors.set(key,'Another component uses this code or name with different details. Correct it or exclude this row. Saved work stays unchanged.');
      continue;
    }
    const item = {user_id:user,user_subject_id:subject,name,paper_code:code||null,...values,
      client_operation_id:id('assessment/'+token)};
    rows.push(item);
    seen.set(token,item);
  }
  return {
    nodes:prepared.rows, components:rows, errors, duplicates, outcomeCount:prepared.outcomes.length,
    total:prepared.outcomes.length+rows.length,
    topics:new Set(outcomes.map(o=>JSON.stringify([o.mainTopic,o.topicNumber||'']))).size,
    subtopics:new Set(outcomes.filter(o=>o.subtopic).map(o=>JSON.stringify([o.mainTopic,o.topicNumber||'',o.subtopic]))).size,
  };
}

// Each request commits separately. Parents precede their children. Never use an upsert
// here, because a changed existing record must be reviewed rather than overwritten.
export async function commitImport(plan:ImportPlan, insertNodes:(rows:NodeInsert[])=>Promise<unknown>,
  insertComponents:(rows:ComponentInsert[])=>Promise<unknown>, progress:(done:number,total:number)=>void) {
  if(plan.errors.size || !plan.total) throw Error('Review the import first.');
  let done = 0;
  const total = plan.nodes.length + plan.components.length;
  progress(done,total);
  async function batches<T>(rows:T[],insert:(rows:T[])=>Promise<unknown>) {
    for (let i=0;i<rows.length;i+=150) {
      const batch = rows.slice(i,i+150);
      await insert(batch);
      done += batch.length;
      progress(done,total);
    }
  }
  await batches(plan.nodes,insertNodes);
  await batches(plan.components,insertComponents);
}
