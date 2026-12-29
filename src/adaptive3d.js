"use strict";

// The derivatives of trilinear displacements are bilinear blends of
// parallel edge differences. Interval bounds cover every interior point,
// even when the cell centre happens to have zero strain.
function edgeBounds3D(u,h,lo,hi){
  for(let i=0;i<3;i++){
    const x=u[i+3]-u[i],y=u[i+9]-u[i+6],z=u[i+15]-u[i+12],w=u[i+21]-u[i+18];
    lo[i]=Math.min(x,y,z,w)/h;hi[i]=Math.max(x,y,z,w)/h;
    const a=u[i+6]-u[i],b=u[i+9]-u[i+3],c=u[i+18]-u[i+12],d=u[i+21]-u[i+15];
    lo[i+3]=Math.min(a,b,c,d)/h;hi[i+3]=Math.max(a,b,c,d)/h;
    const j=u[i+12]-u[i],k=u[i+15]-u[i+3],l=u[i+18]-u[i+6],r=u[i+21]-u[i+9];
    lo[i+6]=Math.min(j,k,l,r)/h;hi[i+6]=Math.max(j,k,l,r)/h;
  }
}

// Material-specific proof that all points remain on the virgin branch.
// Missing or inconclusive bounds always request the richer rule.
function elasticBox3D(m,lo,hi){
  if(m.law!=="rc"&&m.law!=="masonry")return false;
  if(m.law==="rc")for(let i=0;i<3;i++)
    if(m.rho[i]&&200000*Math.max(hi[4*i],-lo[4*i])>=m.fy)return false;
  const C=m.E*1000/(1+m.nu),L=C*m.nu/(1-2*m.nu);
  const min=L*(lo[0]+lo[4]+lo[8]),max=L*(hi[0]+hi[4]+hi[8]);
  const xy=.5*C*Math.max(hi[1]+hi[3],-lo[1]-lo[3]);
  const yz=.5*C*Math.max(hi[5]+hi[7],-lo[5]-lo[7]);
  const zx=.5*C*Math.max(hi[2]+hi[6],-lo[2]-lo[6]);
  // Gershgorin bounds for the symmetric effective stress tensor.
  const high=max+Math.max(C*hi[0]+xy+zx,C*hi[4]+xy+yz,C*hi[8]+yz+zx);
  const low=min+Math.min(C*lo[0]-xy-zx,C*lo[4]-xy-yz,C*lo[8]-yz-zx);
  return high<m.ft*(1-1e-8)&&-low<.4*m.fc*(1-1e-8);
}

// Split each CSR row into strict lower and upper parts. Starting from zero
// the forward sweep solves (D+L)x=b, so the residual is just -Ux.
// The last sweep also gives the elastic action needed by GMRES:
// A x_new = b + L(x_new - x_before_backward).
function adaptiveCycle3D(levels,k=0){
  const g=levels[k],rows=rows3D(g);
  if(k===levels.length-1)return bottomSolver(rows,g);
  const {start,diag,J,A}=rows,mid=new Int32Array(g.size);
  for(let i=0;i<g.size;i++){
    let split=start[i];
    for(let j=split;j<start[i+1];j++)if(J[j]<i){
      const a=A[split],col=J[split];
      A[split]=A[j];J[split]=J[j];A[j]=a;J[j]=col;split++;
    }
    mid[i]=split;
  }
  const coarse=levels[k+1],bc=zeros(coarse.size),xc=zeros(coarse.size),change=zeros(g.size);
  const next=adaptiveCycle3D(levels,k+1);
  return (b,x,action)=>{
    for(let i=0;i<g.size;i++){
      let s=b[i];
      for(let j=start[i];j<mid[i];j++)s-=A[j]*x[J[j]];
      x[i]=s*diag[i];
    }
    bc.fill(0);
    for(let i=0;i<g.size;i++)if(diag[i]){
      let r=0;
      for(let j=mid[i];j<start[i+1];j++)r-=A[j]*x[J[j]];
      const list=g.transfer[Math.floor(i/3)],w=r/list.length;
      for(let j=0;j<list.length;j++)bc[3*list[j]+i%3]+=w;
    }
    next(bc,xc);
    for(let i=0;i<g.size;i++)if(diag[i]){
      const list=g.transfer[Math.floor(i/3)];
      let s=0;
      for(let j=0;j<list.length;j++)s+=xc[3*list[j]+i%3];
      x[i]+=s/list.length;
    }
    for(let i=g.size-1;i>=0;i--){
      let s=b[i];
      for(let j=start[i];j<start[i+1];j++)s-=A[j]*x[J[j]];
      change[i]=s*diag[i]-x[i];x[i]=s*diag[i];
    }
    if(action)for(let i=0;i<g.size;i++){
      let s=b[i];
      for(let j=start[i];j<mid[i];j++)s+=A[j]*change[J[j]];
      action[i]=s;
    }
    return true;
  };
}
