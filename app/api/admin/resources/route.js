import {queue} from "../../../../lib/screen-storage.js";
import {requirePermission} from "../../../../lib/permissions.js";
import {productResourceStatus,validateResourcePatch} from "../../../../lib/resource-guard.js";
import {logActBounded} from "../../../../lib/activity.js";
export const dynamic="force-dynamic";
export const runtime="nodejs";
const headers={"cache-control":"private, no-store"};
export async function GET(req){
 const {error}=await requirePermission(req,"admin");if(error)return error;
 try{return Response.json(await productResourceStatus(await queue()),{headers});}
 catch{return Response.json({error:"Resource policy unavailable"}, {status:503,headers});}
}
export async function PATCH(req){
 const {user,error}=await requirePermission(req,"admin");if(error)return error;
 let patch;try{patch=validateResourcePatch(await req.json());}catch(e){return Response.json({error:e.message},{status:400,headers});}
 try{
  const db=await queue();if(!db.updateResourcePolicy)return Response.json({error:"Persistent resource controls are not available on this backend"},{status:503,headers});
  const status=await db.updateResourcePolicy(patch,user.email);
  await logActBounded(req,{action:"update",area:"resources",target:"free resource policy",detail:Object.keys(patch).join(", ")});
  return Response.json({...status,ceilings:(await productResourceStatus(db)).ceilings,aiEnabled:false},{headers});
 }catch{return Response.json({error:"Resource policy could not be saved"},{status:503,headers});}
}
