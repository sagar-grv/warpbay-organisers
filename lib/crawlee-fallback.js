import { BasicCrawler } from '@crawlee/basic';
import { Configuration } from '@crawlee/core';
import { load } from 'cheerio';
import { get } from './scrape.js';

const host = url => new URL(url).hostname.replace(/^www\./, '');
const denied = record => [401,403,429].includes(record?.code) || /robots|blocked|private address/i.test(record?.err || record?.errorCategory || '');
const recoverable = record => ['dns','network','timeout','tls'].includes(record?.errorCategory) || [408,404,410,500,502,503,504,520,521,522,524].includes(record?.code);
export function canRecoverWithCrawlee(records) {
  return records.length > 0 && records.every(record => !record.ok) && !records.some(denied) && records.some(recoverable);
}

// Secondary engine only for technical failures. The safe HTTP fetcher still
// enforces public network destinations, robots, redirects, and timeouts.
export async function recoverWithCrawlee(input, { fetchPage=get, maxPages=8, timeoutMs=30000 }={}) {
  const origin=new URL(input).origin+'/', domain=host(origin), deadline=Date.now()+timeoutMs;
  const records=[], seen=new Set([origin]); let attempts=0, stopped=false;
  const fetch=async url=>{
    if(stopped||attempts>=maxPages||Date.now()+500>=deadline)return null;
    attempts++;
    try{return await fetchPage(url,Math.min(7000,Math.max(500,deadline-Date.now())));}
    catch(error){return {ok:false,url,err:String(error.message).slice(0,100)};}
  };
  const crawler=new BasicCrawler({maxRequestsPerCrawl:maxPages,maxConcurrency:1,maxRequestRetries:0,requestHandlerTimeoutSecs:35,
    async requestHandler({request,crawler}){
      let page=await fetch(request.url);if(!page)return;
      if(denied(page)){stopped=true;return;}
      if(!page.ok&&request.url===origin){const alternate=new URL(origin);alternate.hostname=alternate.hostname.startsWith('www.')?alternate.hostname.slice(4):'www.'+alternate.hostname;const retry=await fetch(alternate.href);if(retry&&denied(retry)){stopped=true;return;}if(retry?.ok)page=retry;}
      if(!page.ok||!URL.canParse(page.url||request.url))return;
      const external=host(page.url||request.url)!==domain;
      records.push({...page,url:page.url||request.url,external,fetchedAt:new Date().toISOString()});
      if(external)return;
      const links=[],$=load(page.html||'');
      $('a[href]').each((_,el)=>{try{const u=new URL($(el).attr('href'),page.url);u.hash='';if(host(u.href)!==domain||!/^https?:$/.test(u.protocol)||u.username||u.password||/login|checkout|\.(pdf|jpg|png|zip)$/i.test(u.pathname))return;const label=($(el).text()||$(el).attr('aria-label')||$(el).find('img').attr('alt')||'').trim();const description=label+' '+u.pathname.replace(/[-_/]/g,' ');if(!/about|contact|organis|organiz|event|conference|summit|expo|exhibit|register|calendar|pass|portfolio|terms|venue|trade.show/i.test(description))return;for(const key of [...u.searchParams.keys()])if(/^utm_|^fbclid$|^gclid$/i.test(key))u.searchParams.delete(key);if(seen.has(u.href))return;seen.add(u.href);let score=10;if(/about|who we are|contact|company profile|terms/i.test(description))score=90;if(/upcoming events|event calendar|our events|event portfolio/i.test(description))score=85;if(/register now|get your pass|book your spot|book your pass|visit website/i.test(label))score=75;links.push({url:u.href,score});}catch{}});
      if(!stopped&&Date.now()<deadline){const queue=links.sort((a,b)=>b.score-a.score).slice(0,Math.max(0,maxPages-attempts));if(queue.length)await crawler.addRequests(queue.map(({url})=>({url})),{forefront:true});}
    }
  },new Configuration({persistStorage:false}));
  await crawler.run([{url:origin}]);return records;
}
