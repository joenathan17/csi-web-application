import {useLayoutEffect,useRef,useState,type ReactNode} from 'react';

export function SidebarMotion({path,children,onClick}:{path:string;children:ReactNode;onClick:()=>void}) {
  const nav=useRef<HTMLElement>(null),[selection,setSelection]=useState({top:0,height:0});
  useLayoutEffect(()=>{
    const element=nav.current;if(!element)return;
    const measure=()=>{const selected=element.querySelector<HTMLElement>('.nav-item.selected');setSelection({top:selected?.offsetTop??0,height:selected?.offsetHeight??0});};
    measure();const observer=new ResizeObserver(measure);observer.observe(element);return()=>observer.disconnect();
  },[path]);
  return <nav ref={nav} aria-label="Main navigation" onClick={onClick}><span className="nav-selection" aria-hidden="true" style={{height:selection.height,transform:`translateY(${selection.top}px)`,opacity:selection.height?1:0}}/>{children}</nav>;
}
