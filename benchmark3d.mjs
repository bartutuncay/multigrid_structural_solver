// Run from this folder with node benchmark3d.mjs. The optional case names
// restrict the sweep. Each completed case writes one machine-readable record.
import {mkdirSync, writeFileSync} from "node:fs";
import {cpus} from "node:os";
import {example3D} from "./solid.mjs";
import {solveComparison} from "./hex8.mjs";
import {compare, summarize} from "./compare3d.mjs";

const cases={tie:2,crush:2,bend:2,wall:2,crackedPier:2,bendFine:4,corner:2};
const methods=["center","auto","grid","hex8"];
const selected=process.argv.slice(2);
for(const name of selected)if(!Object.hasOwn(cases,name))throw Error("Unknown case "+name);
const out=new URL("./results3d/",import.meta.url);
mkdirSync(out,{recursive:true});
const machine={node:process.version,cpu:cpus()[0].model,platform:process.platform};
console.log(machine);
for(const method of methods){
  solveComparison(example3D("tie"),method);
  const warm=example3D("bend");warm.steps=4;warm.drive.mm=-.6;
  solveComparison(warm,method);
}
for(const [caseIndex,[key,depth]] of Object.entries(cases).entries()){
  if(selected.length&&!selected.includes(key))continue;
  const p=example3D(key==="bendFine"?"bend":key);
  p.depth=depth;
  const repeats=key==="bendFine"?1:3;
  const timings={center:[],auto:[],grid:[],hex8:[]};
  const runs={};
  for(let rep=0;rep<repeats;rep++){
    const startAt=(rep+caseIndex)%methods.length;
    for(const method of methods.slice(startAt).concat(methods.slice(0,startAt))){
      const start=performance.now();
      const r=solveComparison(p,method);
      const ms=performance.now()-start;
      timings[method].push(ms);
      const s=r.stages.at(-1);
      if(runs[method]){
        const prev=runs[method].stages.at(-1);
        if(prev.factor!==s.factor||Math.abs(s.maxU-prev.maxU)>1e-8)
          throw Error("Results changed between repeats");
      }
      runs[method]=r;
      console.log(key,method,rep+1,ms.toFixed(0)+" ms","reached",s.factor,"cycles",r.totalCycles,r.reason);
    }
  }
  const data={key,machine,project:p,timings,
    auto:summarize(runs.auto,p),fixed:compare(runs.auto,runs.hex8,p),
    center:summarize(runs.center,p),grid:summarize(runs.grid,p),hex8:summarize(runs.hex8,p),
    baseline:compare(runs.center,runs.hex8,p),
    comparison:compare(runs.grid,runs.hex8,p)};
  assertEquivalent(data.grid,data.auto);
  writeFileSync(new URL(key+".json",out),JSON.stringify(data,null,2)+"\n");
  console.log(key,data.comparison.curveError,data.comparison.finalNodeError);
}

function assertEquivalent(a,b){
  if(a.stages.length!==b.stages.length)throw Error("Different accepted paths");
  for(const [i,s] of a.stages.entries()){
    const t=b.stages[i];
    for(const k of ["factor","response","maxU","maxOpening","maxPlastic","cracked","crushed","yielded"])
      if(Math.abs(s[k]-t[k])>1e-7)throw Error("Auto mismatch for "+k+" at stage "+i);
  }
}
