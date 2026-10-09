/* Read the rendered Google -> Onnada -> MAL search pages. */
(() => {
  'use strict';
  const normalize=s=>String(s||'').replace(/\s+/g,' ').trim();
  const malLink=(a,href=a.href)=>{
    try{const u=new URL(href);if(!['myanimelist.net','www.myanimelist.net'].includes(u.hostname))return null;
      const m=u.pathname.match(/^\/anime\/(\d+)(?:\/[^/]+)?\/?$/);if(!m)return null;
      return {idMal:Number(m[1]),name:normalize(a.querySelector('strong,h3,.title')?.textContent)||normalize(a.textContent)||normalize(a.querySelector('img')?.alt)||normalize(a.getAttribute('title')),malURL:'https://myanimelist.net/anime/'+m[1]};
    }catch{return null;}
  };
  chrome.runtime.onMessage.addListener((m,sender,reply)=>{
    if(sender.id!==chrome.runtime.id)return;
    const host=location.hostname;
    if(m.type==='WVX_GOOGLE_MAL'&&['www.google.com','www.google.co.kr'].includes(host)){
      if(location.pathname.startsWith('/sorry')){reply({blocked:true});return;}
      const candidates=new Map();
      for(const a of document.querySelectorAll('a[href]'))try{
        if(!a.querySelector('h3'))continue;
        let u=new URL(a.href);
        if(u.pathname==='/url')u=new URL(u.searchParams.get('q')||u.searchParams.get('url'));
        const value=malLink(a,u.href);
        if(value?.name&&!candidates.has(value.idMal))candidates.set(value.idMal,value);
      }catch{}
      reply({candidates:[...candidates.values()],empty:!candidates.size,ready:document.readyState!=='loading',done:document.readyState==='complete'});return;
    }
    if(m.type==='WVX_SEARCH_ONNADA'&&['www.google.com','www.google.co.kr'].includes(host)){
      if(location.pathname.startsWith('/sorry')){reply({blocked:true});return;}
      const urls=[];
      for(const a of document.querySelectorAll('a[href]'))try{
        if(!a.querySelector('h3'))continue;
        let u=new URL(a.href);if(u.pathname==='/url')u=new URL(u.searchParams.get('q')||u.searchParams.get('url'));
        if(!['onnada.com','www.onnada.com'].includes(u.hostname)||!/^\/anime\/\d+\/?$/.test(u.pathname))continue;
        urls.push(u.origin+u.pathname);
      }catch{}
      reply({urls:[...new Set(urls)].slice(0,5),done:document.readyState==='complete'});return;
    }
    if(m.type==='WVX_ONNADA_TITLE'&&['onnada.com','www.onnada.com'].includes(host)){
      const h=document.querySelector('h1'),header=h?.closest('header');
      const spans=[...(header?.querySelectorAll('p span')||[])].map(s=>normalize(s.textContent));
      const english=spans.find(s=>/[A-Za-z]{2}/.test(s)&&!/[가-힣ぁ-んァ-ヶ一-龯]/.test(s));
      const japanese=spans.find(s=>/[ぁ-んァ-ヶ一-龯]/.test(s));
      reply({english,japanese,title:normalize(h?.textContent),done:document.readyState==='complete'});return;
    }
    if(m.type==='WVX_MAL_RESULTS'&&['myanimelist.net','www.myanimelist.net'].includes(host)){
      const content=document.querySelector('#content')||document.querySelector('main')||document.body;
      const candidates=new Map();
      // Actual MAL search title anchors, excluding poster duplicates, read-more
      // links and abbreviated hover popups embedded earlier in the same row.
      const titles=[...content.querySelectorAll('a[data-l-module-id="anime-search-result"][data-l-content-type="anime"][href]')].filter(a=>a.querySelector('strong'));
      const links=titles.length?titles:content.querySelectorAll('a[href]');
      for(const a of links){
        if(a.closest('nav,aside,header,footer'))continue;
        const value=malLink(a);if(!value?.name||candidates.has(value.idMal))continue;
        const row=a.closest('tr,.list,.list-item,.seasonal-anime,.js-categories-seasonal');
        const image=row?.querySelector('img');
        const cover=image?.getAttribute('data-src')||image?.getAttribute('data-srcset')?.split(/[\s,]/)[0]||image?.getAttribute('src');
        const cells=row?.tagName==='TR'?[...row.children].map(c=>normalize(c.textContent)):[];
        const format=cells.find(t=>/^(TV|Movie|OVA|ONA|Special|Music|TV Special)$/.test(t));
        candidates.set(value.idMal,{...value,coverImage:{medium:cover&&new URL(cover,location.href).href},format});
      }
      if(!candidates.size&&(document.querySelector('iframe[src*="captcha"],#challenge-form')||/captcha|challenge/.test(location.pathname))){reply({blocked:true});return;}
      reply({candidates:[...candidates.values()],empty:!candidates.size,ready:document.readyState!=='loading',done:document.readyState==='complete'});
    }
  });
})();
