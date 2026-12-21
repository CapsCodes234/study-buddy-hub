import { readSheet } from './csvImport';

self.onmessage = (event:MessageEvent<{text:string;delimiter?:string}>) => {
  try { self.postMessage({sheet:readSheet(event.data.text,event.data.delimiter)}); }
  catch (e) { self.postMessage({issue:(e as Error).message}); }
};
