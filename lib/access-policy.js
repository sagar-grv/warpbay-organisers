export const ROLE_PERMISSIONS = Object.freeze({viewer: ["read", "export"], operator: ["read", "export", "scan", "review"], admin: ["read", "export", "scan", "review", "admin"]});
export function accountState(rows) {
 const accounts = new Map();
 for (const row of rows) {
  const [raw, action, by, at] = Array.isArray(row) ? row : [row.email,row.action,row.by,row.at];
  const email=String(raw||"").trim().toLowerCase(); if(!email)continue;
  if(action==="remove")accounts.delete(email);
  else if(action==="add")accounts.set(email,{email,role:"viewer",by,at});
  else if(["role:viewer","role:operator"].includes(action)&&accounts.has(email))accounts.set(email,{...accounts.get(email),role:action.slice(5),by,at});
 }
 return accounts;
}
export function permissionsFor(role){return [...(ROLE_PERMISSIONS[role]||[])];}
