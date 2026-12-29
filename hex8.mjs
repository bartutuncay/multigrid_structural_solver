// Benchmark only. Trilinear eight-node hexahedron, fully integrated with
// eight independent material histories. Axes, units and corner numbering
// match the production model. No grid stabilization enters this operator.
import {constitutive3D,equilibriumPath3D,levels3D} from "./solid.mjs";

const signs=Array.from({length:8},(_,k)=>[1,2,4].map(bit=>k&bit?1:-1));
export function brickRule(h){
  return signs.map(s=>{
    const [a,b,c]=s.map(v=>v/Math.sqrt(3));
    const dx=[],dy=[],dz=[];
    for(const [i,j,k] of signs){
      // Map parent coordinates [-1,1]^3 using J = h I / 2.
      dx.push(i*(1+j*b)*(1+k*c)/(4*h));
      dy.push(j*(1+i*a)*(1+k*c)/(4*h));
      dz.push(k*(1+i*a)*(1+j*b)/(4*h));
    }
    const w=h**3/8;
    function strain(u){
      let xx=0,yy=0,zz=0,xy=0,yz=0,zx=0;
      for(let i=0;i<8;i++){
        const x=u[i*3],y=u[i*3+1],z=u[i*3+2];
        xx+=dx[i]*x;yy+=dy[i]*y;zz+=dz[i]*z;
        xy+=dy[i]*x+dx[i]*y;
        yz+=dz[i]*y+dy[i]*z;
        zx+=dx[i]*z+dz[i]*x;
      }
      return [xx,yy,zz,xy,yz,zx];
    }
    function scatter(cell,_,stress,f){
      const [xx,yy,zz,xy,yz,zx]=stress;
      for(let i=0;i<8;i++){
        const dof=cell.v[i]*3;
        f[dof]+=w*(dx[i]*xx+dy[i]*xy+dz[i]*zx);
        f[dof+1]+=w*(dx[i]*xy+dy[i]*yy+dz[i]*yz);
        f[dof+2]+=w*(dx[i]*zx+dy[i]*yz+dz[i]*zz);
      }
    }
    return {strain,scatter};
  });
}

export function brickStiffness(m,rule){
  const K=new Float64Array(576),u=new Float64Array(24),f=u.slice();
  const cell={v:[0,1,2,3,4,5,6,7]};
  for(let j=0;j<24;j++){
    u[j]=1;f.fill(0);
    for(const q of rule)q.scatter(cell,null,constitutive3D(m,q.strain(u)).stress,f);
    for(let i=0;i<24;i++)K[i*24+j]=f[i];
    u[j]=0;
  }
  return K;
}

export function solveComparison(p,method){
  const levels=levels3D(p);
  if(method==="grid")return equilibriumPath3D(p,levels,()=>{});
  if(method==="auto")return equilibriumPath3D({...p,sampling:"auto"},levels,()=>{});
  if(method==="center")return equilibriumPath3D({...p,sampling:"center"},levels,()=>{});
  if(method!=="hex8")throw Error("Expected grid, auto, center or hex8.");
  const rule=brickRule(levels[0].h);
  return equilibriumPath3D(p,levels,()=>{},rule,m=>brickStiffness(m,rule));
}
