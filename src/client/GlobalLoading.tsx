import {useEffect,useRef,useSyncExternalStore} from 'react';
import {createPortal} from 'react-dom';
import {getActivitySnapshot,isInteractionLocked,subscribeActivity} from './activity.ts';
import './workspace-motion.css';

export function GlobalLoading() {
  const state=useSyncExternalStore(subscribeActivity,getActivitySnapshot),dialog=useRef<HTMLDialogElement>(null),focus=useRef<HTMLElement|null>(null);
  useEffect(()=>{
    const block=(event:Event)=>{
      if(!isInteractionLocked())return;
      if(event instanceof KeyboardEvent&&(event.ctrlKey||event.metaKey))return;
      event.preventDefault();event.stopImmediatePropagation();
    };
    const events=['click','dblclick','auxclick','pointerdown','submit','keydown'];
    for(const name of events)document.addEventListener(name,block,true);
    return()=>{for(const name of events)document.removeEventListener(name,block,true);};
  },[]);
  useEffect(()=>{
    const element=dialog.current;if(!element)return;
    document.getElementById('root')?.setAttribute('aria-busy',String(state.busy));
    if(state.locked){
      if(!element.open){focus.current=document.activeElement instanceof HTMLElement?document.activeElement:null;element.showModal();}
    }else if(element.open){element.close();if(focus.current?.isConnected)focus.current.focus({preventScroll:true});}
  },[state.busy,state.locked]);
  useEffect(()=>{const element=dialog.current;return()=>{element?.close();document.getElementById('root')?.removeAttribute('aria-busy');};},[]);
  const indicator=<><div className="activity-bar" role="progressbar" aria-label="Loading progress"><span/></div><div className="activity-message" aria-live="polite">{state.commands?'Saving changes…':'Loading…'}</div></>;
  return createPortal(<>
    <dialog ref={dialog} className="activity-dialog" role="status" aria-label="Application loading" onCancel={event=>event.preventDefault()}>{state.visible&&state.locked&&indicator}</dialog>
    {state.visible&&!state.locked&&<div className="activity-indicator" role="status" aria-label="Application loading">{indicator}</div>}
  </>,document.body);
}
