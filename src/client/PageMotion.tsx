import {useLayoutEffect,useRef,type ReactNode} from 'react';
import {menuDirection} from './navigation.ts';

export function PageMotion({route,direction,children,onClick}:{route:string;direction:number;children:ReactNode;onClick:()=>void}) {
  const main=useRef<HTMLElement>(null);
  useLayoutEffect(()=>{
    const element=main.current;if(!element)return;
    const reduced=matchMedia('(prefers-reduced-motion: reduce)');
    if(reduced.matches||!direction)return;
    // Motion decorates the arriving page; it never delays routing, fetching, or input.
    const animation=element.animate([{opacity:.65,transform:`translateY(${direction*18}px)`},{opacity:1,transform:'translateY(0)'}],{duration:180,easing:'cubic-bezier(.2,.75,.25,1)'});
    const motionChanged=()=>{if(reduced.matches)animation.cancel();};
    reduced.addEventListener('change',motionChanged);
    return()=>{reduced.removeEventListener('change',motionChanged);animation.cancel();};
  },[route,direction]);
  return <main ref={main} id="main" data-direction={direction>0?'below':direction<0?'above':'same'} onClick={onClick}>{children}</main>;
}

export function useMenuDirection(path:string) {
  const previous=useRef(path),direction=useRef(0);
  if(previous.current!==path){direction.current=menuDirection(previous.current,path);previous.current=path;}
  return direction.current;
}
