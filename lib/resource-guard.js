export const FREE_CEILINGS=Object.freeze({dailyAttempts:2000,monthlyAttempts:20000,maxPending:10000,maxDbBytes:350000000,dailyRequests:3000,monthlyRequests:60000,monthlyResponseBytes:1500000000});
export const DEFAULT_FREE_POLICY={...FREE_CEILINGS,paused:false};
const MIN={maxPending:1,maxDbBytes:1000000};
export const freeMode=()=>process.env.VERCEL==="1"||process.env.SCREEN_FREE_MODE==="1";
export function validateResourcePatch(input){
 if(!input||typeof input!=="object"||Array.isArray(input))throw new TypeError("A policy object is required");
 const patch={};
 for(const [key,value] of Object.entries(input)){
  if(key==="paused"){if(typeof value!=="boolean")throw new TypeError("Paused must be true or false");patch.paused=value;continue;}
  if(!Object.hasOwn(FREE_CEILINGS,key)||!Number.isSafeInteger(value)||value<(MIN[key]??0)||value>FREE_CEILINGS[key])throw new RangeError(key+" exceeds the free-resource safety range");
  patch[key]=value;
 }
 if(!Object.keys(patch).length)throw new TypeError("No policy changes supplied");
 return patch;
}
// Legacy DB CHECK caps (pre-2026-12-29) stored policy at most 200/day, 2500/month.
// Until supabase/migrations/20261229_scale_ceilings.sql is applied by a privileged
// role, stored values at/below those caps are legacy defaults, not admin intent:
// effective policy raises them to the new ceilings. Pause still applies. Admin
// values above the legacy caps are honoured as stored.
export const LEGACY_DB_CAPS=Object.freeze({dailyAttempts:200,monthlyAttempts:2500});
export function effectivePolicy(policy={}){
 const out={...policy};
 for(const [key,legacy] of Object.entries(LEGACY_DB_CAPS))if(!(Number(out[key])>legacy))out[key]=FREE_CEILINGS[key];
 return out;
}
// Clamp a patch to what the legacy DB CHECK constraints accept; the effective
// layer above re-raises attempts, so saving from admin never fails on the old cap.
export function legacyDbPatch(patch={}){
 const out={...patch};
 for(const [key,legacy] of Object.entries(LEGACY_DB_CAPS))if(key in out)out[key]=Math.min(Number(out[key])||0,legacy);
 return out;
}
export async function productResourceStatus(db){
 if(db.resourceStatus){const data=await db.resourceStatus();if(!data?.policy||!data?.usage)throw Error("Resource policy unavailable");
  const policy=effectivePolicy(data.policy),usage=data.usage;
  const blocked=(data.blocked||[]).filter(r=>!/Daily scan budget|Monthly scan budget/.test(r));
  if(usage.dailyAttempts>=policy.dailyAttempts)blocked.push("Daily scan budget reached; resets at UTC midnight");
  if(usage.monthlyAttempts>=policy.monthlyAttempts)blocked.push("Monthly scan budget reached; resets on the first UTC day");
  const canScan=!policy.paused&&usage.dailyAttempts<policy.dailyAttempts&&usage.monthlyAttempts<policy.monthlyAttempts&&usage.dbBytes+1000000<policy.maxDbBytes;
  return {...data,policy,blocked,canScan,ceilings:FREE_CEILINGS,aiEnabled:false};}
 if(freeMode())throw Error("Resource policy is not configured. Cloud processing is paused.");
 return {policy:DEFAULT_FREE_POLICY,usage:{dailyAttempts:0,monthlyAttempts:0,dailyRequests:0,monthlyRequests:0,monthlyResponseBytes:0,dbBytes:0,pending:0},blocked:[],canScan:true,canRead:true,ceilings:FREE_CEILINGS,aiEnabled:false};
}
export async function reserveProductRead(db,estimatedBytes){
 if(!Number.isSafeInteger(estimatedBytes)||estimatedBytes<1||estimatedBytes>3500000)return Response.json({error:"Reduce the response size or export a smaller part."},{status:413});
 try{
  if(db.reserveApi){if(await db.reserveApi(estimatedBytes))return null;return Response.json({error:"Free API resource budget is paused or exhausted. Please wait for the UTC budget reset or contact your administrator."},{status:429,headers:{"cache-control":"private, no-store"}});}
  return freeMode()?Response.json({error:"Resource guard is unavailable. Processing is paused to protect the free plan."},{status:503}):null;
 }catch{return Response.json({error:"Resource guard unavailable. Try again later."},{status:503});}
}
export const jsonWithinLimit=(value,limit=3500000)=>Buffer.byteLength(JSON.stringify(value),"utf8")<=limit;
