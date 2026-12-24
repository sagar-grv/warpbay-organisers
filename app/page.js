"use client";
import {useEffect,useState} from "react";
import Jobs from "./Jobs";
import AdminConsole from "./AdminConsole";
import {useRouter} from "next/navigation";

export function WorkspaceIcon({name,size=20}){
  const paths={
    jobs:<><rect x="3" y="4" width="18" height="16" rx="3"/><path d="M3 9h18M8 13h3m-3 4h8"/></>,
    catalog:<><path d="M4 21V6a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v15M2 21h20M8 8h2m4 0h2M8 12h2m4 0h2m-6 9v-5h4v5"/></>,
    admin:<><path d="M12 22s8-4 8-11V5l-8-3-8 3v6c0 7 8 11 8 11Z"/><path d="m9 12 2 2 4-4"/></>,
    sun:<><circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5"/></>,
    moon:<path d="M20.9 13.3A9 9 0 0 1 10.7 3.1 9 9 0 1 0 20.9 13.3Z"/>,
    logout:<><path d="M10 17l5-5-5-5m5 5H3m12-9h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4"/></>,
    chevron:<path d="m9 6 6 6-6 6"/>,
  };
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{paths[name]}</svg>;
}
export default function Page() {
  const router=useRouter();
  const [theme,setTheme]=useState("light");
  const [identity,setIdentity]=useState(null),[identityError,setIdentityError]=useState("");
  const [view,setView]=useState("jobs"),[nav,setNav]=useState({view:"jobs",revision:0});
  useEffect(()=>{fetch("/api/admin/me").then(r=>{if(!r.ok)throw Error("Unable to load workspace access.");return r.json();}).then(setIdentity).catch(e=>setIdentityError(e.message));},[]);
  useEffect(()=>{
    const saved=localStorage.getItem("wb-theme");
    setTheme(saved==="dark"||saved==="light"?saved:(window.matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light"));
  },[]);
  useEffect(()=>{
    document.documentElement.dataset.theme=theme;
    document.documentElement.style.colorScheme=theme;
    localStorage.setItem("wb-theme",theme);
  },[theme]);
  const area=view==="admin"?"admin":view==="catalog"?"catalog":"jobs";
  const title=area==="admin"?"Administration":area==="catalog"?"Lead directory":"Screening jobs";
  function navigate(next){if(view===next)return;setView(next);setNav(n=>({view:next,revision:n.revision+1}));}
  async function signOut(){
    try{const response=await fetch("/api/auth/logout",{method:"POST"});if(!response.ok)throw Error("Sign-out failed. Please try again.");router.replace("/login");router.refresh();}
    catch(e){setIdentityError(e.message);}
  }
  return <div className="workspace-shell">
    <a className="workspace-skip" href="#workspace-content">Skip to content</a>
    <aside className="workspace-sidebar">
      <div className="workspace-brand"><div className="workspace-mark"><svg width="25" height="25" viewBox="0 0 26 26" fill="none" aria-hidden="true"><path d="M3 18 9 6l5 9 3-5 6 8" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"/><circle cx="21" cy="5" r="2" fill="currentColor"/></svg></div><div><strong>WarpBay</strong><small>Lead intelligence</small></div></div>
      <nav className="workspace-nav" aria-label="Workspace navigation">
        <span className="workspace-nav-label">WORKSPACE</span>
        <button aria-current={area==="jobs"?"page":undefined} onClick={()=>navigate("jobs")}><WorkspaceIcon name="jobs"/> <span>Screening jobs</span></button>
        <button aria-current={area==="catalog"?"page":undefined} onClick={()=>navigate("catalog")}><WorkspaceIcon name="catalog"/> <span>Lead directory</span></button>
        {identity?.admin&&<><span className="workspace-nav-label workspace-admin-label">MANAGEMENT</span><button aria-current={area==="admin"?"page":undefined} onClick={()=>navigate("admin")}><WorkspaceIcon name="admin"/> <span>Admin console</span></button></>}
      </nav>
      <div className="workspace-sidebar-footer"><div className="workspace-free"><span className="workspace-free-dot"/> <span><b>Free resource mode</b><small>Usage limits enforced</small></span></div><div className="workspace-profile"><div className="workspace-avatar" aria-hidden="true">{identity?.email?.charAt(0).toUpperCase()||"W"}</div><div><b>{identity?.role==="admin"?"Administrator":identity?.role==="operator"?"Operator":identity?.role==="viewer"?"Viewer":"Workspace member"}</b><small title={identity?.email}>{identity?.email||"WarpBay workspace"}</small></div></div></div>
    </aside>
    <div className="workspace-body">
      <header className="workspace-topbar">
        <div className="workspace-crumb"><span>Workspace</span><WorkspaceIcon name="chevron" size={15}/><strong>{title}</strong></div>
        <div className="workspace-actions"><button className="btn workspace-theme" aria-label="Change color theme" title={theme==="dark"?"Light mode":"Dark mode"} onClick={()=>setTheme(t=>t==="dark"?"light":"dark")}><WorkspaceIcon name={theme==="dark"?"sun":"moon"} size={18}/><span>{theme==="dark"?"Light":"Dark"}</span></button><button className="btn" onClick={signOut}><WorkspaceIcon name="logout" size={17}/><span>Sign out</span></button></div>
      </header>
      <main id="workspace-content" className="focus-main" tabIndex={-1}>
       {identityError&&<div role="alert" className="focus-notice">{identityError} <button className="btn" onClick={()=>location.reload()}>Reload</button></div>}
       {view==="admin"&&identity?.admin?<AdminConsole/>:<Jobs key={nav.revision} initialView={nav.view==="catalog"?"catalog":"jobs"} onViewChange={setView} permissions={identity?.permissions||[]}/>}
      </main>
    </div>
  </div>;
}
