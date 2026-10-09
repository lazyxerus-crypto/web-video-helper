const test=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const {JSDOM}=require('jsdom');
const {read,harness,sleep}=require('./harness.cjs');

// Synthetic fixtures: no claim that these are captured from the live MAL page.
const entries=[{idMal:10001,name:'Example Anime',format:'TV'},{idMal:10002,name:'Example Anime Special',format:'Special'}];
function reader(html,url='https://myanimelist.net/anime.php?q=Example&cat=anime'){
  const dom=new JSDOM(html,{url,runScripts:'outside-only'});
  let handler;dom.window.chrome={runtime:{id:'test',onMessage:{addListener(fn){handler=fn;}}}};
  dom.window.eval(read('search-reader.js'));
  return {dom,get(type='WVX_MAL_RESULTS'){let response;handler({type},{id:'test'},r=>response=r);return response;}};
}
test('MAL reader extracts two ordered IDs from tables and cards; deduplicates poster links',()=>{
  for(const table of [true,false]){
    const rows=entries.map(c=>table?`<tr><td><a href="/anime/${c.idMal}/Example"><img alt="${c.name}" data-src="https://cdn.myanimelist.net/cover.jpg"></a></td><td><a href="/anime/${c.idMal}/Example"><strong>${c.name}</strong></a><a href="/anime/${c.idMal}/Example/video">PV</a></td><td>${c.format}</td></tr>`:`<div class="list"><a href="/anime/${c.idMal}/Example"><h3>${c.name}</h3></a></div>`).join('');
    const r=reader(`<main id="content"><aside><a href="/anime/99999/Ad">Sidebar</a></aside>${table?'<table>'+rows+'</table>':rows}</main>`);
    try{assert.deepEqual(Array.from(r.get().candidates,c=>c.idMal),[10001,10002]);}finally{r.dom.window.close();}
  }
});
function apiFixture(responses){
  const store={},closed=[],created=[],calls=[];let polls=0;
  const chrome={storage:{local:{async get(key){return {[key]:store[key]};},async set(values){Object.assign(store,values);}}},tabs:{
    async create(options){created.push(options);return {id:7};},async remove(id){closed.push(id);},
    async sendMessage(id,message,target){calls.push(target);if(typeof responses==='function')return responses(created.at(-1),message,polls++);return responses[Math.min(polls++,responses.length-1)];}
  }};
  const context=vm.createContext({chrome,URL,URLSearchParams,AbortSignal,Date,console,setTimeout:fn=>setTimeout(fn,0),clearTimeout,fetch:()=>{throw Error('Search must not depend on Jikan detail requests');}});
  vm.runInContext(read('api.js'),context);
  return {api:context.WVApi,store,closed,created,calls,polls:()=>polls};
}
test('Uploaded MAL result table: full titles, ordered IDs and selection while page resources are still loading',async()=>{
  const r=reader(read('tests/fixtures/mal-search-results.html'));
  try{
    // Results are already present while unrelated page resources may still load.
    Object.defineProperty(r.dom.window.document,'readyState',{get:()=> 'interactive'});
    const result=r.get();
    assert.deepEqual(Array.from(result.candidates,c=>c.idMal),[61240,65032]);
    assert.equal(result.candidates[1].name,'Futsutsuka na Akujo dewa Gozaimasu ga: Suuguu Chouso Torikae Den Part 2');
    assert.equal(result.done,false);
    const f=apiFixture([result]);
    f.store.wvfs_metadata_cache={'onnada-v2:못 미더운 악녀입니다만':{until:Date.now()+60000,value:{english:'Futsutsuka na Akujo de wa Gozaimasu ga: Suuguu Chouso Torikae Den'}}};
    const resolved=await f.api.resolve({title:'못 미더운 악녀입니다만'},0);
    assert.equal(resolved.candidates.length,2);assert.equal(resolved.chosen.idMal,61240);
    assert.equal(f.polls(),2);
  }finally{r.dom.window.close();}
});
test('Completed but empty document is retried until both results stabilize',async()=>{
  const f=apiFixture([{done:true,candidates:[]},{done:false,candidates:entries.slice(0,1)},{done:true,candidates:entries},{done:true,candidates:entries}]);
  const result=await f.api.malSearch('Example');
  assert.equal(result.candidates.length,2);assert.equal(f.polls(),4);assert.deepEqual(f.closed,[7]);
  assert.ok(f.calls.every(c=>c.frameId===0));
  await f.api.malSearch('Example');assert.equal(f.created.length,1);
  await f.api.malSearch('Example',true);assert.equal(f.created.length,2);
});
test('Unreadable page is an error, not a cached empty search result',async()=>{
  const f=apiFixture([null]);
  await assert.rejects(f.api.malSearch('Example'),/결과 목록을 읽지 못했습니다/);
  assert.equal(f.polls(),32);assert.deepEqual(f.closed,[7]);assert.equal(f.store.wvfs_metadata_cache,undefined);
});
test('Explicit zero results and access challenge are distinct',async()=>{
  const empty=apiFixture([{done:true,candidates:[],empty:true}]);
  assert.equal((await empty.api.malSearch('Example')).found,false);
  const blocked=apiFixture([{blocked:true}]);
  await assert.rejects(blocked.api.malSearch('Example'),/접근 확인/);assert.deepEqual(blocked.closed,[7]);
});
test('Resolve returns both candidates and selects top without detail API; saved choice preserves list',async()=>{
  const f=apiFixture([{done:true,candidates:entries}]);
  f.store.wvfs_metadata_cache={'onnada-v2:예제':{until:Date.now()+60000,value:{english:'Example',japanese:'例'}}};
  const resolved=await f.api.resolve({title:'예제'},0);
  assert.equal(resolved.chosen.idMal,10001);assert.equal(resolved.candidates.length,2);
  assert.equal(new URL(f.created[0].url).pathname,'/search/all');
  assert.equal(new URL(f.created[0].url).searchParams.get('q'),'例');
  assert.equal(new URL(f.created[0].url).searchParams.get('cat'),'all');
  assert.equal(f.created.length,1);assert.equal(resolved.malQuery,'例');
  const selected=await f.api.resolve({title:'예제'},10002,resolved);
  assert.equal(selected.chosen.idMal,10002);assert.equal(selected.candidates.length,2);
  return resolved;
});
test('All-category reader accepts only anime IDs, including when manga is the top result',()=>{
  const r=reader('<main id="content"><div class="list"><a href="/manga/20001/Example"><strong>Example Manga</strong></a></div><div class="list"><a href="/anime/10001/Example"><strong>Example Anime</strong></a></div><a href="/character/30001/Example">Person</a><a href="/people/40001/Example">Voice actor</a></main>','https://myanimelist.net/search/all?q=Example&cat=all');
  try{
    assert.deepEqual(Array.from(r.get().candidates,c=>c.idMal),[10001]);
    r.dom.window.document.querySelector('a[href^="/anime/"]').remove();
    assert.equal(r.get().candidates.length,0);assert.equal(r.get().empty,true);
  }finally{r.dom.window.close();}
});
test('Entirely empty Japanese MAL and Google results fall back to English without no-results text or completed page load',async()=>{
  const f=apiFixture(tab=>({ready:true,done:false,candidates:new URL(tab.url).searchParams.get('q')==='Example'?entries:[]}));
  const original={'onnada-v2:예제':{until:Date.now()+60000,value:{english:'Example',japanese:'例'}}};
  f.store.wvfs_metadata_cache=original;
  const result=await f.api.resolve({title:'예제'},0);
  assert.deepEqual(f.created.map(c=>new URL(c.url).searchParams.get('q')),['例','例 "myanimelist.net"','Example']);
  assert.deepEqual(f.created.map(c=>new URL(c.url).hostname),['myanimelist.net','www.google.com','myanimelist.net']);
  assert.equal(result.malQuery,'Example');assert.equal(result.chosen.idMal,10001);
  const blocked=apiFixture([{blocked:true}]);blocked.store.wvfs_metadata_cache={'onnada-v2:예제':original['onnada-v2:예제']};
  await assert.rejects(blocked.api.resolve({title:'예제'},0),/접근 확인/);
  assert.equal(blocked.created.length,3);
});
test('Japanese MAL request failure continues to Google; Google failure continues to English',async()=>{
  for(const googleFails of [false,true]){
    const f=apiFixture(tab=>{
      const url=new URL(tab.url);
      if(url.searchParams.get('q')==='例'||googleFails&&url.hostname==='www.google.com')return {blocked:true};
      return {ready:true,candidates:entries};
    });
    f.store.wvfs_metadata_cache={'onnada-v2:예제':{until:Date.now()+60000,value:{english:'Example',japanese:'例'}}};
    const progress=[];
    const result=await f.api.resolve({title:'예제'},0,{},async p=>progress.push(p.status));
    assert.equal(result.chosen.idMal,10001);
    assert.deepEqual(f.created.map(c=>new URL(c.url).searchParams.get('q')),googleFails?['例','例 "myanimelist.net"','Example']:['例','例 "myanimelist.net"']);
    assert.equal(progress[1],'일본어 구글 검색 중');
    if(googleFails)assert.equal(progress[2],'영어 MAL 검색 중');
    assert.match(result.warning,/일본어 MAL 검색/);
  }
});
test('Japanese MAL timeout also continues to Google',async()=>{
  const f=apiFixture(tab=>new URL(tab.url).hostname==='www.google.com'?{ready:true,candidates:entries}:null);
  f.store.wvfs_metadata_cache={'onnada-v2:예제':{until:Date.now()+60000,value:{english:'Example',japanese:'例'}}};
  const result=await f.api.resolve({title:'예제'},0);
  assert.equal(f.created.length,2);assert.equal(result.chosen.idMal,10001);
  assert.match(result.warning,/결과 목록을 읽지 못했습니다/);
});
test('Google Japanese search extracts only MAL anime detail links, including Google redirect links',()=>{
  const r=reader('<main><a href="https://myanimelist.net/manga/123/Test"><h3>Manga</h3></a><a href="https://example.com/anime/888/Test"><h3>Other site</h3></a><a href="https://myanimelist.net/anime/10001/Example"><h3>First anime</h3></a><a href="/url?q=https%3A%2F%2Fmyanimelist.net%2Fanime%2F10002%2FExample"><h3>Second anime</h3></a><a href="https://myanimelist.net/anime/10001/Example"><h3>Duplicate</h3></a></main>','https://www.google.com/search?q=Example');
  try{assert.deepEqual(Array.from(r.get('WVX_GOOGLE_MAL').candidates,c=>c.idMal),[10001,10002]);}finally{r.dom.window.close();}
});
test('Google anime result after empty Japanese MAL list is selected without English lookup',async()=>{
  const f=apiFixture(tab=>({ready:true,done:false,candidates:new URL(tab.url).hostname==='www.google.com'?entries:[]}));
  f.store.wvfs_metadata_cache={'onnada-v2:예제':{until:Date.now()+60000,value:{english:'Example',japanese:'例'}}};
  const result=await f.api.resolve({title:'예제'},0);
  assert.equal(f.created.length,2);assert.equal(result.chosen.idMal,10001);assert.equal(result.malQuery,'例 "myanimelist.net"');
});
test('Uploaded results reach extension panel: 61240 auto-selected, 65032 selectable before skip response',async()=>{
  const h=harness();
  const fixture=reader(read('tests/fixtures/mal-search-results.html'));
  const candidates=Array.from(fixture.get().candidates,c=>({...c,title:{romaji:c.name},coverImage:{}}));
  fixture.dom.window.close();
  h.bg.WVApi.resolve=async(meta,id,saved)=>({japanese:'例',english:'Example',candidates:saved?.candidates||candidates,chosen:candidates.find(c=>c.idMal===id)||candidates[0],warning:''});
  // A slow skip service must not prevent candidates or their selection appearing.
  h.bg.WVApi.skipTimes=()=>new Promise(()=>{});
  const p=h.page();
  const waitFor=async predicate=>{for(let i=0;i<80;i++){if(await predicate())return;await sleep(5);}assert.fail('Expected panel state did not appear');};
  try{
    await sleep(20);await h.toggle();
    await waitFor(async()=>((await p.send({type:'WVX_STATUS_GET'})).candidates||[]).length===2);
    await p.w.WVFeature.manage();
    const panel=p.w.document.getElementById('wvfs-site-panel').testShadow;
    const buttons=()=>[...panel.querySelectorAll('.candidate')];
    assert.equal(buttons().length,2);assert.match(buttons()[0].textContent,/MAL 61240/);assert.match(buttons()[1].textContent,/MAL 65032/);
    assert.equal(buttons()[0].getAttribute('aria-pressed'),'true');
    assert.equal([...panel.querySelectorAll('label')].find(l=>l.textContent.startsWith('MAL ID')).querySelector('input').value,'61240');
    buttons()[1].click();
    await waitFor(()=>buttons()[1]?.getAttribute('aria-pressed')==='true');
    assert.equal(buttons().length,2);
    assert.equal((await p.send({type:'WVX_STATUS_GET'})).chosen.idMal,65032);
    const saved=Object.entries(h.store.local).find(([key])=>key.startsWith('wvfs_anime:'))[1];
    assert.equal(saved.candidates.length,2);assert.equal(saved.malId,65032);
  }finally{p.close();}
});
