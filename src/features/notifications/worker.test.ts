import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { describe, expect, it, vi } from 'vitest';

const origin = 'https://app.example';
const worker = readFileSync('public/reminders-sw.js', 'utf8');
const icon = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 255]);

function fixture() {
  const listeners = new Map<string, (event: object) => void>();
  const show = vi.fn(), openWindow = vi.fn(), focus = vi.fn(), close = vi.fn(), postMessage = vi.fn();
  const marker = {id:'one',owner:'student',enabled:true};
  const saved = {icon:true};
  const client = {url:origin + '/settings',focus, postMessage};
  const self = {
    location:{origin}, registration:{showNotification:show}, clients:{openWindow,matchAll:async () => [client]},
    addEventListener:(name: string, fn: (event: object) => void) => listeners.set(name,fn),
  };
  runInNewContext(worker, {self, URL, btoa, caches:{
    has: async (name: string) => name === 'sbh-device-v1',
    // Workbox stores the icon under an address with a revision, so an exact match finds nothing.
    match: async (path: string, options?: CacheQueryOptions) =>
      saved.icon && path === '/icons/icon-192.png' && options?.ignoreSearch ? new Response(icon) : undefined,
    open: async () => ({match: async (key: string) => key === '/__sbh-reminder-binding' ? {json:async () => marker} : null}),
  }});
  const fire = async (type: string, payload: object = {}) => {
    let pending: Promise<unknown> | undefined;
    listeners.get(type)!({...payload, waitUntil:(p: Promise<unknown>)=>{pending=p;}});
    await pending;
  };
  const push = (device:string) => fire('push',{data:{json:()=>({device, title:'Private', notes:'Sensitive'})}});
  const click = (device:string) => fire('notificationclick',{notification:{close, data:{device, url:'https://other.example'}}});
  return {show, openWindow, focus, client, close, marker, saved, push, click, fire, postMessage};
}

describe('single worker privacy and click simulation',()=>{
  it('ignores another device, opt-out and malformed events',async()=>{
    const f=fixture();
    await f.push('two');
    f.marker.enabled=false;
    await f.push('one');
    await f.click('one');
    await f.fire('push',{data:{json(){throw Error('invalid');}}});
    expect(f.show).not.toHaveBeenCalled();
    expect(f.openWindow).not.toHaveBeenCalled();
  });
  it('uses generic copy and only opens the protected planner',async()=>{
    const f=fixture();
    await f.push('one');
    expect(f.show.mock.calls[0][1].body).toBe('Study reminder: open your planner to see what’s due.');
    expect(JSON.stringify(f.show.mock.calls)).not.toMatch(/Private|Sensitive|student/);
    await f.click('one');
    expect(f.openWindow).toHaveBeenCalledWith(origin+'/exams');
    expect(f.close).toHaveBeenCalledOnce();
    f.client.url=origin+'/exams';
    await f.click('one');
    expect(f.focus).toHaveBeenCalledOnce();
    f.marker.id='next';
    await f.click('one');
    expect(f.focus).toHaveBeenCalledOnce();
    expect(f.openWindow).toHaveBeenCalledOnce();
  });
  it('uses the saved icon so an alert never waits for a download',async()=>{
    const f=fixture();
    await f.push('one');
    const image='data:image/png;base64,'+icon.toString('base64');
    expect(f.show.mock.calls[0][1]).toMatchObject({icon:image,badge:image});
    f.saved.icon=false;
    await f.push('one');
    expect(f.show).toHaveBeenCalledTimes(2);
    expect(f.show.mock.calls[1][1].icon).toBeUndefined();
    expect(f.show.mock.calls[1][1].badge).toBeUndefined();
  });
  it('delegates renewal to a signed-in page without transmitting a subscription',async()=>{
    const f=fixture();
    await f.fire('pushsubscriptionchange');
    expect(f.postMessage).toHaveBeenCalledWith({type:'SBH_SUBSCRIPTION_CHANGED'});
  });
});
