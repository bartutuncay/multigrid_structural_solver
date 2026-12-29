import test from "node:test";
import assert from "node:assert/strict";
import {example3D,extrude3D,solve3D,levels3D,prepare3D,forces3D,principal3D} from "./solid.mjs";
import {example} from "./domain.mjs";
const near=(a,b,t=1e-7)=>assert.ok(Math.abs(a-b)<t,a+" differs from "+b);
function block(){
  return {...example3D("blank"),nx:4,ny:2,nz:2,pitch:50,voxels:Array(16).fill(1),
    supports:[{axis:"x",a:[0,0,0],b:[0,2,2]},
      {axis:"y",a:[0,0,0],b:[4,0,2]},{axis:"z",a:[0,0,0],b:[4,2,0]}],
    loads:[{a:[4,0,0],b:[4,2,2],f:[120,0,0]}]};
}
test("constant axial traction produces the exact displacement and both Poisson contractions",()=>{
  for(const depth of [2,4]){
    const r=solve3D({...block(),depth});
    const strain=12/200000;
    r.nodes.forEach(({x,y,z},i)=>{
      near(r.u[3*i],x*strain,1e-9);
      near(r.u[3*i+1],-.3*y*strain,1e-9);
      near(r.u[3*i+2],-.3*z*strain,1e-9);
    });
    for(const v of r.values){
      near(v.sx,12,1e-5);near(v.vm,12,1e-5);near(v.sy,0,1e-5);near(v.sz,0,1e-5);
    }
    near(r.total[0],-120);near(Math.hypot(...r.moment),0);
  }
});
test("three independent shear components and principal stresses",()=>{
  const p=block();
  p.supports=[{axis:"xyz",a:[0,0,0],b:[0,0,0]},{axis:"yz",a:[4,0,0],b:[4,0,0]},
    {axis:"z",a:[0,2,0],b:[0,2,0]}];
  p.loads=[];
  // Apply a symmetric shear tensor as opposing pairs of tractions.
  [[0,1,3],[1,0,2],[3,2,0]].forEach((stress,k)=>{
    for(const side of [0,1]){
      const a=[0,0,0],b=[4,2,2],area=k===0?10000:20000;
      a[k]=b[k]=side*b[k];
      p.loads.push({a,b,f:stress.map(v=>v*area*(side?1:-1)/1000)});
    }
  });
  const r=solve3D(p),G=200000/2.6;
  for(const v of r.values){
    near(v.txy,1,1e-5);near(v.tyz,2,1e-5);near(v.tzx,3,1e-5);
    near(v.strain[3],1/G,1e-9);near(v.strain[4],2/G,1e-9);near(v.strain[5],3/G,1e-9);
    near(v.s1+v.s2+v.s3,0,1e-5);near(v.s1*v.s2*v.s3,12,1e-4);
    near(v.vm,Math.sqrt(42),1e-5);
  }
  const hydro=principal3D([-6,-6,-6,0,0,0]);
  assert.deepEqual(hydro,[-6,-6,-6]);
});
test("bonded axial bars add their elastic stiffness in the correct direction",()=>{
  const p=block();
  p.voxels.fill(2);p.materials[1].nu=0;p.materials[1].rho=[2,0,0];
  const r=solve3D(p),e=12/(.98*32000+.02*200000);
  near(r.maxU,200*e);
  for(const v of r.values){
    near(v.bars[0],200000*e,1e-5);near(v.tension,32000*e/2.6,1e-5);near(v.compression,0);
  }
});
test("rigid motion is strain free and coarse energy matches trilinear prolongation",()=>{
  const p={...block(),depth:4};
  p.voxels[2]=2;
  const levels=levels3D(p);prepare3D(p,levels);
  const work=(u,f)=>u.reduce((v,x,i)=>v+x*f[i],0);
  for(const [k,g] of levels.entries()){
    const rigid=Float64Array.from(g.nodes.flatMap(({x,y,z})=>
      [2+.002*y-.001*z,-3-.002*x+.004*z,.25+.001*x-.004*y]));
    const f=new Float64Array(g.size);
    forces3D(g,rigid,f,true);
    assert.ok(f.every(x=>Math.abs(x)<1e-6));
    if(!k)continue;
    const fine=levels[k-1];
    const v=Float64Array.from(g.locked,(x,i)=>x?0:Math.sin(i*3.25));
    const u=Float64Array.from(fine.locked,(x,i)=>{
      const l=fine.transfer[Math.floor(i/3)];
      const a=l.reduce((s,j)=>s+v[3*j+i%3],0)/l.length;
      if(x)near(a,0);
      return a;
    });
    const b=new Float64Array(fine.size);
    forces3D(g,v,f);forces3D(fine,u,b);
    near(work(v,f)/work(u,b),1,1e-10);
  }
});
test("torsion, bracket and mixed RC pier balance all six actions",()=>{
  for(const key of ["bracket","pier","torsion"]){
    const p=example3D(key),r=solve3D(p);
    assert.ok(r.error<1e-7&&r.maxU>0);
    for(let i=0;i<3;i++){
      near(r.total[i],-p.loads.reduce((s,l)=>s+l.f[i],0),1e-5);
      near(r.moment[i],0,1e-6);
    }
    r.locked.forEach((fixed,i)=>{if(fixed)near(r.u[i],0);else near(r.reaction[i],0)});
    if(key==="torsion"){
      const mx=r.nodes.reduce((s,n,j)=>s+n.y*r.reaction[3*j+2]-n.z*r.reaction[3*j+1],0);
      near(mx/1e6,-1.2,1e-6);
      assert.ok(r.values.some(v=>Math.abs(v.tzx)>1));
    }
  }
});
test("uniform extrusion preserves total loads and the drawing",()=>{
  const p=example("wall"),solid=extrude3D(p,2);
  assert.equal(solid.voxels.length,2*p.tiles.length);
  const r=solve3D(solid);
  near(r.total[0],-350,1e-5);near(r.total[1],500,1e-5);near(r.total[2],0,1e-5);
});
test("a hinge, a disconnected volume, loads on voids and bad properties fail explicitly",()=>{
  const p=block();
  assert.throws(()=>solve3D({...p,supports:[{axis:"xyz",a:[0,0,0],b:[0,0,2]}]}),/rigid motion/);
  assert.throws(()=>solve3D({...p,voxels:p.voxels.map((m,i)=>i%4===1?0:m)}),/connect/);
  assert.throws(()=>solve3D({...p,loads:[]}),/unrestrained/);
  const b=example3D("bracket");
  b.loads[0]={a:[12,2,0],b:[12,2,0],f:[0,0,-1]};
  assert.throws(()=>solve3D(b),/void/);
  p.materials[0].nu=.5;
  assert.throws(()=>solve3D(p),/Poisson/);
});
