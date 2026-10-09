const vm=require('node:vm');
const fs=require('node:fs');
const path=require('node:path');
const {JSDOM}=require('jsdom');
const root=path.resolve(__dirname,'..');
const read=name=>fs.readFileSync(path.join(root,name),'utf8');
const event=()=>({listeners:[],addListener(fn){this.listeners.push(fn);},emit(...args){return Promise.all(this.listeners.map(fn=>fn(...args)));}});
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const fixtureHTML=`<!doctype html><html><head><title>담배 고양이 11화</title></head><body><header><h2>담배 고양이 11화</h2></header><ul><li><span>원제:</span><span>ヤニねこ</span></li><li><span>방영일:</span><span>2026.07.03</span></li></ul><div class="video-wrapper"><video></video></div><div class="btn-warp"><a href="/59545/담배-고양이-10화.html"><button>이전화</button></a><a href="/59991/담배-고양이-12화.html"><button>다음화</button></a></div></body></html>`;
function harness(options={}) {
  const clients=new Map(),store={local:{},session:{}},requests=[],navigations=[],menus=[];
  const changed=event(),backgroundMessages=event(),actionClicked=event(),tabsUpdated=event();
  const tab={id:1,url:options.url||'https://www.ohli24.net/59616/담배-고양이-11화.html'};
  function storage(area){return {
    async get(keys){if(typeof keys==='string')return {[keys]:store[area][keys]};if(keys===null)return {...store[area]};return Object.fromEntries(Object.keys(keys||{}).map(k=>[k,store[area][k]??keys[k]]));},
    async set(values){const changes={};for(const [key,value]of Object.entries(values)){changes[key]={oldValue:store[area][key],newValue:value};store[area][key]=value;}await changed.emit(changes,area);},
    async remove(key){const changes={[key]:{oldValue:store[area][key]}};delete store[area][key];await changed.emit(changes,area);}
  };}
  function invoke(listeners,m,sender){return new Promise(resolve=>{
    let async=false,answered=false;
    const reply=value=>{if(!answered){answered=true;resolve(value);}};
    for(const fn of listeners){if(fn(m,sender,reply)===true)async=true;}
    if(!answered&&!async)resolve(undefined);
  });}
  const chrome={storage:{local:storage('local'),session:storage('session'),onChanged:changed},
    runtime:{onMessage:backgroundMessages,onInstalled:event(),onStartup:event()},
    action:{onClicked:actionClicked,async setBadgeText(){},async setTitle(){}},
    contextMenus:{async removeAll(){menus.length=0;},create(m){menus.push(m);},onClicked:event()},
    tabs:{onUpdated:tabsUpdated,onRemoved:event(),async update(id,{url}){navigations.push(url);tab.url=url;return tab;},
      async sendMessage(id,m,target={}){
        const matches=[...clients.values()].filter(c=>(target.frameId===undefined||target.frameId===c.frameId)&&(target.documentId===undefined||target.documentId===c.doc));
        const responses=await Promise.all(matches.map(c=>invoke(c.listeners,m,{})));
        return responses.find(r=>r!==undefined);
      }}
  };
  const bg=vm.createContext({chrome,console,URL,URLSearchParams,AbortSignal,setTimeout,clearTimeout,Date,fetch:async(url,opts)=>{
    requests.push(String(url));if(options.fetch)return options.fetch(url,opts);
    let value;
    if(String(url).includes('wikipedia'))value={query:{pages:{1:{title:'담배 고양이',langlinks:[{lang:'ja','*':'ヤニねこ'}]}}}};
    else if(String(url).includes('anilist'))value={data:{Page:{media:[{idMal:63403,title:{native:'ヤニねこ',romaji:'Yani Neko'},seasonYear:2026,format:'TV',coverImage:{}}]}}};
    else value={found:true,results:[{skipType:'op',skipId:'op',episodeLength:1422.046,interval:{startTime:42.042,endTime:129.963}},{skipType:'ed',skipId:'ed',episodeLength:1422.046,interval:{startTime:1328.327,endTime:1418.334}}]};
    return {ok:true,json:async()=>value};
  }});
  bg.importScripts=(...files)=>files.forEach(file=>vm.runInContext(read(file),bg,{filename:file}));
  vm.runInContext(read('background.js'),bg,{filename:'background.js'});
  function addClient(frameId=0,url=tab.url){
    const listeners=[];const doc='document-'+frameId;
    const client={frameId,doc,listeners};clients.set(frameId,client);
    client.chrome={...chrome,runtime:{onMessage:{addListener:fn=>listeners.push(fn)},sendMessage:m=>invoke(backgroundMessages.listeners,m,{tab:{...tab},url,frameId,documentId:doc})}};
    return client;
  }
  function page(html=fixtureHTML){
    const client=addClient(0);
    const dom=new JSDOM(html,{url:tab.url,runScripts:'outside-only',pretendToBeVisual:true});const w=dom.window;
    w.chrome=client.chrome;w.CSS={escape:s=>String(s).replace(/[^a-zA-Z0-9_-]/g,c=>'\\'+c)};
    w.scrollTo=()=>{}; // jsdom has no layout/scroll implementation.
    const attach=w.Element.prototype.attachShadow;
    w.Element.prototype.attachShadow=function(opts){const shadow=attach.call(this,opts);this.testShadow=shadow;return shadow;};
    w.HTMLElement.prototype.getBoundingClientRect=function(){return {left:0,top:0,right:1000,bottom:600,width:1000,height:600};};
    const v=w.document.querySelector('video');
    if(v){
      let time=0;
      Object.defineProperties(v,{duration:{configurable:true,value:1422.046},paused:{configurable:true,value:true},readyState:{configurable:true,value:1},currentTime:{configurable:true,get:()=>time,set:value=>{time=value;v.dispatchEvent(new w.Event('seeking'));}},
        seekable:{configurable:true,value:{length:1,start:()=>0,end:()=>1422.046}}});
    }
    for(const file of ['shared.js','content.js','features.js'])w.eval(read(file));
    return {dom,w,v,client,send:m=>client.chrome.runtime.sendMessage(m),close:()=>{w.dispatchEvent(new w.Event('pagehide'));dom.window.close();}};
  }
  return {bg,chrome,tab,store,clients,requests,navigations,menus,addClient,page,
    send:(m,client)=>client.chrome.runtime.sendMessage(m),toggle:()=>actionClicked.emit(tab),sleep};
}
module.exports={harness,sleep,fixtureHTML,root,read,event};
