import assert from "node:assert/strict";
import test from "node:test";
import {readFileSync} from "node:fs";
import {solve,defaults,importProject,validate,grid,hierarchy,cycle,pcg,forces,reference,Materials} from "./model.mjs";

const near=(a,b,tol=1e-8)=>assert.ok(Math.abs(a-b)<=tol, a+" differs from "+b);
const vector=(n,f)=>Float64Array.from({length:n},(_,i)=>f(i));
const dot=(x,y)=>x.reduce((v,a,i)=>v+a*y[i],0);

test("PV20 cracked strain state matches both Python Membrane-2000 presets",()=>{
  const pv=JSON.parse(readFileSync(new URL("vendor/membcheck/pv20.json",import.meta.url)));
  for(const [law,...expected] of [
    ["mcft1987",.033900014147072,.47459792494530895,1.5682447769955918,.05969099837965891],
    ["mcft2014",.07230439042678594,.5909104203464578,1.7630150747991782,.05915925893961019]
  ]){
    const s=Materials.panel(pv,law).evaluate([.0003,.0005,.001]);
    [...s.stress,s.width].forEach((v,i)=>near(v,expected[i],1e-12));
  }
});

test("axial strip with a uniform top traction solves u_y = σ y / E",()=>{
  const p=validate({law:"steel",depth:8,nu:0,width:100});
  const geo={vertex:(x,y)=>({fixed:y===0}),blocks:[{x:0,y:0,w:600,h:3000,nx:1,ny:5,kind:"column",mat:{E:200000,D:[200000,0,0,200000,0,100000]},rx:0,ry:0}]};
  const levels=[];
  for(let n=1;n<=p.depth;n*=2) levels.unshift(grid(p,geo,n,levels[0]));
  const g=levels[0],b=new Float64Array(g.size),sigma=-12;
  g.nodes.forEach(({x,y},i)=>{
    if(y===3000) b[2*i+1]=sigma*p.width*600/p.depth*(x===0||x===600?.5:1);
  });
  const {x,it}=pcg((v,r)=>forces(g,p,v,r,true),cycle(levels,p.width),b,1e-10);
  assert.ok(it>0&&it<60);
  g.nodes.forEach((node,i)=>{
    near(x[2*i],0);
    near(x[2*i+1],sigma*node.y/(1000*p.steelE));
  });
});

test("constant strain, rotation invariance and zero force/moment under internal stresses",()=>{
  const p=validate({law:"steel",levels:2,spans:[4,6.2]});
  const g=hierarchy(p)[0],r=new Float64Array(g.size);
  for(const omega of [0,.002]){
    const u=Float64Array.from(g.nodes.flatMap(({x,y})=>[.0003*x+(.0004-omega)*y+2,-.0001*y+omega*x-3]));
    forces(g,p,u,r);
    const E=p.steelE*1000,A=E/(1-p.nu**2);
    for(const {state:s} of g.cells){
      near(s.stress[0],A*(.0003-p.nu*.0001));
      near(s.stress[1],A*(p.nu*.0003-.0001));
      near(s.stress[2],E*.0004/(2*(1+p.nu)));
    }
    near(g.nodes.reduce((a,n,i)=>a+r[2*i],0),0,1e-6);
    near(g.nodes.reduce((a,n,i)=>a+r[2*i+1],0),0,1e-6);
    near(g.nodes.reduce((a,n,i)=>a+n.x*r[2*i+1]-n.y*r[2*i],0),0,.01);
  }
});

test("matrix-free differences match reference stencil and V-cycle is symmetric positive",()=>{
  const p=validate({law:"steel",levels:1,spans:[4.2]});
  const levels=hierarchy(p),g=levels[0],M=cycle(levels,p.width);
  const x=vector(g.size,i=>g.nodes[i>>1].fixed?0:Math.sin(i));
  const y=vector(g.size,i=>g.nodes[i>>1].fixed?0:Math.cos(3*i));
  const a=new Float64Array(g.size),b=a.slice();
  forces(g,p,x,a,true);
  reference(g,p.width).forEach((row,i)=>{
    let sum=0;
    for(const [j,v] of row) sum+=v*x[j];
    near(sum,a[i],1e-6);
  });
  M(x,a);M(y,b);
  near(dot(x,b),dot(y,a),1e-13);
  assert.ok(dot(x,a)>0&&dot(y,b)>0);
});

test("orthogonal reinforcement preserves longitudinal steel area on all grids",()=>{
  for(const depth of [2,4,8,16]){
    const p=validate({depth,levels:1,spans:[4.7]});
    const g=hierarchy(p)[0];
    const area=(kind,key)=>g.cells.filter(c=>c.kind===kind&&c.line===0)
      .reduce((sum,c)=>sum+c[key]*c.dx*c.dy*p.width,0);
    near(area("beam","rx")/(4700-p.column),Math.PI*(p.top*p.dt**2+p.bottom*p.db**2)/4);
    near(area("column","ry")/(3200-p.beam/2),Math.PI*p.numC*p.dc**2/2);
  }
});

function balance(r) {
  for(const s of r.steps){
    near(s.baseX,-s.factor*r.p.shear,.001);
    near(s.baseY,r.p.weight*r.p.levels,.001);
    near(s.momentError,0,.01);
    assert.ok(s.error<2e-7);
    r.nodes.forEach((v,i)=>{if(v.fixed){near(s.u[2*i],0);near(s.u[2*i+1],0)}});
  }
}
test("default RC equilibrium at all stages",()=>{
  const r=solve({});
  assert.equal(r.reason,"");assert.equal(r.steps.length,9);
  assert.deepEqual(r.grids,[2025,603,198]);
  near(r.steps.at(-1).roof,3.38465152,1e-5);
  balance(r);
});
test("cracking and a partial path retain only equilibrated states",()=>{
  const p={levels:1,spans:[5.5],steps:2,depth:2};
  const r=solve({...p,shear:12000});
  assert.match(r.reason,/Did not converge/);
  assert.ok(r.steps.at(-1).factor>0&&r.steps.at(-1).factor<1);
  assert.ok(r.steps.at(-1).values.some(d=>d.width>0));
  balance(r);
  const full=solve({...p,law:"mcft2014",shear:-500});
  assert.equal(full.reason,"");balance(full);
  assert.ok(full.steps.at(-1).roof<0);
});
test("elastic superposition and sign reversal with asymmetric spans",()=>{
  const p={spans:[4,6],steps:2,law:"steel"};
  const a=solve(p),b=solve({...p,shear:-210});
  balance(a);balance(b);
  near(a.steps[1].roof*2,a.steps[2].roof);
  near(a.steps[2].roof,-b.steps[2].roof);
  assert.equal(solve({...p,shear:0,weight:0}).cycles,0);
});
test("native and v5 input conversion and unsupported input rejection",()=>{
  const p={...defaults,system:"single",source:"manual",left:5,right:6,bays:2};
  const v5={version:5,p,coupled:"mcft2014",panel:{x:180,y:140,bond:120,aggregate:20}};
  const imported=importProject(v5);
  assert.deepEqual(imported.spans,[5,6]);assert.equal(imported.spacingX,180);
  assert.equal(imported.law,"mcft2014");
  assert.deepEqual(importProject({format:"multigrid-1",inputs:imported}),imported);
  assert.throws(()=>importProject({...v5,p:{...p,source:"spectrum"}}));
  for(const data of [{spans:[.1]},{pitch:0},{nu:.6},{steps:1.2},{levels:0},{depth:6},{top:500}])
    assert.throws(()=>solve(data));
});
