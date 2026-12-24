import "./globals.css";
import "./workspace.css";
import "./polish.css";
import "./studio.css";
export const metadata = { title: "WarpBay Organisers" };
const themeBoot = 'try{var t=localStorage.getItem("wb-studio-theme")==="light"?"light":"dark";document.documentElement.dataset.theme=t;document.documentElement.style.colorScheme=t}catch{}';
export default function RootLayout({ children }) { return <html lang="en" data-theme="dark" suppressHydrationWarning><head><script dangerouslySetInnerHTML={{__html:themeBoot}}/></head><body>{children}</body></html>; }
