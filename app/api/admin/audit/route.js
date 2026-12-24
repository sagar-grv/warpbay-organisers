import {requirePermission} from "../../../../lib/permissions.js";
import {tab} from "../../../../lib/store.js";
import {ACT_H} from "../../../../lib/activity.js";
export const dynamic="force-dynamic";
export async function GET(req){
 const {error}=await requirePermission(req,"admin");if(error)return error;
 try{
  let items;
  if(process.env.VERCEL_ENV!=="preview"&&process.env.STORAGE==="supabase"&&process.env.SUPABASE_URL&&process.env.SUPABASE_SERVICE_KEY){
   const key=process.env.SUPABASE_SERVICE_KEY;
   const response=await fetch(process.env.SUPABASE_URL+"/rest/v1/activity?select=at,user_name,action,area,target,detail&area=in.(access,resources)&order=id.desc&limit=50",{headers:{apikey:key,authorization:"Bearer "+key},signal:AbortSignal.timeout(8000),cache:"no-store"});
   if(!response.ok)throw new Error("Audit unavailable");
   items=(await response.json()).map(r=>({...r,user:r.user_name}));
  }else{
   items=(await tab.read("App Activity",ACT_H)).filter(r=>["access","resources"].includes(r[4])).slice(-50).reverse().map(([at,user,,action,area,target,detail])=>({at,user,action,area,target,detail}));
  }
  return Response.json({items},{headers:{"cache-control":"no-store"}});
 }catch{return Response.json({error:"Administration audit is temporarily unavailable"},{status:503});}
}
