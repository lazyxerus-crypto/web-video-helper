/* Public metadata requests run in the extension, never in the site's page. */
(() => {
  'use strict';
  const inflight = new Map();
  async function request(url, options={}) {
    const response = await fetch(url, {...options,signal:AbortSignal.timeout(15000)});
    if(response.status===404 && new URL(url).hostname==='api.aniskip.com' && new URL(url).pathname.startsWith('/v2/skip-times/')){
      const missing=await response.json();
      if(missing.found===false && Array.isArray(missing.results) && missing.results.length===0)return missing;
      throw new Error('스킵 조회 응답이 올바르지 않습니다.');
    }
    if (!response.ok) throw new Error(response.status === 429 ? '조회 요청이 많습니다. 잠시 후 다시 시도하세요.' : `조회 서버 오류 (${response.status})`);
    return response.json();
  }
  async function cached(key, load, ttl=7*86400000, force=false) {
    const cache=(await chrome.storage.local.get('wvfs_metadata_cache')).wvfs_metadata_cache||{};
    if(!force&&cache[key]?.until>Date.now())return cache[key].value;
    if(inflight.has(key))return inflight.get(key);
    const job=(async()=>{
      const value=await load();
      // Re-read after the request: concurrent lookups must not overwrite each other.
      const current=(await chrome.storage.local.get('wvfs_metadata_cache')).wvfs_metadata_cache||{};
      current[key]={until:Date.now()+(value?.found===false||value?.incomplete?300000:ttl),value};
      const keys=Object.keys(current).sort((a,b)=>current[b].until-current[a].until);
      await chrome.storage.local.set({wvfs_metadata_cache:Object.fromEntries(keys.slice(0,100).map(k=>[k,current[k]]))});
      return value;
    })().finally(()=>inflight.delete(key));
    inflight.set(key,job);return job;
  }
  async function readTab(url,type){
    const tab=await chrome.tabs.create({url,active:false});
    let previous='',stable=0;
    try{
      for(let i=0;i<32;i++){
        await new Promise(r=>setTimeout(r,750));
        const result=await chrome.tabs.sendMessage(tab.id,{type},{frameId:0}).catch(()=>null);
        if(result?.blocked)throw new Error('조회 사이트에서 접근 확인이 필요합니다. MAL ID를 직접 지정하세요.');
        if(type==='WVX_MAL_RESULTS'||type==='WVX_GOOGLE_MAL'){
          // A successfully read empty list is a result, even without a special
          // no-results message or any manga/people. Null means no reader reply.
          const readable=Array.isArray(result?.candidates)&&result?.ready!==false;
          const signature=readable?(result.candidates.map(c=>c.idMal).join(',')||'empty'):'';
          stable=signature&&signature===previous?stable+1:0;previous=signature;
          // Allow a short settling period for late results, without waiting
          // indefinitely for ads to finish loading the entire document.
          if(readable&&stable>=(result.candidates.length?1:3))return result;
        }else if(result?.japanese||result?.english||result?.urls?.length)return result;
      }
      throw new Error(type==='WVX_MAL_RESULTS'?'MAL 검색 페이지는 열었지만 결과 목록을 읽지 못했습니다. MAL 목록 다시 검색을 눌러 주세요.':'조회 페이지의 정보를 읽지 못했습니다. MAL ID를 직접 지정하세요.');
    }finally{await chrome.tabs.remove(tab.id).catch(()=>{});}
  }
  async function onnadaTitle(title){
    return cached('onnada-v2:'+title,async()=>{
      const seasons={I:1,II:2,III:3,IV:4,V:5};
      const korean=title.replace(/(?:^|\s)(III|II|IV|I|V)(?=\s|$)/g,(_,s)=>' '+seasons[s]+'기').trim();
      const result=await readTab('https://www.google.com/search?'+new URLSearchParams({q:korean+' "onnada.com/anime/"',hl:'ko'}),'WVX_SEARCH_ONNADA');
      if(!result.urls?.length)throw new Error('구글에서 온나다 작품을 찾지 못했습니다.');
      const detail=await readTab(result.urls[0],'WVX_ONNADA_TITLE');
      if(!detail.japanese&&!detail.english)throw new Error('온나다 작품에서 일본어·영어 제목을 찾지 못했습니다.');
      return detail;
    });
  }
  async function malSearch(query,force=false){
    return cached('mal-all-v2:'+query,async()=>{
      const result=await readTab('https://myanimelist.net/search/all?'+new URLSearchParams({q:query,cat:'all'}),'WVX_MAL_RESULTS');
      return {found:!!result.candidates?.length,candidates:result.candidates||[]};
    },7*86400000,force);
  }
  async function googleMalSearch(japanese,force=false){
    return cached('google-mal-v1:'+japanese,async()=>{
      const query=japanese+' "myanimelist.net"';
      const result=await readTab('https://www.google.com/search?'+new URLSearchParams({q:query,hl:'ko'}),'WVX_GOOGLE_MAL');
      return {found:!!result.candidates?.length,candidates:result.candidates||[]};
    },7*86400000,force);
  }
  async function malDetail(id) {
    return cached('mal-detail:'+id,async()=>{
      const data=(await request('https://api.jikan.moe/v4/anime/'+id)).data;
      if(Number(data?.mal_id)!==Number(id))throw new Error('MAL 작품 정보가 올바르지 않습니다.');
      return {idMal:Number(id),title:{native:data.title_japanese||data.title,romaji:data.title,english:data.title_english},
        synonyms:data.title_synonyms||[],seasonYear:data.year||Number(data.aired?.from?.slice(0,4))||null,
        format:data.type,episodes:data.episodes,coverImage:{medium:data.images?.jpg?.image_url},malURL:'https://myanimelist.net/anime/'+id};
    });
  }
  async function resolve(metadata, selection, saved={}, onProgress=async()=>{}) {
    let japanese=metadata.japanese||metadata.originalTitle||'',english='',malQuery='',warning='',candidates=[],chosen=null;
    if(selection){
      chosen=saved.candidates?.find(c=>c.idMal===Number(selection));
      if(!chosen)try {chosen=await malDetail(selection);}catch(e){chosen={idMal:selection,title:{native:japanese||metadata.title}};warning=e.message+' 저장한 MAL ID를 사용했습니다.';}
      candidates=saved.candidates?.length?[...saved.candidates]:[chosen];
      if(!candidates.some(c=>c.idMal===chosen.idMal))candidates.unshift(chosen);
      english=saved.english||'';
      malQuery=saved.malQuery||'';
    }else{
      const original=await onnadaTitle(metadata.title);english=original.english||'';
      japanese=original.japanese||japanese;
      let result={candidates:[]};
      const steps=[],failures=[];let completed=0;
      if(japanese){
        steps.push({label:'일본어 MAL 검색',query:japanese,load:()=>malSearch(japanese,!!metadata.forceSearch)});
        steps.push({label:'일본어 구글 검색',query:japanese+' "myanimelist.net"',load:()=>googleMalSearch(japanese,!!metadata.forceSearch)});
      }
      if(english)steps.push({label:'영어 MAL 검색',query:english,load:()=>malSearch(english,!!metadata.forceSearch)});
      for(const step of steps){
        malQuery=step.query;
        await onProgress({status:step.label+' 중',japanese,english,malQuery});
        try{result=await step.load();completed++;}
        catch(error){failures.push(step.label+': '+(error?.message||String(error)));result={candidates:[]};continue;}
        if(result.candidates.length)break;
      }
      if(!completed&&failures.length)throw new Error('모든 작품 검색 단계가 실패했습니다.\n'+failures.join('\n'));
      warning=failures.join('\n');
      // The search page already has the title, ID and poster. Do not block the
      // visible list or first selection on a second service's detail requests.
      candidates=result.candidates.map(candidate=>({...candidate,title:{romaji:candidate.name,english:candidate.name},coverImage:candidate.coverImage||{}}));
      chosen=candidates[0]||null;
    }
    if(chosen?.title?.native)japanese=chosen.title.native;
    return {japanese,english:english||chosen?.title?.romaji||'',malQuery,candidates,chosen,warning};
  }
  let mappingRows;
  async function animeMapping(malId) {
    return cached('mapping:'+malId,async()=>{
      if(!mappingRows)mappingRows=request('https://raw.githubusercontent.com/Fribb/anime-lists/master/anime-list-full.json').catch(e=>{mappingRows=null;throw e;});
      const rows=await mappingRows;
      const matches=rows.filter(r=>Number(r.mal_id)===Number(malId));
      // Require one mapping; never guess another season from a title match.
      return matches.length===1?matches[0]:null;
    });
  }
  async function skipTimes(malId,episode,duration) {
    return cached(`combined-v2:${malId}:${episode}:${duration.toFixed(1)}`,async()=>{
      const results=[],warnings=[];let successes=0,registered=false,unverifiedLength=false;
      const add=(items,source)=>{
        registered ||= items.length>0;
        for(const item of items) {
          const normalized=WVCore.intervals([item],duration)[0];
          if(!normalized||results.some(r=>r.skipType===item.skipType))continue;
          if(results.some(r=>normalized.start<r.interval.endTime && r.interval.startTime<normalized.end))continue;
          results.push({...item,interval:{startTime:normalized.start,endTime:normalized.end},source});
        }
      };
      try {const data=await aniSkip(malId,episode,duration);successes++;add(data.results||[],'AniSkip');}
      catch(e){warnings.push('AniSkip: '+e.message);}
      if(results.length<2) {
        let map;
        try {map=await animeMapping(malId);}catch(e){warnings.push('작품 ID 연결: '+e.message);}
        if(!map)warnings.push('보조 조회용 IMDb/TMDB 작품 ID 연결이 없습니다.');
        else {
          const tv=map.themoviedb_id?.tv,imdb=Array.isArray(map.imdb_id)&&map.imdb_id.length===1?map.imdb_id[0]:null;
          const season=map.season?.tmdb??map.season?.tvdb;
          const offset=map.episode_offset?.tmdb??map.episode_offset?.tvdb??0;
          const mappedEpisode=episode+Number(offset);
          const seasonOK=Number.isInteger(season)&&season>=0&&Number.isInteger(mappedEpisode)&&mappedEpisode>0;
          if(!seasonOK)warnings.push('보조 조회의 시즌·화수 연결을 확정할 수 없습니다.');
          else {
            const get=async(url)=>{
              const response=await fetch(url,{signal:AbortSignal.timeout(15000)});
              if(response.status===404)return null;
              if(!response.ok)throw new Error('조회 서버 오류 ('+response.status+')');
              return response.json();
            };
            const convert=(kind,start,end,length,source)=>({skipType:kind,interval:{startTime:start,endTime:end},episodeLength:length,skipId:source+':'+kind});
            const id=tv?{tmdb_id:tv}:map.tvdb_id?{tvdb_id:map.tvdb_id}:imdb?{imdb_id:imdb}:null;
            if(id)try {
              const useTvdb=!tv&&!!map.tvdb_id;
              const p=new URLSearchParams({...id,season:useTvdb?(map.season?.tvdb??season):season,episode:useTvdb?episode+Number(map.episode_offset?.tvdb??0):mappedEpisode,duration_ms:Math.round(duration*1000)});
              const data=await get('https://api.theintrodb.org/v3/media?'+p);successes++;
              const items=[];
              for(const [field,kind] of [['intro','op'],['credits','ed']])for(const segment of data?.[field]||[]) {
                // This provider does not always report a release duration; bounds are still validated.
                items.push(convert(kind,segment.start_ms===null?0:segment.start_ms/1000,segment.end_ms===null?duration:segment.end_ms/1000,Number.isFinite(data.duration_ms)?data.duration_ms/1000:duration,'TheIntroDB'));
              }
              add(items,'TheIntroDB');
              if(items.length&&!Number.isFinite(data.duration_ms))unverifiedLength=true;
            }catch(e){warnings.push('TheIntroDB: '+e.message);}
            if(results.length<2&&imdb)try {
              const p=new URLSearchParams({imdb_id:imdb,season,episode:mappedEpisode});
              const data=await get('https://api.introdb.app/segments?'+p);successes++;
              const items=[];
              for(const [field,kind] of [['intro','op'],['outro','ed']])if(data?.[field]){
                const s=data[field];items.push(convert(kind,s.start_sec??s.start_ms/1000,s.end_sec??s.end_ms/1000,Number.isFinite(data.duration_ms)?data.duration_ms/1000:duration,'IntroDB'));
              }
              add(items,'IntroDB');
              if(items.length&&!Number.isFinite(data.duration_ms))unverifiedLength=true;
            }catch(e){warnings.push('IntroDB: '+e.message);}
          }
        }
      }
      if(!successes)throw new Error(warnings.join('\n')||'스킵 조회 실패');
      const incomplete=warnings.length>0;
      if(unverifiedLength&&results.some(r=>r.source!=='AniSkip'))warnings.push('보조 서비스는 영상 전체 길이를 제공하지 않아 판본별 시간 일치는 확인할 수 없습니다. 구간 범위는 현재 영상 길이 안에서 확인했습니다.');
      return {found:registered,results,warning:warnings.join('\n'),incomplete};
    },86400000);
  }
  async function aniSkip(malId,episode,duration) {
    const params=new URLSearchParams({'episodeLength':duration.toFixed(3)});
    params.append('types[]','op');params.append('types[]','ed');
    return cached(`skip:${malId}:${episode}:${duration.toFixed(1)}`,()=>request(`https://api.aniskip.com/v2/skip-times/${malId}/${episode}?${params}`),86400000);
  }
  globalThis.WVApi={onnadaTitle,malSearch,malDetail,resolve,skipTimes};
})();
