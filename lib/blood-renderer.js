// Experimental renderer, default only after the dedicated worker verifies OS
// confinement. No external navigation, subresources, credentials or downloads.
import {spawn,execFileSync} from "node:child_process";
import {createHash,randomUUID} from "node:crypto";
import {readFileSync,lstatSync,existsSync,realpathSync,readlinkSync} from "node:fs";
import {isAbsolute} from "node:path";

export const BLOOD_VERSION="0.1.10";
export const BLOOD_BINARY_SHA="b06624c18861822eefd03ce30066fefd0c7b4a1d39fc8c9d50e24a9b16cf2835";
export const BLOOD_GZIP_SHA="ca9978631a81d82d1b215e20eb1fd1a107f9c2c6b62b557aa9a5fa0f0bb3935f";
export const BLOOD_IMAGE="ubuntu@sha256:2cdbdced2e493da98397988c0b9d4da21e8d4e4294a9bda51ee17d2df95e246a";
export const MAX_BLOOD_INPUT=96*1024,MAX_BLOOD_OUTPUT=1500000;
const ENV={PATH:"/usr/bin:/bin",HOME:"/tmp"};
const NS_COMMANDS=["/usr/bin/unshare","/usr/bin/bwrap","/usr/bin/prlimit","/usr/bin/python3"];
const DOCKER="/usr/bin/docker";
const GUARD=`
import os,sys
if os.readlink('/proc/self/ns/net')==sys.argv[1]: raise SystemExit('network namespace absent')
if any(os.path.exists(p) for p in ['/home','/workspace','/etc','/run']): raise SystemExit('unexpected mount')
if len(open('/proc/net/route').read().strip().splitlines())>1: raise SystemExit('egress route')
if any(line.split(':')[0].strip()!='lo' for line in open('/proc/net/dev').read().splitlines()[2:]): raise SystemExit('egress interface')
os.execv('/blood-browser',['/blood-browser',*sys.argv[2:]])
`;
// The shell is a fixed trusted guard; website bytes are only argv, never shell
// source. Docker image is pinned, no pull at runtime and no host volumes/secrets.
const DOCKER_GUARD='set -eu; test ! -d /workspace; test ! -S /var/run/docker.sock; test "$(cat /proc/net/route | wc -l)" -le 1; for i in /sys/class/net/*; do test "$(basename "$i")" = lo; done; exec timeout --signal=KILL 6s /blood-browser "$@"';

