import {readFileSync,writeFileSync} from "node:fs";
import {events,timing} from "./compare3d.mjs";
const path=f=>new URL(f,import.meta.url);
const read=f=>readFileSync(path(f),"utf8");
const records=["bend","bendFine","tie","crush","crackedPier","wall","corner"].map(key=>{
  const r=JSON.parse(read("results3d/"+key+".json"));
  if(r.comparison.lastFactor!==1||r.baseline.lastFactor!==1)throw Error("Incomplete comparison for "+key);
  return {...r,timing:timing(r)};
});
const summary=[["case","cells","h_mm","runs","grid_ms","hex8_ms","hex8_over_grid","relative_curve_L2",
  "relative_final_u_L2","response_unit","grid_final","hex8_final","grid_peak_abs","hex8_peak_abs",
  "max_samples_per_cell","mean_samples_per_cell","auto_ms","auto_over_grid","auto_curve_L2","center_ms","grid_over_center","center_curve_L2","center_final_u_L2",
  ...events.flatMap(e=>["grid","hex8","overlap","path_rms","center","center_overlap","center_path_rms"].map(k=>e+"_"+k+"_fraction"))]];
const paths=[["case","method","factor","travel_mm","drive_kN","max_u_mm","max_opening_mm","max_accumulated_bar_strain",
  ...events.map(e=>e+"_fraction"),"relative_residual","force_imbalance_kN","moment_imbalance_kNm","iterations","correction_cycles","mean_samples","refined_cells","material_samples"]];
for(const r of records){
  const p=r.project,t=r.timing,c=r.comparison;
  summary.push([r.key,r.grid.cells,p.pitch/p.depth,r.timings.grid.length,t.grid,t.fe,t.speed,c.curveError,
    c.finalNodeError,p.drive?"kN":"mm",c.finalGrid,c.finalFE,c.peakGrid,c.peakFE,
    r.grid.nq,r.grid.meanSamples,t.auto,t.vsAuto,r.fixed.curveError,t.center,t.cost,r.baseline.curveError,r.baseline.finalNodeError,
    ...events.flatMap(e=>[c.events[e]?.grid,c.events[e]?.fe,c.events[e]?.overlap,c.events[e]?.pathRMS,
      r.baseline.events[e]?.grid,r.baseline.events[e]?.overlap,r.baseline.events[e]?.pathRMS])]);
  for(const method of ["center","auto","grid","hex8"])for(const s of r[method].stages)
    paths.push([r.key,method==="grid"?"adaptive":method,s.factor,p.drive?p.drive.mm*s.factor:null,p.drive?s.driveForce:null,s.maxU,
      s.maxOpening,c.events.yielded?s.maxPlastic:null,...events.map(e=>s[e]),s.error,s.imbalance,s.moment,s.iterations,s.cycles,s.meanSamples,s.refinedCells,s.samples]);
}
function save(f,data){
  if(process.argv.includes("--check")){
    if(read(f)!==data)throw Error("Run node report3d.mjs to refresh "+f);
  }else writeFileSync(path(f),data);
}
for(const [f,rows] of [["summary",summary],["paths",paths]])
  save("results3d/"+f+".csv",rows.map(row=>row.join(",")).join("\n")+"\n");
save("benchmark3d.html",read("src/benchmark3d.html")
  .replace("/*DATA*/",()=>JSON.stringify(records).replaceAll("<","\\u003c")));
