/* Cache only the public application shell. Never cache requests containing user data. */
const CACHE='k8o5-protocol-shell-v0.1.0';
const ROOT=new URL('./',self.location.href);
const FILES=['index.html','style.css','app.mjs','core.mjs','adapters.mjs','policy.mjs','network.mjs'];
const URLS=FILES.map(f=>new URL(f,ROOT).href);
const isKnown=(u)=>u.origin===ROOT.origin&&u.search===''&&URLS.includes(u.href);
self.addEventListener('install',event=>event.waitUntil(caches.open(CACHE).then(cache=>cache.addAll(URLS))));
self.addEventListener('activate',event=>event.waitUntil((async()=>{for(const key of await caches.keys())if(key.startsWith('k8o5-protocol-shell-')&&key!==CACHE)await caches.delete(key)})()));
self.addEventListener('fetch',event=>{
  const request=event.request,u=new URL(request.url);
  if(request.method!=='GET'||u.origin!==ROOT.origin)return;
  const nav=request.mode==='navigate'&&(u.pathname===ROOT.pathname||u.pathname===new URL('index.html',ROOT).pathname)&&u.search==='';
  if(!nav&&!isKnown(u))return;
  const key=nav?new URL('index.html',ROOT).href:u.href;
  event.respondWith((async()=>{
    const cache=await caches.open(CACHE);
    // Use one complete installed bundle to avoid combining mismatched modules.
    const snapshot=await cache.match(key);
    return snapshot||fetch(request);
  })());
});
