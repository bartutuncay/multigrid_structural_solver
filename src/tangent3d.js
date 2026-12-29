"use strict";

// The solver needs only the stress correction, its tangent and history.
// In the virgin elastic range retain the exact principal extrema without
// allocating a full eigensystem, bar return map or stress output.
const virgin3D=emptyRC();
function updateMaterial3D(m,e,h,old=virgin3D){
  if(old.kt<=m.ft&&old.kc<=.4*m.fc&&old.acc[0]+old.acc[1]+old.acc[2]===0&&
    (m.law==="masonry"||((!m.rho[0]||Math.abs(e[0])*200000<=m.fy)&&
      (!m.rho[1]||Math.abs(e[1])*200000<=m.fy)&&(!m.rho[2]||Math.abs(e[2])*200000<=m.fy)))){
    const C=1000*m.E/(1+m.nu),p=C*m.nu*(e[0]+e[1]+e[2])/(1-2*m.nu);
    const [hi,,lo]=principal3D([p+C*e[0],p+C*e[1],p+C*e[2],C*.5*e[3],C*.5*e[4],C*.5*e[5]]);
    if(hi<m.ft&&-lo<.4*m.fc)
      return {state:{kt:Math.max(old.kt,hi),kc:Math.max(old.kc,-lo),plastic:old.plastic,acc:old.acc,normal:old.normal},
        damageActive:false,opening:0,plasticMax:0};
  }
  return concrete3D(m,e,h,old,true);
}

// Consistent derivative of the material's stress correction only.
// Stress is in tensor components, strain uses engineering shear, D is
// column-major. The elastic operator supplies the rest of the tangent.
function materialTangent3D(m,pt,h,old=virgin3D){
  const {dt,dc,strain,state,system:{eigen:v,Q}}=pt;
  const E=1000*m.E,C=E/(1+m.nu),lambda=C*m.nu/(1-2*m.nu);
  const rho=m.law==="masonry"?[0,0,0]:m.rho,vol=1-(rho[0]+rho[1]+rho[2])/100;
  const D=zeros(36);
  const iMax=v.indexOf(Math.max(...v)),iMin=v.indexOf(Math.min(...v));
  const t=state.kt,c=state.kc;
  const loadingT=t>old.kt&&t>m.ft,loadingC=c>old.kc&&c>.4*m.fc;
  // A repeated loading extremum has no unique principal direction.
  for(let i=0;i<3;i++){
    if(loadingT&&i!==iMax&&Math.abs(t-v[i])<1e-9*t)return null;
    if(loadingC&&i!==iMin&&Math.abs(c+v[i])<1e-9*c)return null;
  }
  function add(a,b,k,trace){
    for(let j=0;j<6;j++){
      const f=k*(C*b[j]+(trace&&j<3?lambda:0));
      for(let i=0;i<6;i++)D[j*6+i]+=f*a[i];
    }
  }
  const pos=[0,0,0,0,0,0],neg=pos.slice(),proj=[];
  for(let i=0;i<3;i++){
    const x=Q[i],y=Q[3+i],z=Q[6+i],P=[x*x,y*y,z*z,x*y,y*z,z*x];
    proj.push(P);
    const A=v[i]>0?pos:neg;
    for(let j=0;j<6;j++)A[j]+=v[i]*P[j];
    add(P,P,-vol*(v[i]>0?dt:dc),true);
    for(let j=0;j<i;j++){
      const a=Q[j],b=Q[3+j],d=Q[6+j],R=[2*x*a,2*y*b,2*z*d,x*b+y*a,y*d+z*b,z*a+x*d];
      // Divided difference of the positive spectral part.
      const w=v[i]>0&&v[j]>0?1:v[i]<=0&&v[j]<=0?0:
        (Math.max(0,v[i])-Math.max(0,v[j]))/(v[i]-v[j]);
      add(R,R,-.5*vol*(dc+(dt-dc)*w),false);
    }
  }
  if(loadingT){
    const length=(m.gf??rcDefaults.gf)/(h*m.ft)-.5*m.ft/E;
    add(pos,proj[iMax],-vol*(1-dt)*(1/t+1/(E*length)),true);
  }
  if(loadingC){
    const derivative=c<=1.6*m.fc?(1-(.4*m.fc/c)**2)/(2.4*m.fc):
      (1-dc)*(1/c+h*m.fc/(E*(m.gc??rcDefaults.gc)));
    add(neg,proj[iMin],vol*derivative,true);
  }
  const hard=(m.hardening??rcDefaults.hardening)/100;
  for(let j=0;j<3;j++)if(rho[j]&&Math.abs(strain[j]-old.plastic[j]/(1-hard))*200000>m.fy)
    D[7*j]-=200000*(1-hard)*rho[j]/100;
  return D;
}
