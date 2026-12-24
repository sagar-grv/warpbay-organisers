"use client";
import {useEffect,useState} from "react";
import Jobs from "./Jobs";
import AdminConsole from "./AdminConsole";
import {useRouter} from "next/navigation";

export default function Page() {
  const router=useRouter();
  const [theme,setTheme]=useState("light");
  const [identity,setIdentity]=useState(null);
  const [view,setView]=useState("leads");
  useEffect(()=>{fetch("/api/admin/me").then(r=>r.ok?r.json():null).then(setIdentity).catch(()=>{});},[]);
  useEffect(()=>{
    const saved=localStorage.getItem("wb-theme");
    setTheme(saved || (window.matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light"));
  },[]);
  useEffect(()=>{
    document.documentElement.dataset.theme=theme;
    document.documentElement.style.colorScheme=theme;
    localStorage.setItem("wb-theme",theme);
  },[theme]);
  async function signOut(){
    const response=await fetch("/api/auth/logout",{method:"POST"});
    if(response.ok){router.replace("/login");router.refresh();}
  }
  return <>
    <header className="focus-header">
      <div className="focus-header-inner">
        <div className="focus-brand"><svg width="28" height="28" viewBox="0 0 26 26" fill="none" aria-hidden="true"><rect x="1" y="1" width="24" height="24" rx="7" stroke="currentColor" strokeWidth="1.6"/><path d="M6 17l4-8 3 5 2-3 5 6" stroke="var(--accent)" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"/><circle cx="19" cy="8" r="1.6" fill="var(--accent)"/></svg><span>WarpBay</span><small>Lead intelligence</small></div>
        <div className="focus-account">{identity?.admin&&<button className="btn" aria-pressed={view==="admin"} onClick={()=>setView(v=>v==="admin"?"leads":"admin")}>{view==="admin"?"Back to leads":"Admin console"}</button>}<button className="btn" aria-label="Change color theme" onClick={()=>setTheme(t=>t==="dark"?"light":"dark")}>{theme==="dark"?"Light mode":"Dark mode"}</button><button className="btn" onClick={signOut}>Sign out</button></div>
      </div>
    </header>
    <main className="focus-main">{view==="admin"&&identity?.admin?<AdminConsole/>:<Jobs permissions={identity?.permissions||[]}/>}</main>
  </>;
}
