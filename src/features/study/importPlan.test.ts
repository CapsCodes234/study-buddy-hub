import { describe,it,expect,vi } from 'vitest';
import { componentIssue, extractSheet, mappingIssue, readSheet, type Assessment } from '@/lib/csvImport';
import { template,conversionPrompt,reviewedCSV } from '@/lib/importGuide';
import { commitImport,operationIds,planImport } from './importPlan';
import type {Node,Component} from './model';

const parse=(text:string)=>{const sheet=readSheet(text);return extractSheet(sheet,sheet.mapping);};
const scope={syllabus:true,components:true};
describe('indexed import contract',()=>{
  it.each(['basic','advanced','example'] as const)('uses real columns in %s',kind=>{
    const csv=template(kind), draft=parse(csv);
    expect(draft.syllabus.length).toBe(kind==='example'?3:1);
    expect(draft.components.length).toBe(kind==='basic'?0:kind==='advanced'?1:2);
    expect(planImport('u','s',[],[],draft,scope,operationIds()).errors.size).toBe(0);
    expect(conversionPrompt(kind==='basic'?kind:'advanced')).toContain(csv.slice(1).split('\r')[0]);
    expect(parse(reviewedCSV(draft,true,true)).components.map(c=>c.weight)).toEqual(draft.components.map(c=>c.weight));
  });
  it.each(['\t',';',',','|'])('recognizes %j and separate sparse blocks',d=>{
    const data=['  Objective , , ,Module,Assessment,Marks,Time (minutes),Percentage Weight,Course',
      'Describe ∆x,,,Motion,Final,55,60,38.50%,Science','','Explain,,,Motion,,,,,',
      '  Objective , , ,Module,Assessment,Marks,Time (minutes),Percentage Weight,Course',
      ',,,,Lab,10,20,0,'].join('\r\n').replace(/,/g,d);
    const draft=parse(data);
    expect([draft.headers,draft.blanks,draft.syllabus.length,draft.components.length]).toEqual([1,1,2,2]);
    expect(draft.metadata.subject).toBe('Science');
    const plan=planImport('u','s',[],[],draft,scope,operationIds());
    expect(plan.components.map(c=>c.weighting_percent)).toEqual([38.5,0]);
  });
  it('keeps named duplicates addressable, skips shifted header and flags ignored content',()=>{
    const s=readSheet('Topic,Outcome,Outcome,,,,\nA,B,C,,,,\n,,,,Main Topic,Subtopic,Learning Outcome');
    expect(mappingIssue(s.mapping)).toContain('one column');
    s.mapping[1]='';
    const draft=extractSheet(s,s.mapping);
    expect(draft.syllabus[0].bulletText).toBe('C');
    expect(draft.headers).toBe(1);
    expect(draft.ignored.length).toBeGreaterThan(0);
  });
  it('protects exports without mutating a mathematical expression',()=>{
    const draft=parse('Chapter,Outcome\nA,=2×π');
    expect(reviewedCSV(draft,true,false)).toContain("'=2×π");
    expect(draft.syllabus[0].bulletText).toBe('=2×π');
    expect(parse(reviewedCSV(draft,true,false)).syllabus[0].bulletText).toBe('=2×π');
  });
  it('restores only its own guards across repeated CSV downloads',()=>{
    const draft=parse("Chapter,Outcome\nA,'=keep\nB,-x² + 2\nC,+3\nD,@t");
    const csv=reviewedCSV(draft,true,false);
    expect(csv).toContain("'-x² + 2");
    expect(parse(csv).syllabus.map(o=>o.bulletText)).toEqual(["'=keep","-x² + 2","+3","@t"]);
    expect(reviewedCSV(parse(csv),true,false)).toBe(csv);
  });
  it.each([{marks:'0'},{marks:'3x'},{duration:'100.2'},{duration:'1441'},{weight:'100.01%'},{weight:'-20%'}])('rejects invalid assessment %j',invalid=>{
    expect(componentIssue({componentName:'Exam',paperCode:'1',marks:'10',duration:'',weight:'',...invalid} as Assessment)).not.toBe('');
  });
  it('retains lines, codes, stages and case-sensitive formulas and scopes existing identities',()=>{
    const draft=parse('Topic,Outcome,Level,Outcome Number\nA,x,AS,1\nA,X,AS,1\nA,x,A2,1\nA,x,A2,2\nA,x,A2,2\nA,"a,\nb",A2,3');
    const plan=planImport('u','s',[],[],draft,scope,operationIds());
    expect(plan.outcomeCount).toBe(5);
    expect(plan.duplicates.size).toBe(1);
    expect(plan.nodes[plan.nodes.length-1]?.title).toBe('a,\nb');
    const nodes=plan.nodes as Node[];
    expect(planImport('u','s',nodes,[],draft,scope,operationIds()).total).toBe(0);
    expect(planImport('b','s',nodes,[],draft,scope,operationIds()).total).toBe(5);
  });
  it('blocks conflicting paper codes, supports excluding a section',()=>{
    const draft=parse(template('advanced'));
    const existing=[{user_id:'u',user_subject_id:'s',paper_code:'P1',name:'Old'}] as Component[];
    expect(planImport('u','s',[],existing,draft,scope,operationIds()).errors.size).toBe(1);
    expect(planImport('u','s',[],existing,draft,{syllabus:true,components:false},operationIds()).errors.size).toBe(0);
  });
  it('bounds file and record sizes',()=>{
    expect(()=>readSheet('a'.repeat(5_000_001))).toThrow(/5 MB/);
    expect(()=>readSheet('Topic,Outcome\n'+'A,B\n'.repeat(10001))).toThrow(/10,000/);
    expect(()=>readSheet('Topic,Outcome\n'+','.repeat(101))).toThrow(/100 columns/);
  });
  it('reconciles partial batches and retries only missing work with stable IDs',async()=>{
    const draft=parse('Topic,Outcome\n'+Array.from({length:1200},(_,i)=>'A,Outcome '+i).join('\n'));
    const ids=operationIds(), nodes:Node[]=[];
    const plan=()=>planImport('u','s',nodes,[],draft,scope,ids);
    const initial=plan();
    await expect(commitImport(initial,async rows=>{
      if(nodes.length) throw Error('offline');
      nodes.push(...rows as Node[]);
    },vi.fn(),vi.fn())).rejects.toThrow('offline');
    const retry=plan();
    expect(retry.nodes[0].id).toBe(initial.nodes[150].id);
    await commitImport(retry,async rows=>nodes.push(...rows as Node[]),vi.fn(),vi.fn());
    expect(plan().total).toBe(0);
    expect(new Set(nodes.map(n=>n.id)).size).toBe(1201);
  });
});
