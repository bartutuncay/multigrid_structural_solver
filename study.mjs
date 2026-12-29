import {defaults,solve,validate,hierarchy,cycle,forces,pcg,reference} from "./model.mjs";
import assert from "node:assert/strict";

// Roof shifts from ConcreteFrame-Crack-Plots.zip, whole-frame continuum,
// pattern=height, coupled=mcft1987, sign=1, max=1, steps=8, defaults otherwise.
const frameRoof=new Map([[2,2.653173706336923],[4,3.14559205125874],[8,3.379308264124149]]);

function steelComparison(depth) {
  const p=validate({...defaults,depth,law:"steel"}),levels=hierarchy(p),g=levels[0];
  const b=Float64Array.from(g.nodes.flatMap(n=>[n.lateral||0,n.gravity||0]));
  const apply=(x,out)=>forces(g,p,x,out,true);
  const diagonal=reference(g,p.width).map((row,i)=>row.get(i)||1);
  function jacobi(x,y){for(let i=0;i<y.length;i++) y[i]=x[i]/diagonal[i]}
  const a=pcg(apply,jacobi,b,1e-8,15000);
  const m=pcg(apply,cycle(levels,p.width),b,1e-8);
  for(const {x} of [a,m]){
    const check=new Float64Array(b.length);
    apply(x,check);
    const err=check.reduce((sum,v,i)=>sum+(v-b[i])**2,0);
    assert.ok(Math.sqrt(err/b.reduce((sum,v)=>sum+v*v,0))<1.1e-8);
  }
  const diff=a.x.reduce((v,x,i)=>Math.max(v,Math.abs(x-m.x[i])),0);
  assert.ok(diff<1e-6);
  return [a.it,m.it,diff];
}
console.log("depth,cells,rc_roof_mm,rc_max_crack_mm,reference_fe_roof_mm,relative_difference_percent,steel_jacobi_cg,steel_mg_cg,steel_max_difference_mm");
for(const depth of process.argv.includes("--fine")?[2,4,8,16]:[2,4,8]){
  const r=solve({depth}),s=r.steps.at(-1),ref=frameRoof.get(depth);
  assert.equal(r.reason,"");
  const opening=s.values.reduce((v,d)=>Math.max(v,d.width),0);
  console.log([depth,r.cells.length,s.roof,opening,ref,ref?100*(s.roof/ref-1):"",...steelComparison(depth)].join(","));
}
