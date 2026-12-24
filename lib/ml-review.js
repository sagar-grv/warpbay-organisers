// Optional offline text model. The training corpus and weights stay in the
// ignored private data directory. Hosted workers without weights remain rules-first.
import fs from 'node:fs';
import path from 'node:path';
let model,loaded=false;
export function loadPrivateModel(){
 if(loaded)return model;loaded=true;
 try{const file=process.env.SCREEN_ML_MODEL_FILE||path.join(process.cwd(),'data','models','warpbay-word-lr-v1.json');const raw=JSON.parse(fs.readFileSync(file,'utf8'));if(raw.version!=='warpbay-word-lr-v1'||!Array.isArray(raw.coefficients)||!Array.isArray(raw.idf)||raw.coefficients.length!==raw.idf.length||!raw.vocabulary||!Array.isArray(raw.stopWords)||!Number.isFinite(raw.intercept)||!raw.coefficients.every(Number.isFinite)||!raw.idf.every(Number.isFinite)||!Object.values(raw.vocabulary).every(i=>Number.isInteger(i)&&i>=0&&i<raw.coefficients.length))return null;model={...raw,stopSet:new Set(raw.stopWords)};return model;}catch{return null;}
}
function codepoints(s){return Array.from(s);}
export function mlText(pages){
 const seen=new Set(),parts=[];
 for(const p of pages||[]){
  if(p.external||p.error)continue;
  const meta=['meta_title','meta_description'].map(k=>String(p.facts?.[k]?.value||'')).join(' ');
  const t=String(p.text||'').replace(/https?:\/\/\S+|[\p{L}\p{N}_.-]+@[\p{L}\p{N}_.-]+|\b\d{5,}\b/gu,' ');
  const chars=codepoints(t),chunks=[meta];for(let i=0;i<chars.length;i+=650)chunks.push(chars.slice(i,i+650).join(''));
  for(let segment of chunks){segment=segment.replace(/\s+/g,' ').trim().toLowerCase();const key=codepoints(segment).slice(0,160).join('');if(segment&&!seen.has(key)){seen.add(key);parts.push(segment);}}
 }
 return codepoints(parts.join(' ')).slice(0,36000).join('');
}
export function scorePrivateModel(pages,raw=loadPrivateModel()){
 if(!raw)return null;const stop=raw.stopSet||new Set(raw.stopWords||[]);
 const tokens=(mlText(pages).toLowerCase().match(/[\p{L}\p{N}_]{2,}/gu)||[]).filter(t=>!stop.has(t));
 const tf=new Map(),add=t=>{if(Object.hasOwn(raw.vocabulary,t)){const i=raw.vocabulary[t];tf.set(i,(tf.get(i)||0)+1);}};
 for(let j=0;j<tokens.length;j++){add(tokens[j]);if(j+1<tokens.length)add(tokens[j]+' '+tokens[j+1]);}
 let norm=0,dot=0;for(const [i,count] of tf){const v=(1+Math.log(count))*raw.idf[i];norm+=v*v;dot+=v*raw.coefficients[i];}
 const z=raw.intercept+(norm>0?dot/Math.sqrt(norm):0);return 1/(1+Math.exp(-z));
}
export function mlReview(pages,decision,priority){
 if(decision.organizer!==null)return null;
 const m=loadPrivateModel();if(!m)return null;
 const allowed=new Set(['Possible first-party delivery statement','Event record has ownership signals']);
 const witness=(priority?.signals||[]).filter(s=>s.weight>0&&allowed.has(s.reason)&&s.source);
 const score=scorePrivateModel(pages,m),threshold=Number(m.threshold)||0.55;
 return {model:m.version,score:Math.round(score*1000)/1000,threshold,qualified:score>=threshold&&witness.length>0,witness: witness.map(({reason,source})=>({reason,source})),advisory:true};
}
