/** Each tab chooses when to reload. A controller change in a sibling must never discard a draft. */
export async function registerUpdates(){
  if(!('serviceWorker' in navigator)) return;
  const workers=navigator.serviceWorker;
  const startedControlled=Boolean(workers.controller);
  const registration=await workers.register('/sw.js',{updateViaCache:'none'});
  let requested=false;
  let activated=false;
  const notice=document.createElement('aside');
  notice.className='fixed inset-x-3 bottom-3 z-40 mx-auto max-w-md rounded-xl border bg-card p-4 text-sm text-card-foreground shadow-lg';
  notice.setAttribute('aria-label','Application update');
  const status=document.createElement('p');
  status.setAttribute('role','status');
  const later=document.createElement('button');
  later.className='min-h-10 px-3 font-medium';
  later.textContent='Later';
  const reload=document.createElement('button');
  reload.textContent='Update now';
  reload.className='mt-2 min-h-10 rounded-md bg-primary px-3 font-medium text-primary-foreground';
  notice.append(status,reload,later);
  later.onclick=()=>notice.remove();
  const show=()=>{
    if(!registration.waiting&&!activated) return;
    status.textContent='A new version is available. Save your work before reloading this tab.';
    document.body.append(notice);
  };
  reload.onclick=()=>{
    if(!window.confirm('Reload this tab now? Unsaved edits in this tab will be lost.')) return;
    if(activated || !registration.waiting) return location.reload();
    requested=true;
    reload.disabled=true;
    registration.waiting.postMessage({type:'SKIP_WAITING'});
    setTimeout(()=>{
      if(!requested) return;
      requested=false;
      reload.disabled=false;
      status.textContent='The update is taking longer than expected. Reconnect and try again.';
    },12000);
  };
  workers.addEventListener('controllerchange',()=>{
    if(requested) {requested=false;location.reload();return;}
    if(startedControlled) { activated=true;show(); }
  });
  function watch(){
    const pending=registration.installing;
    pending?.addEventListener('statechange',()=>{
      if(pending.state==='installed' && workers.controller) setTimeout(show,0);
    });
  }
  registration.addEventListener('updatefound',watch);
  watch();
  async function check(){
    if(document.visibilityState==='hidden' || !navigator.onLine) return;
    show();
    if(!registration.installing) await registration.update().catch(()=>undefined);
    show();
  }
  document.addEventListener('visibilitychange',check);
  window.addEventListener('online',check);
  window.addEventListener('pageshow',check);
  window.addEventListener('vite:preloadError',check);
  setInterval(check,30*60*1000);
  if(workers.controller) show();
}
