import {useEffect,useId,useRef,useState} from 'react';
import {createPortal} from 'react-dom';
import {X} from 'lucide-react';
import changelog from '../../CHANGELOG.md?raw';
import {parseReleaseNotes} from '../shared/releases.ts';
import './releases.css';

declare const __APP_VERSION__:string;
const releases=parseReleaseNotes(changelog);
const releaseDate=(value:string)=>new Intl.DateTimeFormat('en-GB',{day:'numeric',month:'long',year:'numeric',timeZone:'UTC'}).format(new Date(`${value}T00:00:00Z`));

function ReleaseHistory({onClose}:{onClose:()=>void}) {
  const dialog=useRef<HTMLDialogElement>(null),heading=useId();
  useEffect(()=>{
    const element=dialog.current,trigger=document.activeElement instanceof HTMLElement?document.activeElement:null;
    element?.showModal();
    return()=>{element?.close();trigger?.focus();};
  },[]);
  return createPortal(<dialog ref={dialog} className="release-dialog" aria-labelledby={heading} onCancel={event=>{event.preventDefault();onClose();}}>
    <header className="release-heading"><div><span className="overline">CSI LOGISTICS PORTAL</span><h2 id={heading}>Release history</h2><p>See what changed in each version of CSI.</p></div><button className="icon-button" aria-label="Close release history" onClick={onClose}><X size={20}/></button></header>
    <div className="release-list">{releases.map(release=><article className="release-entry" key={release.version} aria-label={`Version ${release.version}`}>
      <div className="release-meta"><h3>v{release.version}</h3><time dateTime={release.date}>{releaseDate(release.date)}</time>{release.version===__APP_VERSION__&&<span className="release-current">Current version</span>}</div>
      <div className="release-changes">{release.sections.filter(section=>section.items.length).map(section=><section key={section.label}><h4>{section.label}</h4><ul>{section.items.map((item,index)=><li key={index}>{item}</li>)}</ul></section>)}</div>
    </article>)}</div>
  </dialog>,document.body);
}

export function VersionBadge() {
  const [open,setOpen]=useState(false);
  return <><button type="button" className="version-badge" aria-label={`Version ${__APP_VERSION__}, view release history`} aria-haspopup="dialog" onClick={()=>setOpen(true)}>v{__APP_VERSION__}</button>{open&&<ReleaseHistory onClose={()=>setOpen(false)}/>}</>;
}
