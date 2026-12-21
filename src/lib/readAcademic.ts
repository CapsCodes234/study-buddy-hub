import { csvMax, readSheet, type Sheet } from './csvImport';

export async function readAcademicCSV(file:File,signal:AbortSignal,delimiter?:string):Promise<Sheet>{
  if(file.size>csvMax) throw Error('Use a CSV up to 5 MB. Split larger courses by chapter.');
  let text:string;
  try {text=new TextDecoder('utf-8',{fatal:true}).decode(await file.arrayBuffer());}
  catch {throw Error('Save the file using UTF-8 encoding, then try again.');}
  if(signal.aborted) throw Error('Cancelled');
  if(file.size<=80000) return readSheet(text,delimiter);
  const worker = new Worker(new URL('./csv.worker.ts',import.meta.url),{type:'module'});
  try {
    return await new Promise<Sheet>((resolve,reject)=>{
      signal.addEventListener('abort',()=>reject(Error('Cancelled')),{once:true});
      worker.onmessage=event=>event.data.issue ? reject(Error(event.data.issue)) : resolve(event.data.sheet);
      worker.onerror=()=>reject(Error('Could not open the CSV reader. Reload or try a smaller file.'));
      worker.postMessage({text,delimiter});
    });
  } finally {worker.terminate();}
}
