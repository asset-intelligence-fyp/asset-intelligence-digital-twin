import {useEffect,useId,useRef,useState,type ReactNode} from 'react';
import {ArrowRight,Box,Pause,Play} from 'lucide-react';
import {createWelcomeViewer} from '../viewer/welcomeViewer.js';
import './welcome.css';
import {WelcomeMessages} from './WelcomeMessages';

function WelcomePage(){
 const uid=useId().replace(/[^a-zA-Z0-9_-]/g,'');
 const canvas=useRef<HTMLCanvasElement>(null);
 const controller=useRef<ReturnType<typeof createWelcomeViewer>|null>(null);
 const [playing,setPlaying]=useState(()=>!window.matchMedia('(prefers-reduced-motion: reduce)').matches);
 const [ready,setReady]=useState(false);
 const [error,setError]=useState(false);
 useEffect(()=>{
  let active=true;
  const element=canvas.current;
  if(!element)return;
  try{
   const instance=createWelcomeViewer(element,{onReady:()=>{if(active)setReady(true)},onError:()=>{if(active)setError(true)}});
   controller.current=instance;
   return()=>{active=false;controller.current=null;instance.destroy()};
  }catch{if(active)setError(true);return()=>{active=false}};
 },[]);
 useEffect(()=>{controller.current?.setPlaying(playing)},[playing]);
 return <main className="tl-welcome">
  <header className="tl-welcome-header">
   <div className="tl-welcome-brand"><Box size={22} strokeWidth={1.6} aria-hidden="true"/><span>Twin<span>Labs</span></span></div>
   <span className="tl-welcome-kicker">ASSET INTELLIGENCE</span>
  </header>
  <section className="tl-welcome-hero" aria-labelledby="tl-welcome-title">
   <div className="tl-welcome-copy">
    <p className="tl-welcome-eyebrow">INTRODUCING TWINLABS</p>
    <h1 id="tl-welcome-title">A building.<br/><span>Reimagined.</span></h1>
    <p className="tl-welcome-subtitle">Your building, its data, and its intelligence — in one digital twin.</p>
   </div>
   <div className="tl-welcome-stage" aria-label="Building-to-digital-twin split and rotating showcase">
    <div className="tl-welcome-halo" aria-hidden="true"/>
    <div className="tl-welcome-plinth" aria-hidden="true"/>
    <canvas ref={canvas} id={`tl-welcome-canvas-${uid}`} className="tl-welcome-canvas" aria-label="Physical BIM and digital twin models"/>
    {ready&&<WelcomeMessages playing={playing}/>}
    {!ready&&<div className="tl-welcome-loading" role="status">{error?'3D preview unavailable. You can still enter the digital twin.':'Loading building model…'}</div>}
    {ready&&<button type="button" className="tl-welcome-motion" onClick={()=>setPlaying(v=>!v)} aria-label={playing?'Pause rotation and sensor animation':'Resume rotation and sensor animation'} title={playing?'Pause animation':'Resume animation'}>{playing?<Pause size={17}/>:<Play size={17}/>}</button>}
   </div>
   <div className="tl-welcome-actions">
    <a className="tl-welcome-enter" href="#dashboard">Enter Digital Twin <ArrowRight size={18} aria-hidden="true"/></a>
    <p>Explore the building, monitor simulated sensors and discover AI insights.</p>
   </div>
  </section>
  <footer className="tl-welcome-footer"><span>3D BIM · SIMULATED TELEMETRY · AI ANALYTICS</span><span>TwinLabs Digital Twin</span></footer>
 </main>;
}

// Only the ordinary root URL becomes the welcome page. Existing presentation
// and invitation URLs are preserved. Enter/back/forward use browser history.
export function WelcomeGate({dashboard,presentation,forceDashboard=false}:{dashboard:ReactNode;presentation:ReactNode;forceDashboard?:boolean}){
 const [hash,setHash]=useState(()=>window.location.hash);
 useEffect(()=>{
  const changed=()=>setHash(window.location.hash);
  window.addEventListener('hashchange',changed);
  return()=>window.removeEventListener('hashchange',changed);
 },[]);
 // Prevent browser history, direct hashes and welcome navigation from escaping an admin session.
 useEffect(()=>{if(forceDashboard&&hash!=='#admin')window.location.replace('#admin')},[forceDashboard,hash]);
 if(forceDashboard)return <>{dashboard}</>;
 if(hash==='#presentation')return <>{presentation}</>;
 if(hash==='#welcome')return <WelcomePage/>;
 if(hash||new URLSearchParams(window.location.search).has('invite'))return <>{dashboard}</>;
 return <WelcomePage/>;
}
