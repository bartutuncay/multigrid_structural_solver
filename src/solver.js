"use strict";

// Symmetric secant coefficients in xx, xy, xγ, yy, yγ, γγ order.
function material(p,rx,ry) {
  if(p.law==="steel") {
    const E=p.steelE*1000, a=E/(1-p.nu**2);
    return {E,D:[a,p.nu*a,0,a,0,E/(2*(1+p.nu))]};
  }
  const panel=Materials.panel({
    concrete:{strength_mpa:p.fc,peak_strain:2*p.fc/(1000*p.E),tensile_strength_mpa:p.fct||null,
      aggregate_mm:p.aggregate,bond_parameter_mm:p.bond},
    steel_x:{ratio:rx,yield_mpa:p.fy},steel_y:{ratio:ry,yield_mpa:p.fy},
    crack_spacing_x_mm:p.spacingX,crack_spacing_y_mm:p.spacingY
  },p.law);
  const E=panel.modulus;
  return {E,panel,D:[E+200000*rx,0,0,E+200000*ry,0,E/2]};
}

// Balance normal and shear tractions on the four quarter-cell control
// volumes. linear=true applies a frozen correction operator without
// evaluating materials or changing history.
function forces(g,p,u,out,linear=false) {
  out.fill(0);
  for(let k=0;k<g.cells.length;k++) {
    const cell=g.cells[k],v=cell.v;
    const a=2*v[0],b=2*v[1],c=2*v[2],d=2*v[3];
    const dx=cell.dx,dy=cell.dy;
    const ex=((u[b]-u[a])+(u[c]-u[d]))/(2*dx);
    const ey=((u[d+1]-u[a+1])+(u[c+1]-u[b+1]))/(2*dy);
    const gamma=((u[d]-u[a])+(u[c]-u[b]))/(2*dy)+((u[b+1]-u[a+1])+(u[c+1]-u[d+1]))/(2*dx);
    let sx,sy,tau;
    if(linear||!cell.mat.panel) {
      const D=cell.D||cell.mat.D;
      sx=D[0]*ex+D[1]*ey+D[2]*gamma;
      sy=D[1]*ex+D[3]*ey+D[4]*gamma;
      tau=D[2]*ex+D[4]*ey+D[5]*gamma;
      if(!linear) cell.state={strain:[ex,ey,gamma],stress:[sx,sy,tau]};
    } else {
      const panel=cell.mat.panel, s=panel.evaluate([ex,ey,gamma],cell.history);
      cell.state=s;
      [sx,sy,tau]=s.stress;
      const M=panel.secant(s);
      // A small elastic floor conditions the correction only. Convergence
      // always uses the original, uncapped material residual.
      const floor=cell.mat.E*1e-5;
      cell.D=[M[0][0]+floor,M[0][1],M[0][2],M[1][1]+floor,M[1][2],M[2][2]+floor];
    }
    const t=cell.mat.thickness??p.width;
    const fx=sx*dy*t/2,fy=sy*dx*t/2;
    const tx=tau*dx*t/2,ty=tau*dy*t/2;
    const qx=cell.penalty*((u[a]-u[b])+(u[c]-u[d]));
    const qy=cell.penalty*((u[a+1]-u[b+1])+(u[c+1]-u[d+1]));
    out[a]+=-fx-tx+qx; out[a+1]+=-fy-ty+qy;
    out[b]+= fx-tx-qx; out[b+1]+=-fy+ty-qy;
    out[c]+= fx+tx+qx; out[c+1]+= fy+ty+qy;
    out[d]+=-fx+tx-qx; out[d+1]+= fy-ty-qy;
  }
  if(linear) for(let i=0;i<g.size;i++) if(g.locked[i]) out[i]=0;
}

