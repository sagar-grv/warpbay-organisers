"use client";
import {useEffect,useState} from "react";

async function request(url,options){
 const response=await fetch(url,{cache:"no-store",...options});
 const body=await response.json().catch(()=>({}));
 if(!response.ok)throw new Error(body.error||"Request failed");
 return body;
}
export default function AdminConsole(){
 const [data,setData]=useState(null),[audit,setAudit]=useState([]),[error,setError]=useState(""),[message,setMessage]=useState(""),[busy,setBusy]=useState(false),[email,setEmail]=useState("");
 async function load(){
  setBusy(true);setError("");
  try{setData(await request("/api/users"));}catch(e){setError(e.message);}
  try{setAudit((await request("/api/admin/audit")).items||[]);}catch{setAudit(null);}
  setBusy(false);
 }
 useEffect(()=>{load();},[]);
 async function change(account,action,role){
  if(action==="remove"&&!window.confirm("Remove access for "+account+"? Their next authenticated request will be blocked."))return;
  setBusy(true);setError("");setMessage("");
  try{
   await request("/api/users",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({email:account,action,role})});
   setEmail("");setMessage(action==="add"?"Viewer access added. Google OAuth test-mode accounts may also need approval in the Google console.":action==="remove"?"Access removed.":"Account role updated.");
   await load();
  }catch(e){setError(e.message);setBusy(false);}
 }
 return <section className="screen-app" aria-label="Administration">
  <header className="workbench-heading"><div><div className="eyebrow"><span>03</span> WORKSPACE MANAGEMENT</div><h1>Admin console</h1><p>Manage people, permissions and safe processing limits.</p></div><button className="btn" onClick={load} disabled={busy}>Refresh</button></header><nav className="admin-section-nav" aria-label="Administration sections"><a href="#team-access">Team access</a><a href="#resource-protection">Resource protection</a><a href="#admin-activity">Audit log</a></nav>
  {error&&<p role="alert" className="focus-notice">{error}</p>}
  {message&&<p role="status" className="focus-notice">{message}</p>}
  <section id="team-access" className="card screen-panel admin-section"><div className="section-title"><div><h2>Account permissions</h2><p>Manage access to the private research workspace.</p></div><span className="plain-label">ROLE-BASED ACCESS</span></div><p className="vs"><b>Viewer:</b> read and export leads. <b>Operator:</b> also start scans and review leads. <b>Administrator:</b> also manage access and resource limits. Existing accounts default to viewer. Administrator access is managed in deployment configuration.</p>
   {!data?<p>{busy?"Loading accounts…":"Accounts unavailable. Refresh to retry."}</p>:<>
    <form className="bar" onSubmit={e=>{e.preventDefault();change(email,"add");}} style={{display:"flex",gap:8,flexWrap:"wrap",marginBottom:16}}>
     <label htmlFor="admin-email">Invite by email</label><input id="admin-email" className="inp" type="email" maxLength={254} required value={email} onChange={e=>setEmail(e.target.value)} placeholder="colleague@example.com"/>
     <button className="btn pri" disabled={busy||!email.trim()}>Add viewer</button>
    </form>
    <p className="vs">{data.admins.length} {data.admins.length===1?"administrator":"administrators"} · {data.accounts.filter(a=>!data.admins.includes(a.email)).length} team accounts</p>
    <div className="screen-table-scroll"><table className="screen-table"><thead><tr><th scope="col">Account</th><th scope="col">Role</th><th scope="col">Access</th></tr></thead><tbody>
     {data.admins.map(a=><tr key={a}><td>{a}{a===data.me?" (you)":""}</td><td>Administrator</td><td>Protected</td></tr>)}
     {data.accounts.filter(a=>!data.admins.includes(a.email)).map(a=><tr key={a.email}><td>{a.email}</td><td><select aria-label={"Role for "+a.email} value={a.role} disabled={busy} onChange={e=>change(a.email,"role",e.target.value)}><option value="viewer">Viewer</option><option value="operator">Operator</option></select></td><td><button className="btn" disabled={busy} onClick={()=>change(a.email,"remove")}>Remove access</button></td></tr>)}
    </tbody></table></div>
   </>}
  </section>
  <ResourceControls/>
  <section id="admin-activity" className="card screen-panel admin-section"><h2>Recent administration activity</h2><p className="vs">Latest 50 account and resource changes. Refresh on demand; no background polling.</p>
   {audit===null?<p role="status">Audit is temporarily unavailable.</p>:!audit.length?<p className="vs">No administration changes recorded.</p>:<div className="screen-table-scroll"><table className="screen-table"><thead><tr><th>Time</th><th>Administrator</th><th>Change</th></tr></thead><tbody>{audit.map((a,i)=><tr key={a.at+":"+i}><td>{new Date(a.at).toLocaleString()}</td><td>{a.user}</td><td>{a.action} · {a.area} · {a.target}<br/>{a.detail}</td></tr>)}</tbody></table></div>}
  </section>
 </section>;
}
function ResourceControls(){
 const [data,setData]=useState(null),[draft,setDraft]=useState(null),[error,setError]=useState(""),[message,setMessage]=useState(""),[busy,setBusy]=useState(false);
 const labels={dailyAttempts:"Daily site attempts",monthlyAttempts:"Monthly site attempts",maxPending:"Queued sites",maxDbBytes:"Database bytes",dailyRequests:"Daily API requests",monthlyRequests:"Monthly API requests",monthlyResponseBytes:"Monthly reserved response bytes"};
 async function load(){setBusy(true);setError("");try{const next=await request("/api/admin/resources");setData(next);setDraft(next.policy);}catch(e){setError(e.message);}finally{setBusy(false);}}
 useEffect(()=>{load();},[]);
 async function save(e){
  e.preventDefault();setBusy(true);setError("");setMessage("");
  const patch={paused:!!draft.paused};
  for(const key of Object.keys(labels))patch[key]=Number(draft[key]);
  try{const next=await request("/api/admin/resources",{method:"PATCH",headers:{"content-type":"application/json"},body:JSON.stringify(patch)});setData(next);setDraft(next.policy);setMessage("Resource policy saved.");}
  catch(e){setError(e.message);}finally{setBusy(false);}
 }
 const format=value=>Number.isFinite(Number(value))?Number(value).toLocaleString():"Unavailable";
 return <section id="resource-protection" className="card screen-panel admin-section"><div className="section-title"><div><h2>Resource protection</h2><p>Monitor usage against hard ceilings.</p></div><span className="plain-label">FREE TIER</span></div><p className="vs">Free tiers have finite capacity. Processing pauses at configured limits. Caps cannot exceed the free-mode safety ceilings. Other applications sharing an account can still consume its quota.</p>
  <button className="btn" onClick={load} disabled={busy}>Refresh usage</button>
  {error&&<p role="alert">{error}</p>}{message&&<p role="status">{message}</p>}
  {data&&draft&&<>
   <p><b>External AI: disabled in free-only mode.</b> No paid model calls.</p>
   {data.blocked?.length>0&&<div className="focus-notice" role="status"><b>Processing blocked:</b><ul>{data.blocked.map((reason,i)=><li key={i}>{reason}</li>)}</ul></div>}
   <form onSubmit={save}>
    <label style={{display:"block",margin:"16px 0"}}><input type="checkbox" checked={!!draft.paused} disabled={busy} onChange={e=>setDraft({...draft,paused:e.target.checked})}/> Pause all screening</label>
    <div className="screen-table-scroll"><table className="screen-table"><thead><tr><th scope="col">Resource</th><th scope="col">Usage</th><th scope="col">Limit</th><th scope="col">Safety ceiling</th></tr></thead><tbody>{Object.entries(labels).map(([key,label])=>{
     const used=data.usage?.[key==="maxPending"?"pending":key==="maxDbBytes"?"dbBytes":key];
     return <tr key={key}><td><label htmlFor={"limit-"+key}>{label}</label></td><td><div className="admin-usage"><span>{format(used)}</span><progress aria-label={label+" usage"} value={Number(used)||0} max={Number(data.policy?.[key])||1}/></div></td><td><input id={"limit-"+key} className="inp" style={{width:155}} type="number" min={key==="maxPending"?1:key==="maxDbBytes"?1000000:0} step="1" max={data.ceilings?.[key]} value={draft[key]??""} required disabled={busy} onChange={e=>setDraft({...draft,[key]:e.target.value})}/></td><td>{format(data.ceilings?.[key])}</td></tr>;
    })}</tbody></table></div>
    <p className="vs">Lowering a limit below current usage pauses new work until the relevant counter resets or usage falls. Queued work is retained.</p>
    <button className="btn pri" disabled={busy}>Save resource limits</button>
   </form>
  </>}
 </section>;
}
