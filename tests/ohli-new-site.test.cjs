const {test}=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const {harness,sleep,read}=require('./harness.cjs');
const ctx=vm.createContext({URL});vm.runInContext(read('shared.js'),ctx);const C=ctx.WVCore;

test('New Ohli domain and /e/ episode URLs parse',()=>{
  assert.equal(C.isOhli('https://ani.ohli24.com/e/'+encodeURIComponent('마유비 검첩 9화')),true);
  assert.equal(C.isOhli('https://www.ohli24.net/59616/'+encodeURIComponent('86-에이티식스-2기-11화')+'.html'),true);
  assert.equal(C.isOhli('https://example.com/e/'+encodeURIComponent('마유비 검첩 9화')),false);
  const mid=C.fromURL('https://ani.ohli24.com/e/'+encodeURIComponent('마유비 검첩 9화'));
  assert.equal(mid.title,'마유비 검첩');assert.equal(mid.episode,9);
  const last=C.fromURL('https://ani.ohli24.com/e/'+encodeURIComponent('마유비 검첩 12화')+'(%E5%AE%8C)');
  assert.equal(last.title,'마유비 검첩');assert.equal(last.episode,12);
  assert.equal(C.splitTitle('마유비 검첩 12화(完)').episode,12);
  assert.equal(C.splitTitle('마유비 검첩 12화(完)').title,'마유비 검첩');
  assert.equal(C.fromURL('https://example.com/12345'),null);
});

const epNavHTML=(h1,prevHref,nextHref)=>{
  const prev=prevHref?`<a class="btn-white" rel="prev" href="${prevHref}">‹ 이전화</a>`:'';
  const next=nextHref?`<a class="btn-white" rel="next" href="${nextHref}">다음화 ›</a>`:'';
  return `<!doctype html><html><head><title>${h1} - 애니24</title></head><body><h1>${h1}</h1><div class="view-content"><div class="anime-reader bg-black w-full"><iframe src="https://michealcdn.com/video/sample" class="aspect-video w-full"></iframe></div></div><div class="ep-nav">${prev}${next}</div></body></html>`;
};
const epURL=slug=>'https://ani.ohli24.com/e/'+encodeURIComponent(slug);

test('New Ohli ep-nav moves to adjacent episodes',async()=>{
  const h=harness({url:epURL('마유비 검첩 9화')});
  const p=h.page(epNavHTML('마유비 검첩 9화','/e/'+encodeURIComponent('마유비 검첩 8화'),'/e/'+encodeURIComponent('마유비 검첩 10화')));
  try{
    await sleep(30);await h.toggle();await sleep(40);
    const next=await p.send({type:'WVFS_NEXT'});
    assert.equal(next.ok,true);assert.match(decodeURIComponent(next.url),/마유비 검첩 10화$/);
    assert.equal(h.navigations.length,1);
  }finally{p.close();}
});

test('New Ohli last episode reports no next but moves prev and reads episode',async()=>{
  const h=harness({url:epURL('마유비 검첩 12화')+'(%E5%AE%8C)'});
  const p=h.page(epNavHTML('마유비 검첩 12화(完)','/e/'+encodeURIComponent('마유비 검첩 11화'),null));
  try{
    await sleep(30);await h.toggle();await sleep(40);
    const meta=p.w.WVFeature.metadata();
    assert.equal(meta.title,'마유비 검첩');assert.equal(meta.episode,12);
    const next=await p.send({type:'WVFS_NEXT'});
    assert.equal(next.ok,false);assert.equal(h.navigations.length,0);
    const prev=await p.send({type:'WVFS_PREV'});
    assert.equal(prev.ok,true);assert.match(decodeURIComponent(prev.url),/마유비 검첩 11화$/);
  }finally{p.close();}
});

test('Ohli toolbar protects its geometry and leaves transparent areas click-through',async()=>{
  const h=harness({url:'https://a101.ohli24.com/e/sample'});
  const p=h.page(epNavHTML('sample','',''));
  try{
    await sleep(30);await h.toggle();await sleep(40);
    const bar=p.w.document.querySelector('#wvfs-v6-bar');
    assert.equal(bar.style.pointerEvents,'none');
    assert.equal(bar.style.width,'max-content');
    assert.equal(bar.style.height,'auto');
    for(const key of ['position','width','height','pointer-events'])
      assert.equal(bar.style.getPropertyPriority(key),'important');
    assert.equal(bar.style.position,'absolute');
    bar.testShadow.getElementById('web-full').click();
    assert.equal(bar.style.position,'fixed');
    assert.equal(bar.style.pointerEvents,'none');
  }finally{p.close();}
});
