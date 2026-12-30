(()=>{
'use strict';
if(globalThis.__wvfs_v6__)return;
globalThis.__wvfs_v6__=true;
const TOP=window===window.top;
let enabled=false,controller=null,observer=null,timer=null,rate=1.5;
let suspended=false,webFull=true,autoOP=false,autoED=false,speedMax=2;
let siteOrigin='',ohliFull=true;
const ohliFrameStyles=new Map();let ohliFrameVideo=null;
function isOhliPage(){return globalThis.WVCore?.isOhli(siteOrigin||location.href)===true;}
function restoreOhliFrame(){
  for(const [el,style] of [...ohliFrameStyles].reverse()){
    if(style===null)el.removeAttribute('style');else el.setAttribute('style',style);
  }
  ohliFrameStyles.clear();ohliFrameVideo=null;
}
function fitOhliFrame(){
  if(TOP)return;
  const video=bestVideo();
  if(!enabled||suspended||!ohliFull||!isOhliPage()||!video||!(video.duration>=60)){
    if(ohliFrameStyles.size)restoreOhliFrame();return;
  }
  if(ohliFrameVideo!==video){restoreOhliFrame();ohliFrameVideo=video;}
  const set=(el,key,value)=>{
    if(!ohliFrameStyles.has(el))ohliFrameStyles.set(el,el.getAttribute('style'));
    if(el.style.getPropertyValue(key)!==value||el.style.getPropertyPriority(key)!=='important')el.style.setProperty(key,value,'important');
  };
  // Keep the native player and controls in place; size their existing ancestor chain.
  for(let el=video;el;el=el.parentElement){
    for(const [key,value] of Object.entries({width:'100%',height:el===document.documentElement?'100dvh':'100%',
      'min-height':'0','max-height':'none','max-width':'none','aspect-ratio':'auto',margin:'0',
      'padding-top':'0','padding-bottom':'0','box-sizing':'border-box'}))set(el,key,value);
    if(el!==video){set(el,'overflow','visible');set(el,'transform','none');set(el,'contain','none');}
  }
  set(video,'object-fit','contain');set(document.documentElement,'overflow','hidden');
  if(document.body)set(document.body,'overflow','hidden');
}
let disposed=false;
const mediaIDs=new WeakMap();let mediaSerial=0;
function mediaId(v){if(!v)return '';if(!mediaIDs.has(v))mediaIDs.set(v,++mediaSerial);return mediaIDs.get(v)+':'+(v.currentSrc||v.src||'');}
const watched=new WeakSet();
const playbackSeen=new WeakSet();
const attemptedAutoPlay=new WeakSet();
const autoPlayRunning=new WeakSet();
const noAutoplay=new WeakSet();
const audioInitialized=new WeakSet(),audioApplying=new WeakSet(),audioFallback=new WeakSet();
const soundAutoTried=new WeakSet();
let audioPreference={muted:false,volume:1},audioOrigin='',audioReady=false,lastAudioGesture=0,soundButton=null;
const iframePermissions=new Map();
function playerPermissions(){
  if(!TOP)return;
  if(!enabled||!isOhliPage()){
    for(const [frame,allow] of iframePermissions){if(allow===null)frame.removeAttribute('allow');else frame.setAttribute('allow',allow);}
    iframePermissions.clear();return;
  }
  for(const frame of document.querySelectorAll('.play-box iframe#video, .anime-reader iframe, .view-content iframe')){
    if(!/(?:google_ads|adsbygoogle|doubleclick)/i.test((frame.id||'')+' '+frame.src)){
    if(!iframePermissions.has(frame))iframePermissions.set(frame,frame.getAttribute('allow'));
    const directives=(frame.getAttribute('allow')||'').split(';').map(s=>s.trim()).filter(s=>s&&!/^autoplay(?:\s|$)/i.test(s));
    const allow=[...directives,'autoplay *'].join('; ');
    if(frame.getAttribute('allow')!==allow)frame.setAttribute('allow',allow);
    }
  }
}
function restoreAudio(v,force=false){
  if(!audioReady||!isOhliPage()||!v||v.duration<60||(!force&&audioInitialized.has(v)))return;
  audioInitialized.add(v);audioApplying.add(v);
  v.volume=audioPreference.volume;v.muted=audioPreference.muted;
  setTimeout(()=>audioApplying.delete(v),0);
}
function showSoundButton(v){
  if(soundButton||audioPreference.muted)return;
  soundButton=document.createElement('button');soundButton.textContent='소리 켜고 재생';
  Object.assign(soundButton.style,{position:'fixed',right:'48px',bottom:'160px',zIndex:'2147483647',
    background:'#273348',color:'white',border:'1px solid #ffffff80',borderRadius:'8px',padding:'12px 18px',font:'600 15px system-ui',cursor:'pointer'});
  const button=soundButton;
  const activate=async()=>{
    if(!enabled||suspended||!v.isConnected||v!==bestVideo()||audioPreference.muted)return;
    audioFallback.delete(v);noAutoplay.delete(v);restoreAudio(v,true);
    try{
      await v.play();button.remove();if(soundButton===button)soundButton=null;
    }catch{
      // A synthetic click does not grant user activation. Keep playback going
      // muted if Chrome still blocks audio, and leave the real-click action available.
      audioFallback.add(v);v.muted=true;
      await v.play().catch(()=>{});
      if(button.isConnected)button.title='크롬이 소리 자동재생을 차단했습니다. 직접 눌러 소리를 켜세요.';
    }
  };
  button.onclick=activate;
  (document.fullscreenElement||document.body)?.appendChild(soundButton);
  if(!soundAutoTried.has(v)){
    soundAutoTried.add(v);
    setTimeout(()=>{if(button.isConnected&&soundButton===button)activate();},500);
  }
}
function audioGesture(event){
  lastAudioGesture=Date.now();
  if(!event.isTrusted||!enabled||suspended||audioPreference.muted)return;
  // A real input in the player frame grants activation in that frame. Do the
  // sound action synchronously in this task, before activation can expire.
  if(event.target?.closest?.('.jw-icon-volume,.jw-slider-volume,[aria-label*="Mute"],[aria-label*="Volume"],input,textarea,button'))return;
  const video=bestVideo();
  if(video&&audioFallback.has(video)&&soundButton)soundButton.click();
}
document.addEventListener('pointerdown',audioGesture,true);
document.addEventListener('keydown',audioGesture,true);
// Chrome의 소리 있는 autoplay가 막히면 무음 재생을 시도하고 상단 바에 안내한다.
async function tryAutoplay(v){
  if(!enabled||!v||!v.isConnected||!v.paused||v.ended||v.error||
     attemptedAutoPlay.has(v)||autoPlayRunning.has(v)||noAutoplay.has(v))return;
  // 로딩 중에 재생 시도를 소진하지 않도록 canplay / loadeddata 시점까지 대기.
  if(v.readyState<2 || (Number.isFinite(v.duration)&&v.duration>0&&v.duration<60))return;
  if(!Number.isFinite(v.duration) && areaOf(v)<4000)return;
  autoPlayRunning.add(v);
  try{
    speed(v);
    restoreAudio(v);
    try{
      await v.play();
      attemptedAutoPlay.add(v);
    }catch(e){
      if(disposed)return;
      if(e?.name!=='NotAllowedError'){
        // 별도 이유(아직 로딩, 재생소스 교체 등)라면 다음 scan에서 재시도.
        if(e?.name==='NotSupportedError')noAutoplay.add(v);
        return;
      }
      // 오디오 자동재생은 브라우저 정책에 따라 차단될 수 있음.
      // 음소거된 자동재생만 허용되면 영상을 끊기지 않게 재생한다.
      if(isOhliPage()&&!audioPreference.muted)audioFallback.add(v);
      v.muted=true;
      try{
        await v.play();
        attemptedAutoPlay.add(v);
        send({type:'WVFS_AUTOPLAY_MUTED'});
        if(audioFallback.has(v))showSoundButton(v);
      }catch(err){
        if(err?.name==='NotAllowedError')noAutoplay.add(v);
      }
    }
  }finally{
    autoPlayRunning.delete(v);
    report();
  }
}

function retireContext(){
  if(disposed)return;
  disposed=true;enabled=false;suspended=true;
  observer?.disconnect();observer=null;clearInterval(timer);timer=null;
  document.removeEventListener('pointerdown',audioGesture,true);
  document.removeEventListener('keydown',audioGesture,true);
  soundButton?.remove();soundButton=null;
  playerPermissions();restoreOhliFrame();
  controller?.destroy();controller=null;
  globalThis.WVFeature?.dispose();
}
async function extensionCall(call){
  if(disposed)return null;
  try{return await call();}
  catch(error){
    // Reloaded extensions can throw synchronously before returning a Promise.
    if(/Extension context invalidated/i.test(String(error?.message||error)))retireContext();
    return null;
  }
}
const send=msg=>extensionCall(()=>chrome.runtime.sendMessage(msg));
const onReady=fn=>{
  if(document.documentElement)fn();
  else document.addEventListener('DOMContentLoaded',fn,{once:true});
};
function allVideos(){
  const output=[];
  const queue=[document];
  let n=0;
  while(queue.length && n++<150){
    const root=queue.shift();
    try{
      output.push(...root.querySelectorAll('video'));
      for(const el of root.querySelectorAll('*'))if(el.shadowRoot)queue.push(el.shadowRoot);
    }catch{}
  }
  return [...new Set(output)].filter(v=>v.isConnected && !v.closest('.ad-showing,.video-ads,[data-ad],[id*="google_ads"],[class*="advertisement"]') && !/\/ads?\/|doubleclick|adservice/i.test(v.currentSrc||v.src||''));
}
function areaOf(v){
  try{
    const r=v.getBoundingClientRect();
    return Math.max(0,Math.min(innerWidth,r.right)-Math.max(0,r.left))*
           Math.max(0,Math.min(innerHeight,r.bottom)-Math.max(0,r.top));
  }catch{return 0;}
}
function rank(v){
  return (!v.paused&&!v.ended?1e7:0)+
    (Number.isFinite(v.duration)&&v.duration>=60?3e6:0)+
    Math.min(1e6,areaOf(v))+(v.currentTime>0?1e5:0);
}
function bestVideo(){
  return allVideos().sort((a,b)=>rank(b)-rank(a))[0]||null;
}
function speed(v){
  if(!v)return false;
  try{
    if(Math.abs(v.defaultPlaybackRate-rate)>.001)v.defaultPlaybackRate=rate;
    if(Math.abs(v.playbackRate-rate)>.001)v.playbackRate=rate;
    return Math.abs(v.playbackRate-rate)<.01;
  }catch{return false;}
}
function report(){
  if(!enabled)return;
  const list=allVideos(),v=bestVideo();
  const identity=mediaId(v);
  return send({type:'WVFS_REPORT',report:{
    videos:list.length, playing:v?!v.paused&&!v.ended:false,
    duration:v?.duration,currentTime:v?.currentTime,rate:v?.playbackRate,
    area:v?areaOf(v):0,mediaId:identity
  }}).then(res=>{if(identity===mediaId(bestVideo()))globalThis.WVFeature?.applyReport(res?.ani);return res;});
}
function listen(v){
  if(watched.has(v))return;
  watched.add(v);
  v.addEventListener('timeupdate',()=>globalThis.WVFeature?.tick());
  v.addEventListener('seeking',()=>globalThis.WVFeature?.tick());
  v.addEventListener('emptied',()=>{mediaIDs.delete(v);playbackSeen.delete(v);attemptedAutoPlay.delete(v);audioInitialized.delete(v);audioFallback.delete(v);soundAutoTried.delete(v);lastAudioGesture=0;soundButton?.remove();soundButton=null;globalThis.WVFeature?.clear();});
  v.addEventListener('volumechange',()=>{
    if(!enabled||!isOhliPage()||v!==bestVideo()||!(v.duration>=60))return;
    if(audioApplying.has(v)){
      if(!audioFallback.has(v)&&(v.muted!==audioPreference.muted||Math.abs(v.volume-audioPreference.volume)>.001))restoreAudio(v,true);
      return;
    }
    if(Date.now()-lastAudioGesture>3000){
      if(!audioFallback.has(v)&&(v.muted!==audioPreference.muted||Math.abs(v.volume-audioPreference.volume)>.001))restoreAudio(v,true);
      return;
    }
    // Only remember a user's control interaction, never the autoplay fallback's muted state.
    if(audioFallback.has(v)&&v.muted)return;
    audioPreference={muted:v.muted,volume:v.volume};
    extensionCall(()=>chrome.storage.local.set({['wvfs_audio:'+siteOrigin]:audioPreference}));
    if(!v.muted){audioFallback.delete(v);soundButton?.remove();soundButton=null;}
  });
  const onChange=type=>{
    if(!enabled)return;
    if(!v.paused&&!v.ended){playbackSeen.add(v);attemptedAutoPlay.add(v);}
    speed(v);report();
    if(type!=='emptied')restoreAudio(v);
  };
  ['play','playing','loadedmetadata','loadeddata','canplay','durationchange','seeking','seeked','emptied'].forEach(
    type=>v.addEventListener(type,()=>{onChange(type);if(type!=='seeking'&&type!=='seeked'&&type!=='emptied')tryAutoplay(v); }));
  v.addEventListener('ratechange',()=>{
    if(enabled && Math.abs(v.playbackRate-rate)>.01)
      setTimeout(()=>{if(enabled)speed(v);},90);
  });
  v.addEventListener('ended',()=>{
    if(!enabled||suspended||!v.ended||!playbackSeen.has(v))return;
    // 광고/짧은 클립은 제외. muted 상태에서도 완료 이벤트는 인정.
    if(!Number.isFinite(v.duration)||v.duration<60||v.currentTime<v.duration-5)return;
    report()?.then(()=>send({type:'WVFS_ENDED'}));
  });
}
function scan(){
  if(disposed||!document?.documentElement)return;
  const list=allVideos();
  playerPermissions();
  if(!enabled||suspended){soundButton?.remove();soundButton=null;}
  for(const v of list){
    listen(v);
    if(enabled){
      if(!v.paused&&!v.ended){playbackSeen.add(v);attemptedAutoPlay.add(v);}
      speed(v);
      restoreAudio(v);
      if(audioFallback.has(v)&&v.muted&&!suspended)showSoundButton(v);
      tryAutoplay(v);
    }
  }
  if(enabled)report();
  if(TOP)controller?.update();
  else fitOhliFrame();
  globalThis.WVFeature?.tick();
}
function settings(state){
  if(disposed)return;
  enabled=!!state?.enabled;
  if(state?.origin)siteOrigin=state.origin;
  if(typeof state?.ohliFull==='boolean')ohliFull=state.ohliFull;
  if(TOP&&isOhliPage())webFull=ohliFull;
  if(isOhliPage()&&siteOrigin!==audioOrigin){
    audioOrigin=siteOrigin;audioReady=false;
    const origin=siteOrigin;
    extensionCall(()=>chrome.storage.local.get('wvfs_audio:'+origin)).then(values=>{
      if(disposed||!values||siteOrigin!==origin)return;
      const saved=values['wvfs_audio:'+origin];
      if(saved&&typeof saved.muted==='boolean'&&Number.isFinite(saved.volume)&&saved.volume>=0&&saved.volume<=1)audioPreference=saved;
      else audioPreference={muted:false,volume:1};
      audioReady=true;onReady(scan);
    });
  }
  if(typeof state?.autoOP==='boolean')autoOP=state.autoOP;
  if(typeof state?.autoED==='boolean')autoED=state.autoED;
  if(typeof state?.suspended==='boolean')suspended=state.suspended;
  if(Number.isFinite(state?.speedMax)&&state.speedMax>=1&&state.speedMax<=16)speedMax=state.speedMax;
  const requested=Number(state?.speed);
  rate=Number.isFinite(requested)&&requested>=1&&requested<=speedMax ? Math.round(requested*20)/20 : Math.min(1.5,speedMax);
  onReady(()=>{
    if(disposed)return;
    scan();
    if(TOP){
      if(!controller)controller=makeControls();
      controller.sync();controller.update();
    }
    // Top frame monitors dynamic player/SPA changes even before first activation;
    // child iframe scripts only monitor their videos when enabled.
    if(!enabled && !TOP){
      observer?.disconnect();observer=null;
      clearInterval(timer);timer=null;
      return;
    }
    if(!observer){
      observer=new MutationObserver(()=>scan());
      observer.observe(document.documentElement,{childList:true,subtree:true});
    }
    if(!timer)timer=setInterval(scan,1700);
  });
}
function rewind5(){
  const v=bestVideo();
  if(!v)return {ok:false,error:'현재 프레임에서 HTML5 동영상을 찾지 못했습니다.'};
  try{
    const start=v.seekable.length?v.seekable.start(0):0;
    const destination=Math.max(0,start,v.currentTime-5);
    if(destination>=v.currentTime-.05)return {ok:false,error:'영상의 시작 부분입니다.'};
    v.currentTime=destination;
    setTimeout(report,150);
    return {ok:true,message:'5초 뒤로 이동 완료'};
  }catch{return {ok:false,error:'이 영상은 현재 위치 이동을 허용하지 않습니다.'};}
}
function skip(){
  const v=bestVideo();
  if(!v)return {ok:false,error:'현재 프레임에서 HTML5 동영상을 찾지 못했습니다.'};
  try{
    let end=Number.isFinite(v.duration)?v.duration:Infinity;
    if(v.seekable.length)end=Math.min(end,v.seekable.end(v.seekable.length-1));
    if(!Number.isFinite(end))return {ok:false,error:'건너뛸 수 있는 재생 범위를 알 수 없습니다.'};
    const dest=Math.min(v.currentTime+85,Math.max(0,end-.15));
    if(dest<=v.currentTime+.05)return {ok:false,error:'영상의 끝입니다.'};
    v.currentTime=dest;
    setTimeout(report,150);
    return {ok:true,message:'85초 건너뛰기 완료'};
  }catch{return {ok:false,error:'이 영상은 현재 위치 이동을 허용하지 않습니다.'};}
}
function nativeLink(direction){
  const siteReady=location.hostname==='kf.carsstore365.com' &&
    /\/watch\/?$/.test(location.pathname) && !!document.getElementById('player-area');
  const selector=direction===-1?'a.nav-button.prev-ep[href]':'a.nav-button.next-ep[href]';
  const link=siteReady?document.querySelector('#player-area '+selector):null;
  return {ok:true,siteReady,href:link?.href||null};
}
function nativeNavigate(direction,expected){
  const {href}=nativeLink(direction);
  if(!href||href!==expected)return {ok:false,error:'회차 링크가 변경되었습니다.'};
  const link=document.querySelector('#player-area '+
    (direction===-1?'a.nav-button.prev-ep[href]':'a.nav-button.next-ep[href]'));
  if(!link)return {ok:false};
  link.click();
  return {ok:true,url:href};
}
function makeControls(){
  const saved=new Map();
  let target=null,anchor=null,toastTimer=null,speedSaveTimer=null;
  let layer=null,previousScroll=null;
  function keep(el){if(el&&!saved.has(el))saved.set(el,el.getAttribute('style'));}
  function set(el,k,v){keep(el);el.style.setProperty(k,v,'important');}
  function restore(){
    if(layer){
      const {el,popover,wasOpen}=layer;
      try{if(!wasOpen&&el.matches(':popover-open'))el.hidePopover();}catch{}
      if(popover===null)el.removeAttribute('popover');else el.setAttribute('popover',popover);
      layer=null;
    }
    for(const [el,style] of [...saved].reverse()){
      if(style===null)el.removeAttribute('style');
      else el.setAttribute('style',style);
    }
    saved.clear();target=null;
    if(previousScroll){const scroll=previousScroll;previousScroll=null;window.scrollTo(scroll.x,scroll.y);}
  }
  function visible(el){
    const st=getComputedStyle(el);
    if(st.display==='none'||st.visibility==='hidden')return 0;
    const r=el.getBoundingClientRect();
    return Math.max(0,Math.min(innerWidth,r.right)-Math.max(0,r.left))*
           Math.max(0,Math.min(innerHeight,r.bottom)-Math.max(0,r.top));
  }
  function pick(){
    if(isOhliPage()){
      // On the next episode the player starts below the viewport. Visibility-based
      // ranking would never select it, so use Ohli's actual authored player element.
      // 구형(.play-box iframe#video)과 신형(.anime-reader iframe) 마크업을 모두 지원.
      const frame=document.querySelector('.play-box iframe#video') ||
        document.querySelector('.anime-reader iframe') ||
        document.querySelector('.view-content iframe');
      if(frame&&getComputedStyle(frame).display!=='none')
        return frame.closest('.play-box, .anime-reader, .view-content') || frame.parentElement;
    }
    const site=document.querySelector('#player-area .video-wrapper:has(iframe#video-player-iframe)');
    if(site&&visible(site)>4000)return site;
    const video=bestVideo();
    if(video&&visible(video)>4000)return video.closest('.html5-video-player,.jwplayer,.video-js,.plyr,.dplayer,.art-video-player')||video.parentElement;
    return [...document.querySelectorAll('iframe')]
      .filter(el=>visible(el)>4000 && !/adsbygoogle|google_ads/i.test(el.id||''))
      .map(el=>({el,weight:visible(el)*(/player|embed|video|stream|play\.php/i.test(el.src)?3:1)}))
      .sort((a,b)=>b.weight-a.weight)[0]?.el?.parentElement||null;
  }
  function expand(el){
    previousScroll={x:scrollX,y:scrollY};
    set(document.documentElement,'overflow','hidden');
    if(document.body)set(document.body,'overflow','hidden');
    // Promote the existing player to the browser's top layer without reparenting
    // it. Reparenting a live iframe reloads its document and interrupts playback.
    const canLayer=typeof el.showPopover==='function'&&el!==document.body&&el!==document.documentElement;
    if(canLayer){
      const popover=el.getAttribute('popover'),wasOpen=el.matches(':popover-open');
      el.setAttribute('popover','manual');
      layer={el,popover,wasOpen};
    }
    // Older browsers keep the legacy layout; current Chrome uses the top layer.
    if(!canLayer)for(let p=el.parentElement;p&&p!==document.body&&p!==document.documentElement;p=p.parentElement){
      ['transform','filter','perspective','contain','clip-path'].forEach(k=>set(p,k,'none'));
      // content-visibility:auto and will-change can establish a fixed-position
      // containing block even when computed contain/transform report "none".
      set(p,'content-visibility','visible');
      set(p,'will-change','auto');
      set(p,'overflow','visible');
      if(getComputedStyle(p).position==='static')set(p,'position','relative');
      set(p,'z-index','2147483644');
    }
    target=el;
    for(const [key,val] of Object.entries({
      position:'fixed',inset:'0',width:'100vw',height:'100dvh',
      'min-width':'0','min-height':'0','max-width':'none','max-height':'none',
      margin:'0',padding:'0','padding-bottom':'0',border:'0','border-radius':'0',
      transform:'none','aspect-ratio':'auto',background:'black','z-index':'2147483646',
      display:'block',visibility:'visible',opacity:'1','box-sizing':'border-box',overflow:'hidden',
      'position-anchor':'none'
    }))set(el,key,val);
    if(isOhliPage()){
      // A full-size outer wrapper cannot override a fixed-height iframe inside it.
      // 신형 사이트의 iframe은 aspect-video(w-full)라 높이가 폭에 묶여 위쪽에 쏠린다. 강제 100%로 펴준다.
      const frames=[...el.querySelectorAll('iframe')].filter(f=>!/(?:google_ads|adsbygoogle|doubleclick)/i.test((f.id||'')+' '+f.src));
      const frame=frames.sort((a,b)=>visible(b)-visible(a))[0] || frames[0];
      const video=frame?null:bestVideo();
      const media=frame||video;
      if(media&&el.contains(media)){
        for(let node=media;node&&node!==el;node=node.parentElement){
          for(const [key,value] of Object.entries({width:'100%',height:'100%',
            'min-height':'0','max-height':'none','max-width':'none',margin:'0',padding:'0',
            'padding-bottom':'0','aspect-ratio':'auto','box-sizing':'border-box'}))set(node,key,value);
          if(node!==media)set(node,'position','relative');
        }
        if(frame){set(frame,'position','absolute');set(frame,'inset','0');set(frame,'border','0');set(frame,'display','block');}
        if(video)set(video,'object-fit','contain');
      }
    }
    if(layer&&!el.matches(':popover-open'))el.showPopover();
    dispatchEvent(new Event('resize'));
  }
  function update(){
    // Only the Chrome extension icon activates the UI.
    if(!enabled||suspended){
      if(target)restore();
      root.remove();anchor=null;
      return;
    }
    const el=pick();
    if(!el){if(target)restore();root.remove();anchor=null;return;}
    // The site replaces .video-wrapper on SPA episode transitions.
    if(el!==anchor||!root.isConnected){
      if(target)restore();
      anchor=el;
      if(webFull)expand(el);
      el.appendChild(root);
    }else if(webFull&&target!==el){
      if(target)restore();
      expand(el);
    }
    if(!webFull&&target)restore();
    if(webFull&&layer&&el.isConnected&&!el.matches(':popover-open'))el.showPopover();
    root.style.setProperty('position',webFull?'absolute':'fixed','important');
  }
  const root=document.createElement('div');
  root.id='wvfs-v6-bar';
  // Player styles can stretch every child div over the iframe, even a shadow host.
  root.style.cssText=`
    inset:8px 8px auto auto!important;z-index:2147483647!important;
    width:max-content!important;max-width:min(680px,95vw,100% - 16px)!important;
    height:auto!important;min-width:0!important;min-height:0!important;
    margin:0!important;padding:0!important;border:0!important;transform:none!important;
    aspect-ratio:auto!important;pointer-events:none!important;color-scheme:dark;
  `;
  const shadow=root.attachShadow({mode:'closed'});
  shadow.innerHTML=`<style>
    :host{all:initial;font-family:system-ui,-apple-system,sans-serif;color:white}
    .bar{display:flex;flex-wrap:wrap;gap:6px;justify-content:flex-end;align-items:center;
      max-width:min(95vw,680px);padding:0;background:transparent;border:0;
      border-radius:0;box-shadow:none}
    .bar button,.speed{pointer-events:auto}
    .bar button{box-sizing:border-box;cursor:pointer;border-radius:8px;color:#fff;
      background:#273348;border:0;height:36px;font:12px system-ui,sans-serif;
      padding:0 10px;white-space:nowrap}
    button:hover{background:#354662!important}button:focus-visible,input:focus-visible{outline:2px solid #a5d8ff}
    .speed{box-sizing:border-box;display:flex;gap:8px;align-items:center;height:36px;
      background:#283348;border:0;border-radius:8px;padding:0 9px;
      font:12px system-ui,sans-serif;white-space:nowrap}
    #speed{width:142px;cursor:pointer;accent-color:#72cbff}
    #speed-value{font:700 13px system-ui,sans-serif;min-width:43px;text-align:right}
    #msg{display:none;position:absolute;right:0;top:100%;margin-top:5px;
      min-width:180px;max-width:min(90vw,440px);width:max-content;white-space:pre-wrap;
      line-height:1.45;word-break:break-word;color:white;background:#111827f7;
      border:1px solid #8791a7;border-radius:8px;box-shadow:0 4px 15px #000a;
      padding:11px;font:12px system-ui,sans-serif}
  </style>
  <div class="bar">
    <button id="rewind">⏪ -5초</button>
    <button id="skip">⏩ 85초</button>
    <button id="prev">⏮ 이전 화</button>
    <button id="next">⏭ 다음 화</button>
    <button id="auto-op" aria-pressed="false">OP 자동스킵 OFF</button>
    <button id="auto-ed" aria-pressed="false">ED 자동스킵 OFF</button>
    <button id="anime-status">작품 연결</button>
    <button id="web-full">일반 화면</button>
    <label class="speed" for="speed">배속 <input id="speed" type="range" min="1" max="2" step="0.05" value="1.5" aria-label="재생속도 1배에서 2배, 0.05 간격"><output id="speed-value">1.50×</output></label>
    <button id="close">닫기</button>
  </div><div id="msg" role="status"></div>`;
  const $=id=>shadow.getElementById(id);
  for(const kind of ['op','ed'])$('auto-'+kind).onclick=async()=>{
    const r=await send({type:'WVX_SET_AUTO',kind,value:!(kind==='op'?autoOP:autoED)});
    if(!r?.ok)toast(r?.error||'자동스킵 설정을 저장하지 못했습니다.');
  };
  $('anime-status').onclick=()=>globalThis.WVFeature?.manage();
  $('web-full').onclick=()=>{
    webFull=!webFull;$('web-full').textContent=webFull?'일반 화면':'웹 전체화면';update();
    if(isOhliPage())send({type:'WVFS_OHLI_FULL',value:webFull});
  };
  function toast(message,duration=5200){
    const el=$('msg');el.textContent=message;el.style.display='block';
    clearTimeout(toastTimer);toastTimer=setTimeout(()=>el.style.display='none',duration);
  }
  $('rewind').onclick=async()=>{
    const r=await send({type:'WVFS_COMMAND',command:'rewind5'});
    if(!r?.ok)toast(r?.error||'5초 뒤로 이동하지 못했습니다.');
  };
  $('skip').onclick=async()=>{
    const r=await send({type:'WVFS_COMMAND',command:'skip'});
    if(!r?.ok)toast(r?.error||'85초 이동에 실패했습니다.');
  };
  $('close').onclick=()=>send({type:'WVFS_TOGGLE'});
  $('prev').onclick=async()=>{
    const r=await send({type:'WVFS_PREV'});
    if(!r?.ok)toast(r?.error||'이전 화로 이동하지 못했습니다.');
  };
  $('next').onclick=async()=>{
    const r=await send({type:'WVFS_NEXT'});
    if(!r?.ok)toast(r?.error||'다음 화로 이동하지 못했습니다.');
  };
  $('speed').oninput=()=>{
    const value=Math.round(Number($('speed').value)*20)/20;
    $('speed-value').textContent=value.toFixed(2)+'×';
    clearTimeout(speedSaveTimer);
    speedSaveTimer=setTimeout(()=>send({type:'WVFS_SET_SPEED',value}).then(r=>{
      if(!r?.ok)toast(r?.error||'배속을 저장하지 못했습니다.');
    }),90);
  };
  $('speed').onchange=()=>{
    clearTimeout(speedSaveTimer);
    const value=Math.round(Number($('speed').value)*20)/20;
    send({type:'WVFS_SET_SPEED',value}).then(r=>{
      if(!r?.ok)toast(r?.error||'배속을 저장하지 못했습니다.');
    });
  };
  function keydown(ev){
    if(enabled&&!suspended&&ev.key==='Escape'&&!ev.defaultPrevented){
      ev.preventDefault();ev.stopImmediatePropagation();send({type:'WVFS_TOGGLE'});
    }
  }
  document.addEventListener('keydown',keydown,true);
  function sync(){
    $('web-full').textContent=webFull?'일반 화면':'웹 전체화면';
    $('speed').max=String(speedMax);
    $('speed').setAttribute('aria-label',`재생속도 1배에서 ${speedMax}배, 0.05 간격`);
    for(const [kind,value] of [['op',autoOP],['ed',autoED]]){
      $('auto-'+kind).textContent=kind.toUpperCase()+' 자동스킵 '+(value?'ON':'OFF');
      $('auto-'+kind).setAttribute('aria-pressed',String(value));
      $('auto-'+kind).style.background=value?'#22634e':'';
    }
    if(shadow.activeElement!==$('speed'))$('speed').value=String(rate);
    $('speed-value').textContent=rate.toFixed(2)+'×';
  }
  function noticeMuted(){
    toast('크롬이 소리 있는 자동재생을 차단하여 음소거 재생했습니다. 소리는 영상 플레이어에서 켜 주세요.',10000);
  }
  function destroy(){
    clearTimeout(toastTimer);clearTimeout(speedSaveTimer);
    document.removeEventListener('keydown',keydown,true);restore();root.remove();
  }
  return {update,sync,noticeMuted,toast,destroy,status:text=>{$('anime-status').textContent=text||'작품 연결';}};
}
chrome.runtime.onMessage.addListener((m,sender,respond)=>{
  if(disposed)return;
  if(m?.type==='WVFS_SETTINGS'){settings(m.state);respond({ok:true});}
  else if(m?.type==='WVFS_OHLI_LAYOUT'){
    ohliFull=!!m.value;if(!TOP)fitOhliFrame();respond({ok:true});
  }
  else if(m?.type==='WVFS_PROBE'){if(enabled)scan();respond({ok:true});}
  else if(m?.type==='WVFS_NATIVE_LINK'&&TOP){respond(nativeLink(m.direction));}
  else if(m?.type==='WVFS_NATIVE_NAVIGATE'&&TOP){respond(nativeNavigate(m.direction,m.url));}
  else if(m?.type==='WVFS_AUTOPLAY_NOTICE'&&TOP){controller?.noticeMuted();respond({ok:true});}
  else if(m?.type==='WVFS_MEDIA_COMMAND'){
    if(!enabled){respond({ok:false,error:'비활성 상태입니다.'});return;}
    if(m.command==='skip')respond(skip());
    else if(m.command==='rewind5')respond(rewind5());
    else respond({ok:false});
  }
});
// Apply changed preferences to already-open tabs as well as newly opened episode pages.
chrome.storage.onChanged.addListener((changes,area)=>{
  if(disposed)return;
  if(area!=='local'||!changes.wvfs_v5_preferences?.newValue)return;
  const prefs=changes.wvfs_v5_preferences.newValue;
  settings({enabled,...prefs});
});
globalThis.WVRuntime={TOP,send,bestVideo,mediaId,report,
  get disposed(){return disposed;},
  get speedMax(){return speedMax;},
  get enabled(){return enabled;},get suspended(){return suspended;},get autoOP(){return autoOP;},get autoED(){return autoED;},
  get controller(){return controller;},
  suspend(value){if(disposed)return;suspended=!!value;controller?.update();if(!TOP)fitOhliFrame();globalThis.WVFeature?.tick();},
  toast(message){controller?.toast(message);},
};
window.addEventListener('pagehide',()=>{disposed=true;observer?.disconnect();clearInterval(timer);});
send({type:'WVFS_READY'}).then(res=>{if(res?.state)settings(res.state);else if(TOP)settings({enabled:false});});
})();
