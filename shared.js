/* Shared, side-effect-free rules used by the service worker and media frames. */
(() => {
  'use strict';
  const normalize = text => String(text || '').normalize('NFKC').replace(/\s+/g, ' ').trim();
  function splitTitle(text) {
    const value = normalize(text);
    const match = value.match(/^(.*?)\s*(?:제\s*)?(\d+(?:\.\d+)?)\s*(?:화|회|話)\s*(\([^)]*\))?\s*$/);
    return match ? {title: normalize(match[1]), episode: Number(match[2])} : {title: value, episode: null};
  }
  function fromURL(href) {
    try {
      const path = decodeURIComponent(new URL(href).pathname);
      const old = path.match(/\/([^/]+)-(\d+(?:\.\d+)?)화\.html$/);
      if (old) return {title: normalize(old[1].replace(/-/g, ' ')), episode: Number(old[2])};
      // 신형(ani.ohli24.com): /e/마유비 검첩 5화, /e/마유비 검첩 12화(完)
      const cur = path.match(/\/e\/(.+?)\s+(\d+(?:\.\d+)?)\s*화\s*(\([^)]*\))?$/);
      if (cur) return {title: normalize(cur[1]), episode: Number(cur[2])};
      return null;
    } catch { return null; }
  }
  const isOhli = href => { try { return /(^|\.)ohli24\.(com|net)$/i.test(new URL(href).hostname); } catch { return false; } };
  function intervals(results, duration) {
    if (!Number.isFinite(duration) || duration <= 0) return [];
    const candidates = (results || []).filter(r => ['op', 'ed'].includes(r.skipType) &&
      Number.isFinite(r.interval?.startTime) && Number.isFinite(r.interval?.endTime))
      .map(r=>({...r,interval:{startTime:Math.max(0,Math.min(duration,r.interval.startTime)),
        endTime:Math.max(0,Math.min(duration,r.interval.endTime))}}))
      .filter(r=>r.interval.endTime>r.interval.startTime);
    const difference=r=>Number.isFinite(r.episodeLength)?Math.abs(r.episodeLength-duration):Infinity;
    const chosen = ['op', 'ed'].map(type => candidates.filter(r => r.skipType === type)
      .sort((a,b) => difference(a)-difference(b))[0])
      .filter(Boolean).map(r => ({type:r.skipType,start:r.interval.startTime,end:Math.min(duration,r.interval.endTime),id:r.skipId,source:r.source||'AniSkip'}));
    if (chosen.length === 2 && chosen[0].start < chosen[1].end && chosen[1].start < chosen[0].end) return [];
    return chosen;
  }
  function skipDecision(interval, time, automatic, consumed) {
    if (!interval || !Number.isFinite(time) || time < Math.max(0,interval.start-1) || time >= interval.end) return 'hidden';
    if (automatic && !consumed) return time >= interval.start ? 'auto' : 'hidden';
    return 'manual';
  }
  function animeChoice(candidates, japanese, korean, year) {
    const name = normalize(japanese).toLowerCase();
    const season = normalize(korean).match(/(?:^|\s)(\d+)\s*기(?:\s|$)/)?.[1];
    const exact = candidates.filter(c => c.idMal > 0 && [c.title?.native,c.title?.romaji,c.title?.english,...(c.synonyms||[])]
      .some(t => normalize(t).toLowerCase() === name));
    const filtered = exact.filter(c => (!year || c.seasonYear === year) && (!season ||
      new RegExp(`(?:season\\s*${season}|${season}(?:nd|rd|th)?\\s*season|第?${season}期)`, 'i')
        .test(Object.values(c.title||{}).join(' ')+' '+(c.synonyms||[]).join(' '))));
    return filtered.length === 1 ? filtered[0] : null;
  }
  globalThis.WVCore = {normalize,splitTitle,fromURL,isOhli,intervals,skipDecision,animeChoice};
})();
