import {whoami} from "./session.js";
import {listAccounts} from "./users.js";
import {permissionsFor} from "./access-policy.js";
export async function requirePermission(req,permission){
 const identity=await whoami(req);
 if(!identity)return {user:null,error:Response.json({error:"Sign in required"},{status:401})};
 let role=identity.admin?"admin":null;
 if(!role){
  try{role=(await listAccounts()).find(a=>a.email===identity.email)?.role||null;}
  catch{return {user:null,error:Response.json({error:"Access verification unavailable"},{status:503})};}
 }
 const permissions=permissionsFor(role);
 if(!permissions.includes(permission))return {user:null,error:Response.json({error:"You do not have permission for this action"},{status:403})};
 return {user:{...identity,role,permissions},error:null};
}
