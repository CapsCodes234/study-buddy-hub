import { emptyDraft, type Draft, type Outcome } from './csvImport.ts';

export type Fragment = [text:string, x:number, y:number, size:number, width:number];
export type SheetPage = { parts:Fragment[]; width:number; height:number };
type Line = { text:string; x:number; y:number; size:number };
const marker = /^([•●▪◦‣–−-]|\d{1,3}[.)]?)\s+(.+)/u;
const paper = /^(Paper|Exam|Component|Assessment)\s+([\w.-]+)\b\s*[:–-]?\s*(.*)$/i;
const contentHeader = /^(subject content|course content|syllabus content|module content)$/i;
const section = /^(\d+(?:\.\d+)+)\.?\s+(\S.*)$/;
const chapter = /^(?:chapter|unit|module|topic|part|week)\s+(?:\d+[\w.]*|[a-z]|[ivxlc]+)(?:\s*[:–.-]\s*|\s+)\S/i;
const subheading = /^(?:lesson|section|subtopic|sub-topic)\s+.+/i;
const objective = /^(?:learning (?:objectives|outcomes)|(?:students|learners|candidates).{0,55}(?:able to|should|will|can))\s*:?$/i;
const trimTitle = (s:string)=>s.replace(/\s*\(continued\)\s*$/i,'').trim();

function linesOf(parts:Fragment[]):Line[] {
  const ordered=[...parts].sort((a,b)=>b[2]-a[2] || a[1]-b[1]);
  const rows:Fragment[][]=[];
  for(const part of ordered) {
    const row=rows[rows.length-1];
    const prev=row?.[0];
    if(prev && Math.abs(prev[2]-part[2]) <= (Math.min(prev[3],part[3])<9 ? 5 : 2.5)) row.push(part);
    else rows.push([part]);
  }
  return rows.map(row=>{
    row.sort((a,b)=>a[1]-b[1]);
    const [,x,y,size]=row[0];
    let text='',right=0;
    for(const [s,left,top,h,w] of row){
      const power=h<size*.86 && top>y+2 && /^[0-9+-]+$/.test(s);
      const value=power?s.replace(/[0-9+-]/g,c=>'⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻'['0123456789+-'.indexOf(c)]):s;
      if(text && left>right+1.5 && !power && !/^[,.;:)]/.test(s)) text+=' ';
      text+=value;
      right=left+w;
    }
    return {text:text.trim(),x,y,size};
  }).filter(l=>l.text);
}

function assessments(lines:Line[], page:number, draft:Draft) {
  for(let i=0;i<lines.length;i++){
    const first=lines[i].text.match(paper);
    if(!first || !/\d/.test(first[2])) continue;
    const detail=[first[3]];
    for(let j=i+1;j<lines.length && j<i+16;j++){
      if(paper.test(lines[j].text)) break;
      detail.push(lines[j].text);
    }
    const block=detail.join(' ');
    const marks=block.match(/\b(\d+(?:\.\d+)?)\s*marks?\b/i)?.[1];
    if(!marks) continue;
    const time=block.match(/\b(?:(\d+)\s*(?:hours?|hrs?|h)\b(?:\s*(\d+)\s*(?:minutes?|mins?|m)\b)?|(\d+)\s*(?:minutes?|mins?)\b)/i);
    const duration=time ? String(60*Number(time[1]||0)+Number(time[2]||time[3]||0)) : '';
    const weights=[...block.matchAll(/(\d+(?:\.\d+)?)\s*%(?:\s*of (?:the )?(AS|A) Level)?/gi)];
    const name = (first[3] || detail[1] || '').split(/\s*\b\d+\s*(hours?|h|hrs?|minutes?|mins?|marks?)\b|\s+\|/i)[0].trim();
    const paperCode=first[1]+' '+first[2];
    if(weights.length>1) draft.warnings.push(paperCode+' on page '+page+' lists multiple weights ('+weights.map(w=>w[0]).join(', ')+'). Select the appropriate weight manually.');
    draft.components.push({row:draft.components.length+1,page,componentName:name || paperCode,paperCode,marks,duration,
      weight:weights.length===1 ? weights[0][1]+'%' : ''});
  }
}

