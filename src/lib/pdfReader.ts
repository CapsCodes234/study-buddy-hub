// This entire module, including PDF.js, is fetched only after a student selects a PDF.
import { getDocument, GlobalWorkerOptions } from 'pdfjs-dist';
import workerURL from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { analyzePages, type SheetPage } from './pdfStructure';

GlobalWorkerOptions.workerSrc = workerURL;
const maxPages=120;
class DocumentIssue extends Error {}

export async function extractDocument(file: File, signal:AbortSignal, onPage:(page:number,total:number)=>void) {
  if (file.size>15_000_000) throw Error('Choose a PDF up to 15 MB. Export just the syllabus or split it by chapter.');
  const data=new Uint8Array(await file.arrayBuffer());
  if(!new TextDecoder().decode(data.subarray(0,1024)).includes('%PDF-')) throw Error('This file is not a readable PDF. Export it as a PDF or CSV and try again.');
  if(signal.aborted) throw Error('Cancelled');
  const task=getDocument({data,isEvalSupported:false,disableFontFace:true,useSystemFonts:false,
    useWasm:false,enableXfa:false,maxImageSize:0,verbosity:0});
  const cancel=()=>{void task.destroy().catch(()=>undefined);};
  signal.addEventListener('abort',cancel,{once:true});
  const pages:SheetPage[]=[];
  let characters=0, count=0;
  try {
    const doc=await task.promise;
    if(doc.numPages>maxPages) throw new DocumentIssue('Split this PDF into sections of up to 120 pages.');
    for(let i=1;i<=doc.numPages;i++){
      if(signal.aborted) throw new DocumentIssue('Cancelled');
      onPage(i,doc.numPages);
      const page=await doc.getPage(i);
      const [left,bottom,right,top]=page.view;
      const sheet:SheetPage={width:right-left,height:top-bottom,parts:[]};
      const reader=page.streamTextContent({disableNormalization:true}).getReader();
      for(;;){
        const chunk=await reader.read();
        if(chunk.done) break;
        for(const part of chunk.value.items){
          if(!('str' in part) || !part.str.trim()) continue;
          characters+=part.str.length;
          if(++count>100000 || characters>750000 || sheet.parts.length>6000) {
            throw new DocumentIssue('Too much text on these pages. Try a shorter section or a simplified PDF.');
          }
          sheet.parts.push([part.str.trim(),part.transform[4]-left,part.transform[5]-bottom,part.height,part.width]);
        }
      }
      pages.push(sheet);
      page.cleanup();
    }
  } catch(error) {
    if(error instanceof DocumentIssue) throw error;
    if(error instanceof Error && error.name==='PasswordException') throw Error('This PDF is locked. Use an unlocked copy you have permission to read.');
    throw Error('The PDF could not be read. Check the file, export a searchable copy or try CSV.');
  } finally {
    signal.removeEventListener('abort',cancel);
    await task.destroy().catch(()=>undefined);
  }
  return analyzePages(pages);
}
