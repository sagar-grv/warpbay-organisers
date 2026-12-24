import {tab} from "./store.js";
import {adminEmails} from "./auth-policy.js";
import {accountState} from "./access-policy.js";
import {forgetAllowList} from "./allow.js";
const H=["email","action","by","at"];
export const admins=()=>[...adminEmails()];
export async function listAccounts(){return [...accountState(await tab.read("App Users",H)).values()];}
export async function listUsers(){return (await listAccounts()).map(x=>x.email);}
export async function allowedEmails(){return new Set([...admins(),...await listUsers().catch(()=>[])]);}
export async function changeUser(email,action,by){
 if(!["add","remove","role:viewer","role:operator"].includes(action))throw new Error("Invalid access action");
 const e=String(email).trim().toLowerCase();
 if(admins().includes(e))throw new Error("Built-in administrators cannot be changed here");
 await tab.add("App Users",H,[[e,action,by,new Date().toISOString()]]);
 forgetAllowList();
}
