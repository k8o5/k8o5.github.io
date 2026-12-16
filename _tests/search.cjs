// Run from the repository root with node _tests/search.cjs.
const fs = require('node:fs');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const html = fs.readFileSync('index.html','utf8');
const script = html.split('<script data-cfasync="false">')[1].split('</script>')[0];
new vm.Script(script);
function section(start,end) {
    const i=script.indexOf(start), j=script.indexOf(end,i);
    assert.ok(i>=0 && j>i);
    return script.slice(i,j);
}
const {rankWebResults:rank,projectList,projectMatches:find}=vm.runInNewContext(
    section('function webTokens','let tavilyRetryAfter')+
    section('function projectList','function setupProjects')+
    '({rankWebResults,projectList,projectMatches})',{URL});

const files=fs.readdirSync('.',{recursive:true}).map(p=>p.replaceAll('\\','/'));
const rows=projectList(files);
assert.ok(rows.length);
for (const p of rows) assert.ok(find(rows,p.name).some(row=>row.path===p.path),p.path);
const fixture=projectList(['/tools/ÜberView.html','games/SpaceRun.htm','index.html','.hidden/x.html','404.html','/tools/ÜberView.html']);
assert.equal(fixture.length,2);
for(const query of ['uber view','überveiw','tools uber','uberview.html']) assert.equal(find(fixture,query)[0].name,'ÜberView');
assert.equal(find(fixture,'missing').length,0);

const a={title:'Solar',snippet:'garden lamp',url:'https://example.org/a.pdf?b=1&a=2',webRank:6};
const b={title:'Solar garden',snippet:'outdoor lighting',url:'https://example.org/b',webRank:0};
const c={title:'Solar garden lamp',snippet:'',url:'https://other.example.org/c',webRank:7};
assert.equal(rank([b,a],'solar garden lamp')[0],a);
assert.equal(rank([b,a,c],'solar garden lamp')[0],c);
assert.equal(rank([a,b,c],'solar -garden').length,0);
assert.equal(rank([a,b,c],'solar -"garden lamp"')[0],b);
assert.equal(rank([a,b,c],'"solar garden" -lamp').length,1);
assert.equal(rank([a,b,c],'site:example.org filetype:pdf solar')[0],a);
assert.equal(rank([a,b,c],'site:example.org site:other.org').length,0);
assert.equal(rank([a,{...a,url:'https://www.example.org/a.pdf?a=2&utm_source=x&b=1#top'}],'solar').length,1);
assert.equal(rank([{...a,url:'javascript:void(0)'}],'solar').length,0);
console.log(rows.length,'projects, search checks passed');

