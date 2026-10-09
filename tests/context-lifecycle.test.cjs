const test=require('node:test');
const assert=require('node:assert/strict');
const {harness,sleep}=require('./harness.cjs');

for(const asynchronous of [false,true])test(`Invalidated context (${asynchronous?'Promise rejection':'synchronous throw'}) retires controls and stops repeated messages`,async()=>{
  const h=harness(),p=h.page();
  try{
    await sleep(20);await h.toggle();await sleep(20);
    const R=p.w.WVRuntime;
    assert.equal(R.enabled,true);
    assert.ok(p.w.document.querySelector('#wvfs-v6-bar'));
    await p.w.WVFeature.manage();
    let calls=0;
    p.client.chrome.runtime.sendMessage=()=>{calls++;const e=new Error('Extension context invalidated.');if(asynchronous)return Promise.reject(e);throw e;};
    assert.equal(await R.send({type:'WVFS_REPORT'}),null);
    assert.equal(R.disposed,true);assert.equal(R.enabled,false);
    assert.equal(p.w.document.querySelector('#wvfs-v6-bar'),null);
    assert.equal(p.w.document.querySelector('#wvfs-site-panel'),null);
    for(let i=0;i<5;i++){
      assert.equal(await R.send({type:'WVFS_REPORT'}),null);
      p.v.dispatchEvent(new p.w.Event('play'));
      p.v.dispatchEvent(new p.w.Event('timeupdate'));
    }
    await p.w.WVFeature.manage();
    assert.equal(p.w.document.querySelector('#wvfs-site-panel'),null);
    assert.equal(calls,1);
  }finally{p.close();}
});
test('Temporary message failure does not disable an otherwise valid extension',async()=>{
  const h=harness(),p=h.page();
  try{
    await sleep(20);await h.toggle();await sleep(20);
    p.client.chrome.runtime.sendMessage=()=>Promise.reject(new Error('Could not establish connection. Receiving end does not exist.'));
    assert.equal(await p.w.WVRuntime.send({type:'probe'}),null);
    assert.equal(p.w.WVRuntime.disposed,false);assert.equal(p.w.WVRuntime.enabled,true);
    p.client.chrome.runtime.sendMessage=async()=>({ok:true});
    assert.equal((await p.w.WVRuntime.send({type:'probe'})).ok,true);
  }finally{p.close();}
});
test('Audio preference storage invalidation is caught and cannot restart the old context',async()=>{
  const h=harness(),p=h.page();
  try{
    await sleep(20);await h.toggle();await sleep(20);
    const errors=[];p.w.addEventListener('error',e=>{errors.push(e.message);e.preventDefault();});
    p.client.chrome.storage.local.set=()=>{throw new Error('Extension context invalidated.');};
    p.w.document.dispatchEvent(new p.w.Event('pointerdown',{bubbles:true}));
    p.v.volume=.45;p.v.dispatchEvent(new p.w.Event('volumechange'));
    await sleep(5);
    assert.equal(p.w.WVRuntime.disposed,true);assert.deepEqual(errors,[]);
    await h.chrome.storage.onChanged.emit({wvfs_v5_preferences:{newValue:{speed:2}}},'local');
    assert.equal(p.w.WVRuntime.enabled,false);
    assert.equal(p.w.document.querySelector('#wvfs-v6-bar'),null);
  }finally{p.close();}
});
