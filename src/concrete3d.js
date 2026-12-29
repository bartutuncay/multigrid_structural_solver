"use strict";

// Independent tension/compression damage in the principal axes of the
// effective elastic matrix stress. Stored thresholds are equivalent MPa.
const rcDefaults={gf:.12,gc:10,hardening:1};
const emptyRC=()=>({kt:0,kc:0,plastic:[0,0,0],acc:[0,0,0],normal:[0,0,0]});

// Jacobi rotations for small symmetric tensors, including repeated roots.
// Directions are columns of Q. Shear components here are stresses.
function spectrum3D([x,y,z,xy,yz,zx]){
  const A=[x,xy,zx,xy,y,yz,zx,yz,z],Q=[1,0,0,0,1,0,0,0,1];
  for(let iter=0;iter<24;iter++){
    let i=0,j=1;
    if(Math.abs(A[2])>Math.abs(A[1]))j=2;
    if(Math.abs(A[5])>Math.abs(A[j])){i=1;j=2}
    const a=A[4*i],b=A[4*j],v=A[3*i+j];
    if(Math.abs(v)<1e-13*Math.max(1,Math.abs(a),Math.abs(b)))break;
    const t=.5*Math.atan2(2*v,b-a),c=Math.cos(t),s=Math.sin(t);
    A[4*i]=c*c*a+s*s*b-2*s*c*v;
    A[4*j]=s*s*a+c*c*b+2*s*c*v;
    A[3*i+j]=A[3*j+i]=0;
    const k=3-i-j,l=A[3*k+i],r=A[3*k+j];
    A[3*k+i]=A[3*i+k]=c*l-s*r;
    A[3*k+j]=A[3*j+k]=s*l+c*r;
    for(let d=0;d<9;d+=3){
      const u=Q[d+i],w=Q[d+j];
      Q[d+i]=c*u-s*w;Q[d+j]=s*u+c*w;
    }
  }
  return {eigen:[A[0],A[4],A[8]],Q};
}

function rcDamage(m,kt,kc,h){
  const E=m.E*1000,ft=m.ft,fc=m.fc;
  const length=(m.gf??rcDefaults.gf)/(h*ft)-.5*ft/E;
  if(!(length>0))throw Error("Tensile fracture energy is too small for this cell size. Refine the grid or check Gf.");
  const dt=kt<=ft?0:1-ft/kt*Math.exp(-(kt-ft)/(E*length));
  let dc=0;
  if(kc>.4*fc){
    // Elastic through 0.4 fc. Quadratic to the peak with continuous slope.
    const stress=kc<=1.6*fc?kc-(kc-.4*fc)**2/(2.4*fc):
      fc*Math.exp(-(kc-1.6*fc)*h*fc/(E*(m.gc??rcDefaults.gc)));
    dc=1-stress/kc;
  }
  return {dt,dc};
}

// A trial state never mutates the committed history. Bar plasticity is
// one-dimensional with linear kinematic hardening and elastic unloading.
function concrete3D(m,strain,h,history=emptyRC(),linearize=false){
  const elastic=constitutive3D(m,strain);
  const {matrix,bars}=elastic;
  const {eigen,Q}=spectrum3D(matrix);
  const major=Math.max(...eigen),minor=Math.min(...eigen);
  const kt=Math.max(history.kt,major),kc=Math.max(history.kc,-minor);
  const {dt,dc}=rcDamage(m,kt,kc,h);
  const normal=history.normal.slice();
  if(major>m.ft&&major>history.kt){
    const j=eigen.indexOf(major);
    for(let i=0;i<3;i++)normal[i]=Q[3*i+j];
  }
  const rho=m.law==="masonry"?[0,0,0]:m.rho;
  const delta=[0,0,0,0,0,0],fraction=1-(rho[0]+rho[1]+rho[2])/100;
  for(let j=0;j<3;j++){
    const loss=eigen[j]*(eigen[j]>0?dt:dc);
    const a=Q[j],b=Q[j+3],c=Q[j+6];
    delta[0]-=loss*a*a;delta[1]-=loss*b*b;delta[2]-=loss*c*c;
    delta[3]-=loss*a*b;delta[4]-=loss*b*c;delta[5]-=loss*c*a;
  }
  for(let i=0;i<6;i++){
    matrix[i]+=delta[i];
    delta[i]*=fraction;
  }
  const E=200000,b=(m.hardening??rcDefaults.hardening)/100,H=E*b/(1-b);
  const plastic=history.plastic.slice(),acc=history.acc.slice();
  let yielded=false;
  for(let i=0;i<3;i++)if(rho[i]){
    const trial=bars[i]-E*plastic[i],relative=trial-H*plastic[i];
    const inc=Math.max(0,Math.abs(relative)-m.fy)/(E+H);
    plastic[i]+=Math.sign(relative)*inc;acc[i]+=inc;
    const change=-E*plastic[i];
    bars[i]+=change;delta[i]+=change*rho[i]/100;
    // Avoid splitting a uniform yield front due to solver roundoff.
    // This threshold affects the event flag only, never the stress update.
    if(acc[i]>1e-10)yielded=true;
  }
  const stress=elastic.stress.map((s,i)=>s+delta[i]);
  const state={kt,kc,plastic,acc,normal};
  return {system:linearize?{eigen,Q}:undefined,state,delta,stress,matrix,bars,dt,dc,cracked:kt>m.ft+1e-10*m.E*1000,
    crushed:kc>1.6*m.fc+1e-10*m.E*1000,yielded,
    opening:h*dt*Math.max(0,major)/(1000*m.E),plasticMax:Math.max(...acc),
    damageActive:dt>0||dc>0||yielded};
}
