import {isInteractionLocked} from './activity.ts';
const menuOrder=['/','/distributors','/reports','/jobs','/approvals','/settings','/users','/activity','/mail'];
const menuIndex=(path:string)=>{const route=path.split('?')[0]!;return menuOrder.indexOf(route==='/'?'/':`/${route.split('/')[1]}`);};
export function menuDirection(from:string,to:string) {
  const a=menuIndex(from),b=menuIndex(to);
  return a<0||b<0?0:Math.sign(b-a);
}
export function navigateApp(to:string,base:string) {
  if(isInteractionLocked())return;
  const target=base+to;if(target===location.pathname+location.search)return;
  history.pushState({},'',target);window.dispatchEvent(new PopStateEvent('popstate'));
}
