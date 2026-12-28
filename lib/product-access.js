import {requirePermission} from "./permissions.js";

// The existing authenticated production smoke/scheduler credential has narrowly scoped
// access only to read, submit and export screening jobs (export is the same data
// as read, needed for production verification), never reviews or administration.
export async function requireProductPermission(req,permission){
 const secret=process.env.CRON_SECRET;
 if(secret&&req.headers.get("authorization")==="Bearer "+secret&&["read","scan","export"].includes(permission))return {user:{role:"system",permissions:["read","scan","export"]},error:null};
 return requirePermission(req,permission);
}
