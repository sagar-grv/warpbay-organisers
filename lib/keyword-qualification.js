// These phrases qualify a lead for the tester's keyword view. They are
// not evidence that the website owner is an event organiser.
export const EVENT_QUALIFICATION_KEYWORDS=['Upcoming Events','Events','Get Your Pass','Register Now','Visit Website','Book Your Pass','Event Calendar','Book Your Spot'];
const patterns=EVENT_QUALIFICATION_KEYWORDS.map(phrase=>[phrase,new RegExp('\\b'+phrase.split(/\s+/).join('\\s+')+'\\b','i')]);
export function keywordQualification(pages){
 const found=new Map();
 for(const p of pages||[]){
  if(p.external||p.error||!p.url||!/^https?:\/\//i.test(p.url))continue;
  const text=[p.facts?.meta_title?.value,p.facts?.meta_description?.value,p.text].filter(Boolean).join(' ').replace(/\s+/g,' ').trim();
  for(const [keyword,pattern] of patterns){if(found.has(keyword))continue;const hit=pattern.exec(text);if(hit)found.set(keyword,{keyword,source:p.url,excerpt:text.slice(Math.max(0,hit.index-65),hit.index+hit[0].length+80).trim()});}
 }
 return {matched:found.size>0,matches:[...found.values()],version:'event-keywords-v1'};
}
