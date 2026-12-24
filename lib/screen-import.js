import {normalize} from './screen-shared.js';

const websiteHeader=/^(?:company |business |official )?(?:website(?: url)?|url|web site|domain|site url|website address)$/i;
const social=/(^|\.)(linkedin|facebook|instagram|twitter|x|youtube|tiktok)\.com$/i;
export function worksheetInfo(source) {
  const rows=source.filter(row=>row.some(value=>String(value??'').trim()));
  const head=rows[0]||[];
  const detected=head.findIndex(value=>websiteHeader.test(String(value).trim()));
  if(detected>=0)return {rows,column:detected,header:true};
  const candidates=rows.slice(0,80),width=Math.max(1,...candidates.map(row=>row.length));
  const scores=Array.from({length:width},()=>0);
  for(const row of candidates)for(let i=0;i<width;i++) {
    const raw=String(row[i]??'').trim(),url=normalize([raw]).urls[0];
    if(!url||social.test(new URL(url).hostname))continue;
    scores[i]+=/^https?:\/\//i.test(raw)?3:1;
  }
  const column=scores.indexOf(Math.max(...scores));
  const header=Boolean(head[column]&&!normalize([head[column]]).urls.length&&rows.slice(1,5).some(row=>normalize([row[column]]).urls.length));
  return {rows,column,header};
}
export function websiteValues(info) {
  return info.rows.slice(info.header?1:0).map(row=>String(row[info.column]??'').trim()).filter(Boolean);
}
export function dataWorksheets(sheets) {
  const output=[];
  for(const [name,rows] of Object.entries(sheets)){
    const info=worksheetInfo(rows),values=websiteValues(info),valid=normalize(values).urls.length;
    if(valid&&!(valid<=1&&/^(?:format|template|example|sample)\s*$/i.test(name)))output.push({name,...info,values,valid});
  }
  return output;
}
