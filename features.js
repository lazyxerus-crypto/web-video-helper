(() => {
  'use strict';
  const R=globalThis.WVRuntime,C=globalThis.WVCore;
  if(!R)return;
  let profile={},status={status:'영상 접근 불가',metadata:{}},panel=null,picker=null;
  let featureTimer=null;
  let media=null,identity='',data=null,consumed=new Set(),skipRoot=null,skipShadow=null,selectionPending=false,previousFullscreen=null;
  const labels={next:'다음화 버튼',prev:'이전화 버튼',title:'제목',episode:'화수'};
  const ready=fn=>document.documentElement?fn():document.addEventListener('DOMContentLoaded',fn,{once:true});
  const element=(tag,text)=>{const el=document.createElement(tag);if(text!==undefined)el.textContent=text;return el;};
  const setHidden=(el,value)=>{if(el.hidden!==value)el.hidden=value;};
  function clear(){data=null;consumed=new Set();if(skipRoot){skipRoot.style.display='none';try{skipRoot.hidePopover();}catch{}}}
  function applyReport(result){
    if(R.disposed)return;
    if(!result?.selected){clear();return;}
    if(result.mediaId!==R.mediaId(R.bestVideo()))return;
    if(identity!==result.mediaId||media!==R.bestVideo()){clear();identity=result.mediaId;media=R.bestVideo();}
    data=result;tick();
  }
  function skipInterval(part){
    const v=R.bestVideo();
    if(!v||R.suspended||!R.enabled||data?.mediaId!==R.mediaId(v))return;
    if(v.seekable.length && !Array.from({length:v.seekable.length},(_,i)=>[v.seekable.start(i),v.seekable.end(i)])
      .some(([a,b])=>part.end>=a&&part.end<=b+.05)){R.toast('아직 해당 구간 끝으로 이동할 수 없습니다.');return;}
    try{
      consumed.add(part.type);
      v.currentTime=part.end;
      tick();
    }catch{consumed.delete(part.type);R.toast('이 영상은 현재 위치 이동을 허용하지 않습니다.');}
  }
  function ensureSkipRoot(){
    if(skipRoot)return;
    skipRoot=element('div');skipRoot.id='wvfs-aniskip';skipRoot.setAttribute('popover','manual');
    Object.assign(skipRoot.style,{position:'fixed',inset:'auto',margin:'0',padding:'0',border:'0',background:'transparent',overflow:'visible',width:'max-content',height:'max-content',zIndex:'2147483647',display:'none'});
    skipShadow=skipRoot.attachShadow({mode:'closed'});
    skipShadow.innerHTML='<style>:host{color-scheme:dark} .buttons{display:flex;gap:12px}button{font:600 16px system-ui,sans-serif;color:#fff;background:rgba(20,20,24,.85);border:1px solid #ffffff65;border-radius:7px;min-height:48px;padding:12px 22px;cursor:pointer;box-shadow:0 3px 12px #0005}button:hover{background:#38383eea}button:focus-visible{outline:3px solid white;outline-offset:3px}[hidden]{display:none!important}@media(max-width:600px){button{font-size:14px;min-height:44px;padding:10px 16px}}</style><div class="buttons"><button id="op" hidden>오프닝 스킵</button><button id="ed" hidden>엔딩 스킵</button></div>';
    for(const kind of ['op','ed'])skipShadow.getElementById(kind).onclick=()=>{
      const part=data?.intervals?.find(p=>p.type===kind);if(part)skipInterval(part);
    };
  }
  function tick(){
    if(R.disposed)return;
    const v=R.bestVideo(),newId=R.mediaId(v);
    if(v!==media||newId!==identity){clear();media=v;identity=newId;}
    if(!v||!R.enabled||R.suspended||!data||data.mediaId!==newId||v.ended||v.error){if(skipRoot){skipRoot.style.display='none';try{skipRoot.hidePopover();}catch{}}return;}
    ensureSkipRoot();let visible=false;
    for(const kind of ['op','ed']){
      const part=data.intervals?.find(p=>p.type===kind);
      const decision=C.skipDecision(part,v.currentTime,kind==='op'?R.autoOP:R.autoED,consumed.has(kind));
      if(decision==='auto'&&!v.seeking){skipInterval(part);return;}
      const show=decision==='manual';setHidden(skipShadow.getElementById(kind),!show);visible=visible||show;
    }
    if(!visible){skipRoot.style.display='none';try{skipRoot.hidePopover();}catch{}return;}
    const fs=document.fullscreenElement;
    const parent=fs&&fs.tagName!=='VIDEO'?fs:document.body;
    if(!parent)return;
    if(skipRoot.parentElement!==parent)parent.appendChild(skipRoot);
    const rect=v.getBoundingClientRect(),small=rect.width<600;
    const right=Math.max(12,innerWidth-rect.right+(small?24:48));
    const bottom=Math.max(12,innerHeight-rect.bottom+(small?72:96));
    // Avoid buttons outside the viewport if the video is scrolled away or tiny.
    if(rect.bottom<=0||rect.top>=innerHeight||rect.width<140||rect.height<130){skipRoot.style.display='none';try{skipRoot.hidePopover();}catch{}return;}
    skipRoot.style.right=right+'px';skipRoot.style.bottom=bottom+'px';skipRoot.style.display='block';
    try{if(!skipRoot.matches(':popover-open'))skipRoot.showPopover();}catch{}
  }
  function queryRule(kind){
    const rule=profile[kind];if(!rule)return null;
    try{
      const matches=[...document.querySelectorAll(rule.selector)];
      if(matches.length!==1)throw new Error();
      return matches[0];
    }catch{throw new Error(labels[kind]+' 연결이 깨졌습니다. 우클릭 메뉴에서 다시 지정하세요.');}
  }
  function readNavigation(el){
    const anchor=el.closest('a[href]');
    const links=anchor?[anchor]:[...el.querySelectorAll('a[href]')];
    if(links.length>1)throw new Error('여러 링크가 선택됐습니다. 범위를 좁혀 주세요.');
    if(links.length===1){
      const href=links[0].href;
      if(!/^https?:/.test(href)||href===location.href)throw new Error('다른 회차로 이동하는 링크를 선택하세요.');
      return {href,el:links[0]};
    }
    const buttons=el.matches('button,[role="button"],input[type="button"]')?[el]:[...el.querySelectorAll('button,[role="button"],input[type="button"]')];
    if(buttons.length!==1)throw new Error('버튼 하나를 선택하세요.');
    if(buttons[0].disabled||buttons[0].getAttribute('aria-disabled')==='true')throw new Error('사용할 수 없는 회차 버튼입니다.');
    return {clickOnly:true,el:buttons[0]};
  }
  function adjacent(direction){
    const kind=direction===1?'next':'prev';
    try{
      let el=queryRule(kind);
      if(!el&&C.isOhli(location.href)){
        const want=direction===1?'다음화':'이전화';
        const rel=direction===1?'next':'prev';
        const byText=nodes=>[...nodes].find(a=>a.textContent.replace(/\s/g,'').includes(want));
        el=byText(document.querySelectorAll('.btn-warp a[href]'))
          // 신형(ani.ohli24.com): <div class="ep-nav"><a rel="prev|next">
          || document.querySelector('.ep-nav a[rel="'+rel+'"][href]')
          || byText(document.querySelectorAll('.ep-nav a[href]'))
          // 마크업이 바뀌어도 rel 또는 버튼 문구로 찾는다.
          || document.querySelector('a[rel="'+rel+'"][href]')
          || byText(document.querySelectorAll('.view-wrap a[href], .view-btn a[href], .view-content a[href]'))
          || [...document.querySelectorAll('a[href]')].find(a=>{
               const t=a.textContent.replace(/\s/g,'');
               return t.length<=12 && (t===want||t==='‹'+want||t===want+'›'||t==='‹'+want+'›');
             });
      }
      if(!el)return (profile[kind]||C.isOhli(location.href))?{handled:true,error:direction===1?'다음 화가 없습니다.':'이전 화가 없습니다.'}:{handled:false};
      return {handled:true,...readNavigation(el),el:undefined};
    }catch(e){return {handled:true,error:e.message};}
  }
  function metadata(){
    try {
      const parsed=C.isOhli(location.href)?C.fromURL(location.href):null;
      const titleEl=queryRule('title'),episodeEl=queryRule('episode');
      const heading=parsed||C.splitTitle(document.querySelector('h1,h2')?.textContent||document.title);
      const title=titleEl?C.splitTitle(titleEl.textContent).title:heading.title;
      const rawEpisode=episodeEl?C.normalize(episodeEl.textContent):'';
      const episode=episodeEl?(C.splitTitle(rawEpisode).episode??(/^\d+(?:\.\d+)?$/.test(rawEpisode)?Number(rawEpisode):null)):heading.episode;
      const items=[...document.querySelectorAll('li')];
      const originalTitle=C.isOhli(location.href)?C.normalize(items.find(li=>/^원제\s*:/.test(li.textContent.trim()))?.querySelector('span:nth-child(2)')?.textContent):'';
      const year=C.isOhli(location.href)?Number(items.find(li=>/^방영일\s*:/.test(li.textContent.trim()))?.textContent.match(/\b(20\d{2})\b/)?.[1])||null:null;
      return {title,episode,originalTitle,year};
    }catch(e){return {error:e.message};}
  }
  function stableSelector(el){
    const parts=[];let node=el;
    while(node&&node.nodeType===1&&node!==document.documentElement){
      if(node.id&&!/\d{5,}|wvfs/.test(node.id)){
        parts.unshift('#'+CSS.escape(node.id));break;
      }
      const tag=node.tagName.toLowerCase();
      const classes=[...node.classList].filter(c=>!/[0-9]{5,}|active|selected|hover|current/.test(c)).slice(0,2);
      let part=tag+classes.map(c=>'.'+CSS.escape(c)).join('');
      const siblings=[...(node.parentElement?.children||[])].filter(s=>s.tagName===node.tagName);
      if(siblings.length>1)part+=':nth-of-type('+(siblings.indexOf(node)+1)+')';
      parts.unshift(part);node=node.parentElement;
      const candidate=parts.join(' > ');
      if(document.querySelectorAll(candidate).length===1&&document.querySelector(candidate)===el)return candidate;
    }
    return parts.join(' > ');
  }
  async function reloadProfile(){const result=await R.send({type:'WVX_PROFILE_GET'});profile=result?.profile||{};}
  function overlay(){
    const root=element('div');root.id='wvfs-site-panel';
    Object.assign(root.style,{position:'fixed',inset:'0',zIndex:'2147483647'});
    const shadow=root.attachShadow({mode:'closed'});
    shadow.innerHTML='<style>:host{font:14px system-ui,sans-serif;color:#edf2fa;color-scheme:dark}.backdrop{position:fixed;inset:0;background:#0009}.card{position:fixed;right:24px;top:24px;box-sizing:border-box;width:min(460px,calc(100vw - 32px));max-height:calc(100dvh - 48px);overflow:auto;background:#172131;border:1px solid #64748b;border-radius:12px;padding:20px;box-shadow:0 12px 48px #0008}h2{font-size:18px;margin:0 0 14px}p{line-height:1.5;white-space:pre-wrap;overflow-wrap:anywhere}button,input{font:inherit}button{padding:9px 12px;border-radius:6px;border:1px solid #718096;background:#29394e;color:white;cursor:pointer;margin:4px 5px 4px 0}button:disabled{opacity:.45;cursor:default}button:focus-visible,input:focus-visible{outline:2px solid #9bdcff}input{box-sizing:border-box;width:100%;padding:8px;margin:5px 0 10px;border:1px solid #64748b;border-radius:5px;background:#0e1726;color:white}input[type=range]{padding:0}.candidate{display:flex;width:100%;gap:12px;align-items:center;text-align:left}.candidate img{width:48px;height:68px;object-fit:cover}.hint{color:#b9c7dc}.error{color:#ffb9b9}.outline{position:fixed;pointer-events:none;border:3px solid #77cfff;background:#77cfff22;box-sizing:border-box;z-index:1}.card{z-index:2}[hidden]{display:none!important}</style><div class="backdrop"></div><section class="card" role="dialog" aria-modal="true"></section>';
    document.body.appendChild(root);
    try{root.setAttribute('popover','manual');root.showPopover();}catch{}
    return {root,shadow,card:shadow.querySelector('.card')};
  }
  async function suspend(){
    selectionPending=true;
    previousFullscreen=document.fullscreenElement;
    if(previousFullscreen)await document.exitFullscreen().catch(()=>{});
    R.suspend(true);await R.send({type:'WVX_SUSPEND',value:true});
  }
  async function closePanel(){
    picker?.cleanup();picker=null;
    panel?.root.remove();panel=null;selectionPending=false;
    R.suspend(false);
    if(previousFullscreen?.isConnected){previousFullscreen.requestFullscreen?.().catch(()=>{});}previousFullscreen=null;
    await R.send({type:'WVX_SUSPEND',value:false});R.report();
  }
  function action(parent,label,fn){const b=element('button',label);b.type='button';b.onclick=fn;parent.appendChild(b);return b;}
  async function startPicker(kind){
    if(R.disposed)return;
    if(panel)await closePanel();await reloadProfile();await suspend();
    if(R.disposed)return;
    panel=overlay();const {card,shadow}=panel;
    shadow.querySelector('.backdrop').style.background='transparent';
    shadow.querySelector('.backdrop').style.pointerEvents='none';
    panel.root.style.pointerEvents='none';card.style.pointerEvents='auto';
    card.appendChild(element('h2',labels[kind]+' 연결'));
    card.appendChild(element('p','마우스를 올려 요소를 확인하고 클릭하세요. 슬라이더로 선택 범위를 넓히거나 좁힐 수 있습니다.'));
    const outline=element('div');outline.className='outline';shadow.appendChild(outline);
    const range=element('input');range.type='range';range.min='0';range.max='0';range.value='0';range.setAttribute('aria-label','선택 범위');card.appendChild(range);
    const preview=element('p');preview.className='hint';card.appendChild(preview);
    let chain=[],fixed=false,selected=null,valid=false;
    function render(){
      selected=chain[Number(range.value)]||null;valid=false;
      if(!selected){preview.textContent='요소를 선택하세요.';save.disabled=true;return;}
      const rect=selected.getBoundingClientRect();
      Object.assign(outline.style,{left:rect.left+'px',top:rect.top+'px',width:rect.width+'px',height:rect.height+'px'});
      try {
        const selector=stableSelector(selected);
        if(document.querySelectorAll(selector).length!==1)throw new Error('요소 하나만 선택하세요.');
        const text=C.normalize(selected.textContent);
        if(kind==='next'||kind==='prev'){
          const nav=readNavigation(selected);
          preview.textContent='읽힌 글자: '+text+'\n'+(nav.href?'이동 링크: '+nav.href:'연결 동작: 버튼 클릭');
          if(nav.href&&new URL(nav.href).origin!==location.origin)throw new Error('같은 사이트의 회차 버튼을 선택하세요.');
        }else{
          const parsed=C.splitTitle(text),number=parsed.episode??(/^\d+(?:\.\d+)?$/.test(text)?Number(text):null);
          preview.textContent='읽힌 글자: '+text+'\n제목: '+parsed.title+'\n화수: '+(number??'인식되지 않음');
          if(kind==='title'&&!parsed.title)throw new Error('제목이 있는 요소를 선택하세요.');
          if(kind==='episode'&&!(number>0))throw new Error('화수가 있는 요소를 선택하세요.');
        }
        valid=true;
      }catch(e){preview.textContent=e.message;}
      save.disabled=!fixed||!valid;
    }
    function point(event){if(event.composedPath().includes(panel.root))return null;return document.elementFromPoint(event.clientX,event.clientY);}
    function makeChain(el){chain=[];for(let p=el;p&&p!==document.body&&p!==document.documentElement;p=p.parentElement)chain.push(p);range.max=String(Math.max(0,chain.length-1));range.value='0';render();}
    const move=e=>{if(!fixed){const el=point(e);if(el)makeChain(el);}};
    const click=e=>{if(!point(e))return;e.preventDefault();e.stopImmediatePropagation();if(!fixed){makeChain(point(e));fixed=true;render();}};
    const down=e=>{if(point(e)){e.preventDefault();e.stopImmediatePropagation();}};
    const key=e=>{if(e.key==='Escape'){e.preventDefault();e.stopImmediatePropagation();closePanel();}};
    document.addEventListener('pointermove',move,true);document.addEventListener('pointerdown',down,true);document.addEventListener('click',click,true);document.addEventListener('keydown',key,true);
    range.oninput=render;
    action(card,'범위 좁히기',()=>{range.value=String(Math.max(0,Number(range.value)-1));render();});
    action(card,'범위 넓히기',()=>{range.value=String(Math.min(Number(range.max),Number(range.value)+1));render();});
    const save=action(card,'저장',async()=>{
      if(!fixed||!valid)return;
      const result=await R.send({type:'WVX_PROFILE_SAVE',kind,selector:stableSelector(selected)});
      if(!result?.ok){preview.textContent=result?.error||'저장에 실패했습니다.';return;}
      await reloadProfile();await closePanel();R.toast(labels[kind]+' 연결을 저장했습니다.');
    });save.disabled=true;
    action(card,'다시 선택',()=>{fixed=false;chain=[];range.max='0';render();});
    action(card,'취소',closePanel);
    picker={cleanup(){document.removeEventListener('pointermove',move,true);document.removeEventListener('pointerdown',down,true);document.removeEventListener('click',click,true);document.removeEventListener('keydown',key,true);}};
  }
  function labeledInput(parent,label,value){const wrap=element('label',label),input=element('input');input.value=value??'';wrap.appendChild(input);parent.appendChild(wrap);return input;}
  async function manage(){
    if(R.disposed)return;
    if(panel)await closePanel();await reloadProfile();await suspend();
    const result=await R.send({type:'WVX_STATUS_GET'});if(result?.ok)status=result;
    if(R.disposed)return;
    panel=overlay();const {card}=panel;card.appendChild(element('h2','이 사이트 연결 관리'));
    const info=element('p',status.status+(status.error?'\n'+status.error:'')+(status.warning?'\n'+status.warning:''));card.appendChild(info);
    const detected=metadata();
    const title=labeledInput(card,'한국어 제목',status.metadata?.title||detected.title);
    const episode=labeledInput(card,'화수',status.metadata?.episode||detected.episode);episode.type='number';episode.min='0.1';episode.step='any';
    const japanese=labeledInput(card,'일본어 제목 / 원제 (작품 정보에서 표시)',status.japanese||'');
    const mal=labeledInput(card,'MAL ID (선택 사항)',status.chosen?.idMal||'');mal.type='number';mal.min='1';mal.step='1';
    async function choose(malId){
      const response=await R.send({type:malId?'WVX_CHOOSE':'WVX_RETRY',title:title.value,episode:episode.value,japanese:japanese.value,malId});
      info.textContent=response?.ok?'조회 중입니다. 결과가 아래에 표시됩니다.':response?.error||'조회 요청에 실패했습니다.';
    }
    action(card,'작품 조회 / 적용',()=>choose(Number(mal.value)||0));
    action(card,'MAL 목록 다시 검색',()=>{mal.value='';choose(0);});
    const results=element('div');card.appendChild(results);
    let displayedMalId;
    const renderCandidates=()=>{
      if(!panel)return;
      info.textContent=status.status+(status.error?'\n'+status.error:'')+(status.warning?'\n'+status.warning:'');
      if(!japanese.value&&status.japanese)japanese.value=status.japanese;
      if(status.chosen?.idMal!==displayedMalId){
        displayedMalId=status.chosen?.idMal;
        if(panel.shadow.activeElement!==mal)mal.value=displayedMalId||'';
      }
      results.replaceChildren();
      if(status.chosen)results.appendChild(element('p','선택 작품: '+(status.chosen.title?.native||status.chosen.title?.romaji||status.japanese)+' · MAL '+status.chosen.idMal));
      if(status.malQuery)results.appendChild(element('p','MAL 검색어: '+status.malQuery));
      if(status.english)results.appendChild(element('p','온나다 영어 제목: '+status.english));
      if(status.candidates?.length)results.appendChild(element('p','MAL 검색 결과 · 첫 검색 시 맨 위 작품 자동 선택 · 클릭하면 선택 변경'));
      for(const part of status.intervals||[])results.appendChild(element('p',(part.type==='op'?'오프닝':'엔딩')+' · '+part.source+' · '+part.start.toFixed(1)+'~'+part.end.toFixed(1)+'초'));
      for(const c of status.candidates||[]){
        const b=action(results,'',()=>{japanese.value=c.title.native||c.title.romaji;mal.value=c.idMal;choose(c.idMal);});b.className='candidate';
        if(c.coverImage?.medium&&/^https:\/\//.test(c.coverImage.medium)){const img=element('img');img.src=c.coverImage.medium;img.alt='';img.referrerPolicy='no-referrer';b.appendChild(img);}
        const selected=c.idMal===status.chosen?.idMal;
        b.setAttribute('aria-pressed',String(selected));
        if(selected){b.style.borderColor='#9bdcff';b.style.background='#354d69';}
        b.appendChild(element('span',(selected?'✓ 선택됨 · ':'')+(c.title.native||c.title.romaji)+'\n'+(c.title.romaji||'')+' · '+(c.seasonYear||'연도 미상')+' · '+(c.format||'형식 미상')+' · MAL '+c.idMal));
      }
    };
    panel.renderStatus=renderCandidates;renderCandidates();
    card.appendChild(element('h2','사이트 요소 연결'));
    for(const kind of Object.keys(labels)){
      const row=element('div');row.appendChild(element('p',labels[kind]+': '+(profile[kind]?'연결됨':'기본 인식')));
      action(row,'재지정',()=>startPicker(kind));
      if(profile[kind])action(row,'삭제',async()=>{await R.send({type:'WVX_PROFILE_DELETE',kind});await manage();});card.appendChild(row);
    }
    action(card,'사이트 연결 초기화',async()=>{await R.send({type:'WVX_PROFILE_DELETE',kind:'all'});await manage();});
    action(card,'닫기',closePanel);
    const key=e=>{if(e.key==='Escape'){e.preventDefault();e.stopImmediatePropagation();closePanel();}};
    document.addEventListener('keydown',key,true);picker={cleanup(){document.removeEventListener('keydown',key,true);}};
    title.focus();
  }
  async function speedSettings(){
    if(R.disposed)return;
    if(panel)await closePanel();await suspend();if(R.disposed)return;panel=overlay();
    const {card}=panel;card.appendChild(element('h2','최대 배속 설정'));
    card.appendChild(element('p','배속 슬라이더의 최대값입니다. 모든 사이트에 적용됩니다. 기본값은 2배이며 1~16배를 0.05 간격으로 설정할 수 있습니다.'));
    const maximum=labeledInput(card,'최대 배속',R.speedMax);maximum.type='number';maximum.min='1';maximum.max='16';maximum.step='0.05';
    const message=element('p');message.className='error';card.appendChild(message);
    action(card,'저장',async()=>{const result=await R.send({type:'WVX_SET_SPEED_MAX',value:Number(maximum.value)});if(result?.ok)await closePanel();else message.textContent=result?.error||'저장에 실패했습니다.';});
    action(card,'기본값 2배',()=>{maximum.value='2';});action(card,'취소',closePanel);
    const key=e=>{if(e.key==='Escape'){e.preventDefault();e.stopImmediatePropagation();closePanel();}};
    document.addEventListener('keydown',key,true);picker={cleanup(){document.removeEventListener('keydown',key,true);}};maximum.focus();
  }
  chrome.runtime.onMessage.addListener((m,sender,respond)=>{
    if(R.disposed)return;
    if(m?.type==='WVX_CLEAR'){clear();respond({ok:true});}
    else if(m?.type==='WVX_INTERVALS'){
      if(m.mediaId===R.mediaId(R.bestVideo()))applyReport({...m,selected:true});respond({ok:true});
    }else if(m?.type==='WVX_SUSPENDED'){R.suspend(m.value);respond({ok:true});}
    else if(m?.type==='WVX_MENU'&&R.TOP){ready(()=>m.kind==='manage'?manage():m.kind==='speed'?speedSettings():startPicker(m.kind));respond({ok:true});}
    else if(m?.type==='WVX_METADATA'&&R.TOP){respond(metadata());}
    else if(m?.type==='WVX_ADJACENT'&&R.TOP){respond(adjacent(m.direction));}
    else if(m?.type==='WVX_NAVIGATE'&&R.TOP){
      try{const el=queryRule(m.direction===1?'next':'prev'),nav=el&&readNavigation(el);if(!nav?.clickOnly)throw new Error('회차 연결이 변경됐습니다.');nav.el.click();respond({ok:true});}catch(e){respond({ok:false,error:e.message});}
    }else if(m?.type==='WVX_STATUS'&&R.TOP){status=m.status;R.controller?.status(status.status==='스킵 준비 완료'?'작품 연결 ✓':status.status);panel?.renderStatus?.();respond({ok:true});}
  });
  chrome.storage.onChanged.addListener((changes,area)=>{
    if(R.disposed)return;
    if(area==='local'&&R.TOP&&changes['wvfs_site:'+location.origin]){
      profile=changes['wvfs_site:'+location.origin].newValue||{};
      clear();R.report();
    }
  });
  function dispose(){
    clearInterval(featureTimer);featureTimer=null;
    document.removeEventListener('fullscreenchange',tick);
    window.removeEventListener('resize',tick);window.removeEventListener('scroll',tick);
    picker?.cleanup();picker=null;panel?.root.remove();panel=null;
    clear();skipRoot?.remove();
  }
  globalThis.WVFeature={tick,clear,applyReport,manage,metadata,adjacent,stableSelector,dispose};
  if(R.TOP)reloadProfile().then(()=>R.report());
  ready(()=>{
    if(R.disposed)return;
    document.addEventListener('fullscreenchange',tick);
    window.addEventListener('resize',tick);window.addEventListener('scroll',tick,{passive:true});
    featureTimer=setInterval(()=>{if(R.enabled)tick();},150);
  });
})();
