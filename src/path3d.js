"use strict";

// Add only the nonlinear stress difference. The elastic operator already
// supplies the virgin matrix, bar and displacement-stabilization forces.
function scatterStress3D(c,h,d,out){
  const w=h*h/4;
  for(let j=0;j<8;j++){
    const [x,y,z]=signs3[j],i=3*c.v[j];
    out[i]+=w*(x*d[0]+y*d[3]+z*d[5]);
    out[i+1]+=w*(x*d[3]+y*d[1]+z*d[4]);
    out[i+2]+=w*(x*d[5]+y*d[4]+z*d[2]);
  }
}

const centerRule=[{strain:strain3D,scatter:scatterStress3D}];
function trial3D(g,p,u,committed,force,rule,update,adaptive){
  const internal=zeros(g.size),points=new Array(g.cells.length*rule.length),local=zeros(24);
  const reduce=adaptive&&rule.length>1,lo=zeros(9),hi=zeros(9);
  const counts=adaptive?new Uint8Array(g.cells.length):null;
  const pinned=reduce?new Uint8Array(g.cells.length):null;
  forces3D(g,u,internal,true);
  for(let i=0;i<g.cells.length;i++){
    const c=g.cells[i],m=p.materials[c.region-1];
    if(m.law==="steel")continue;
    gather3D(c.v,u,local);
    if(reduce&&!committed.pinned?.[i]){
      edgeBounds3D(local,g.h,lo,hi);
      if(elasticBox3D(m,lo,hi)){
        const k=i*rule.length;
        const pt=update(m,strain3D(local,g.h),g.h,committed[k]);
        if(!pt.damageActive){points[k]=pt;counts[i]=1;continue}
      }
    }
    if(counts)counts[i]=rule.length;
    for(let j=0;j<rule.length;j++){
      const k=i*rule.length+j;
      const strain=rule[j].strain(local,g.h);
      const pt=update(m,strain,g.h,committed[k]);
      pt.strain=strain;points[k]=pt;
      if(pt.damageActive){
        if(pinned)pinned[i]=1;
        rule[j].scatter(c,g.h,pt.delta,internal);
      }
    }
  }
  const residual=zeros(g.size);
  let scale2=0;
  for(let i=0;i<g.size;i++){
    if(!g.locked[i]){
      residual[i]=force[i]-internal[i];
      scale2+=force[i]*force[i];
    }else if(g.drive[i])scale2+=internal[i]*internal[i];
  }
  const scale=Math.max(1,Math.sqrt(scale2));
  return {u,internal,points,counts,pinned,residual,scale,error:Math.sqrt(dot(residual,residual))/scale};
}

// The material derivative need not be symmetric or positive after softening.
// Differentiate only the nonlinear part with history held fixed.
function jacobian3D(g,p,trial,committed,rule){
  const active=[];
  trial.points.forEach((pt,i)=>{
    if(!pt.damageActive)return;
    const c=g.cells[Math.floor(i/rule.length)],m=p.materials[c.region-1];
    const analytic=pt.system&&materialTangent3D(m,pt,g.h,committed[i]);
    const D=analytic||zeros(36);
    if(!analytic)for(let j=0;j<6;j++){
      const e=pt.strain.slice(),step=Math.max(1e-10,Math.abs(e[j])*1e-6);
      e[j]+=step;
      const d=concrete3D(m,e,g.h,committed[i]).delta;
      for(let a=0;a<6;a++)D[6*j+a]=(d[a]-pt.delta[a])/step;
    }
    active.push({c,D,q:rule[i%rule.length]});
  });
  const local=zeros(24),d=zeros(6);
  return (v,out,hasElastic)=>{
    if(!hasElastic)forces3D(g,v,out,true);
    let previous=null;
    for(let i=0;i<active.length;i++){
      const {c,D,q}=active[i];
      if(c!==previous){gather3D(c.v,v,local);previous=c}
      const e=q.strain(local,g.h);
      for(let k=0;k<6;k++)d[k]=D[k]*e[0]+D[6+k]*e[1]+D[12+k]*e[2]+D[18+k]*e[3]+D[24+k]*e[4]+D[30+k]*e[5];
      q.scatter(c,g.h,d,out);
    }
    for(let i=0;i<out.length;i++)if(g.locked[i])out[i]=0;
  };
}

