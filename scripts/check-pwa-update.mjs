// Run from the repository root with two local QA dist folders and SBH_BROWSER=msedge.
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {resolve,sep,extname} from 'node:path';
import {chromium,expect} from '@playwright/test';

const folders=['.qa/dist11-original','.qa/dist12'].map(s=>resolve(s));
for(const dir of folders) await readFile(resolve(dir,'sw.js'));
let version=0;
const types={'.js':'text/javascript','.mjs':'text/javascript','.html':'text/html','.css':'text/css','.json':'application/json','.ico':'image/x-icon','.png':'image/png','.svg':'image/svg+xml','.webmanifest':'application/manifest+json'};
const server=createServer(async(req,res)=>{
  try{
    const path=new URL(req.url,'http://127.0.0.1').pathname;
    const dir=folders[Math.min(version,1)];
    const file=resolve(dir,'.'+(extname(path)?path:'/index.html'));
    if(!file.startsWith(dir+sep)||!types[extname(file)]) throw Error('Unavailable');
    const bytes=await readFile(file);
    res.setHeader('Content-Type',types[extname(file)]);
    res.setHeader('Cache-Control','no-cache, must-revalidate');
    if(version===2 && path==='/sw.js')res.end(Buffer.concat([bytes,Buffer.from('\n// synthetic next worker')]));
    else res.end(bytes);
  }catch{res.writeHead(404);res.end();}
});
await new Promise(ok=>server.listen(0,'127.0.0.1',ok));
const baseURL='http://127.0.0.1:'+server.address().port;
const browser=await chromium.launch({channel:process.env.SBH_BROWSER});
try{
  const ctx=await browser.newContext({baseURL});
  const p=await ctx.newPage();
  p.setDefaultTimeout(20000);
  const update=async page=>page.evaluate(async()=>{const reg=await navigator.serviceWorker.ready;await reg.update();});
  await p.goto('/login');await p.locator('#email').waitFor();
  await p.evaluate(async()=>{await navigator.serviceWorker.ready;});
  await p.reload();await p.locator('#email').waitFor();
  await p.locator('meta[name="application-version"][content="1.1.0"]').waitFor({state:'attached'});
  expect(await p.evaluate(()=>!!navigator.serviceWorker.controller)).toBe(true);
  await p.locator('#email').fill('draft@example.com');
  version=1;
  await update(p);
  const upgrade=p.getByRole('button',{name:'Update now'});
  await upgrade.waitFor();
  p.once('dialog',d=>d.dismiss());
  await upgrade.click();
  await expect(p.locator('#email')).toHaveValue('draft@example.com');
  p.once('dialog',d=>d.accept());
  await upgrade.click();
  await p.locator('meta[name="application-version"][content="1.2.0"]').waitFor({state:'attached'});
  await p.locator('#email').waitFor();
  console.log('Verified v1.1 to v1.2 transition without cache clearing');
  const second=await ctx.newPage();await second.goto('/login');
  await second.locator('#email').fill('second@example.com');
  version=2;
  await update(p);
  const button=p.getByRole('button',{name:'Update now'});
  await button.waitFor();
  await p.getByRole('button',{name:'Later',exact:true}).click();
  await p.evaluate(()=>window.dispatchEvent(new Event('online')));
  await button.waitFor();
  p.once('dialog',d=>d.accept());
  await Promise.all([p.waitForEvent('load'),button.click()]);
  await second.getByRole('button',{name:'Update now'}).waitFor({timeout:12000});
  await expect(second.locator('#email')).toHaveValue('second@example.com');
  console.log('Verified deferred update and sibling draft preservation');
}finally{await browser.close();server.close();}
