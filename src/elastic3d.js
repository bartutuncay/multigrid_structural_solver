"use strict";

// Stresses and engineering strains ordered xx, yy, zz, xy, yz, zx.
// Perfect-bond RC mixture replaces the bar volume with axial steel.
function constitutive3D(m,e){
  const E=m.E*1000,nu=m.nu,mu=E/(2*(1+nu)),lambda=2*mu*nu/(1-2*nu);
  const pressure=lambda*(e[0]+e[1]+e[2]);
  const matrix=e.map((x,i)=>i<3?pressure+2*mu*x:mu*x);
  if(m.law==="steel")return {stress:matrix};
  if(m.law==="masonry")return {stress:matrix.slice(),matrix,bars:[0,0,0]};
  const fraction=1-(m.rho[0]+m.rho[1]+m.rho[2])/100;
  const bars=m.rho.map((r,i)=>r?200000*e[i]:0);
  const stress=matrix.map((v,i)=>fraction*v+(i<3?m.rho[i]*bars[i]/100:0));
  return {matrix,bars,stress};
}
const signs3=corners3.map(v=>v.map(x=>2*x-1));
const mixed3=signs3.map(([x,y,z])=>[x*y,y*z,z*x,x*y*z]);

function strain3D(v,h){
  const grad=zeros(9);
  for(let i=0;i<8;i++)for(let j=0;j<3;j++)for(let a=0;a<3;a++)
    grad[3*j+a]+=v[3*i+j]*signs3[i][a]/(4*h);
  return [grad[0],grad[4],grad[8],grad[1]+grad[3],grad[5]+grad[7],grad[6]+grad[2]];
}

// Tabulate the centred face-force stencil once per material. The three
// mixed pair modes and the triple mode vanish for affine displacement.
function stencil3D(m,h){
  const K=zeros(24*24),v=zeros(24);
  for(let j=0;j<24;j++){
    v[j]=1;
    const {stress:[a,b,c,d,e,f]}=constitutive3D(m,strain3D(v,h));
    v[j]=0;
    const tensor=[[a,d,f],[d,b,e],[f,e,c]];
    for(let i=0;i<8;i++)for(let k=0;k<3;k++){
      const correction=k===j%3?m.E*1000*h*dot(mixed3[i],mixed3[Math.floor(j/3)])/48:0;
      K[(3*i+k)*24+j]=h*h*dot(tensor[k],signs3[i])/4+correction;
    }
  }
  return K;
}

// Sum P_child^T K P_child over eight subcubes. Each coarse cell belongs
// to one material. All prescribed faces coincide with coarse grid lines.
function coarseStencil3D(K){
  const A=zeros(24*24);
  for(const offset of corners3){
    const weights=corners3.map(c=>{
      const list=[];
      for(let i=0;i<8;i++)if(c.every((a,j)=>a!==offset[j]||a===corners3[i][j]))list.push(i);
      return list;
    });
    for(let i=0;i<24;i++)for(let j=0;j<24;j++){
      const l=weights[Math.floor(i/3)],r=weights[Math.floor(j/3)],v=K[i*24+j]/(l.length*r.length);
      for(const a of l)for(const b of r)A[(3*a+i%3)*24+3*b+j%3]+=v;
    }
  }
  return A;
}
function prepare3D(p,levels,stencil=stencil3D){
  let stencils=p.materials.map(m=>stencil(m,levels[0].h));
  for(const g of levels){
    g.stencils=stencils;
    if(g.n>1)stencils=stencils.map(coarseStencil3D);
  }
}
function rows3D(g){
  // A node has at most 27 neighbours including itself. Accumulate directly
  // into these slots on smoothing levels, then compact to CSR in place.
  // Only the bottom factorization needs arbitrary row lookup.
  const rows=g.n===1?sparse(g.size):null,dofs=new Int32Array(24);
  const J=new Int32Array(rows?0:81*g.size),A=zeros(J.length);
  const slots=new Int32Array(24*24);
  const offsets=corners3.map(([x,y,z])=>x+3*y+9*z);
  for(let i=0;i<24;i++)for(let j=0;j<24;j++){
    slots[i*24+j]=3*(13+offsets[Math.floor(j/3)]-offsets[Math.floor(i/3)])+j%3;
  }
  for(const c of g.cells){
    const K=g.stencils[c.region-1];
    for(let i=0;i<24;i++)dofs[i]=3*c.v[Math.floor(i/3)]+i%3;
    for(let i=0;i<24;i++)if(!g.locked[dofs[i]]){
      for(let j=0;j<24;j++)if(K[i*24+j]&&!g.locked[dofs[j]]){
        if(rows)addEntry(rows[dofs[i]],dofs[j],K[i*24+j]);
        else{
          const k=81*dofs[i]+slots[i*24+j];
          J[k]=dofs[j];A[k]+=K[i*24+j];
        }
      }
    }
  }
  if(rows)return rows;
  const diag=zeros(g.size),start=new Int32Array(g.size+1);
  let next=0;
  for(let i=0;i<g.size;i++){
    for(let k=i*81;k<(i+1)*81;k++)if(A[k]){
      if(J[k]===i)diag[i]=1/A[k];
      else{J[next]=J[k];A[next++]=A[k]}
    }
    start[i+1]=next;
  }
  return {start,diag,J,A};
}
function gather3D(v,u,local){
  for(let i=0;i<8;i++){
    const k=3*v[i];
    local[3*i]=u[k];local[3*i+1]=u[k+1];local[3*i+2]=u[k+2];
  }
}
function forces3D(g,u,out,full=false){
  const local=zeros(24);
  out.fill(0);
  for(const c of g.cells){
    gather3D(c.v,u,local);
    const K=g.stencils[c.region-1];
    for(let i=0;i<24;i++){
      let s=0;
      for(let j=0;j<24;j++)s+=K[24*i+j]*local[j];
      out[3*c.v[Math.floor(i/3)]+i%3]+=s;
    }
  }
  if(!full)for(let i=0;i<g.size;i++)if(g.locked[i])out[i]=0;
}