// Right-preconditioned GMRES. A V-cycle uses the original elastic hierarchy.
// Use a bounded Krylov space and check the actual nonlinear residual outside.
function correction3D(apply,pre,rhs,limit,tol,work){
  const beta=Math.sqrt(dot(rhs,rhs));
  const {V,Z}=work,H=[],cos=[],sin=[],y=zeros(limit+1);
  V[0]??=zeros(rhs.length);
  for(let k=0;k<rhs.length;k++)V[0][k]=rhs[k]/beta;
  y[0]=beta;
  let n=0;
  for(let j=0;j<limit;j++){
    const z=Z[j]??=zeros(rhs.length),w=V[j+1]??=zeros(rhs.length),col=zeros(j+2);
    const hasElastic=pre(V[j],z,w);apply(z,w,hasElastic);
    for(let i=0;i<=j;i++){
      col[i]=dot(w,V[i]);axpy(w,-col[i],V[i]);
    }
    const length=Math.sqrt(dot(w,w));col[j+1]=length;
    for(let i=0;i<j;i++){
      const a=col[i],b=col[i+1];
      col[i]=cos[i]*a+sin[i]*b;
      col[i+1]=cos[i]*b-sin[i]*a;
    }
    const d=Math.hypot(col[j],length);
    if(!(d>1e-15))return null;
    cos.push(col[j]/d);sin.push(length/d);
    col[j]=d;H.push(col);
    y[j+1]=-sin[j]*y[j];y[j]*=cos[j];n=j+1;
    if(Math.abs(y[j+1])<=tol*beta)break;
    for(let k=0;k<w.length;k++)w[k]/=length;
  }
  const du=zeros(rhs.length);
  for(let i=n-1;i>=0;i--){
    for(let j=i+1;j<n;j++)y[i]-=H[j][i]*y[j];
    y[i]/=H[i][i];axpy(du,y[i],Z[i]);
  }
  return {du,n};
}

// Store material memory compactly for slider replay. Reactions and u are
// retained at accepted states only. Trial strains never update this buffer.
function pack3D(points,nq,counts){
  const offsets=counts?new Uint32Array(counts.length+1):null;
  if(counts)for(let i=0;i<counts.length;i++)offsets[i+1]=offsets[i]+counts[i];
  const history=zeros(11*(offsets?offsets[counts.length]:points.length));
  let cracked=0,crushed=0,yielded=0,maxOpening=0,maxPlastic=0;
  const hits={cracked:0,crushed:0,yielded:0};
  let a=-1,b=-1,d=-1;
  points.forEach((pt,i)=>{
    const s=pt.state;
    const cell=Math.floor(i/nq),index=offsets?offsets[cell]+i%nq:i;
    history.set([s.kt,s.kc,...s.plastic,...s.acc,...s.normal],11*index);
    if(pt.cracked){hits.cracked++;if(a!==cell){cracked++;a=cell}}
    if(pt.crushed){hits.crushed++;if(b!==cell){crushed++;b=cell}}
    if(pt.yielded){hits.yielded++;if(d!==cell){yielded++;d=cell}}
    maxOpening=Math.max(maxOpening,pt.opening);maxPlastic=Math.max(maxPlastic,pt.plasticMax);
  });
  return {history,counts,offsets,hits,cracked,crushed,yielded,maxOpening,maxPlastic};
}

