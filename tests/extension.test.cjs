const {test}=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const {harness,sleep,read}=require('./harness.cjs');
const ctx=vm.createContext({URL});vm.runInContext(read('shared.js'),ctx);const C=ctx.WVCore;
test('URL/title split preserves season and digits within the title',()=>{
  const url='https://www.ohli24.net/59616/'+encodeURIComponent('86-에이티식스-2기-11화')+'.html';
  assert.equal(C.fromURL(url).title,'86 에이티식스 2기');assert.equal(C.fromURL(url).episode,11);
  assert.equal(C.splitTitle('담배 고양이 제 11화').title,'담배 고양이');
  assert.equal(C.splitTitle('담배 고양이 11화').episode,11);
  assert.equal(C.fromURL('https://example.com/12345'),null);
});
for(const type of ['op','ed'])test(type+' visibility, leading second, auto boundary and rewind',()=>{
  const i={start:42,end:130};
  assert.equal(C.skipDecision(i,40.99,false,false),'hidden');
  for(const t of [41,42,85,129.99])assert.equal(C.skipDecision(i,t,false,false),'manual');
  assert.equal(C.skipDecision(i,130,false,false),'hidden');
  assert.equal(C.skipDecision(i,41,true,false),'hidden');
  assert.equal(C.skipDecision(i,42,true,false),'auto');
  assert.equal(C.skipDecision(i,60,true,true),'manual');
});
test('Reject wrong duration, invalid and overlapping intervals',()=>{
  const op={skipType:'op',episodeLength:100,interval:{startTime:5,endTime:20}};
  assert.equal(C.intervals([op],100).length,1);
  assert.equal(C.intervals([op],110).length,0);
  assert.equal(C.intervals([{...op,interval:{startTime:20,endTime:5}}],100).length,0);
  assert.equal(C.intervals([op,{...op,skipType:'ed',interval:{startTime:15,endTime:30}}],100).length,0);
});
test('Exact anime choice avoids guessing season or duplicate candidates',()=>{
  const a={idMal:63403,title:{native:'ヤニねこ'},seasonYear:2026};
  assert.equal(C.animeChoice([a],'ヤニねこ','담배 고양이',2026).idMal,63403);
  assert.equal(C.animeChoice([a,{...a,idMal:2}],'ヤニねこ','담배 고양이',2026),null);
  assert.equal(C.animeChoice([a],'ヤニねこ','담배 고양이 2기',2026),null);
});
test('Actual background pipeline resolves wiki → AniList → AniSkip and caches',async()=>{
  const h=harness(),p=h.page();try{
    await sleep(30);await h.toggle();await sleep(100);
    const status=await p.send({type:'WVX_STATUS_GET'});
    assert.equal(status.status,'스킵 준비 완료');assert.equal(status.chosen.idMal,63403);assert.equal(status.intervals.length,2);
    assert.deepEqual(h.requests.map(u=>new URL(u).hostname),['ko.wikipedia.org','graphql.anilist.co','api.aniskip.com']);
    await p.send({type:'WVX_RETRY',title:'담배 고양이',episode:11});await sleep(70);assert.equal(h.requests.length,3);
  }finally{p.close();}
});
test('OP button really seeks at leading second and reappears after rewind',async()=>{
  const h=harness(),p=h.page();try{
    await sleep(30);await h.toggle();await sleep(100);p.v.currentTime=41.042;p.w.WVFeature.tick();
    const root=p.w.document.getElementById('wvfs-aniskip'),button=root.testShadow.getElementById('op');
    assert.equal(button.hidden,false);assert.equal(root.style.right,(p.w.innerWidth-1000+48)+'px');assert.equal(root.style.bottom,(p.w.innerHeight-600+96)+'px');
    button.click();assert.equal(p.v.currentTime,129.963);assert.equal(button.hidden,true);
    p.v.currentTime=60;p.w.WVFeature.tick();assert.equal(button.hidden,false);
    p.v.currentTime=130;p.w.WVFeature.tick();assert.equal(button.hidden,true);
  }finally{p.close();}
});
test('Independent auto toggles: start boundary, immediate mid-OP enable, rewind stays manual',async()=>{
  const h=harness(),p=h.page();try{
    await sleep(30);await h.toggle();await sleep(100);
    p.v.currentTime=41.042;await p.send({type:'WVX_SET_AUTO',kind:'op',value:true});p.w.WVFeature.tick();assert.equal(p.v.currentTime,41.042);
    p.v.currentTime=42.042;p.w.WVFeature.tick();assert.equal(p.v.currentTime,129.963);
    p.v.currentTime=70;p.w.WVFeature.tick();assert.equal(p.v.currentTime,70);
    const root=p.w.document.getElementById('wvfs-aniskip');assert.equal(root.testShadow.getElementById('op').hidden,false);
    p.v.currentTime=1327.327;p.w.WVFeature.tick();assert.equal(root.testShadow.getElementById('ed').hidden,false);
    await p.send({type:'WVX_SET_AUTO',kind:'ed',value:true});p.w.WVFeature.tick();assert.equal(p.v.currentTime,1327.327);
    p.v.currentTime=1330;p.w.WVFeature.tick();assert.equal(p.v.currentTime,1418.334);
  }finally{p.close();}
});
test('Ohli navigation follows real irregular IDs; last episode does not invent URL',async()=>{
  const h=harness(),p=h.page();try{
    await sleep(30);await h.toggle();await sleep(40);
    const result=await p.send({type:'WVFS_NEXT'});assert.equal(result.ok,true);assert.match(decodeURIComponent(result.url),/\/59991\/담배-고양이-12화.html$/);
    assert.equal(h.navigations.length,1);
  }finally{p.close();}
  const h2=harness(),p2=h2.page();try{
    p2.w.document.querySelector('.btn-warp a:last-child').remove();await sleep(30);await h2.toggle();await sleep(40);
    const result=await p2.send({type:'WVFS_NEXT'});assert.equal(result.ok,false);assert.equal(h2.navigations.length,0);
    const prev=await p2.send({type:'WVFS_PREV'});assert.equal(prev.ok,true);assert.match(decodeURIComponent(prev.url),/\/59545\/담배-고양이-10화.html$/);
  }finally{p2.close();}
});
test('Site bindings override default navigation, survive episode changes, fail closed when broken',async()=>{
  const h=harness(),p=h.page();try{
    await sleep(30);await h.toggle();await sleep(40);
    const button=p.w.document.querySelector('.btn-warp a:last-child button');const selector=p.w.WVFeature.stableSelector(button);
    await p.send({type:'WVX_PROFILE_SAVE',kind:'next',selector});await sleep(20);
    assert.match(decodeURIComponent(p.w.WVFeature.adjacent(1).href),/12화/);
    button.parentElement.href='/99900/담배-고양이-13화.html';assert.match(decodeURIComponent(p.w.WVFeature.adjacent(1).href),/13화/);
    await p.send({type:'WVX_PROFILE_SAVE',kind:'next',selector:'#missing'});await sleep(20);
    assert.match(p.w.WVFeature.adjacent(1).error,/깨졌습니다/);
    await p.send({type:'WVX_PROFILE_DELETE',kind:'next'});await sleep(20);assert.equal(p.w.WVFeature.adjacent(1).error,undefined);
  }finally{p.close();}
});
test('Title and episode can share a single saved element',async()=>{
  const h=harness(),p=h.page();try{
    await sleep(30);for(const kind of ['title','episode'])await p.send({type:'WVX_PROFILE_SAVE',kind,selector:'header > h2'});await sleep(30);
    assert.equal(p.w.WVFeature.metadata().title,'담배 고양이');assert.equal(p.w.WVFeature.metadata().episode,11);
    p.w.document.querySelector('h2').textContent='다른 작품 2기 12화';assert.equal(p.w.WVFeature.metadata().title,'다른 작품 2기');assert.equal(p.w.WVFeature.metadata().episode,12);
  }finally{p.close();}
});
test('Six icon context menus include max speed; lowering cap clamps live speed',async()=>{
  const h=harness(),p=h.page();try{
    await sleep(30);await h.chrome.runtime.onInstalled.emit();assert.equal(h.menus.length,6);assert.equal(h.menus.at(-1).title,'최대 배속 설정');
    await h.toggle();await sleep(30);
    assert.equal((await p.send({type:'WVX_SET_SPEED_MAX',value:4})).ok,true);
    assert.equal((await p.send({type:'WVFS_SET_SPEED',value:3.5})).ok,true);
    assert.equal(p.v.playbackRate,3.5);
    assert.equal(p.w.document.getElementById('wvfs-v6-bar').testShadow.getElementById('speed').max,'4');
    await p.send({type:'WVX_SET_SPEED_MAX',value:2});assert.equal(p.v.playbackRate,2);
    assert.equal((await p.send({type:'WVFS_SET_SPEED',value:3})).ok,false);
    assert.equal((await p.send({type:'WVX_SET_SPEED_MAX',value:16.05})).ok,false);
    assert.equal((await p.send({type:'WVX_SET_SPEED_MAX',value:2.03})).ok,false);
  }finally{p.close();}
});
test('Picker Escape cancels without changing bindings or turning off extension',async()=>{
  const h=harness(),p=h.page();try{
    await sleep(30);await h.toggle();await h.chrome.contextMenus.onClicked.emit({menuItemId:'wvx:title'},h.tab);await sleep(40);
    assert.equal(p.w.WVRuntime.suspended,true);assert.ok(p.w.document.getElementById('wvfs-site-panel'));
    p.w.document.dispatchEvent(new p.w.KeyboardEvent('keydown',{key:'Escape',bubbles:true}));await sleep(30);
    assert.equal(p.w.WVRuntime.enabled,true);assert.equal(p.w.WVRuntime.suspended,false);assert.equal(p.w.document.getElementById('wvfs-site-panel'),null);
    assert.equal(h.store.local['wvfs_site:https://www.ohli24.net'],undefined);
  }finally{p.close();}
});
test('Network errors distinguish failure; short/advertisement media does not load metadata',async()=>{
  const h=harness({fetch:async()=>{throw new Error('offline');}}),p=h.page();try{
    await sleep(30);await h.toggle();await sleep(70);const s=await p.send({type:'WVX_STATUS_GET'});assert.equal(s.status,'조회 실패');
  }finally{p.close();}
  const h2=harness(),p2=h2.page();try{
    Object.defineProperty(p2.v,'duration',{value:30});await sleep(30);await h2.toggle();await sleep(50);assert.equal(h2.requests.length,0);
    p2.v.setAttribute('data-ad','true');assert.equal(p2.w.WVRuntime.bestVideo(),null);
  }finally{p2.close();}
});
test('Legacy irregular native slugs still use authored links',async()=>{
  const h=harness({url:'https://kf.carsstore365.com/watch?slug=03&server=1'}),p=h.page('<div id="player-area"><div class="video-wrapper"><video></video></div><a class="nav-button next-ep" href="/watch?slug=04a&server=1">다음</a></div>');try{
    await sleep(30);await h.toggle();await sleep(30);const result=await p.send({type:'WVFS_NEXT'});assert.equal(result.ok,true);assert.match(result.url,/slug=04a/);
  }finally{p.close();}
});
test('AniSkip 404 found:false means no skip data, while unrelated 404 remains an error',async()=>{
  const h=harness(),p=h.page();try{
    await sleep(30);await h.toggle();await sleep(90);
    h.bg.fetch=async()=>({ok:false,status:404,json:async()=>({found:false,results:[],message:'No skip times found',statusCode:404})});
    const response=await h.bg.WVApi.skipTimes(62331,25,1400);
    assert.equal(response.found,false);
    assert.equal(h.bg.WVCore.intervals(response.results,1400).length,0);
    await assert.rejects(()=>h.bg.WVApi.animeSearch('not-cached'),/404/);
  }finally{p.close();}
});
