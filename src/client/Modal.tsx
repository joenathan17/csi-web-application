import {createContext,useContext,useEffect,useId,useRef,useState,type ReactNode} from 'react';
import {createPortal} from 'react-dom';
import {X} from 'lucide-react';
import './modals.css';

const Presence=createContext<{open:boolean;onExited:()=>void}|null>(null);
let scrollLocks=0,previousOverflow='';
function lockScroll() {
  if(scrollLocks++===0){previousOverflow=document.body.style.overflow;document.body.style.overflow='hidden';}
  let released=false;
  return()=>{if(!released){released=true;if(--scrollLocks===0)document.body.style.overflow=previousOverflow;}};
}

// Keep the last open content (including nullable selections) until its exit finishes.
export function ModalPresence({show,children}:{show:boolean;children:()=>ReactNode}) {
  const [present,setPresent]=useState(show),content=useRef<ReactNode>(null);
  if(show)content.current=children();
  useEffect(()=>{if(show)setPresent(true);},[show]);
  if(!show&&!present)return null;
  return <Presence.Provider value={{open:show,onExited:()=>{content.current=null;setPresent(false);}}}>{content.current}</Presence.Provider>;
}

export function Modal({heading,children,onClose,className='',description,eyebrow,closeLabel='Close dialog'}:{heading:string;children:ReactNode;onClose:()=>void;className?:string;description?:string;eyebrow?:string;closeLabel?:string}) {
  const presence=useContext(Presence);
  if(!presence)throw new Error('Modal requires ModalPresence');
  const {open}=presence,exited=useRef(presence.onExited);exited.current=presence.onExited;
  const dialog=useRef<HTMLDialogElement>(null),headingId=useId(),trigger=useRef<HTMLElement|null>(null),unlock=useRef<(()=>void)|null>(null);
  useEffect(()=>{
    trigger.current=document.activeElement instanceof HTMLElement?document.activeElement:null;
    const element=dialog.current;
    return()=>{element?.close();unlock.current?.();if(trigger.current?.isConnected)trigger.current.focus({preventScroll:true});};
  },[]);
  useEffect(()=>{
    const element=dialog.current;if(!element)return;
    let active=true,animation:Animation|undefined;
    const reduced=matchMedia('(prefers-reduced-motion: reduce)');
    const finish=()=>{
      if(!active)return;
      element.style.removeProperty('transform');element.style.removeProperty('opacity');
      if(open){element.dataset.phase='open';}
      else{element.close();unlock.current?.();unlock.current=null;if(trigger.current?.isConnected)trigger.current.focus({preventScroll:true});exited.current();}
    };
    if(open&&!element.open){unlock.current=lockScroll();element.showModal();}
    element.dataset.phase=open?'opening':'closing';
    const style=getComputedStyle(element),from={transform:style.transform,opacity:style.opacity};
    if(reduced.matches||!element.animate){finish();return;}
    const rest={transform:'translateY(0) scale(1)',opacity:1};
    const entrance={transform:`translateY(${style.getPropertyValue('--modal-rise').trim()}) scale(${style.getPropertyValue('--modal-scale').trim()})`,opacity:0};
    const frames:Keyframe[]=open?[
      element.style.transform?from:entrance,
      {transform:'translateY(-2px) scale(1.005)',opacity:1,offset:.78},rest,
    ]:[from,entrance];
    animation=element.animate(frames,{duration:open?320:220,easing:open?'cubic-bezier(.2,.75,.25,1)':'cubic-bezier(.4,0,.8,.3)',fill:'forwards'});
    void animation.finished.then(finish,()=>{});
    const motionChanged=()=>{if(reduced.matches){animation?.cancel();finish();}};
    reduced.addEventListener('change',motionChanged);
    return()=>{
      active=false;reduced.removeEventListener('change',motionChanged);
      // Preserve the visible frame when a close/reopen interrupts an entrance/exit.
      if(animation?.playState==='running'){const frame=getComputedStyle(element);element.style.transform=frame.transform;element.style.opacity=frame.opacity;}
      animation?.cancel();
    };
  },[open]);
  const closing=()=>dialog.current?.dataset.phase==='closing';
  const requestClose=()=>{if(!closing())onClose();};
  return createPortal(<dialog ref={dialog} className={`app-dialog ${className}`} aria-labelledby={headingId} onCancel={event=>{event.preventDefault();requestClose();}} onKeyDown={event=>{
    if(closing()){event.preventDefault();return;}
    if(event.key!=='Tab')return;
    const controls=Array.from(event.currentTarget.querySelectorAll<HTMLElement>('button,input,select,textarea,a[href],[tabindex]')).filter(element=>element.tabIndex>=0&&!element.matches(':disabled')&&element.getClientRects().length);
    const first=controls[0],last=controls.at(-1);
    if(event.shiftKey&&document.activeElement===first){event.preventDefault();last?.focus();}
    else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first?.focus();}
  }} onClickCapture={event=>{if(closing()){event.preventDefault();event.stopPropagation();}}} onSubmitCapture={event=>{if(closing()){event.preventDefault();event.stopPropagation();}}}>
    <div className={className==='release-dialog'?'modal-heading release-heading':'modal-heading'}><div>{eyebrow&&<span className="overline">{eyebrow}</span>}<h2 id={headingId}>{heading}</h2>{description&&<p>{description}</p>}</div><button type="button" className="icon-button" aria-label={closeLabel} onClick={requestClose}><X size={20}/></button></div>
    {children}
  </dialog>,document.body);
}
