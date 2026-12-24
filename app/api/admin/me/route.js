import {requirePermission} from "../../../../lib/permissions.js";
export const dynamic="force-dynamic";
export async function GET(req){
 const {user,error}=await requirePermission(req,"read");
 return error||Response.json(user,{headers:{"cache-control":"no-store"}});
}
