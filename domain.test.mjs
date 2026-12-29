import test from "node:test";
import assert from "node:assert/strict";
import {solveDomain,example,domainGrids} from "./domain.mjs";

const near=(a,b,t=1e-7)=>assert.ok(Math.abs(a-b)<t,a+" differs from "+b);

function strip(){
  const p=example("plate");
  Object.assign(p,{nx:8,ny:4,pitch:50,tiles:Array(32).fill(2),
    supports:[{axis:"x",a:[0,0],b:[0,4]},{axis:"y",a:[0,0],b:[0,0]}],
    loads:[{fx:60,fy:0,a:[8,4],b:[8,0]}]});
  return p;
}
test("axial stress and Poisson contraction under a line force on rollers",()=>{
  for(const depth of [2,4,8]){
    const p=strip();p.depth=depth;
    const {nodes,steps}=solveDomain(p),s=steps.at(-1);
    const sigma=60000/(25*200);
    for(const [i,v] of nodes.entries()){
      near(s.u[2*i],sigma*v.x/200000);
      near(s.u[2*i+1],-.3*sigma*v.y/200000);
    }
    for(const d of s.values){
      near(d.sx,sigma,1e-5);near(d.sy,0,1e-5);near(d.tau,0,1e-5);
    }
    near(s.baseX,-60);
  }
});
test("two different thicknesses transmit the same net axial force",()=>{
  const p=strip();
  p.materials[1].nu=0;
  p.materials[2]={...p.materials[1],thickness:50};
  p.tiles=p.tiles.map((_,i)=>i%8<4?2:3);
  const r=solveDomain(p),s=r.steps.at(-1);
  s.values.forEach((d,i)=>near(d.sx,r.cells[i].region===2?12:6,1e-5));
  near(s.maxU,(12+6)*200/200000);
});
test("point forces and a force applied directly to a support are accounted for",()=>{
  const p=strip();
  p.loads=[{fx:0,fy:-2,a:[8,4],b:[8,4]},{fx:-7,fy:0,a:[0,4],b:[0,4]}];
  const s=solveDomain(p).steps.at(-1);
  near(s.baseX,7);near(s.baseY,2);
  near(s.reactions.reduce((a,q)=>a+q.x,0),7);
  near(s.momentError,0);
});
test("perforated, stepped, cracked and mixed-material examples reach equilibrium",()=>{
  for(const key of ["plate","bracket","wall","beam"]){
    const p=example(key),r=solveDomain(p),s=r.steps.at(-1);
    assert.equal(r.reason,"");assert.equal(s.factor,1);
    assert.equal(r.cells.length,p.tiles.filter(Boolean).length*p.depth**2);
    assert.ok(s.maxU>0&&s.error<2e-7);
    near(s.momentError,0,1e-4);
    near(s.baseX,-p.loads[0].fx,1e-4);
    near(s.baseY,-p.loads[0].fy,1e-4);
    if(key==="wall"||key==="beam")assert.ok(s.values.some(v=>v.width>0));
    if(key==="beam")assert.ok(s.values.some(v=>v.width===undefined));
    for(const [i,n] of r.nodes.entries()){
      if(n.lockX)near(s.u[2*i],0);
      if(n.lockY)near(s.u[2*i+1],0);
    }
  }
});
test("disconnected, unrestrained and misplaced conditions are rejected",()=>{
  const p=strip();
  assert.throws(()=>domainGrids({...p,supports:[]}),/rotation/);
  assert.throws(()=>domainGrids({...p,supports:[{axis:"xy",a:[0,0],b:[0,0]}]}),/rotation/);
  assert.throws(()=>domainGrids({...p,loads:[]}),/free direction/);
  assert.throws(()=>domainGrids({...p,tiles:p.tiles.map((v,i)=>i%8===2?0:v)}),/Detached/);
  const q=example("wall");
  q.loads[0].a=[6,5];q.loads[0].b=[13,5];
  assert.throws(()=>domainGrids(q),/empty space/);
});
