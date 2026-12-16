// Offline comparison of ranking on synthetic search result lists.
// Run with node _tests/gauntlet.cjs from the repository root.
const fs=require('node:fs'),vm=require('node:vm');
const index=fs.readFileSync('index.html','utf8');
const i=index.indexOf('function webTokens('), j=index.indexOf('let tavilyRetryAfter',i);
if(i<0||j<i)throw Error('Missing ranking block');
const rank=vm.runInNewContext(index.slice(i,j)+'\nrankWebResults',{URL,URLSearchParams,console});
let count=0, failed=0;
const row=(url,title,webRank=0,snippet='')=>({url:'https://'+url,title,webRank,snippet,source:'test'});
function check(test,q,list,ok){
    count++;
    try {
        const ranked=rank(list,q);
        if(!ok(ranked))throw Error(ranked.slice(0,4).map(r=>r.url).join(' > ')||'none');
    } catch (e) {
        failed++;
        console.log('FAIL',test,'|',q,'|',e.message);
    }
}
function first(test,q,expected,...others) {
    check(test,q,[...others,expected],rs=>rs[0]?.url===expected.url);
}
for(const [name,ext] of [['mundora','dev'],['bravino','ai'],['cedoro','co.uk'],['pi2','de']]){
    const host=name+'.'+ext;
    const home=row(host+'/','Home',7), article=row(host+'/manual',name,0);
    const decoys=q=>[
        row(host+'.review.example/',q),
        row(host+'@bad.example/',q),
        row(name+'-guide.org/',q),
        row('docs.'+host+'/',q),
        row(name+'.news.example/',q),
        row('user.example/'+host,q),
        row(host+':8090/',q),
    ];
    for (const q of [name,host,'https://www.'+host+'/',name.toUpperCase(),name+' official website',name+' homepage']){
        first('root over misleading exact titles',q,home,...decoys(q),article);
    }
    first('deep over homepage',name+' documentation',row('docs.'+host+'/guide',name+' documentation',4),home,article);
    first('deep over homepage',name+' prices',row(host+'/plans',name+' prices',4),home,article);
    first('explicit host over alternate extension',host,home,row(name+'.info/',host));
    check('strict host filtering','site:'+host+' '+name,[home,article,...decoys(name)],rs=>rs.length>=2&&rs.every(r=>{
        const u=new URL(r.url);return !u.username && (u.hostname===host||u.hostname.endsWith('.'+host));
    }));
    check('duplicate canonicalization',name,[home,row('www.'+host+'/?utm_source=cat&gclid=discard#top',name),{...home,url:'http://'+host}],rs=>rs.length===1);
    check('distinct URL query parameters',name,[row(host+'/?v=1',name),row(host+'/?v=2',name)],rs=>rs.length===2);
}
for(const [name,host] of [['coral prism','coralprism.org'],['bright gray','bright-gray.dev']]) {
    first('multiword name',name,row(host+'/',name+' home',4),row('news.example/'+host,name));
}
const docs=Array.from({length:6},(_,k)=>row('docs.example.com/page-'+k,'window colors',k));
const other=row('standards.example.org/guide','How to select window colors',7);
check('source diversity for equivalent results','window colors',[...docs,other],rs=>rs.slice(0,4).includes(other)&&rs.length===7);
check('site: keeps all same-host results','site:docs.example.com window colors',[...docs,other],rs=>rs.length===6);
check('exclude domain','window colors -site:docs.example.com',[...docs,other],rs=>rs.length===1&&rs[0]===other);
check('same canonical parameters','window colors',[row('example.org/p?a=1&b=2','window colors'),row('example.org/p?b=2&a=1&utm_source=test','window colors')],rs=>rs.length===1);
check('no arbitrary destinations','unknownxyz',[],rs=>rs.length===0);
console.log(count-failed+'/'+count+' passed');
process.exitCode=failed?1:0;
