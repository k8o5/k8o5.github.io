// Run from the repository root with node _tests/edge.cjs.
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const html=fs.readFileSync('index.html','utf8');
const section=(start,end)=>{
    const i=html.indexOf(start),j=html.indexOf(end,i);
    assert.ok(i>=0 && j>i);
    return html.slice(i,j);
};
const {rankWebResults:rank,spellingSuggestion:suggest,conflictsInSearchFilters:conflicts,searchFilters:parse,highlight,repositoryWebsite,navigationTarget,websiteResult}=vm.runInNewContext([
    section('function webTokens(','let tavilyRetryAfter'),
    section('function esc(s)','function fmt(n)'),
    '({rankWebResults,spellingSuggestion,conflictsInSearchFilters,searchFilters,highlight,repositoryWebsite,navigationTarget,websiteResult})'
].join('\n'),{URL});
let checks=0;
function eq(actual,expected){assert.equal(actual,expected);checks++}
function row(host,title='Home',source='tavily'){return {title,source,url:'https://'+host}}
function top(q,rows,expected){
    for(const ordered of [rows,[...rows].reverse(),rows.slice(1).concat(rows[0])]){
        eq(rank(ordered,q)[0]?.url,expected);
    }
}
for(const name of ['quartz','rainbow','alpine']){
    const query=name+' ai';
    const brand=row(name+'.ai/',query,'hackernews');
    const research=row('ai.'+name+'.org/',query,'wikidata');
    const similar=row(name+'ai.example/',query);
    top(query,[brand,research,similar,row(name+'.ai.other.net/',query)],brand.url);
    top(query,[brand,row('www.'+name+'.ai/',query),row('www.'+name+'.ai/updates')],brand.url);
    const joined=row(name+'ai.com/',query,'wikidata');
    top(query,[joined,brand],joined.url);
    const maps=row('maps.'+name+'.org/',query);
    top(name+' maps',[maps,row(name+'maps.com/'),row('maps.'+name+'.org.evil.net/')],maps.url);
    const three=row('tools.'+name+'cloud.dev/v1');
    top(name+' cloud tools',[three,row('unrelated.net/',name+' cloud tools')],'https://tools.'+name+'cloud.dev/');
    const dl=row(name+'.org/download/');
    top(name+' download',[dl,row(name+'.org/download/releases/v1/'),row(name+'.org/')],dl.url);
}
const rows=[row('example.org/Docs/a.pdf','Deep space'),row('news.example.org/Docs/b','Deep blue space'),row('example.org/DocsPlus/a','local'),row('example.org.evil.net/Docs/a','local')];
for(const [query,n] of [
    ['site:example.org/',3],['site:https://example.org/Docs/',2],['site:example.org -site:news.example.org',2],
    ['site:example.org/Docs -filetype:PDF',1],['filetype:.PDF',1],['-site:example.org/Docs',2],
    ['„deep space“',1],['«deep space»',1],['-“deep space”',3],['"site:example.org"',0],['site:EXAMPLE.ORG. -local',2]
]) eq(rank(rows,query).length,n);
eq(conflicts(parse('site:example.org/Docs site:example.org/DocsPlus')),true);
eq(conflicts(parse('site:example.org/Docs site:news.example.org')),false);
eq(conflicts(parse('filetype:pdf -filetype:PDF')),true);
eq(conflicts(parse('site:news.example.org -site:example.org')),true);
const typo=['a','b','c'].map(s=>row(s+'.test/','Quartz project'));
eq(suggest('qaurtz',typo),'quartz');
eq(suggest('qaurtz',[...typo,row('d.test/','qaurtz')]),'');
eq(suggest('qaurtz',typo.slice(1)),'');
eq(suggest('"qaurtz"',typo),'');
eq(highlight('dog mark <b>&','dog mark mark'),'<mark>dog</mark> <mark>mark</mark> &lt;b&gt;&amp;');
eq(highlight('Bücher, Buch','bucher -buch'),'<mark>Bücher</mark>, Buch');
eq(highlight('alpha pdf','alpha filetype:pdf'),'<mark>alpha</mark> pdf');
const repo={name:'editor',owner:{login:'quartz-editor'},full_name:'quartz-editor/editor',stargazers_count:200,homepage:'https://editor.org/'};
const target=navigationTarget('quartz editor');
const link=repositoryWebsite(repo,target);
eq(link.url,repo.homepage);
for(const bad of [{fork:true},{archived:true},{homepage:'javascript:void(0)'},{homepage:'https://editor.org.evil.net/'},{owner:{login:'fake'}},{name:'other'}]){
    eq(repositoryWebsite({...repo,...bad},target),null);
}
top('quartz editor',[link,row('news.example/editor','Quartz Editor')],repo.homepage);
top('quartz download',[row('quartz.org/download'),{url:'http://quartz.org/download',title:'Quartz Download'}],'https://quartz.org/download');
top('qaurtz',[...typo,row('quartz.org/','Quartz')],'https://quartz.org/');
top('quartz ai',[row('ai.quartz.org/','Home','wikidata'),row('quartz.ai/'),row('www.quartz.ai/')],'https://quartz.ai/');
for (const path of ['manual.PDF?version=3','image.png#top','file.zip','data.json','movie.mp4']) eq(websiteResult(row('example.org/'+path)),false);
for (const path of ['','docs/index.html','search?q=manual.pdf']) eq(websiteResult(row('example.org/'+path)),true);
eq(websiteResult({url:'javascript:void(0)'}),false);
console.log(checks+' edge checks passed');
