import {logAct} from "../../../lib/activity.js";
import {listAccounts,changeUser,admins} from "../../../lib/users.js";
import {requirePermission} from "../../../lib/permissions.js";
export const dynamic="force-dynamic";
export async function GET(req){
 const {user,error}=await requirePermission(req,"admin");if(error)return error;
 try{
  const accounts=await listAccounts();
  return Response.json({admins:admins(),users:accounts.map(a=>a.email),accounts,me:user.email},{headers:{"cache-control":"no-store"}});
 }catch{return Response.json({error:"Account store unavailable. Access changes are disabled."},{status:503});}
}
export async function POST(req){
 const {user,error}=await requirePermission(req,"admin");if(error)return error;
 if (process.env.VERCEL && (process.env.VERCEL_ENV === "preview" || !((process.env.STORAGE === "supabase" && process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_KEY) || (process.env.GOOGLE_SERVICE_ACCOUNT_JSON && process.env.SHEET_ID)))) return Response.json({error:"A durable production account store is required for access changes"},{status:503});
 const b=await req.json().catch(()=>null);
 const email=String(b?.email||"").toLowerCase().trim();
 if(email.length>254||!/^[^@\s]+@[^@\s]+\.[a-z]{2,}$/i.test(email)||!["add","remove","role"].includes(b?.action))return Response.json({error:"Enter a valid email and action"},{status:400});
 if(admins().includes(email))return Response.json({error:"Built-in administrators cannot be changed here"},{status:400});
 if(b.action==="role"&&!["viewer","operator"].includes(b.role))return Response.json({error:"Choose viewer or operator"},{status:400});
 try{
  const exists=(await listAccounts()).some(a=>a.email===email);
  if(b.action==="add"&&exists)return Response.json({error:"Account already has access"},{status:409});
  if(b.action!=="add"&&!exists)return Response.json({error:"Account not found"},{status:404});
  const action=b.action==="role"?"role:"+b.role:b.action;
  await changeUser(email,action,user.email);
  await logAct(req,{action:b.action==="add"?"create":b.action==="remove"?"delete":"update",area:"access",target:email,detail:action,who:{user:user.email,role:"admin"}});
  return Response.json({ok:true});
 }catch{return Response.json({error:"Unable to save access changes"},{status:503});}
}
