"use strict";
const fs=require("node:fs"), vm=require("node:vm"), assert=require("node:assert/strict");
const html=fs.readFileSync(__dirname+"/index.html","utf8");
const test=html.match(/<script>([\s\S]*)<\/script>/)[1].split('let active=BUILT[0]')[0];
let src=test+String.raw`
let count=0;function check(a,msg){assert.ok(a,msg);count++}function rejects(fn,msg){assert.throws(fn);count++}
for (const l of BUILT) {
  check(lens(l).routes.length===5);
  for(const r of l.routes){
    const val={topic:'16GB Ryzen 3 C++ & "AVX2" + 日本語',focus:'CPU 16GB',year:'2026',exclude:'sponsored referral'};
    const out=queryURL(r,val),u=new URL(out.url);check(u.protocol==='https:');check(u.origin===new URL(P[r.provider][1]).origin);
    check(u.searchParams.get(P[r.provider][2])===out.query);check(out.query.includes(val.topic));check(!out.query.includes('{{'));
  }
}
const l=JSON.parse(JSON.stringify(BUILT[0]));const v={topic:"日本語 C++",focus:"16GB + AVX2",year:"2026",exclude:"sponsored"};
const sh={schema:"k8o5.share.v1",lens:l};
check(JSON.stringify(decode(encode(sh)).data)===JSON.stringify(sh));
const sh2={...sh,query:v};check(decode(encode(sh2)).data.query.topic===v.topic);
rejects(()=>decode('%%%'));rejects(()=>decode('A'.repeat(24001)));rejects(()=>decode('a'));rejects(()=>decode(encode({schema:'k8o5.notebook.v1'})));
rejects(()=>parse('{"schema":"k8o5.lens.v1","__proto__":{}}'));
rejects(()=>parse('{"schema":"unknown"}'));rejects(()=>parse('{"schema":"k8o5.lens.v1","constructor":{}}'));
for(const u of ['javascript:alert(1)','data:text/html,x','http://example.com','https://foo:bar@example.com/','https://example.com/ a','https://example.com\\@evil.com/']) rejects(()=>safeURL(u));
check(new URL(safeURL("https://example.com/日本語?q=a%26b")).origin==="https://example.com");
rejects(()=>lens({...l,routes:[{...l.routes[0],provider:'evil'}]}));
rejects(()=>lens({...l,routes:[{...l.routes[0],template:'{{unknown}}'}]}));
rejects(()=>lens({...l,routes:Array(11).fill(l.routes[0])}));
rejects(()=>lens({...l,description:'x'.repeat(17000)}));
rejects(()=>date('2026-02-31'));check(date('2024-02-29')==='2024-02-29');
const e={id:'a',url:'https://example.com/?q=a',title:'<img src=x onerror=alert(1)> 日本語',published:'',assessment:'supports',notes:'DO-NOT-SHARE-7391',added:'2026-12-29',lens:'CPU'};
const b={schema:'k8o5.notebook.v1',saved:'2026-12-29',publicLens:l,query:v,evidence:[e],questions:[{id:'q',text:'Question?',done:false,added:'2026-12-29'}]};
check(parse(JSON.stringify(b)).data.evidence[0].notes==='DO-NOT-SHARE-7391');check(!JSON.stringify(decode(encode(sh2)).data).includes('DO-NOT-SHARE-7391'));
rejects(()=>backup({...b,evidence:[e,e]}));
rejects(()=>backup({...b,questions:Array(201).fill(b.questions[0])}));
console.log('PASS '+count+' core assertions (15 routes, Unicode, allowlist, import validation, public/private envelopes)');
`;
vm.runInNewContext(src,{assert,URL,TextEncoder,TextDecoder,console,btoa,atob});
