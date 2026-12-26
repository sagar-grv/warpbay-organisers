import {TESTIMONIAL_SELECTOR} from "./ownership-scope.js";
// Structured facts and contacts: values are retained only in the scope that
// supplied them. A publisher is not an event organiser or venue by implication.
export const clean = value => typeof value === "string" ? value.replace(/\s+/g," ").trim() : "";
export const norm = value => clean(value).toLowerCase().replace(/[^\p{L}\p{N}]/gu,"");
export const textValue = (value,max=220) => {
  const s=clean(value);
  return s.length<=max&&!/^(?:n\/?a|unknown|undefined|null|not available|not applicable|tbd|to be announced|[-–—]+|placeholder|\[email protected\])$/i.test(s)?s:"";
};
export const types = node => [].concat(node?.["@type"]||[]).filter(t=>typeof t==="string").map(t=>t.split(/[\/#:]/).pop());
export const isOrg = n => types(n).some(t=>/^(?:Organization|LocalBusiness|Corporation|ProfessionalService|EducationalOrganization|NGO|GovernmentOrganization|TradeAssociation)$/i.test(t));
export const isEvent = n => types(n).some(t=>/Event(?:Series)?$/i.test(t));
export const publicUrl = (value,base) => {
  if(typeof value!=="string"||!value.trim())return "";
  try{const u=new URL(value,base);return /^https?:$/.test(u.protocol)&&!u.username&&!u.password?u.href:"";}catch{return "";}
};
const host = value=>new URL(value).hostname.toLowerCase().replace(/^www\./,"").replace(/\.$/,"");
export const sameHost = (a,b) => {try{return host(new URL(a,b))===host(b);}catch{return false;}};
export const rootUrl = (value,base) => {const url=publicUrl(value,base);return Boolean(url&&sameHost(url,base)&&new URL(url).pathname==="/");};

export function structuredGraph($,pageUrl,microdata=[]){
  const nodes=[],ids=new Map(),roots=new Set(),relationship=new WeakMap();
  const visit=(node,scope,level=0)=>{
    if(!node||typeof node!=="object"||level>24||nodes.length>=3000)return;
    if(Array.isArray(node)){for(const entry of node)visit(entry,scope,level+1);return;}
    nodes.push(node);relationship.set(node,scope);if(scope==="root")roots.add(node);
    const id=publicUrl(node["@id"],pageUrl);
    if(id){
      const prev=ids.get(id)||{};
      // Reference-only fragments must not overwrite the full definition.
      ids.set(id,{...prev,...Object.fromEntries(Object.entries(node).filter(([k,v])=>k!=="@id"&&v!==null&&v!=="")), "@id":node["@id"]});
    }
    for(const [key,value] of Object.entries(node)){
      if(key==="@context")continue;
      visit(value,key==="@graph"&&scope==="root"?"root":key,level+1);
    }
  };
  $('script[type="application/ld+json"]').each((_,el)=>{if($(el).closest(TESTIMONIAL_SELECTOR).length)return;try{visit(JSON.parse($(el).text()),"root");}catch{}});
  for(const node of microdata)visit(node,"root");
  const resolve = value=>{
    if(typeof value==="string")return /^(?:https?:|#|\/)/i.test(value)?ids.get(publicUrl(value,pageUrl))||null:{name:clean(value)};
    if(!value||typeof value!=="object"||Array.isArray(value))return null;
    const ref=ids.get(publicUrl(value["@id"],pageUrl));
    return ref?{...ref,...value}:value;
  };
  const resolved=nodes.map(resolve).filter(Boolean);
  const orgs=[];
  for(const raw of nodes){
    const n=resolve(raw);if(!isOrg(n)||!textValue(n.name,120))continue;
    const scope=relationship.get(raw),ownUrl=rootUrl(n.url,pageUrl),namedUrl=publicUrl(n.url,pageUrl);
    // Explicit root-domain URL or a top-level matching site brand is required.
    // Entity URLs on directories and nested sponsor/performer/venue nodes aren't owners.
    if(["sponsor","funder","performer","attendee","location","address","member","employee","author","provider","seller","offers"].includes(scope))continue;
    if(ownUrl)orgs.push({n,rank:scope==="publisher"?5:roots.has(raw)?4:3});
    else if((scope==="publisher"||roots.has(raw))&&(!namedUrl||sameHost(namedUrl,pageUrl)))orgs.push({n,rank:1});
  }
  const siteName=textValue($('meta[property="og:site_name"]').attr("content"),120);
  const eligible=orgs.filter(({n,rank})=>rank>=3||siteName&&norm(n.name)===norm(siteName));
  eligible.sort((a,b)=>b.rank-a.rank||Number(norm(b.n.name)===norm(siteName))-Number(norm(a.n.name)===norm(siteName)));
  const best=eligible[0],competing=eligible.some(({n,rank})=>rank===best?.rank&&norm(n.name)!==norm(best.n.name)&&norm(best.n.name)!==norm(siteName));
  return {nodes:resolved,resolve,org:competing?null:best?.n||null,siteName};
}

const emailPattern=/^[A-Z0-9.!#$%&'*+\/=?^_`{|}~-]+@[A-Z0-9-]+(?:\.[A-Z0-9-]+)*\.[A-Z]{2,63}$/i;
export const emailDomain = value=>String(value||"").split("@")[1]?.toLowerCase()||"";
export const siteMailbox = (email,url) => {try{const h=host(url),d=emailDomain(email);return d===h||d.endsWith("."+h);}catch{return false;}};
export const businessEmail = value => {
  const s=clean(value).replace(/^mailto:/i,"").split("?")[0];
  return s.length<=254&&emailPattern.test(s)&&emailDomain(s).split(".").every(label=>/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(label))&&! /^(?:no[._-]?reply|donotreply|privacy|abuse|careers|jobs|webmaster|dpo|example|yourname|test)@/i.test(s)&&! /(?:^|\.)(?:example\.(?:com|org|net)|example\.invalid)$/i.test(emailDomain(s))?s:"";
};
export const businessPhone = value=>{
  const s=clean(value).replace(/^tel:/i,""),digits=s.replace(/\D/g,"");
  if(!/^\+?[\d\s().-]{8,30}$/.test(s)||digits.length<8||digits.length>15||new Set(digits).size===1)return "";
  if(/^(?:\+?\d{1,3}[ .()-]*)?0{8,}$/.test(s.replace(/[ .()-]/g,"")))return "";
  return s;
};
export const contactPage = url => /(?:^|\/)(?:contact(?:[-_]?us)?|reach[-_]us|connect[-_]with[-_]us|get[-_]in[-_]touch|enquir(?:y|ies)|inquir(?:y|ies))(?:[-_/.]|$)/i.test(new URL(url).pathname);
export const legalPage = url => /^\/(?:terms-of-service|terms-and-conditions|legal-notice|imprint|impressum)\/?$/i.test(new URL(url).pathname);
const thirdParty=/\b(?:sponsors?|exhibitors?|speakers?|participants?|delegates?|venue|hotel|partners?|advertis(?:er|ing)|media partner|web design|developed by|powered by|ticketing agent|press contact|careers?|jobs|privacy|data protection)\b/i;
const roleMailbox=/^(?:info|hello|contact|sales|events|enquiries|inquiries|business|office|partnerships)@/i;
const explicitBusiness=/\b(?:business|company|office|general|organis[ae]r|organis[ae]tion|sales)\s+(?:inquir(?:y|ies)|enquir(?:y|ies)|contacts?|e-?mail|phone|telephones?)\b/i;
const labels={email:/\b(?:e[ -]?mail(?: us)?|contact us at|enquiries|inquiries)\s*[:.]?\s*([A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,63})/i,phone:/\b(?:business phone|phone|tel(?:ephone)?|mobile|call(?: us)?)\s*[:.]?\s*(\+?\d[\d .()-]{7,24}\d)/i};
const emailText=/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,63}\b/gi;
// The local block, not the complete document, determines attribution.
export function contactCandidates($,pageUrl,org,resolve){
  const values={email:[],phone:[]};
  const add=(field,value,rank,kind)=>{
    const normalized=field==="email"?businessEmail(value):businessPhone(value);
    if(normalized)values[field].push({value:normalized,rank,kind});
  };
  const pushOrg=(node,rank)=>{for(const [field,prop] of [["email","email"],["phone","telephone"]])for(const value of [].concat(node?.[prop]||[]))add(field,value,rank,"organisation metadata");};
  if(org){
    pushOrg(org,100);
    for(const value of [].concat(org.contactPoint||[])){const cp=resolve(value);if(cp&&!thirdParty.test(clean(cp.contactType))&&!/technical support|customer support|fax/i.test(clean(cp.contactType)))pushOrg(cp,95);}
  }
  const isContact=contactPage(pageUrl);
  const copy=$("body").clone();
  copy.find("script,style,noscript,svg,iframe,nav,header,form,[hidden],[aria-hidden=true],[style*='display:none'],[style*='display: none']").remove();
  const contactElements=copy.find("a[href],p,address,li,td,span,div").filter((_,element)=>{
    const el=$(element),href=el.attr("href")||"";
    if(/^mailto:|^tel:/i.test(href))return true;
    if(el.children().length&&!el.is("p,address,li,td"))return false;
    const txt=clean(el.text());return txt.length>0&&txt.length<=360&&(/@/.test(txt)||/\d[\d .()-]{7,}/.test(txt));
  }).slice(0,1000);
  contactElements.each((_,element)=>{
    const el=$(element);
    const block=el.closest("p,li,article,section,address,td,div");
    const context=clean(block.text()).slice(0,600);
    const heading=clean(block.find("h1,h2,h3,h4").first().text()||block.prev("h1,h2,h3,h4,strong").text());
    // Check specific ancestors' titles, attributes and preceding headings,
    // rather than treating a sponsor or speaker email as a business contact.
    let excluded=thirdParty.test(heading);
    for(const ancestor of el.parents("article,section,li,div").toArray().slice(0,5)){
      const a=$(ancestor),title=clean(a.find(">h1,>h2,>h3,>h4").first().text());
      if(thirdParty.test(title+" "+(a.attr("class")||"").replace(/[-_]/g," ")+" "+(a.attr("id")||"").replace(/[-_]/g," ")))excluded=true;
    }
    if(excluded||(!explicitBusiness.test(context)&&thirdParty.test(context)))return;
    const footer=el.closest("footer,[class*=footer],[id*=footer]").length>0;
    const href=el.attr("href")||"";
    const txt=clean(el.text());
    const direct=el.children().length===0||el.is("p,address,li,td")&&txt.length<300;
    if(href.startsWith("mailto:")){
      const v=href.slice(7);if((isContact||footer)&&siteMailbox(businessEmail(v),pageUrl)||isContact&&explicitBusiness.test(context))add("email",v,isContact?80:70,"contact link");
    }
    if(href.startsWith("tel:")&&(isContact||footer))add("phone",href.slice(4),isContact?80:70,"contact link");
    if(!direct||!txt||txt.length>360)return;
    for(const e of txt.match(emailText)||[]){
      const local=siteMailbox(e,pageUrl);
      const named=labels.email.test(txt)||explicitBusiness.test(context);
      if((isContact||footer)&&local||isContact&&named&&(explicitBusiness.test(context)||labels.email.test(txt))||local&&roleMailbox.test(e)&&new URL(pageUrl).pathname==="/")add("email",e,isContact?76:footer?65:45,"published business contact");
    }
    if(isContact||footer){
      const labelled=txt.match(labels.phone)?.[1];
      if(labelled)add("phone",labelled,isContact?77:65,"labelled telephone");
      else if(isContact&&/^\+\d[\d .()-]{7,25}\d$/.test(txt))add("phone",txt,60,"contact page telephone");
    }
  });
  return Object.fromEntries(Object.entries(values).map(([field,items])=>{
    items.sort((a,b)=>b.rank-a.rank||Number(field==="email"&&siteMailbox(b.value,pageUrl))-Number(field==="email"&&siteMailbox(a.value,pageUrl))||Number(field==="email"&&roleMailbox.test(b.value))-Number(field==="email"&&roleMailbox.test(a.value)));
    // Multiple equally attributed values are valid contacts; the stable first
    // is the primary. Do not predict addresses or telephone country codes.
    return [field,items[0]];
  }).filter(([,v])=>v));
}