function addSourceDetails(cover:string,draft:Draft) {
  const named=cover.replace(/\s+/g,' ').match(/Cambridge(?: International)? (AS\s*(?:&|and)\s*A Level|AS Level|A Level|IGCSE)(?:\s*™)?\s*(?:\(9[-–]1\))?\s+(.{1,80}?)\s+(\d{4}|M800\/M900)\b/i);
  if(named) {
    draft.metadata.board='Cambridge International';
    draft.metadata.subject=named[2];
    draft.metadata.qualification=named[1];
    draft.metadata.syllabusCode=named[3];
  }
  for(const [field,pattern] of Object.entries({
    subject:/^(?:subject|course|module name)\s*:\s*(.+)$/im, board:/^(?:board|exam board)\s*:\s*(.+)$/im,
    syllabusCode:/^(?:syllabus|subject|course) code\s*:\s*([A-Z0-9/-]+)/im,
    qualification:/^qualification\s*:\s*(.+)$/im,level:/^(?:level|stage)\s*:\s*(.+)$/im,
  })) {
    const value=cover.match(pattern)?.[1];
    if(value) draft.metadata[field as keyof typeof draft.metadata]=value;
  }
}

/** Heuristics produce proposals only. Always keep page text available for manual recovery. */
export function analyzePages(pages:SheetPage[]) {
  const draft=emptyDraft(), source:string[]=[];
  const labeled = pages.map(p=>p.parts.some(([s,,y])=>y>p.height*.93 && contentHeader.test(s.trim())));
  const restrict=labeled.filter(Boolean).length>=2;
  // Assessment overview precedes the body in a running-header syllabus. Later
  // examiner guidance often repeats the same paper with question-level marks.
  const firstBody=labeled.indexOf(true);
  const repeated=new Map<string,number>();
  for(const p of pages) {
    const margins=new Set(p.parts.filter(([, ,y])=>y<p.height*.065 || y>p.height*.94).map(t=>t[0].trim()));
    for (const value of margins) repeated.set(value,(repeated.get(value)||0)+1);
  }
  let mainTopic='',subtopic='',level='',current:Outcome|undefined,expectList=false;
  let columns=0, empty=0;
  let seenAS=false, proposedSecondYear=false, unclearLevel=false;
  const stagePages=new Set<number>();
  const add=(value:string,page:number,code?:string)=>{
    if(draft.syllabus.length>=10000) throw Error('Split this document by chapter before extracting more than 10,000 outcomes.');
    current={mainTopic,subtopic,level,bulletText:value.trim(),outcomeNumber:code,page,row:draft.syllabus.length+1};
    draft.syllabus.push(current);
  };
  for(const [index,p] of pages.entries()) {
    const page=index+1;
    const fragments=p.parts.filter(([s,,y])=>{
      const edge=y<p.height*.065 || y>p.height*.94;
      return !edge || ((repeated.get(s.trim())??0)<2 && !/^(?:page )?\d+(\s*\/\s*\d+)?$|back to contents|^www\./i.test(s) && !/syllabus for 20/i.test(s));
    });
    const full=linesOf(fragments);
    source.push(full.map(l=>l.text).join('\n'));
    if(!full.length) { empty++;continue; }
    if(index===0) addSourceDetails(source[0],draft);
    const half=p.width*.5;
    const left=fragments.filter(f=>f[1]<half), right=fragments.filter(f=>f[1]>=half);
    const notes = right.some(([s])=>/notes and examples/i.test(s));
    const hasPaper=fragments.some(([s])=>paper.test(s));
    const columnStart=(items:Fragment[])=>items.filter(f=> /^(?:•|●|▪|[-–]|\d+[.)]?)(?:\s|$)/u.test(f[0]) || chapter.test(f[0]) || paper.test(f[0])).length;
    const split = (hasPaper && right.some(f=>paper.test(f[0]))) ||
      (columnStart(left)>=2 && columnStart(right)>=2 && left.filter(f=>f[1]+f[4]>half+5).length<3);
    if(split || notes) columns++;
    const groups=notes ? [linesOf(left)] : split ? [linesOf(left),linesOf(right)] : [full];
    for(const lines of groups) {
      if(hasPaper && (!restrict || index<firstBody)) assessments(lines,page,draft);
      if(restrict && !labeled[index]) continue;
      current=undefined;
      for(let i=0;i<lines.length;i++) {
        const {text,size,x,y}=lines[i], next=lines[i+1]?.text || '';
        const boundary=trimTitle(text).match(/^(?:\d+\s+)?(AS(?: Level)?|A2(?: Level)?|A Level|second[- ]year|year 2|shared|core|extended)(?:\s+(?:topics|(?:subject |syllabus )?content|curriculum|learning outcomes))?\s*:?\s*$/i);
        if (boundary && (size>=13 || /content|topics|curriculum|outcomes|^(?:A2|AS)$/i.test(text))) {
          const heading=boundary[1].toLowerCase();
          if(heading==='a level') {
            // Only paired subject-content sections suggest a distinct second year.
            const paired=seenAS && /content|topics/i.test(text);
            level=paired?'A2':'';
            proposedSecondYear ||= paired;
            unclearLevel ||= !paired;
          } else if (heading.startsWith('as')) {
            level='AS'; seenAS=true;
          } else if (/^(a2|second|year 2)/.test(heading)) level='A2';
          else level=heading[0].toUpperCase()+heading.slice(1);
          stagePages.add(page);
          mainTopic=''; subtopic=''; current=undefined; expectList=false; continue;
        }
        if(/^\d+(?:\.\d+)?\s*(?:marks?\b|%|hours?\b|minutes?\b)/i.test(text)) {current=undefined;continue;}
        if(contentHeader.test(text) || /^(?:notes and examples|assessment overview|assessment components|references|appendix|contents)$/i.test(text) || paper.test(text)) {
          current=undefined;expectList=false;continue;
        }
        if(objective.test(text)) {expectList=true; current=undefined;continue;}
        const numbered=text.match(/^(\d+)[.)]?\s+(.+)/);
        const sub=text.match(section);
        const paired=numbered && /^[A-Z]/.test(numbered[2]) &&
          lines.slice(i+1,i+6).some(l=>l.text.startsWith(numbered[1]+'.'));
        if(chapter.test(text) || paired || (numbered && size>=13 && !expectList) ||
            (!numbered && !sub && size>=14 && !subheading.test(text) && text.length<130 && !marker.test(text))) {
          const title=trimTitle(text);
          if(!mainTopic.startsWith(title+' (') && !title.startsWith(mainTopic+' (')) mainTopic=title;
          subtopic=''; current=undefined;expectList=false;continue;
        }
        if(sub || subheading.test(text)) {
          current=undefined;expectList=false;
          if(!mainTopic && sub) mainTopic=trimTitle(text);
          subtopic=mainTopic===trimTitle(text)?'':trimTitle(text);
          continue;
        }
        const point=text.match(marker);
        if(point) {
          if(current && /^[–-]$/.test(point[1]) && x>lines.find(line=>marker.test(line.text))!.x+5) {
            current.bulletText+='\n'+text;continue;
          }
          if(numbered && !expectList && !subtopic && /^[A-Z]/.test(point[2]) && !mainTopic) {
            mainTopic=trimTitle(text);continue;
          }
          add(point[2],page,numbered?.[1]);continue;
        }
        if(/^(?:LO\s*\d+|objective|outcome)\s*[:.]\s*/i.test(text)) {
          add(text.replace(/^(?:LO\s*\d+|objective|outcome)\s*[:.]\s*/i,''),page);continue;
        }
        if(!current && expectList && !/^\d+$/.test(text)) {add(text,page);continue;}
        if(current && lines[i-1].y-y<Math.max(23,size*2) && current.bulletText.length+text.length<5000) {
          current.bulletText+=' '+text;
        } else {
          current=undefined;
          if(!restrict && !mainTopic && marker.test(next) && text.length<180) mainTopic=text;
        }
      }
    }
  }
  if(source.join('').trim().length<12) throw Error('This PDF has too little selectable text. Use a searchable PDF, run OCR on your device or use a CSV template.');
  if(stagePages.size) draft.warnings.push('Review proposed stage boundaries on pages '+[...stagePages].slice(0,20).join(', ')+'.');
  if(proposedSecondYear) draft.warnings.push('An A Level content section follows AS content. We proposed A2 for that section. Confirm or correct the stage before saving.');
  if(unclearLevel || draft.syllabus.some(row=>!row.level)) draft.warnings.push('Some outcomes have no clear stage. Check Unclassified against the original pages.');
  if(empty) draft.warnings.push(empty+' pages had no readable text. Check for scans.');
  if(columns) draft.warnings.push('Check reading order on '+columns+' pages with columns. Examples beside objectives may be omitted.');
  if(restrict) draft.warnings.push('Used pages marked as subject content for outcomes. You can add missing material from any page.');
  if(!draft.syllabus.length) draft.warnings.push('No clear list of outcomes found. Use the page text to add your own.');
  return {draft,source};
}