function principal3D([a,b,c,d,e,f]){
  const q=(a+b+c)/3,x=a-q,y=b-q,z=c-q;
  const r=Math.sqrt((x*x+y*y+z*z+2*(d*d+e*e+f*f))/6);
  if(r<1e-14)return [q,q,q];
  const det=x*y*z+2*d*e*f-x*e*e-y*f*f-z*d*d;
  const theta=Math.acos(Math.max(-1,Math.min(1,det/(2*r*r*r))))/3;
  const max=q+2*r*Math.cos(theta),min=q+2*r*Math.cos(theta+2*Math.PI/3);
  return [max,3*q-max-min,min];
}

function output3D(g,p,u,points=null){
  const local=zeros(24);
  return g.cells.map((c,i)=>{
    gather3D(c.v,u,local);
    const m=p.materials[c.region-1],strain=strain3D(local,g.h);
    const point=points?.[i];
    const {stress,bars,matrix}=point||constitutive3D(m,strain);
    const [sx,sy,sz,txy,tyz,tzx]=stress;
    const vm=Math.sqrt(((sx-sy)**2+(sy-sz)**2+(sz-sx)**2)/2+3*(txy*txy+tyz*tyz+tzx*tzx));
    const [s1,s2,s3]=principal3D(stress);
    const [ux,uy,uz]=[0,1,2].map(j=>c.v.reduce((s,i)=>s+u[3*i+j],0)/8);
    const result={ux,uy,uz,magnitude:Math.hypot(ux,uy,uz),sx,sy,sz,txy,tyz,tzx,s1,s2,s3,strain};
    if(matrix){
      if(point){
        const {dt,dc,cracked,crushed,yielded,opening,plasticMax,state}=point;
        Object.assign(result,{dt,dc,cracked,crushed,opening,normal:state.normal,kt:state.kt,kc:state.kc});
        result.crackedFraction=point.crackedFraction;
        result.crushedFraction=point.crushedFraction;
        if(m.law==="rc")Object.assign(result,{yielded,plasticMax,plastic:state.plastic,acc:state.acc,
          yieldedFraction:point.yieldedFraction});
      }
      const [f1,,f3]=principal3D(matrix);
      return {...result,bars:m.law==="rc"?bars:undefined,tension:Math.max(0,f1)/m.ft,compression:Math.max(0,-f3)/m.fc,
        ratio:m.law==="rc"?Math.max(...bars.map(Math.abs))/m.fy:undefined};
    }
    return {...result,vm,ratio:vm/m.fy};
  });
}

function solve3D(p,progress=()=>{}){
  const levels=levels3D(p),g=levels[0];
  if(p.analysis==="nonlinear")return solvePath3D(p,levels,progress);
  const rhs=g.force.slice();
  for(let i=0;i<rhs.length;i++)if(g.locked[i])rhs[i]=0;
  if(!dot(rhs,rhs))throw Error("Apply at least one nonzero load to an unrestrained direction.");
  progress("Building hierarchy");
  prepare3D(p,levels);
  const pre=cycle(levels,null,rows3D);
  progress("Solving equilibrium");
  const {x:u,it}=pcg((v,q)=>forces3D(g,v,q),pre,rhs,1e-9,350);
  const internal=zeros(g.size);
  forces3D(g,u,internal,true);
  const balance=balance3D(g,u,internal,g.force,Math.sqrt(dot(rhs,rhs)));
  if(!(balance.error<1e-7))throw Error("True residual exceeds tolerance. Check the restraints and stiffness contrast.");
  return {nodes:g.nodes,cells:g.cells,h:g.h,values:output3D(g,p,u),locked:g.locked,
    u,...balance,force:g.force,cycles:it,grids:levels.map(l=>l.nodes.length)};
}

function balance3D(g,u,internal,force,scale){
  const reaction=zeros(g.size),total=[0,0,0],moment=[0,0,0];
  let driveForce=0;
  let maxU=0,residual=0;
  g.nodes.forEach(({x,y,z},j)=>{
    const k=3*j;
    maxU=Math.max(maxU,Math.hypot(u[k],u[k+1],u[k+2]));
    for(let i=k;i<k+3;i++){
      const delta=internal[i]-force[i];
      if(g.drive[i])driveForce+=delta/1000;
      if(g.locked[i]){reaction[i]=delta;total[i-k]+=delta/1000}
      else residual+=delta*delta;
    }
    const a=force[k]+reaction[k],b=force[k+1]+reaction[k+1],c=force[k+2]+reaction[k+2];
    moment[0]+=(y*c-z*b)/1e6;moment[1]+=(z*a-x*c)/1e6;moment[2]+=(x*b-y*a)/1e6;
  });
  return {maxU,reaction,total,moment,error:Math.sqrt(residual)/scale,driveForce};
}