function fields(g,p,u) {
  const values=g.cells.map(c=>{
    const s=c.state, [sx,sy,tau]=s.stress;
    const vm=Math.sqrt(sx*sx+sy*sy-sx*sy+3*tau*tau);
    const ratio=c.mat.panel?Math.max(c.rx?Math.abs(s.sx):0,c.ry?Math.abs(s.sy):0)/(c.mat.yield??p.fy):vm/(c.mat.yield??p.steelYield);
    const ux=c.v.reduce((sum,i)=>sum+u[2*i],0)/4;
    const uy=c.v.reduce((sum,i)=>sum+u[2*i+1],0)/4;
    return {sx,sy,tau,vm,ratio,ux,uy,ex:s.strain[0],ey:s.strain[1],gamma:s.strain[2],
      width:s.width,angle:s.angle,barX:c.rx?s.sx:null,barY:c.ry?s.sy:null,
      compression:c.mat.panel?Math.max(0,-s.f2):undefined,
      peakStrain:c.mat.panel?Math.max(0,-s.e2)/c.mat.panel.peak:undefined};
  });
  return values;
}

function equilibrate(p,levels,progress) {
  const g=levels[0];
  const pre=cycle(levels,p.width),apply=(v,q)=>forces(g,p,v,q,true);
  const {nodes,size}=g,force=zeros(size),r=zeros(size);
  let committed=zeros(size),cycles=0;
  const steps=[];
  function attempt(factor) {
    const u=committed.slice(),trace=[];
    for(let i=0;i<nodes.length;i++){
      force[2*i]=(nodes[i].lateral||0)*factor;
      force[2*i+1]=(nodes[i].gravity||0)+(nodes[i].vertical||0)*factor;
    }
    let scale=0;
    for(let j=0;j<size;j++) if(!g.locked[j]) scale+=force[j]*force[j];
    const norm=Math.max(1,Math.sqrt(scale));
    const start=cycles;
    for(let iter=0;iter<=80;iter++){
      forces(g,p,u,r);
      let baseX=0,baseY=0,moment=0;
      for(let i=0;i<nodes.length;i++) {
        const node=nodes[i];
        const x=2*i,y=x+1;
        if(g.locked[x]) baseX+=r[x]-force[x];
        if(g.locked[y]) baseY+=r[y]-force[y];
        moment+=node.x*(g.locked[y]?r[y]:force[y])-node.y*(g.locked[x]?r[x]:force[x]);
        r[x]=g.locked[x]?0:force[x]-r[x];
        r[y]=g.locked[y]?0:force[y]-r[y];
      }
      const error=Math.sqrt(dot(r,r))/norm;
      trace.push(error);
      if(error<2e-7) {
        const reactions=[];
        if(p.recordReactions){
          forces(g,p,u,r);
          for(let i=0;i<size;i+=2) if(g.locked[i]||g.locked[i+1])
            reactions.push({node:i/2,x:g.locked[i]?(r[i]-force[i])/1000:0,y:g.locked[i+1]?(r[i+1]-force[i+1])/1000:0});
        }
        const step={factor,reactions,baseX:baseX/1000,baseY:baseY/1000,
          momentError:moment/1e6,error,trace,cycles:cycles-start,u,values:fields(g,p,u)};
        for(const cell of g.cells) if(cell.mat.panel) cell.history=cell.state.plastic;
        committed=u;
        steps.push(step);
        progress({factor,error,cycles});
        return true;
      }
      if(!Number.isFinite(error)||error>1e5||iter===80) return false;
      const delta=pcg(apply,pre,r,p.law==="steel"?1e-9:0.002);
      cycles+=delta.it;
      axpy(u,1,delta.x);
    }
  }
  if(!attempt(0)) throw Error("Initial equilibrium failed. Check loads and material properties.");
  let reason="";
  function advance(target,depth=0) {
    if((steps.length+1)*g.cells.length>600000) {
      reason="Stopped at the history storage limit. Reduce grid resolution or steps.";
      return false;
    }
    try {
      if(attempt(target)) return true;
    } catch(e) {
      if(e.message!=="Linear correction did not converge.") throw e;
    }
    if(depth===4) {reason="Did not converge at "+(100*target).toFixed(2)+"% load.";return false}
    return advance((target+steps.at(-1).factor)/2,depth+1)&&advance(target,depth+1);
  }
  if(nodes.some(v=>v.lateral||v.vertical)) for(let i=1;i<=p.steps;i++) if(!advance(i/p.steps)) break;
  const cells=g.cells.map(({v,kind,line,floor,rx,ry,region})=>({v,kind,line,floor,rx,ry,region}));
  return {p,steps,nodes,cells,cycles,reason,grids:levels.map(l=>l.nodes.length)};
}
