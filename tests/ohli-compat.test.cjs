const test=require('node:test');
const assert=require('node:assert/strict');
const {harness,sleep}=require('./harness.cjs');

test('Ohli player below viewport fills the window and delegates autoplay; disabling restores attributes',async()=>{
  const h=harness(),p=h.page('<section style="content-visibility:auto;will-change:transform"><div class="play-box"><iframe id="video" src="https://michealcdn.com/video/sample" allow="fullscreen"></iframe></div></section>');
  try {
    const frame=p.w.document.querySelector('iframe');
    frame.getBoundingClientRect=()=>({left:0,right:876,top:1400,bottom:1893,width:876,height:493});
    await sleep(20);await h.toggle();await sleep(20);
    assert.equal(frame.parentElement.style.position,'fixed');
    assert.equal(frame.style.height,'100%');
    assert.equal(frame.closest('section').style.getPropertyValue('content-visibility'),'visible');
    assert.equal(frame.closest('section').style.getPropertyValue('will-change'),'auto');
    assert.match(frame.getAttribute('allow'),/fullscreen; autoplay \*/);
    assert.ok(p.w.document.querySelector('#wvfs-v6-bar'));
    await h.toggle();await sleep(10);
    assert.equal(frame.parentElement.getAttribute('style'),null);
    assert.equal(frame.getAttribute('style'),null);
    assert.equal(frame.getAttribute('allow'),'fullscreen');
    assert.equal(frame.closest('section').style.getPropertyValue('content-visibility'),'auto');
    assert.equal(frame.closest('section').style.getPropertyValue('will-change'),'transform');
  }finally{p.close();}
});

test('Ohli restores saved audio, remembers user volume, and restores it on source replacement',async()=>{
  const h=harness();h.store.local['wvfs_audio:https://www.ohli24.net']={muted:false,volume:.35};
  const p=h.page();
  try {
    p.v.muted=true;p.v.volume=0;
    await sleep(20);await h.toggle();await sleep(20);
    assert.equal(p.v.muted,false);assert.equal(p.v.volume,.35);
    p.w.document.dispatchEvent(new p.w.Event('pointerdown'));
    p.v.volume=.6;await sleep(15);
    assert.equal(h.store.local['wvfs_audio:https://www.ohli24.net'].volume,.6);
    p.v.dispatchEvent(new p.w.Event('emptied'));p.v.muted=true;p.v.volume=0;
    p.v.dispatchEvent(new p.w.Event('loadedmetadata'));await sleep(15);
    assert.equal(p.v.muted,false);assert.equal(p.v.volume,.6);
  }finally{p.close();}
});

test('Top-layer fullscreen retains iframe parent and leaves site ancestors unchanged',async()=>{
  const h=harness(),p=h.page('<section style="content-visibility:auto;transform:translateY(300px);overflow:hidden"><div class="play-box"><iframe id="video" src="https://michealcdn.com/video/sample"></iframe></div></section>');
  try{
    const box=p.w.document.querySelector('.play-box'),frame=box.firstChild,section=box.parentElement;
    const originalStyle=section.getAttribute('style');let opened=false;
    const originalMatches=box.matches.bind(box);
    box.matches=selector=>selector===':popover-open'?opened:originalMatches(selector);
    box.showPopover=()=>{opened=true;};box.hidePopover=()=>{opened=false;};
    await sleep(20);await h.toggle();await sleep(20);
    assert.equal(opened,true);assert.equal(box.getAttribute('popover'),'manual');
    assert.equal(frame.parentElement,box);assert.equal(box.parentElement,section);
    assert.equal(section.getAttribute('style'),originalStyle);
    await h.toggle();await sleep(10);
    assert.equal(opened,false);assert.equal(box.getAttribute('popover'),null);
    assert.equal(box.getAttribute('style'),null);assert.equal(section.getAttribute('style'),originalStyle);
  }finally{p.close();}
});

test('Blocked audible autoplay keeps sound preference and offers a user-gesture sound button',async()=>{
  const h=harness();h.store.local['wvfs_audio:https://www.ohli24.net']={muted:false,volume:.4};
  const p=h.page();
  try {
    Object.defineProperty(p.v,'readyState',{configurable:true,value:2});
    p.v.play=async()=>{if(!p.v.muted)throw new p.w.DOMException('blocked','NotAllowedError');};
    await sleep(20);await h.toggle();await sleep(20);
    assert.equal(p.v.muted,true);
    assert.equal(h.store.local['wvfs_audio:https://www.ohli24.net'].muted,false);
    const button=[...p.w.document.querySelectorAll('button')].find(b=>b.textContent==='소리 켜고 재생');
    assert.ok(button);
    assert.equal(button.style.right,'48px');
    assert.equal(button.style.left,'');
    // The automatic attempt fails too; it must keep the saved sound preference
    // and continue muted, rather than pausing playback or retrying endlessly.
    await sleep(550);
    assert.equal(p.v.muted,true);assert.equal(button.isConnected,true);
    assert.equal(h.store.local['wvfs_audio:https://www.ohli24.net'].muted,false);
    p.v.play=async()=>{};button.click();await sleep(15);
    assert.equal(p.v.muted,false);assert.equal(p.v.volume,.4);assert.equal(button.isConnected,false);
  }finally{p.close();}
});
