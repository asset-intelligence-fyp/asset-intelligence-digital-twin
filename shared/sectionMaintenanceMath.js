// The installed xeokit shaders discard points where dot(-dir, point-pos)>0.
export function sectionSpec(bounds,axis,percent,reverse=false){
 const index=['x','y','z'].indexOf(axis);
 if(index<0||!bounds||bounds.length!==6||!Array.from(bounds).every(Number.isFinite)||!Number.isFinite(percent)||bounds[index+3]<=bounds[index])return null;
 const t=Math.max(0,Math.min(100,percent))/100;
 const coordinate=bounds[index]+(bounds[index+3]-bounds[index])*t;
 const pos=[0,0,0],dir=[0,0,0];pos[index]=coordinate;dir[index]=reverse?1:-1;
 return {pos,dir,coordinate};
}
export function retainedBySection(point,plane){
 if(!plane)return true;
 return point.reduce((sum,v,i)=>sum+(v-plane.pos[i])*plane.dir[i],0)>=-1e-5;
}
export function anchorPosition(anchor){
 if(!anchor||!Array.isArray(anchor.position)||anchor.position.length!==3||!anchor.position.every(Number.isFinite))return null;
 if(Array.isArray(anchor.normal)&&anchor.normal.length===3&&anchor.normal.every(Number.isFinite))return anchor.position.map((v,i)=>v+anchor.normal[i]*.16);
 return [...anchor.position];
}
// The SDK interpolates HTML templates, so no unescaped database strings may enter them.
export const escapeAnnotation=value=>String(value??'').replace(/[&<>"'$\u007b\u007d]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;','$':'&#36;','{':'&#123;','}':'&#125;'}[c]));
