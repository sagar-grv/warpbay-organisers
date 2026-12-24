import {requirePermission} from "./permissions.js";

// The existing authenticated production smoke/scheduler credential has narrowly scoped
// access only to read and submit screening jobs, never to exports, reviews or administration.
export async function requireProductPermission(req,permission){
 const secret=process.env.CRON_SECRET;
 if(secret&&req.headers.get("authorization")==="Bearer "+secret&&["read","scan"].includes(permission))return {user:{role:"system",permissions:["read","scan"]},error:null};
 return requirePermission(req,permission);
}
