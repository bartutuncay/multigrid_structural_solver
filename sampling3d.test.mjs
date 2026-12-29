import test from "node:test";
import assert from "node:assert/strict";
import {example3D,solve3D,check3D,stage3D,levels3D,samplingMask3D,modalStencil3D,concrete3D,materialTangent3D,updateMaterial3D} from "./solid.mjs";
import {brickRule,brickStiffness} from "./hex8.mjs";
function near(x,y,tol=1e-7){
  assert.ok(Math.abs(x-y)<tol,x+" vs "+y);
}

test("Modal elastic energy matches independent volume integration for all materials",()=>{
  for(const m of [...example3D().materials,...example3D("wall").materials]){
    const K=modalStencil3D(m,19),ref=brickStiffness(m,brickRule(19));
    K.forEach((x,i)=>near(x,ref[i]));
  }
});
test("Analytic material correction matches numerical derivatives on loading and unloading",()=>{
  for(const m of [example3D("bend").materials[1],example3D("wall").materials[0]]){
    let old;
    for(const e of [[.0003,-.0009,.0002,.0001,-.0003,.00005],[.0034,-.0045,.0004,.0007,.0012,-.0004],[.001,-.001,.0005,.0007,-.0002,.0001]]){
      const pt=updateMaterial3D(m,e,20,old);
      const D=materialTangent3D(m,{...pt,strain:e},20,old);
      for(let j=0;j<6;j++){
        const plus=e.slice(),minus=e.slice(),h=1e-9;
        plus[j]+=h;minus[j]-=h;
        const a=concrete3D(m,plus,20,old),b=concrete3D(m,minus,20,old);
        for(let i=0;i<6;i++)near(D[j*6+i],(a.delta[i]-b.delta[i])/(2*h),.001);
      }
      old=pt.state;
    }
  }
});
test("Sampling follows a rotated flexural gradient and retains fully spatial variations",()=>{
  const g=levels3D(example3D("bend"))[0];
  const mask=fn=>samplingMask3D(g,g.nodes.flatMap(({x,y,z})=>fn(x,y,z)));
  assert.equal(mask((x,y,z)=>[x,2*y,3*z]),0);
  assert.equal(mask((x,y,z)=>[x*z,0,0]),5);
  assert.equal(mask((x,y,z)=>[x*y,0,0]),3);
  assert.equal(mask((x,y,z)=>[x*y,y*z,z*x]),7);
});
test("Rotated cantilever preserves response, volume fractions and replay",()=>{
  const p=example3D("bend");
  [p.ny,p.nz]=[p.nz,p.ny];
  for(const c of [...p.supports,p.drive]){
    for(const a of [c.a,c.b])[a[1],a[2]]=[a[2],a[1]];
  }
  p.drive.axis="y";
  const r=solve3D(p);
  assert.equal(r.mask,3);assert.equal(r.factor,1);
  near(r.driveForce,-6.10887,.001);
  assert.equal(r.hits.yielded,20);
  assert.ok(r.values.some(v=>v.crackedFraction>0&&v.crackedFraction<1));
  for(const index of [0,3,r.stages.length-1]){
    const s=stage3D(r,p,index);
    for(const e of ["cracked","crushed","yielded"]){
      assert.equal(s.values.filter(v=>v[e]).length,s[e]);
      near(s.values.reduce((a,v)=>a+v[e+"Fraction"],0)*r.nq,s.hits[e]);
    }
    near(Math.max(...s.values.map(v=>v.opening)),s.maxOpening);
    near(Math.max(...s.values.map(v=>v.plasticMax)),s.maxPlastic);
  }
});
test("Manual sampling overrides, centre compatibility and invalid choices",()=>{
  const p=example3D("wall");
  const old=solve3D({...p,sampling:"center"});
  assert.equal(old.nq,1);near(old.driveForce,28.401,.002);
  const full=solve3D({...p,sampling:"full"});
  assert.equal(full.nq,8);near(full.driveForce,28.007,.002);
  assert.throws(()=>check3D({...p,sampling:"bad"}),/sampling/);
});