function verifyBinary(path){
  if(process.platform!=="linux"||process.arch!=="x64"||!isAbsolute(path)||realpathSync(path)!==path)throw Error("unsupported renderer location");
  const st=lstatSync(path);
  if(!st.isFile()||st.size!==27573064||(st.mode&0o022)!==0||!(st.mode&0o111))throw Error("untrusted renderer file");
  if(createHash("sha256").update(readFileSync(path)).digest("hex")!==BLOOD_BINARY_SHA)throw Error("renderer digest mismatch");
  return {dev:st.dev,ino:st.ino,size:st.size,mtimeMs:st.mtimeMs,ctimeMs:st.ctimeMs,mode:st.mode};
}
const fingerprint=path=>{const s=lstatSync(path);return {dev:s.dev,ino:s.ino,size:s.size,mtimeMs:s.mtimeMs,ctimeMs:s.ctimeMs,mode:s.mode};};
let namespaceDetails;
function namespaceCommand(binary,args){
  if(!NS_COMMANDS.every(existsSync)||!existsSync("/lib/x86_64-linux-gnu")||!existsSync("/lib64/ld-linux-x86-64.so.2"))throw Error("namespace tools unavailable");
  if(!namespaceDetails){
    const suffix=execFileSync("/usr/bin/python3",["-c","import sys;print('python%d.%d'%sys.version_info[:2])"],{env:ENV,timeout:1000,encoding:"utf8"}).trim();
    if(!/^python3\.\d+$/.test(suffix))throw Error("python runtime unavailable");
    const stdlib="/usr/lib/"+suffix;
    if(!existsSync(stdlib))throw Error("python library unavailable");
    namespaceDetails={stdlib,hostNs:readlinkSync("/proc/self/ns/net")};
  }
  const {stdlib,hostNs}=namespaceDetails;
  return {command:"/usr/bin/prlimit",args:["--cpu=6:6","--as=1073741824:1073741824","--fsize=2000000:2000000","--core=0:0","--nofile=64:64","--nproc=32:32","--","/usr/bin/unshare","-Urn","--","/usr/bin/bwrap","--unshare-pid","--die-with-parent","--new-session","--cap-drop","ALL","--ro-bind","/lib/x86_64-linux-gnu","/lib/x86_64-linux-gnu","--ro-bind","/lib64/ld-linux-x86-64.so.2","/lib64/ld-linux-x86-64.so.2","--ro-bind","/usr/bin/python3","/usr/bin/python3","--ro-bind",stdlib,stdlib,"--proc","/proc","--dev","/dev","--tmpfs","/tmp","--ro-bind",binary,"/blood-browser","--chdir","/tmp","--clearenv","--setenv","HOME","/tmp","--setenv","PYTHONHOME","/usr","--setenv","PYTHONDONTWRITEBYTECODE","1","/usr/bin/python3","-c",GUARD,hostNs,...args]};
}
function dockerCommand(binary,args){
  if(!existsSync(DOCKER)||!existsSync("/var/run/docker.sock")||binary.includes(","))throw Error("local Docker unavailable");
  const name="warpbay-blood-"+randomUUID();
  return {command:DOCKER,name,args:["-H","unix:///var/run/docker.sock","run","--rm","--init","--stop-timeout","1","--name",name,"--pull=never","--platform","linux/amd64","--network","none","--read-only","--cap-drop","ALL","--security-opt","no-new-privileges","--pids-limit","24","--memory","256m","--memory-swap","256m","--cpus","0.75","--user","65534:65534","--tmpfs","/tmp:rw,nosuid,nodev,noexec,size=32m","--env","HOME=/tmp","--mount","type=bind,src="+binary+",dst=/blood-browser,readonly","--entrypoint","/bin/sh",BLOOD_IMAGE,"-c",DOCKER_GUARD,"guard",...args]};
}
// No stderr or command arguments logged. A timed out Docker container is
// explicitly removed by its fresh random name, never by shared/global labels.
function removeContainer(name){
  if(!name)return;
  return new Promise(resolve=>{try{const p=spawn(DOCKER,["-H","unix:///var/run/docker.sock","rm","-f",name],{env:ENV,stdio:"ignore"});const timer=setTimeout(()=>{p.kill("SIGKILL");resolve();},2000);p.once("close",()=>{clearTimeout(timer);resolve();});p.once("error",()=>{clearTimeout(timer);resolve();});}catch{resolve();}});
}
export function runBounded(spec,{timeoutMs=8000,maxBytes=2200000,environment=ENV}={}){
  return new Promise(resolve=>{
    let proc,settled=false,timer,stdout=[],bytes=0;
    const finish=async(result,kill=false)=>{
      if(settled)return;settled=true;clearTimeout(timer);
      if(kill&&proc?.pid){try{process.kill(-proc.pid,"SIGKILL");}catch{try{proc.kill("SIGKILL");}catch{}}}
      if(spec.name&&(kill||!result.ok))await removeContainer(spec.name);
      resolve(result);
    };
    try{
      proc=spawn(spec.command,spec.args,{env:environment,stdio:["ignore","pipe","ignore"],detached:true});
      timer=setTimeout(()=>finish({ok:false,reason:"timeout"},true),timeoutMs);
      proc.stdout.once("error",()=>finish({ok:false,reason:"output transport"},true));
      proc.stdout.on("data",chunk=>{bytes+=chunk.length;if(bytes>maxBytes){finish({ok:false,reason:"output limit"},true);return;}if(!settled)stdout.push(chunk);});
      proc.once("error",()=>finish({ok:false,reason:"launch failed"},true));
      proc.once("close",code=>finish(code===0?{ok:true,stdout:Buffer.concat(stdout).toString("utf8")}:{ok:false,reason:"isolated renderer failed"},false));
    }catch{finish({ok:false,reason:"launch failed"},true);}
  });
}
function sourceUrl(value){
  try{const u=new URL(value);return /^https?:$/.test(u.protocol)&&!u.username&&!u.password&&!u.hash?u.href:"";}catch{return "";}
}
function validPage(page){
  return page?.ok===true&&!page.external&&page.code>=200&&page.code<300&&sourceUrl(page.url)&&typeof page.html==="string"&&page.html.length>0&&!page.html.includes("\0")&&Buffer.byteLength(page.html)<=MAX_BLOOD_INPUT;
}
export function createBloodRenderer({binary=process.env.BLOOD_BROWSER_BIN,mode=process.env.BLOOD_ISOLATION,runner=runBounded}={}){
  let verified=null,busy=0,failures=0;
  const available=()=>Boolean(binary&&["namespace","docker"].includes(mode)&&failures<3);
  return async page=>{
    if(!available()||!validPage(page)||busy>=2)return null; // no unbounded queue; secured fallback runs as before
    busy++;
    try{
      const current=fingerprint(binary);
      if(!verified||JSON.stringify(current)!==JSON.stringify(verified))verified=verifyBinary(binary);
      const args=["html","--json","--timeout","3500","--settle-ms","1000","--html",page.html,sourceUrl(page.url)];
      const spec=mode==="namespace"?namespaceCommand(binary,args):dockerCommand(binary,args);
      const out=await runner(spec);if(!out.ok){failures++;return null;}
      const result=JSON.parse(out.stdout);
      // Inline HTML reports status 0. Never associate redirected, local,
      // data: or javascript: output with the original HTTP source.
      if(sourceUrl(result.url)!==sourceUrl(page.url)||![0,200].includes(result.status)||!/^text\/html(?:;|$)/i.test(result.content_type||"")||typeof result.content!=="string"||!result.content||Buffer.byteLength(result.content)>MAX_BLOOD_OUTPUT){failures++;return null;}
      failures=0;
      return {ok:true,code:page.code,url:page.url,html:result.content,renderEngine:"blood"};
    }catch{failures++;return null;}finally{busy--;}
  };
}
let shared;
export const renderBloodPage=page=>(shared ||= createBloodRenderer())(page);
