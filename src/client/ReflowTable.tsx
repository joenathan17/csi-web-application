import { Children,cloneElement,isValidElement,useId,type HTMLAttributes,type ReactElement,type ReactNode } from 'react';

type TableElement=ReactElement<HTMLAttributes<HTMLElement>&{scope?:'col';headers?:string}>;
const elements=(children:ReactNode)=>Children.toArray(children).filter(isValidElement) as TableElement[];
function headingText(children:ReactNode):string {
  return Children.toArray(children).map(child=>isValidElement<{children?:ReactNode}>(child)?headingText(child.props.children):String(child)).join('');
}
function hasContent(children:ReactNode):boolean {
  return Children.toArray(children).some(child=>{
    if(typeof child==='string')return child.trim().length>0;
    if(isValidElement<{children?:ReactNode}>(child)&&(child.type==='div'||child.type==='span'))return hasContent(child.props.children);
    return true;
  });
}

/** One set of headers and cells serves both the table and its narrow card layout. */
export function ReflowTable({label,children}:{label:string;children:ReactNode}) {
  const id=useId();
  const groups=elements(children);
  const headerRow=elements(groups.find(group=>group.type==='thead')?.props.children)[0];
  const columns=elements(headerRow?.props.children).map((header,index)=>({
    id:`${id}-column-${index}`,
    label:header.props['aria-label']||headingText(header.props.children)||'Actions',
  }));
  return <table className={`reflow-table ${columns.length<=4?'compact-table':''}`} role="table" aria-label={label}>
    {groups.map(group=>cloneElement(group,{role:'rowgroup'},
      elements(group.props.children).map(row=>cloneElement(row,{role:'row'},
        elements(row.props.children).map((cell,index)=>{
          const column=columns[index];
          if(!column)throw new Error('Each table cell must have a column header');
          if(cell.type==='th')return cloneElement(cell,{id:column.id,scope:'col',role:'columnheader'},
            cell.props.children??<span className="sr-only">{column.label}</span>);
          if(cell.type!=='td')return cell;
          const empty=!hasContent(cell.props.children);
          return cloneElement(cell,{role:'cell',headers:column.id,className:[cell.props.className,empty?'empty-cell':''].filter(Boolean).join(' ')},
            <span className="cell-label" aria-hidden="true">{column.label}</span>,
            <div className="cell-value">{cell.props.children}</div>);
        })
      ))
    ))}
  </table>;
}