// Cell stresses are volume averages. Keep local maxima and sample fractions
// separately, so an isolated event cannot disappear through averaging.
function combineSamples3D(samples){
  const first=samples[0],n=samples.length;
  const mean=key=>first[key].map((_,i)=>samples.reduce((a,s)=>a+s[key][i],0)/n);
  const largest=values=>values.reduce((a,b)=>Math.abs(b)>Math.abs(a)?b:a);
  const result={stress:mean("stress"),matrix:mean("matrix"),
    bars:first.bars.map((_,i)=>largest(samples.map(s=>s.bars[i])))};
  for(const k of ["cracked","crushed","yielded"]){
    result[k+"Fraction"]=samples.filter(s=>s[k]).length/n;
    result[k]=result[k+"Fraction"]>0;
  }
  for(const k of ["dt","dc","opening","plasticMax"])result[k]=Math.max(...samples.map(s=>s[k]));
  const peak=samples.reduce((a,b)=>b.opening>a.opening||b.opening===a.opening&&b.dt>a.dt?b:a);
  result.state={normal:peak.state.normal};
  for(const k of ["kc","kt"])result.state[k]=Math.max(...samples.map(s=>s.state[k]));
  for(const k of ["acc","plastic"])result.state[k]=first.state[k].map((_,i)=>largest(samples.map(s=>s.state[k][i])));
  return result;
}

function stage3D(r,p,index){
  const stage=r.stages[index],local=zeros(24);
  if(!stage)throw Error("Invalid accepted stage.");
  const rule=samplingRule3D(r.h,r.mask);
  const points=r.cells.map((c,i)=>{
    const m=p.materials[c.region-1];
    if(m.law==="steel")return null;
    gather3D(c.v,stage.u,local);
    const localRule=stage.counts?.[i]===1?centerRule:rule;
    return combineSamples3D(localRule.map((q,j)=>{
      const a=stage.history,k=((stage.offsets?.[i]??i*r.nq)+j)*11;
      const memory={kt:a[k],kc:a[k+1],plastic:Array.from(a.subarray(k+2,k+5)),
        acc:Array.from(a.subarray(k+5,k+8)),normal:Array.from(a.subarray(k+8,k+11))};
      return concrete3D(m,q.strain(local,r.h),r.h,memory);
    }));
  });
  const values=output3D(r,p,stage.u,points);
  values.forEach((v,i)=>{v.samples=stage.counts?.[i]??(points[i]?r.nq:0)});
  return {...stage,force:r.pattern.map(x=>x*stage.factor),values};
}

function solvePath3D(p,levels,progress){
  const r=equilibriumPath3D(p,levels,progress);
  return Object.assign(r,stage3D(r,p,r.stages.length-1));
}

