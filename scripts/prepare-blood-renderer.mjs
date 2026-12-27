// Worker bootstrap always runs in an allowlisted, credential-free subprocess (or secret-free CI step).
// Only a fixed release artifact and image are retrieved; no install script runs.
import {spawnSync} from "node:child_process";
import {existsSync,lstatSync,mkdirSync,readFileSync,writeFileSync,chmodSync,realpathSync,renameSync,unlinkSync,appendFileSync} from "node:fs";
import {createHash} from "node:crypto";
import {gunzipSync} from "node:zlib";
import {join} from "node:path";
import {BLOOD_VERSION,BLOOD_BINARY_SHA,BLOOD_GZIP_SHA,BLOOD_IMAGE,createBloodRenderer} from "../lib/blood-renderer.js";
const env={PATH:"/usr/bin:/bin",HOME:"/tmp"};
const digest=bytes=>createHash("sha256").update(bytes).digest("hex");
const path=process.env.RUNNER_TEMP;
const boolean=command=>existsSync(command);
const fixedCommand=(command,args,timeout=30000)=>spawnSync(command,args,{env,stdio:"ignore",timeout}).status===0;
function writeEnv(values){if(process.env.GITHUB_ENV)appendFileSync(process.env.GITHUB_ENV,Object.entries(values).map(([k,v])=>k+"="+v+"\n").join(""));}
function note(message){console.log("Blood renderer: "+message);}
async function prepare(){
  // Explicitly unset readiness in case an earlier step inherited configuration.
  writeEnv({BLOOD_BROWSER_BIN:"",BLOOD_ISOLATION:"",BLOOD_READY:"0"});
  if(!path||process.platform!=="linux"||process.arch!=="x64")return note("unsupported worker; secured Chromium remains available.");
  const canNamespace=["/usr/bin/unshare","/usr/bin/bwrap","/usr/bin/prlimit","/usr/bin/python3"].every(boolean)&&fixedCommand("/usr/bin/unshare",["-Urn","--","/usr/bin/true"],3000);
  const canDocker=boolean("/usr/bin/docker")&&existsSync("/var/run/docker.sock")&&fixedCommand("/usr/bin/docker",["-H","unix:///var/run/docker.sock","info"],5000);
  if(!canNamespace&&!canDocker)return note("no supported isolated runtime; using secured fallback.");
  const dir=join(path,"warpbay-blood-v"+BLOOD_VERSION);
  mkdirSync(dir,{recursive:true,mode:0o755});
  const bin=join(realpathSync(dir),"blood-browser");
  if(!existsSync(bin)||!lstatSync(bin).isFile()||realpathSync(bin)!==bin||digest(readFileSync(bin))!==BLOOD_BINARY_SHA){
    const archive=join(dir,"release.gz.part"),staged=join(dir,"binary.part");
    try{
      if(!fixedCommand("/usr/bin/curl",["-fsSL","--max-time","90","--proto","=https","--proto-redir","=https","-o",archive,"https://github.com/context-dot-dev/blood-browser/releases/download/v"+BLOOD_VERSION+"/blood-browser-linux-x64.gz"],100000))throw Error("download");
      const gz=readFileSync(archive);if(gz.length!==13582413||digest(gz)!==BLOOD_GZIP_SHA)throw Error("archive checksum");
      const bytes=gunzipSync(gz,{maxOutputLength:27573064});if(bytes.length!==27573064||digest(bytes)!==BLOOD_BINARY_SHA)throw Error("binary checksum");
      writeFileSync(staged,bytes,{mode:0o555});renameSync(staged,bin);
    }finally{for(const p of [archive,staged])try{unlinkSync(p);}catch{}}
  }
  chmodSync(bin,0o555);
  const marker={url:"https://fixture-probe.test/",ok:true,code:200,html:'<p>Draft</p><script>document.querySelector("p").textContent="IsolatedReady"</script>'};
  // Hosted Docker has aggregate memory, CPU and PIDs quotas; prefer it when present.
  for(const mode of ["docker","namespace"]){
    if(mode==="namespace"&&!canNamespace||mode==="docker"&&!canDocker)continue;
    if(mode==="docker"&&!fixedCommand("/usr/bin/docker",["-H","unix:///var/run/docker.sock","image","inspect",BLOOD_IMAGE],5000)){
      if(!fixedCommand("/usr/bin/docker",["-H","unix:///var/run/docker.sock","pull","--platform","linux/amd64",BLOOD_IMAGE],120000)){note("pinned container image unavailable");continue;}
    }
    const render=createBloodRenderer({binary:bin,mode});
    const result=await render(marker);
    if(result?.html?.includes("<p>IsolatedReady</p>")){
      // Only a successful real isolated execution makes the engine selectable.
      writeEnv({BLOOD_BROWSER_BIN:bin,BLOOD_ISOLATION:mode,BLOOD_READY:"1"});
      note("verified "+mode+" isolation and pinned release v"+BLOOD_VERSION+".");
      return {binary:bin,mode};
    }
    note(mode+" probe failed; not enabling it.");
  }
  note("no verified renderer; secured Chromium remains the fallback.");
}
try{const config=await prepare();if(config)console.log("BLOOD_CONFIG "+JSON.stringify(config));}catch{note("setup failed closed; secured Chromium remains the fallback.");}
