// Local integration fixture: real video in an iframe on a different port.
// The production scripts and service-worker code run unchanged; Chrome transport is emulated.
const http=require('node:http');
const fs=require('node:fs');
const path=require('node:path');
const {harness,read,root}=require('./harness.cjs');
const pageURL='http://127.0.0.1:8787/episode/11';
const h=harness({url:pageURL,fetch:async url=>({ok:true,json:async()=>String(url).includes('wikipedia')?
  {query:{pages:{1:{langlinks:[{lang:'ja','*':'ヤニねこ'}]}}}}:String(url).includes('anilist')?
  {data:{Page:{media:[{idMal:63403,title:{native:'ヤニねこ',romaji:'Yani Neko'},seasonYear:2026,format:'TV',coverImage:{}}]}}}:
  {found:true,results:[{skipType:'op',skipId:'op',episodeLength:90,interval:{startTime:4,endTime:12}},{skipType:'ed',skipId:'ed',episodeLength:90,interval:{startTime:76,endTime:85}}]}})});
const queues=new Map(),pending=new Map();let seq=0;
for(const frame of [0,1]){
  queues.set(frame,[]);const client=h.addClient(frame,frame? 'http://127.0.0.1:8788/player':pageURL);
  client.listeners.push((message,sender,respond)=>{const id=++seq;pending.set(id,respond);queues.get(frame).push({id,message});return true;});
  h.chrome.storage.onChanged.addListener((changes,area)=>{queues.get(frame).push({storage:true,changes,area});});
}
h.store.session.wvfs_v5_tab_1={enabled:true,origin:new URL(pageURL).origin};
const clientScript=`
const frameId=window===window.top?0:1;
const listeners=[],storageListeners=[];
const api=async(path,body)=>{const r=await fetch('http://127.0.0.1:8787'+path,{method:body?'POST':'GET',headers:body?{'Content-Type':'application/json'}:{},body:body?JSON.stringify(body):undefined});return r.json();};
window.chrome={runtime:{onMessage:{addListener:fn=>listeners.push(fn)},sendMessage:message=>api('/runtime',{frameId,message})},storage:{onChanged:{addListener:fn=>storageListeners.push(fn)}}};
setInterval(async()=>{for(const job of await api('/poll?frame='+frameId)){
  if(job.storage){for(const fn of storageListeners)fn(job.changes,job.area);continue;}
  let sent=false;const reply=result=>{if(!sent){sent=true;api('/reply',{id:job.id,result});}};
  let waits=false;for(const fn of listeners)if(fn(job.message,{},reply)===true)waits=true;
  if(!sent&&!waits)reply(null);
}},40);
`;
const topHTML=`<!doctype html><html lang="ko"><meta charset="utf-8"><title>영상 도우미 교차 출처 iframe 검증</title><style>body{font:16px system-ui;background:#e9eef5;margin:24px;color:#15243a}.video-wrapper{width:960px;max-width:100%;height:540px;background:#071728}iframe{width:100%;height:100%;border:0}.btn-warp button,.test-tools button{padding:10px;margin:4px}h2{margin:12px 0}.test-tools{position:fixed;bottom:6px;left:6px;z-index:2147483647;background:#fff;padding:8px}</style><h2>담배 고양이 11화</h2><p>로컬 검증 · 실제 90초 영상 · 영상 프레임은 다른 출처(8788 포트)</p><div class="video-wrapper"><iframe id="video" src="http://127.0.0.1:8788/player" allow="autoplay; fullscreen"></iframe></div><div class="btn-warp"><a href="/episode/10"><button>이전화</button></a><a href="/episode/12"><button>다음화</button></a></div><script src="/client.js"></script><script src="/shared.js"></script><script src="/content.js"></script><script src="/features.js"></script><div class="test-tools"><button onclick="api('/menu',{kind:'next'})">다음화 요소 선택 테스트</button><button onclick="api('/menu',{kind:'manage'})">연결 관리 테스트</button><button onclick="api('/menu',{kind:'speed'})">최대 배속 설정 테스트</button></div></html>`;
const playerHTML=`<!doctype html><html lang="ko"><meta charset="utf-8"><title>교차 출처 영상 프레임</title><style>html,body{margin:0;width:100%;height:100%;background:#051728}video{width:100%;height:100%;object-fit:contain}.tools{position:fixed;left:12px;top:12px;z-index:20}button{padding:8px;margin:3px}#time{color:white;font:14px system-ui}</style><div id="player" style="width:100%;height:100%"><video controls muted src="/test.webm"></video><div class="tools"><button onclick="seek(3.2)">OP 1초 전</button><button onclick="seek(6)">OP 재생 중</button><button onclick="seek(75.2)">ED 1초 전</button><button onclick="seek(80)">ED 재생 중</button><button onclick="document.getElementById('player').requestFullscreen()">플레이어 전체화면</button><span id="time"></span></div></div><script>const v=document.querySelector('video');function seek(t){v.pause();v.currentTime=t;}v.addEventListener('timeupdate',()=>document.getElementById('time').textContent=v.currentTime.toFixed(2)+'초');</script><script src="/client.js"></script><script src="/shared.js"></script><script src="/content.js"></script><script src="/features.js"></script></html>`;
async function handle(req,res){
  res.setHeader('Access-Control-Allow-Origin','*');res.setHeader('Access-Control-Allow-Headers','Content-Type');
  if(req.method==='OPTIONS'){res.end();return;}
  const u=new URL(req.url,'http://localhost');let body={};
  if(req.method==='POST'){let raw='';for await(const data of req)raw+=data;body=JSON.parse(raw||'{}');}
  res.setHeader('Content-Type','application/json; charset=utf-8');
  if(u.pathname==='/runtime'){res.end(JSON.stringify(await h.send(body.message,h.clients.get(body.frameId))||null));return;}
  if(u.pathname==='/poll'){const queue=queues.get(Number(u.searchParams.get('frame')));res.end(JSON.stringify(queue.splice(0)));return;}
  if(u.pathname==='/reply'){pending.get(body.id)?.(body.result);pending.delete(body.id);res.end('{}');return;}
  if(u.pathname==='/menu'){await h.chrome.contextMenus.onClicked.emit({menuItemId:'wvx:'+body.kind},h.tab);res.end('{}');return;}
  if(u.pathname==='/state'){res.end(JSON.stringify(h.store));return;}
  if(u.pathname==='/client.js'){res.setHeader('Content-Type','text/javascript; charset=utf-8');res.end(clientScript);return;}
  if(/^\/(shared|content|features)\.js$/.test(u.pathname)){res.setHeader('Content-Type','text/javascript; charset=utf-8');res.end(read(u.pathname.slice(1)));return;}
  if(u.pathname==='/test.webm'){
    const file=path.join(root,'tests','test.webm'),stat=fs.statSync(file);res.setHeader('Content-Type','video/webm');res.setHeader('Accept-Ranges','bytes');
    const range=req.headers.range;
    if(range){const [a,b]=range.replace('bytes=','').split('-'),start=Number(a),end=b?Number(b):stat.size-1;res.writeHead(206,{'Content-Range':`bytes ${start}-${end}/${stat.size}`,'Content-Length':end-start+1});fs.createReadStream(file,{start,end}).pipe(res);}
    else {res.setHeader('Content-Length',stat.size);fs.createReadStream(file).pipe(res);}return;
  }
  const mode=u.searchParams.get('mode')||'op';
  const heldPlayer=playerHTML.replace("const v=document.querySelector('video');", "const v=document.querySelector('video');v.addEventListener('playing',()=>{v.pause();v.currentTime="+(mode==='ed'?75.2:3.2)+";},{once:true});");
  const page=topHTML.replace('http://127.0.0.1:8788/player','http://127.0.0.1:8788/player?mode='+encodeURIComponent(mode));
  res.setHeader('Content-Type','text/html; charset=utf-8');res.end(u.pathname==='/player'?heldPlayer:page);
}
for(const port of [8787,8788])http.createServer((req,res)=>handle(req,res).catch(e=>{res.statusCode=500;res.end(e.message);})).listen(port,'127.0.0.1');
console.log('Preview ready: '+pageURL);
