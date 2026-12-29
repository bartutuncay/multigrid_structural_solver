import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {example3D,solve3D,check3D} from "./solid.mjs";
import {brickRule,solveComparison} from "./hex8.mjs";
import {compare,summarize} from "./compare3d.mjs";

const load=file=>JSON.parse(readFileSync(new URL(file,import.meta.url)));
const near=(a,b,tol=1e-10)=>assert.ok(Math.abs(a-b)<tol,a+" != "+b);
test("HEX8 recovers an affine 3D strain and integrates consistent nodal forces",()=>{
  const h=5,cell={v:[0,1,2,3,4,5,6,7]},f=new Float64Array(24);
  const u=cell.v.flatMap(i=>{
    const [x,y,z]=[1,2,4].map(k=>i&k?h:0);
    return [1+2*x+3*y+4*z,5*x+6*y+7*z,8*x+9*y+10*z];
  });
  const rule=brickRule(h);
  assert.equal(rule.length,8);
  for(const point of rule){
    point.strain(u).forEach((v,i)=>near(v,[2,6,10,8,16,12][i]));
    point.scatter(cell,h,[1,0,0,0,0,0],f);
  }
  f.forEach((v,i)=>near(v,i%3?0:((i/3)&1?1:-1)*h*h/4));
  // u_x = xy has a nonconstant strain. Exact integral of ex² + gxy².
  const xy=cell.v.flatMap(i=>[(i&3)===3?h*h:0,0,0]);
  const integral=rule.reduce((sum,q)=>{
    const [xx,,,xyShear]=q.strain(xy);
    return sum+(xx*xx+xyShear*xyShear)*h**3/8;
  },0);
  near(integral,2*h**5/3);
});
for(const key of ["tie","crush"])test("Matched axial paths and analytical thresholds for "+key,()=>{
  const p=example3D(key),g=solveComparison(p,"grid"),f=solveComparison(p,"hex8");
  const c=compare(g,f,p),a=summarize(g,p),b=summarize(f,p);
  assert.equal(c.commonSteps,32);
  assert.ok(c.curveError<1e-8&&c.finalNodeError<1e-8);
  assert.deepEqual(a.onset,b.onset);
  const threshold=(event,strain)=>{
    const [lo,hi]=a.onset[event],factor=strain*200/Math.abs(p.drive.mm);
    assert.ok(lo<=factor&&factor<hi);
    assert.equal(c.events[event].overlap,1);
  };
  threshold("yielded",500/200000);
  if(key==="tie")threshold("cracked",2.6/32000);
  else threshold("crushed",1.6*32/32000);
});
test("Cantilever compares all three mechanisms through nonuniform softening",()=>{
  const p=example3D("bend");
  assert.deepEqual(p,load("examples/solid-bend.json"));
  const g=solveComparison(p,"grid"),f=solveComparison(p,"hex8");
  const c=compare(g,f,p);
  assert.equal(c.commonSteps,p.steps);
  assert.ok(c.curveError<.001);
  assert.equal(g.nq,4);
  assert.ok(c.events.yielded.overlap>.95);
  for(const v of Object.values(c.events)){
    assert.ok(v.grid>0&&v.grid<1&&v.fe>0&&v.fe<1);
    assert.ok(v.overlap>0&&v.overlap<=1);
  }
  assert.ok(summarize(g,p).stages.at(-1).maxOpening>0);
  assert.ok(summarize(f,p).stages.at(-1).maxPlastic>0);
});
test("Window wall uses unreinforced material and equilibrates both control components",()=>{
  const p=example3D("wall");
  assert.deepEqual(p,load("examples/solid-wall.json"));
  const r=solve3D(p);
  assert.equal(r.factor,1);
  assert.equal(r.cells.length,800);
  assert.ok(r.cracked>0&&r.maxOpening>0&&r.yielded===0);
  assert.ok(r.values.every(v=>v.bars==null&&v.vm==null&&v.yielded==null&&Number.isFinite(v.tension)));
  near(r.total[2],80,.001);near(r.total[0],0,.001);near(r.driveForce,28.007,.002);
  p.materials[0].rho=[1,0,0];
  assert.throws(()=>check3D(p),/Masonry/);
});
test("Recorded comparisons cover identical complete paths and consistent event fractions",()=>{
  for(const key of ["tie","crush","crackedPier","wall","bend","bendFine","corner"]){
    const r=load("results3d/"+key+".json"),p=example3D(key==="bendFine"?"bend":key);
    if(key==="bendFine")p.depth=4;
    assert.deepEqual(r.project,p);
    assert.equal(r.comparison.commonSteps,p.steps);
    assert.equal(r.hex8.points,8*r.center.points);
    assert.ok(r.grid.points<=r.auto.points);
    assert.equal(r.grid.points,r.grid.stages.at(-1).samples);
    assert.ok(Math.abs(r.comparison.curveError-r.fixed.curveError)<1e-7);
    if(key==="corner"){
      assert.equal(r.grid.nq,8);
      assert.equal(r.comparison.events.yielded.overlap,1);
    }
    if(r.grid.nq>1)assert.ok(r.comparison.curveError<r.baseline.curveError);
    for(const [e,v] of Object.entries(r.comparison.events)){
      if(v===null){assert.equal(key+"."+e,"wall.yielded");continue}
      assert.equal(v.grid,r.grid.stages.at(-1)[e]);
      assert.equal(v.fe,r.hex8.stages.at(-1)[e]);
      if(key.startsWith("bend"))assert.ok(v.grid>0&&v.fe>0);
      if(v.overlap!=null)assert.ok(v.overlap>=0&&v.overlap<=1);
    }
  }
});
