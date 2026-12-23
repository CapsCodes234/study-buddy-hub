import { useState } from 'react';
import { Copy, Download } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { fields, keys } from '@/lib/csvImport';
import { conversionPrompt, template, type Format } from '@/lib/importGuide';

export function downloadCSV(name:string, content:string) {
  const url=URL.createObjectURL(new Blob([content],{type:'text/csv;charset=utf-8'}));
  const a=document.createElement('a');
  a.href=url;
  a.download=name+'.csv';
  a.click();
  setTimeout(()=>URL.revokeObjectURL(url),10000);
}

export function ImportHelp(){
  const [format,setFormat]=useState<Format>('basic');
  const [message,setMessage]=useState('');
  const prompt=conversionPrompt(format);
  const copy=async()=>{
    try { await navigator.clipboard.writeText(prompt); setMessage('Copied. Paste it into your chosen assistant.'); }
    catch { setMessage('Select the prompt below and copy it manually.'); }
  };
  return <section className="space-y-3 text-sm">
    <h3 className="font-semibold">Start with a template</h3>
    <div className="flex flex-wrap gap-2">
      {(['basic','advanced','example'] as const).map(k=>
        <Button variant="outline" size="sm" key={k} onClick={()=>downloadCSV('study-buddy-'+k,template(k))}>
          <Download aria-hidden />{k==='basic'?'Basic CSV':k==='advanced'?'Advanced CSV':'Filled example'}
        </Button>)}
    </div>
    <details className="rounded-lg border px-3 py-2">
      <summary className="cursor-pointer py-1 font-medium">Column guide and troubleshooting</summary>
      <div className="space-y-3 py-2 leading-relaxed">
        <p>For each learning outcome, repeat its main topic and optional subtopic. A topic can be a chapter, unit or university module. Repeat the optional Level on each applicable outcome. Leave uncertain stages blank. Keep syllabus codes as text so leading zeros survive.</p>
        <p>For each assessment, give its name and maximum marks. Add a paper code, whole minutes and a percentage if known. Components are independent of outcomes, even on the same row.</p>
        <p>Use UTF-8 with commas, semicolons, tabs or pipes. Quote values containing separators or line breaks. Double quotes inside quoted text. Check your column assignments if you see missing data.</p>
        <p>Up to 5 MB, 10,000 records, 100 columns and 350,000 cells. Split by chapter if needed. Remove empty spreadsheet columns. For scanned PDFs, run OCR locally or use a template.</p>
        <dl className="divide-y">{keys.map(k=><div key={k} className="grid gap-1 py-2 sm:grid-cols-2">
          <dt className="font-semibold">{fields[k][0]}{['mainTopic','bulletText'].includes(k)?' · syllabus required':
            ['componentName','marks'].includes(k)?' · assessment required':' · optional'}</dt>
          <dd className="text-muted-foreground">{fields[k].slice(1).join(', ')}</dd>
        </div>)}</dl>
      </div>
    </details>
    <details className="rounded-lg border px-3 py-2">
      <summary className="cursor-pointer py-1 font-medium">Convert a document with an external AI assistant</summary>
      <div className="space-y-3 py-2">
        <p>Choose a format and copy the prompt. Paste it into your assistant with material you have permission to share. Check the resulting CSV here before importing.</p>
        <p className="text-muted-foreground">External tools have their own privacy rules and can make mistakes. Remove personal or sensitive details first. Copying sends nothing to them.</p>
        <label className="field">Prompt format<select className="control" value={format} onChange={e=>{setFormat(e.target.value as Format);setMessage('');}}>
          <option value="basic">Basic · syllabus only</option><option value="advanced">Advanced · syllabus and assessments</option>
        </select></label>
        <textarea className="control min-h-32" aria-label="Conversion prompt" readOnly value={prompt} onFocus={e=>e.target.select()} />
        <Button variant="outline" onClick={copy}><Copy />Copy prompt</Button>
        <p role="status">{message}</p>
      </div>
    </details>
  </section>;
}
