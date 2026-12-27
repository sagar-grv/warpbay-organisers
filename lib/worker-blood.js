// Lazily initialize only after the actual HTTP-first selection asks for Blood.
// Idle/static/external-JS jobs incur no download, image pull, setup or DB query.
// The bootstrap is trusted repo code; its child environment never inherits
// SCREEN_DATABASE_URL, GitHub tokens, proxy credentials or other worker env.
import {fileURLToPath} from "node:url";
import {join} from "node:path";
import {realpathSync} from "node:fs";
import {BLOOD_VERSION,createBloodRenderer,runBounded} from "./blood-renderer.js";
const setup=fileURLToPath(new URL("../scripts/prepare-blood-renderer.mjs",import.meta.url));
export async function setupWorkerBlood(temp=process.env.RUNNER_TEMP){
  if(!temp)return null;
  try{
    const base=realpathSync(temp);
    const result=await runBounded({command:process.execPath,args:[setup]},{
      timeoutMs:30000,maxBytes:4096,environment:{PATH:"/usr/bin:/bin",HOME:"/tmp",RUNNER_TEMP:base}
    });
    if(!result.ok)return null;
    const line=result.stdout.split("\n").find(s=>s.startsWith("BLOOD_CONFIG "));
    if(!line)return null;
    const config=JSON.parse(line.slice("BLOOD_CONFIG ".length));
    if(!["namespace","docker"].includes(config.mode)||config.binary!==join(base,"warpbay-blood-v"+BLOOD_VERSION,"blood-browser"))return null;
    return config;
  }catch{return null;}
}
export function createLazyWorkerBlood({startSetup=setupWorkerBlood,makeRenderer=createBloodRenderer}={}){
  let initialized;
  return async page=>{
    // One bounded attempt per worker. A failed setup stays disabled.
    initialized ||= Promise.resolve().then(()=>startSetup()).then(config=>config?makeRenderer(config):null).catch(()=>null);
    const render=await initialized;
    return render?render(page):null;
  };
}
