"use strict";

// Discrete displacement differences on a cube. Each component of the
// gradient has a constant mode, two linear modes and one product mode.
// The modes have unit mean square on [-1,1]^3, so their elastic work adds.
function gradientModes3D(h){
  return Array.from({length:7},(_,mask)=>signs3.map(s=>s.map((v,a)=>{
    if(mask&(1<<a))return 0;
    for(let j=0;j<3;j++)if(mask&(1<<j))v*=s[j]/Math.sqrt(3);
    return v/(4*h);
  })));
}
function differenceRule3D(weights,volume){
  const dx=weights.map(w=>w[0]),dy=weights.map(w=>w[1]),dz=weights.map(w=>w[2]);
  function strain(u){
    let a=0,b=0,c=0,d=0,e=0,f=0;
    for(let i=0;i<8;i++){
      const x=u[3*i],y=u[3*i+1],z=u[3*i+2];
      a+=dx[i]*x;b+=dy[i]*y;c+=dz[i]*z;
      d+=dy[i]*x+dx[i]*y;e+=dz[i]*y+dy[i]*z;f+=dx[i]*z+dz[i]*x;
    }
    return [a,b,c,d,e,f];
  }
  function scatter(cell,h,s,out){
    for(let i=0;i<8;i++){
      const k=3*cell.v[i];
      out[k]+=volume*(dx[i]*s[0]+dy[i]*s[3]+dz[i]*s[5]);
      out[k+1]+=volume*(dx[i]*s[3]+dy[i]*s[1]+dz[i]*s[4]);
      out[k+2]+=volume*(dx[i]*s[5]+dy[i]*s[4]+dz[i]*s[2]);
    }
  }
  return {strain,scatter};
}

// All elastic modes are retained, even those omitted in sampling the
// nonlinear correction. No stiffness parameter depends on the damage law.
function modalStencil3D(m,h){
  const K=zeros(576),u=zeros(24),f=zeros(24),cell={v:corners3.map((_,i)=>i)};
  for(const weights of gradientModes3D(h)){
    const mode=differenceRule3D(weights,h**3);
    for(let j=0;j<24;j++){
      u[j]=1;f.fill(0);
      mode.scatter(cell,h,constitutive3D(m,mode.strain(u)).stress,f);
      for(let i=0;i<24;i++)K[24*i+j]+=f[i];
      u[j]=0;
    }
  }
  return K;
}

// Pick a fixed rule for the whole path from the elastic predictor. Count
// mixed modes equally towards each of their two axes. Keeping this decision
// fixed avoids transfer or interpolation of irreversible material history.
function samplingMask3D(g,u){
  const modes=gradientModes3D(g.h).map(w=>differenceRule3D(w,1));
  const score=[0,0,0],local=zeros(24);
  let uniform=0;
  for(const c of g.cells){
    gather3D(c.v,u,local);
    for(let k=0;k<modes.length;k++){
      const [a,b,d,e,f,l]=modes[k].strain(local);
      const norm=a*a+b*b+d*d+.5*(e*e+f*f+l*l);
      if(k===0)uniform+=norm;
      else for(let j=0;j<3;j++)if(k&(1<<j))score[j]+=k===(1<<j)?norm:.5*norm;
    }
  }
  const total=score[0]+score[1]+score[2];
  if(total<=1e-16*uniform)return 0;
  const min=Math.min(...score);
  // Reduce only when a single weak direction is identifiable.
  if(min<total/8&&score.filter(v=>v<=min+1e-8*total).length===1)
    return 7^(1<<score.indexOf(min));
  return 7;
}

// At the two rms offsets in a selected direction the normalized linear
// mode is +/-1. Modes involving an unselected direction vanish at centre.
function samplingRule3D(h,mask){
  if(!mask)return centerRule;
  const modes=gradientModes3D(h),rule=[];
  const n=mask===7?8:4;
  for(let q=0;q<8;q++)if((q&mask)===q){
    const w=signs3.map(()=>[0,0,0]);
    modes.forEach((weights,k)=>{
      if((mask&k)!==k)return;
      let factor=1;
      for(let j=0;j<3;j++)if(k&(1<<j))factor*=signs3[q][j];
      for(let i=0;i<8;i++)for(let a=0;a<3;a++)w[i][a]+=factor*weights[i][a];
    });
    rule.push(differenceRule3D(w,h**3/n));
  }
  return rule;
}
