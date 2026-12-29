import test from "node:test";
import assert from "node:assert/strict";
import {example3D,solve3D,stage3D,levels3D,prepare3D,forces3D,adaptiveCycle3D,
  edgeBounds3D,elasticBox3D,samplingRule3D,concrete3D} from "./solid.mjs";

test("A V-cycle returns the actual free elastic action",()=>{
  const p=example3D("bend"),levels=levels3D(p),g=levels[0];
  prepare3D(p,levels);
  const v=adaptiveCycle3D(levels);
  const b=Float64Array.from(g.locked,(x,i)=>x?0:Math.sin(i)),z=b.slice(),action=b.slice(),ref=b.slice();
  v(b,z,action);forces3D(g,z,ref);
  ref.forEach((x,i)=>assert.ok(Math.abs(x-action[i])<1e-10));
});
test("Edge bounds enclose full sample strains and reject hidden off-centre damage",()=>{
  const m=example3D("bend").materials[1],lo=new Float64Array(9),hi=lo.slice();
  const u=new Float64Array(24),rule=samplingRule3D(20,7);
  for(let j=0;j<80;j++){
    for(let k=0;k<u.length;k++)u[k]=Math.cos(j+13*k)*j*.00005;
    edgeBounds3D(u,20,lo,hi);
    for(const q of rule){
      const e=q.strain(u);
      for(let i=0;i<3;i++)assert.ok(lo[4*i]<=e[i]+1e-12&&hi[4*i]>=e[i]-1e-12);
      if(elasticBox3D(m,lo,hi))assert.equal(concrete3D(m,e,20).damageActive,false);
    }
  }
  u.fill(0);
  for(let i=0;i<8;i++)u[3*i]=(i&1?1:-1)*(i&4?1:-1)*.01;
  edgeBounds3D(u,20,lo,hi);
  assert.equal(elasticBox3D(m,lo,hi),false);
  assert.ok(rule.some(q=>concrete3D(m,q.strain(u),20).cracked));
});
test("Adaptive evolves per cell, preserves irreversible events and matches fixed Auto during replay",()=>{
  const p=example3D("wall"),r=solve3D(p),a=solve3D({...p,sampling:"auto"});
  assert.equal(r.factor,1);assert.equal(r.stages.length,a.stages.length);
  assert.ok(r.stages[0].counts.every(n=>n===1));
  assert.ok(r.counts.includes(1)&&r.counts.includes(4));
  assert.ok(r.history.length<a.history.length);
  const pinned=new Set();
  for(let j=0;j<r.stages.length;j++){
    const s=stage3D(r,p,j),t=stage3D(a,p,j);
    assert.equal(s.history.length,s.offsets.at(-1)*11);
    assert.ok(Math.abs(s.driveForce-t.driveForce)<1e-7);
    s.values.forEach((v,i)=>{
      if(pinned.has(i))assert.equal(s.counts[i],4);
      if(v.dt||v.dc)pinned.add(i);
      assert.equal(v.samples,s.counts[i]);
      assert.equal(v.crackedFraction,t.values[i].crackedFraction);
      assert.ok(Math.abs(v.opening-t.values[i].opening)<1e-7);
    });
  }
  assert.ok(pinned.size>0);
});
test("Every benchmark step preserves Auto event fractions and response",async()=>{
  const {readFileSync}=await import("node:fs");
  for(const key of ["tie","crush","bend","bendFine","wall","crackedPier","corner"]){
    const {grid,auto}=JSON.parse(readFileSync(new URL("results3d/"+key+".json",import.meta.url)));
    assert.equal(grid.stages.length,auto.stages.length);
    assert.ok(grid.meanSamples<=auto.meanSamples);
    grid.stages.forEach((s,i)=>{
      const t=auto.stages[i];
      for(const k of ["cracked","crushed","yielded","factor"])assert.equal(s[k],t[k]);
      for(const k of ["response","maxU","maxPlastic","maxOpening"])assert.ok(Math.abs(s[k]-t[k])<1e-7);
    });
  }
});
