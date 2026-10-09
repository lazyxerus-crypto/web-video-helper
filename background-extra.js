(() => {
  'use strict';
  const contexts=new Map();
  const profileKey=origin=>'wvfs_site:'+origin;
  const mappingKey=(origin,title)=>'wvfs_anime:'+origin+':'+WVCore.normalize(title);
  const get=async key=>(await chrome.storage.local.get(key))[key];
  const sendTop=(id,ctx)=>dispatch(id,{type:'WVX_STATUS',status:publicStatus(ctx)},{frameId:0}).catch(()=>{});
  const publicStatus=c=>c?{status:c.status,error:c.error||'',metadata:c.metadata||{},japanese:c.japanese||'',english:c.english||'',malQuery:c.malQuery||'',chosen:c.chosen||null,candidates:c.candidates||[],warning:c.warning||'',intervals:c.intervals||[]}: {status:'영상 접근 불가',metadata:{}};
  function current(id,ctx){return contexts.get(id)===ctx;}
  async function publish(id,ctx){
    if(!current(id,ctx))return;
    await sendTop(id,ctx);
    if(!current(id,ctx))return;
    if(ctx.doc)await dispatch(id,{type:'WVX_INTERVALS',mediaId:ctx.mediaId,intervals:ctx.intervals||[],pageURL:ctx.pageURL},{documentId:ctx.doc}).catch(()=>{});
  }
  async function refresh(id,ctx){
    try {
      ctx.status='작품 조회 중';await publish(id,ctx);
      const native=await dispatch(id,{type:'WVX_METADATA'},{frameId:0});
      if(!current(id,ctx))return;
      if(native?.error)throw new Error(native.error);
      ctx.sourceTitle=native?.title;
      ctx.metadata={...native,...ctx.override};
      ctx.metadata.forceSearch=!!ctx.override&&ctx.selectedMalId===0;
      if(!ctx.metadata.title||!(ctx.metadata.episode>0))throw new Error('제목과 화수를 인식하지 못했습니다. 우클릭 메뉴에서 연결하세요.');
      const saved=await get(mappingKey(originOf(ctx.pageURL),ctx.sourceTitle));
      if(saved && !ctx.override)ctx.metadata={...ctx.metadata,japanese:saved.japanese};
      const resolved=await WVApi.resolve(ctx.metadata,ctx.override?ctx.selectedMalId:ctx.selectedMalId||saved?.malId,saved||{},async progress=>{
        if(!current(id,ctx))return;
        Object.assign(ctx,progress);await publish(id,ctx);
      });
      if(!current(id,ctx))return;
      Object.assign(ctx,resolved);
      if(!ctx.chosen){ctx.status=ctx.candidates.length?'작품 선택 필요':'작품 검색 결과 없음';await publish(id,ctx);return;}
      await chrome.storage.local.set({[mappingKey(originOf(ctx.pageURL),ctx.sourceTitle)]:{malId:ctx.chosen.idMal,japanese:ctx.japanese,candidates:ctx.candidates,english:ctx.english||saved?.english||'',malQuery:ctx.malQuery||saved?.malQuery||''}});
      if(!ctx.english&&saved?.english)ctx.english=saved.english;
      ctx.status='스킵 구간 조회 중';await publish(id,ctx);
      const result=await WVApi.skipTimes(ctx.chosen.idMal,ctx.metadata.episode,ctx.duration);
      if(!current(id,ctx))return;
      ctx.intervals=WVCore.intervals(result.results,ctx.duration);
      ctx.warning=[resolved.warning,result.warning].filter(Boolean).join('\n');
      ctx.status=ctx.intervals.length?'스킵 준비 완료':result.found?'현재 영상 범위에 적용할 스킵 구간이 없습니다.':result.incomplete?'스킵 정보 없음 (일부 보조 조회 미완료)':'스킵 정보 없음';
      await publish(id,ctx);
    }catch(e){if(current(id,ctx)){ctx.status=ctx.status==='스킵 구간 조회 중'?'스킵 조회 실패':'작품 조회 실패';ctx.error=e.message;ctx.intervals=[];await publish(id,ctx);}}
  }
  function reset(id){contexts.delete(id);}
  async function report(id,sender,r){
    const selected=pick(id);
    if(!selected || selected[0]!==sender.frameId || r.duration<60 || !r.mediaId)return {selected:false};
    let ctx=contexts.get(id);
    const key=[sender.tab.url,sender.documentId,r.mediaId,Math.round(r.duration*10)].join('|');
    if(!ctx || ctx.key!==key){
      ctx={key,pageURL:sender.tab.url,doc:sender.documentId,frameId:sender.frameId,mediaId:r.mediaId,duration:r.duration,status:'작품 조회 중',intervals:[]};
      contexts.set(id,ctx);
      // Invalidate every frame before sending a newly resolved interval set.
      await tellFrames(id,{type:'WVX_CLEAR'});
      refresh(id,ctx);
    }
    const state=await stateFor(id);
    return {selected:true,mediaId:ctx.mediaId,intervals:ctx.intervals,pageURL:ctx.pageURL,suspended:!!state?.suspended};
  }
  async function handle(m,sender){
    const id=sender.tab.id,origin=originOf(sender.tab.url);
    if(sender.frameId!==0)return {ok:false,error:'메인 페이지에서만 설정할 수 있습니다.'};
    if(m.type==='WVX_PROFILE_GET')return {ok:true,profile:await get(profileKey(origin))||{}};
    if(m.type==='WVX_PROFILE_SAVE'){
      if(!['next','prev','title','episode'].includes(m.kind)||typeof m.selector!=='string'||m.selector.length>1500)return {ok:false};
      const profile=await get(profileKey(origin))||{};profile[m.kind]={selector:m.selector};
      await chrome.storage.local.set({[profileKey(origin)]:profile});reset(id);return {ok:true};
    }
    if(m.type==='WVX_PROFILE_DELETE'){
      const profile=await get(profileKey(origin))||{};
      if(m.kind==='all')await chrome.storage.local.remove(profileKey(origin));
      else {delete profile[m.kind];await chrome.storage.local.set({[profileKey(origin)]:profile});}
      reset(id);return {ok:true};
    }
    if(m.type==='WVX_SUSPEND'){
      const state=await stateFor(id)||{enabled:false,origin};
      state.suspended=!!m.value;await saveState(id,state);
      await tellFrames(id,{type:'WVX_SUSPENDED',value:state.suspended});return {ok:true};
    }
    if(m.type==='WVX_SET_AUTO'){
      if(!['op','ed'].includes(m.kind))return {ok:false};
      const prefs=await updatePrefs({[m.kind==='op'?'autoOP':'autoED']:!!m.value});
      return {ok:true,...prefs};
    }
    if(m.type==='WVX_SET_SPEED_MAX'){
      const value=Number(m.value);
      if(!validSpeed(value,16))return {ok:false,error:'최대 배속은 1~16 사이에서 0.05 간격으로 지정하세요.'};
      const prefs=await prefsFor();
      await updatePrefs({speedMax:value,speed:Math.min(prefs.speed,value)});return {ok:true};
    }
    if(m.type==='WVX_STATUS_GET')return {ok:true,...publicStatus(contexts.get(id))};
    if(m.type==='WVX_RETRY'||m.type==='WVX_CHOOSE'){
      const old=contexts.get(id);
      if(!old)return {ok:false,error:'본편 영상이 로드된 뒤 다시 시도하세요.'};
      const title=WVCore.normalize(m.title||old.metadata.title),episode=Number(m.episode||old.metadata.episode);
      if(!title||!Number.isFinite(episode)||episode<=0)return {ok:false,error:'제목과 화수를 확인하세요.'};
      const selected=Number(m.malId)||0;
      if(selected && (!Number.isSafeInteger(selected)||selected<1))return {ok:false};
      const ctx={...old,override:{title,episode,japanese:WVCore.normalize(m.japanese)},selectedMalId:selected,error:'',intervals:[]};
      if(!selected)Object.assign(ctx,{chosen:null,candidates:[],english:'',malQuery:'',warning:''});
      if(selected)await chrome.storage.local.set({[mappingKey(origin,old.sourceTitle)]:{malId:selected,japanese:ctx.override.japanese,candidates:old.candidates||[],english:old.english||'',malQuery:old.malQuery||''}});
      contexts.set(id,ctx);refresh(id,ctx);return {ok:true};
    }
    return {ok:false};
  }
  const menus=[['next','다음화 버튼 연결'],['prev','이전화 버튼 연결'],['title','제목 연결'],['episode','화수 연결'],['manage','이 사이트 연결 관리'],['speed','최대 배속 설정']];
  async function installMenus(){
    await chrome.contextMenus.removeAll();
    for(const [kind,title] of menus)chrome.contextMenus.create({id:'wvx:'+kind,title,contexts:['action']});
  }
  chrome.runtime.onInstalled.addListener(()=>installMenus().catch(console.warn));
  chrome.runtime.onStartup.addListener(()=>installMenus().catch(console.warn));
  chrome.contextMenus.onClicked.addListener((info,tab)=>{
    if(!info.menuItemId.startsWith('wvx:')||!/^https?:/.test(tab?.url||''))return;
    dispatch(tab.id,{type:'WVX_MENU',kind:info.menuItemId.slice(4)},{frameId:0}).catch(()=>{
      chrome.action.setBadgeText({tabId:tab.id,text:'↻'}).catch(()=>{});
      chrome.action.setTitle({tabId:tab.id,title:'페이지를 새로고침한 뒤 요소 연결을 사용하세요.'}).catch(()=>{});
    });
  });
  globalThis.WVExtra={handle,report,reset};
})();