// The benchmark substitutes its own integrated stiffness and quadrature.
// Both methods stop here before any visualization or field replay.
function equilibriumPath3D(p,levels,progress,rule=null,stencil=null){
  const g=levels[0],steps=p.steps??12;
  if(!g.cells.some(c=>p.materials[c.region-1].law!=="steel"))
    throw Error("Nonlinear analysis requires at least one concrete or masonry region.");
  const enhanced=!rule&&p.sampling!=="center";
  prepare3D(p,levels,stencil||(enhanced?modalStencil3D:stencil3D));
  const rhs=zeros(g.size);
  forces3D(g,g.drive,rhs);
  for(let i=0;i<g.size;i++)rhs[i]=g.locked[i]?0:g.force[i]-rhs[i];
  if(!p.drive&&!dot(rhs,rhs))throw Error("Apply a force to a free direction or prescribe motion.");
  progress("Elastic predictor");
  const adaptive=enhanced&&(p.sampling??"adaptive")==="adaptive";
  const pre=adaptive?adaptiveCycle3D(levels):cycle(levels,null,rows3D);
  const predictor=pcg((v,out)=>forces3D(g,v,out),pre,rhs,1e-10,350);
  axpy(predictor.x,1,g.drive);
  const update=enhanced?updateMaterial3D:concrete3D;
  if(enhanced)for(const m of new Set(g.cells.map(c=>p.materials[c.region-1])))
    if(m.law!=="steel")rcDamage(m,0,0,g.h);
  const mask=rule?7:!enhanced?0:p.sampling==="full"?7:samplingMask3D(g,predictor.x);
  rule??=samplingRule3D(g.h,mask);
  const nq=rule.length;
  // Account for each point's 11 scalars plus displacement and reaction vectors.
  const memoryLimit=Math.floor(24000000/(11*nq*g.cells.length+2*g.size));
  if(steps+1>memoryLimit)throw Error("Reduce steps, grid subdivision or sampling to fit the stored path.");
  const stages=[],work={V:[],Z:[]};
  let committed=[],reason="",totalCycles=predictor.it,retries=0;
  function attempt(factor){
    const prev=stages.at(-1),force=g.force.map(x=>x*factor);
    const u=prev?prev.u.slice():zeros(g.size);
    if(enhanced&&stages.length>1){
      const last=stages.at(-2),ratio=(factor-prev.factor)/(prev.factor-last.factor);
      for(let i=0;i<u.length;i++)u[i]+=ratio*(prev.u[i]-last.u[i]);
    }else axpy(u,factor-(prev?.factor||0),predictor.x);
    for(let i=0;i<u.length;i++)if(g.locked[i])u[i]=g.drive[i]*factor;
    let trial=trial3D(g,p,u,committed,force,rule,update,adaptive),cycles=0;
    for(let j=0;j<=24;j++){
      if(trial.error<1e-7){
        const balance=balance3D(g,trial.u,trial.internal,force,trial.scale);
        if(!Number.isFinite(balance.maxU+balance.error+balance.driveForce))return false;
        stages.push({...balance,...pack3D(trial.points,nq,trial.counts),u:trial.u,factor,cycles,iterations:j});
        committed=trial.points.map(pt=>pt.state);
        committed.pinned=trial.pinned;
        progress("Equilibrated "+(factor*100).toFixed(1)+"%");
        return true;
      }
      if(!Number.isFinite(trial.error)||j===24)return false;
      // Avoid oversolving early corrections, then tighten near equilibrium.
      const tol=enhanced?Math.min(.1,Math.max(.005,Math.sqrt(trial.error))):.005;
      const step=correction3D(jacobian3D(g,p,trial,committed,rule),pre,trial.residual,enhanced?64:32,tol,work);
      if(!step)return false;
      cycles+=step.n;totalCycles+=step.n;
      let accepted=false;
      for(let alpha=1;alpha>=1/128;alpha/=2){
        const next=trial.u.slice();
        axpy(next,alpha,step.du);
        const test=trial3D(g,p,next,committed,force,rule,update,adaptive);
        if(test.error*test.scale<trial.error*trial.scale*(1-1e-4*alpha)){
          trial=test;accepted=true;break;
        }
      }
      if(!accepted)return false;
    }
  }
  if(!attempt(0))throw Error("Failed to initialize material history.");
  function advance(t,depth=0){
    if(stages.length>=memoryLimit){reason="History storage limit reached.";return false}
    if(attempt(t))return true;
    retries++;
    if(depth>=5){reason="No convergence at "+(100*t).toFixed(3)+"% of target. Last equilibrated step retained.";return false}
    return advance(.5*(stages.at(-1).factor+t),depth+1)&&advance(t,depth+1);
  }
  for(let i=1;i<=steps;i++)if(!advance(i/steps))break;
  if(stages.length===1)throw Error(reason);
  return {mask,nq,adaptive,nodes:g.nodes,cells:g.cells,h:g.h,locked:g.locked,drive:g.drive,pattern:g.force,
    grids:levels.map(l=>l.nodes.length),stages,reason,totalCycles,retries,predictorCycles:predictor.it};
}
