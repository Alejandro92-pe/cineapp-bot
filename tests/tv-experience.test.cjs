const {test}=require('node:test');const assert=require('node:assert/strict');
const {Pager}=require('../tv/static/stream.js');const {lanes,shift,render}=require('../tv/static/home.js');
test('progressive loader serializes requests and deduplicates records',async()=>{
 let calls=0,release;const p=new Pager({items:[{id:1}],page:1,has_next:true},page=>{calls++;assert.equal(page,2);return new Promise(r=>release=r);});
 const a=p.more(),b=p.more();assert.equal(a,b);assert.equal(calls,1);
 release({items:[{id:1},{id:2},{id:2}],page:2,has_next:true});assert.deepEqual(await a,[{id:2}]);assert.deepEqual(p.data.items.map(x=>x.id),[1,2]);
});
test('failed load retries the same page and discarded views cannot append',async()=>{
 let calls=0,live=true;const p=new Pager({items:[{id:1}],page:1,has_next:true},async page=>{calls++;assert.equal(page,2);if(calls===1)throw Error('offline');live=false;return {items:[{id:2}],page:2,has_next:false};},()=>live);
 await assert.rejects(p.more(),/offline/);assert.equal(p.data.page,1);assert.deepEqual(await p.more(),[]);assert.equal(p.data.items.length,1);
});
test('empty/duplicate-only responses stop loading without an endless loop',async()=>{
 const p=new Pager({items:[{id:1}],page:1,has_next:true},async()=>({items:[{id:1}],page:2,has_next:true}));await p.more();assert.equal(p.data.has_next,false);assert.deepEqual(await p.more(),[]);
});
const film=id=>({id,titulo:'Uno <'+id,imagen_url:'p',backdrop_url:'b'});
const feed=()=>({hero:[film(1)],top10:{title:'Top',items:[film(2),film(3)]},genres:[{genre:'terror',label:'Terror',image:'g'}],rows:[{key:'nuevos',title:'Nuevos',layout:'wide',kind:'',genre:'',items:[film(4)]},{key:'maraton',title:'Series',layout:'poster',kind:'serie',genre:'',items:[film(5)]}]});
test('home lanes start with the ranking, include genres and link only to filtered collections',()=>{
 const rows=lanes(feed());assert.deepEqual(rows.map(r=>r.key),['top10','nuevos','maraton','generos']);
 assert.deepEqual(rows.map(r=>r.more),['','','kind=serie','']);
});
test('the focused card stays on the left edge until the end of the row is visible',()=>{
 assert.equal(shift('poster',0,14),0);assert.equal(shift('poster',2,14),21.8);assert.equal(shift('poster',13,14),shift('poster',12,14));
 assert.equal(shift('wide',2,3),0);
});
test('home markup has unique focus targets, escapes titles and shows no remote hints',()=>{
 const esc=s=>String(s).replaceAll('<','&lt;');const html=render(feed(),{image:x=>x,esc});
 const ids=[...html.matchAll(/ id="([^"]+)"/g)].map(m=>m[1]);assert.equal(ids.length,new Set(ids).size);assert.ok(ids.includes('title-5'));
 assert.doesNotMatch(html,/Uno <\d|style=/);
 const page=require('node:fs').readFileSync('tv/static/index.html','utf8');assert.doesNotMatch(page,/remote-hint|Seleccionar|<footer/);
});
