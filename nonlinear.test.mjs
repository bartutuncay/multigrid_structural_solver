import assert from "node:assert/strict";
import test from "node:test";
import {example3D,solve3D,stage3D,concrete3D} from "./solid.mjs";
const near=(a,b,tol=1e-8)=>assert.ok(Math.abs(a-b)<tol,a+" differs from "+b);
const uniaxial=(m,e)=>[e,-m.nu*e,-m.nu*e,0,0,0];
const sample=(m,e,state,h=25)=>concrete3D(m,uniaxial(m,e),h,state);

test("arbitrarily rotated tension drives only the tensile branch",()=>{
  const m=example3D("tie").materials[1],n=[2/3,-2/3,1/3],e=.0007;
  const a=e*(1+m.nu),b=e*m.nu,[x,y,z]=n;
  const strain=[a*x*x-b,a*y*y-b,a*z*z-b,2*a*x*y,2*a*y*z,2*a*z*x];
  const point=concrete3D(m,strain,25),normal=point.state.normal;
  const sigma=sample(m,e).matrix[0];
  [x*x,y*y,z*z,x*y,y*z,z*x].forEach((p,i)=>near(point.matrix[i],p*sigma));
  near(Math.abs(normal[0]*x+normal[1]*y+normal[2]*z),1);
  assert.ok(point.cracked&&!point.crushed);near(point.dc,0);
  const closed=sample(m,-.0002,point.state);
  near(closed.opening,0);near(closed.matrix[0],-6.4);near(closed.dt,point.dt);
  const reopened=sample(m,.0001,closed.state);
  near(reopened.matrix[0],3.2*(1-point.dt));
});

test("uniaxial matrix tension dissipates the specified fracture energy on two grids",()=>{
  const m={...example3D("tie").materials[1],gf:.12},e0=m.ft/(1000*m.E);
  for(const h of [25,50]){
    const d=(m.gf/(h*m.ft)-e0/2)/100;
    let work=m.ft*e0/2,prev=m.ft;
    for(let i=1;i<=1800;i++){
      const pt=sample(m,e0+i*d,undefined,h);
      work+=.5*(prev+pt.matrix[0])*d;prev=pt.matrix[0];
    }
    near(work*h,m.gf,2e-6);
  }
});

test("compression is continuous at onset and peak, then loses strength irreversibly",()=>{
  const m=example3D("crush").materials[1];
  const onset=sample(m,-.0004),peak=sample(m,-.0016);
  near(onset.matrix[0],-12.8);near(onset.dc,0);
  near(peak.matrix[0],-32);
  const soft=sample(m,-.004,peak.state);
  assert.ok(soft.crushed&&!soft.cracked&&soft.dc>peak.dc);
  near(soft.matrix[0],-32*Math.exp(-.0024*25*32/10));
  const unload=sample(m,-.002,soft.state);
  near(unload.dc,soft.dc);near(unload.matrix[0],soft.matrix[0]/2);
});

test("all three bar families return to the yield surface and unload elastically",()=>{
  const m={...example3D("tie").materials[1],hardening:1,rho:[1,2,3]};
  const s=concrete3D(m,[.004,-.004,.0001,0,0,0],25);
  near(s.bars[0],503);near(s.bars[1],-503);near(s.bars[2],20);
  const prev=structuredClone(s.state);
  const t=concrete3D(m,[.003,-.003,.0001,0,0,0],25,s.state);
  near(t.bars[0],303);near(t.bars[1],-303);
  assert.deepEqual(prev,s.state);
  near(t.plasticMax,s.plasticMax);assert.equal(t.yielded,true);
  const zero=sample({...m,rho:[0,0,0]},.01);
  assert.ok(!zero.yielded&&zero.plasticMax===0);
  near(sample({...m,hardening:0},.004).bars[0],500);
});

test("prescribed tie and prism match analytical reactions through yield and descending response",()=>{
  for(const name of ["tie","crush"]){
    const p=example3D(name),r=solve3D(p);
    assert.equal(r.reason,"");assert.equal(r.stages.length,33);
    if(name==="tie"){
      assert.equal(r.stages[20].yielded,0);
      assert.equal(r.stages[21].yielded,128);
    }
    const max=Math.max(...r.stages.map(s=>Math.abs(s.driveForce)));
    assert.ok(max>Math.abs(r.driveForce));
    for(const s of r.stages){
      const e=Math.abs(s.factor*p.drive.mm/200);
      const bar=e<=.0025?200000*e:500+2000*(e-.0025);
      const concrete=name==="tie"?
        (e<=2.6/32000?32000*e:2.6*Math.exp(-(e-2.6/32000)/(.12/(2.6*25)-1.3/32000))):
        e<=.0004?32000*e:e<=.0016?32-19.2*((.0016-e)/.0012)**2:32*Math.exp(-80*(e-.0016));
      near(Math.abs(s.driveForce),10*(.98*concrete+.02*bar),1e-5);
      assert.ok(s.error<1e-7);
      near(Math.hypot(...s.total),0,1e-5);
      near(Math.hypot(...s.moment),0,1e-6);
    }
    assert.equal(r.yielded,128);assert.equal(r[name==="tie"?"cracked":"crushed"],128);
    const zero=stage3D(r,p,0),early=stage3D(r,p,2),last=stage3D(r,p,32);
    assert.ok(zero.values.every(v=>!v.cracked&&!v.crushed&&!v.yielded));
    assert.equal(early.yielded,0);assert.equal(last.yielded,128);
    for(const v of last.values)near(v.sx,r.driveForce/10,1e-5);
  }
});

test("nonlinear pier redistributes internal forces and equilibrates at each accepted step",()=>{
  const p=example3D("crackedPier"),r=solve3D(p),elastic=solve3D({...p,analysis:"elastic"});
  assert.ok(r.cracked>0&&r.maxU>elastic.maxU&&r.factor===1);
  assert.ok(r.stages.some(s=>s.iterations>0));
  assert.ok(r.values.some((v,i)=>Math.abs(v.sz-elastic.values[i].sz)>1));
  let prev=0;
  for(const s of r.stages){
    assert.ok(s.error<1e-7&&s.cracked>=prev);
    near(Math.hypot(...s.moment),0,1e-4);
    p.loads[0].f.forEach((x,i)=>near(s.total[i],-s.factor*x,1e-4));
    prev=s.cracked;
  }
});

test("failed force-controlled increments cannot commit trial cracks",()=>{
  const p=example3D("tie");delete p.drive;
  p.materials[1].rho=[0,0,0];p.steps=4;
  p.loads=[{a:[4,0,0],b:[4,2,2],f:[45,0,0]}];
  const r=solve3D(p);
  assert.ok(r.reason&&r.retries>0&&r.factor<1&&r.factor>.5);
  assert.equal(r.cracked,0);
  assert.ok(r.values.every(v=>v.dt===0&&v.kt<=2.6));
  near(r.total[0],-45*r.factor,1e-6);
  near(r.force.reduce((a,x)=>a+x,0),45000*r.factor);
});

test("invalid motion, energy and step inputs are rejected",()=>{
  const p=example3D("tie");
  assert.throws(()=>solve3D({...p,steps:0}),/increments/);
  assert.throws(()=>solve3D({...p,drive:{...p.drive,a:[0,0,0],b:[0,2,2]}}),/conflicts/);
  p.materials[1].gf=.0001;
  assert.throws(()=>solve3D(p),/fracture energy/);
});
