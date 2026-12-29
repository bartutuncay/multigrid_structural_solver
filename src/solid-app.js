"use strict";

const $=k=>document.getElementById(k),number=k=>$(k).valueAsNumber;
const engine=$("engine").textContent;
const {check3D,example3D,extrude3D,stage3D,rcDefaults,masonry3D,readSTL3D,voxelize3D}=Function(engine+"\nreturn {check3D,example3D,extrude3D,stage3D,rcDefaults,masonry3D,readSTL3D,voxelize3D}")();
const colors=["#4b77bf","#16a18d","#da8b20","#8364b9","#d25b62","#56a542","#826552","#337f9e","#45506a"];
const fmt=(x,n=3)=>(Number(x.toFixed(n))||0).toLocaleString("en-US",{maximumFractionDigits:n});
const table=rows=>"<dl>"+rows.map(([k,v])=>"<dt>"+k+"</dt><dd>"+v+"</dd>").join("")+"</dl>";
const title=m=>m.law==="steel"?"Steel":m.law==="masonry"?"Masonry":p.analysis==="nonlinear"?"Nonlinear RC":"Uncracked RC";
const keys=["x","y","z"],history3=[];
let p=example3D("crackedPier"),result=null,worker=null,selected=-1,region=2,editing=null,pending=null;
const nonlinearFields={
  samples:["Material samples","points"],
  crackedFraction:["Cracked volume","%"],crushedFraction:["Crushed volume","%"],yieldedFraction:["Bar yield volume","%"],
  opening:["Crack opening","mm"],dt:["Tensile damage","%"],dc:["Compression damage","%"],
  cracked:["Cracked cells","flag"],crushed:["Crushed cells","flag"],yielded:["Yielded bar cells","flag"],plasticMax:["Bar plastic strain","%"]
};
const fields={
  ...nonlinearFields,
  magnitude:["Displacement","mm"],ux:["X displacement","mm"],uy:["Y displacement","mm"],uz:["Z displacement","mm"],
  vm:["Steel von Mises","MPa"],s1:["Principal stress 1","MPa"],s2:["Principal stress 2","MPa"],s3:["Principal stress 3","MPa"],
  sx:["Normal X","MPa"],sy:["Normal Y","MPa"],sz:["Normal Z","MPa"],txy:["Shear XY","MPa"],tyz:["Shear YZ","MPa"],tzx:["Shear ZX","MPa"],
  ratio:["Steel / yield","%"],tension:["Matrix tension / strength","%"],compression:["Matrix compression / strength","%"]
};
const fieldValue=(i,key=$("field").value)=>{
  const d=result.values[i];
  return key==="material"?result.cells[i].region:d[key]==null?null:d[key]*(fields[key][1]==="%"?100:1);
};
function status(text,ok=false){$("state").textContent=text;$("state").className=ok?"ok":""}
function warn(text=""){$("alert").textContent=text;$("alert").hidden=!text}
function stop(){worker?.terminate();worker=null;$("run").textContent="▶  Solve"}
function resetResult(){
  stop();result=null;selected=-1;warn();status("Ready");
  $("path").hidden=true;$("chart").replaceChildren();
  $("export").disabled=$("peak").disabled=$("warp").disabled=true;
  $("warp").checked=false;$("field").replaceChildren(new Option("Material regions","material"));
  $("cut").value="";section();
}
function change(fn,replace=false){
  let next=structuredClone(p);
  try{if(replace)next=fn;else fn(next);check3D(next)}
  catch(e){sync();warn(e.message);return false}
  if(history3.length>=40)history3.shift();
  history3.push(p);p=next;editing=null;
  if(replace){region=next.analysis==="nonlinear"?1+p.materials.findIndex(m=>m.law!=="steel"):1;region=region||1;resetBox();view("iso")}
  $("preview").checked=false;
  resetResult();sync();render();return true;
}
$("undo").onclick=()=>{
  if(!history3.length)return;
  p=history3.pop();editing=null;resetBox();resetResult();sync();render();
};
$("preset").onchange=e=>{
  if(e.target.value)change(example3D(e.target.value),true);
  e.target.value="";
};
$("resize").onclick=()=>change(q=>{
  const [x,y,z]=["nx","ny","nz"].map(number);
  if(![x,y,z].every(n=>Number.isInteger(n)&&n>=1&&n<=32))throw Error("Use 1–32 voxels per axis.");
  const voxels=Array.from({length:x*y*z},(_,i)=>{
    const a=i%x,b=Math.floor(i/x)%y,c=Math.floor(i/(x*y));
    return a<p.nx&&b<p.ny&&c<p.nz?p.voxels[a+p.nx*(b+p.ny*c)]:0;
  });
  Object.assign(q,{nx:x,ny:y,nz:z,pitch:number("pitch"),voxels});
});
$("depth").onchange=()=>change(q=>{q.depth=+$("depth").value});
$("analysis").onchange=()=>change(q=>{
  if(q.drive&&$("analysis").value!=="nonlinear")throw Error("Remove the prescribed motion before switching to elastic analysis.");
  q.analysis=$("analysis").value;
});
$("sampling").onchange=()=>change(q=>q.sampling=$("sampling").value);
$("steps").onchange=()=>change(q=>{q.steps=number("steps")});

function materials(){
  $("palette").replaceChildren();
  p.materials.forEach((m,i)=>{
    const b=document.createElement("button");b.className=i===region-1?"active":"";
    b.innerHTML='<i style="background:'+colors[i]+'"></i>'+(i+1)+" · "+title(m)+"<small>"+fmt(m.E)+" GPa</small>";
    b.onclick=()=>{region=i+1;materials();tool()};
    $("palette").append(b);
  });
  const m=p.materials[region-1];
  $("law").value=m.law;$("matFields").replaceChildren();
  const props={E:"E (GPa)",nu:"Poisson ratio"};
  $("masonryNote").hidden=m.law!=="masonry";
  if(m.law!=="masonry")props.fy="Yield (MPa)";
  else {
    Object.assign(props,{ft:"Tension (MPa)",fc:"Compression (MPa)"});
    if(p.analysis==="nonlinear")Object.assign(props,{gf:"Gf (N/mm)",gc:"Gc (N/mm)"});
  }
  if(m.law==="rc")Object.assign(props,{ft:"Tension (MPa)",fc:"f′c (MPa)",r0:"ρX (%)",r1:"ρY (%)",r2:"ρZ (%)"});
  if(m.law==="rc"&&p.analysis==="nonlinear")Object.assign(props,{gf:"Gf (N/mm)",gc:"Gc (N/mm)",hardening:"Hardening (%)"});
  for(const [key,text] of Object.entries(props)){
    const label=document.createElement("label"),input=document.createElement("input");
    label.textContent=text;input.type="number";input.step="any";
    const bar=key[0]==="r";
    input.value=bar?m.rho[+key[1]]:m[key]??rcDefaults[key];
    input.onchange=()=>change(q=>{
      const mat=q.materials[region-1];
      if(bar)mat.rho[+key[1]]=input.valueAsNumber;
      else mat[key]=input.valueAsNumber;
    });
    label.append(input);$("matFields").append(label);
  }
}
$("law").onchange=()=>change(q=>{q.materials[region-1]=$("law").value==="masonry"?masonry3D():example3D().materials[$("law").value==="steel"?0:1]});
$("add").onclick=()=>{
  if(change(q=>q.materials.push(structuredClone(q.materials[region-1])))){
    region=p.materials.length;materials();tool();$("props").open=true;
  }
};
function sync(){
  for(const k of ["nx","ny","nz","depth","pitch"])$(k).value=p[k];
  $("samplingRow").hidden=p.analysis!=="nonlinear";$("sampling").value=p.sampling||"adaptive";
  $("analysis").value=p.analysis||"elastic";$("steps").value=p.steps??12;
  $("steps").disabled=$("moveOption").disabled=p.analysis!=="nonlinear";
  if($("moveOption").disabled&&$("action").value==="move")$("action").value="fill";
  $("size").textContent=[p.nx,p.ny,p.nz].map(n=>fmt(n*p.pitch,1)).join(" × ")+" mm";
  $("title").textContent="3D solid · "+fmt(p.voxels.filter(Boolean).length*p.depth**3)+" cells";
  $("undo").disabled=!history3.length;
  region=Math.min(region,p.materials.length);materials();tool();
  $("conditions").replaceChildren();
  for(const list of ["supports","loads","drive"])(list==="drive"?(p.drive?[p.drive]:[]):p[list]).forEach((c,i)=>{
    const div=document.createElement("div"),b=document.createElement("button"),del=document.createElement("button");
    const motion=list==="drive";
    div.className="condition"+(motion?" motion":c.f?" load":"");
    b.innerHTML=(motion?"Travel "+c.axis.toUpperCase()+" "+fmt(c.mm)+" mm":c.f?"F ("+c.f.map(x=>fmt(x)).join(", ")+") kN":"Lock "+c.axis.toUpperCase())+
      "<small>("+c.a.join(",")+") → ("+c.b.join(",")+")</small>";
    b.onclick=()=>{
      editing={list,i};$("action").value=motion?"move":c.f?"load":"fix";
      if(motion){$("driveAxis").value=c.axis;$("travel").value=c.mm}
      keys.forEach((k,j)=>{
        $("a"+k).value=c.a[j];$("b"+k).value=c.b[j];
        if(c.f)$("f"+k).value=c.f[j];else $("lock"+k).checked=c.axis.includes(k);
      });
      $("preview").checked=true;tool();draw();
    };
    del.textContent="×";del.title="Remove condition";del.onclick=()=>change(q=>{if(motion)delete q.drive;else q[list].splice(i,1)});
    div.append(document.createElement("i"),b,del);$("conditions").append(div);
  });
}
for(const end of ["a","b"])for(const k of keys){
  const label=document.createElement("label"),input=document.createElement("input");
  input.type="number";input.step=1;input.min=0;input.id=end+k;
  label.textContent=k.toUpperCase()+(end==="a"?" from":" to");
  input.oninput=()=>{$("preview").checked=true;draw()};
  label.append(input);$("limits").append(label);
}
function resetBox(){
  for(const k of keys){$("a"+k).value=0;$("b"+k).value=p["n"+k]}
  $("action").value="fill";$("preview").checked=false;
}
function endpoints(){return ["a","b"].map(end=>keys.map(k=>number(end+k)))}
function tool(){
  const key=$("action").value;
  $("locks").hidden=key!=="fix";$("vector").hidden=key!=="load";
  $("motion").hidden=key!=="move";
  $("instruction").textContent=["fill","erase"].includes(key)?
    "Opposite box corners in voxel units. "+(key==="fill"?"Fills with material "+region+".":"Removes solid voxels."):
    "Hold one coordinate constant for a face, two for a line, three for a point. Forces are totals.";
  $("apply").textContent=editing?"Update":key==="move"?(p.drive?"Replace motion":"Set motion"):key==="load"?"Add load":key==="fix"?"Add support":"Apply box";
}
$("action").onchange=()=>{editing=null;tool();draw()};
$("preview").onchange=()=>draw();
$("apply").onclick=()=>change(q=>{
  const [a,b]=endpoints(),action=$("action").value;
  if(![a,b].every(v=>v.every((n,i)=>Number.isInteger(n)&&n>=0&&n<=p["n"+keys[i]])))
    throw Error("Use integer coordinates within the voxel counts.");
  if(action==="move"){
    q.drive={a,b,axis:$("driveAxis").value,mm:number("travel")};
  }else if(action==="load"||action==="fix"){
    const list=action==="load"?q.loads:q.supports;
    const item=action==="load"?{a,b,f:keys.map(k=>number("f"+k))}:{a,b,axis:keys.filter(k=>$("lock"+k).checked).join("")};
    if(editing)list[editing.i]=item;else list.push(item);
  }else{
    const lo=a.map((x,i)=>Math.min(x,b[i])),hi=a.map((x,i)=>Math.max(x,b[i]));
    if(a.some((v,i)=>v===b[i]))throw Error("A solid box needs nonzero dimensions in all three axes.");
    for(let z=lo[2];z<hi[2];z++)for(let y=lo[1];y<hi[1];y++)for(let x=lo[0];x<hi[0];x++)
      q.voxels[x+q.nx*(y+q.ny*z)]=action==="fill"?region:0;
  }
});

function solve(){
  if(worker){stop();status("Stopped");return}
  resetResult();$("preview").checked=false;render();status("Preparing…");$("run").textContent="Stop";
  const url=URL.createObjectURL(new Blob([engine,`
onmessage=({data})=>{
 try{
   const start=performance.now(),r=solve3D(data,t=>postMessage({progress:t}));
   postMessage({r,ms:performance.now()-start});
 }catch(e){postMessage({error:e.message})}
};`],{type:"text/javascript"}));
  worker=new Worker(url);URL.revokeObjectURL(url);
  const fail=t=>{stop();status("Check model");warn(t)};
  worker.onerror=e=>fail(e.message||"Analysis worker failed.");
  worker.onmessage=({data})=>{
    if(data.progress){status(data.progress);return}
    if(data.error){fail(data.error);return}
    stop();result=data.r;result.ms=data.ms;
    status(result.reason?"Partial path":"Converged",!result.reason);$("export").disabled=$("peak").disabled=$("warp").disabled=false;
    const rc=result.values.some(v=>v.bars),steel=result.values.some(v=>v.vm!=null),matrix=result.values.some(v=>v.tension!=null);
    for(const [k,[label,unit]] of Object.entries(fields)){
      if(!result.stages&&k in nonlinearFields)continue;
      if(!steel&&k==="vm"||!matrix&&["tension","compression"].includes(k))continue;
      if(!rc&&(["plasticMax","yielded","yieldedFraction"].includes(k)||!steel&&k==="ratio"))continue;
      $("field").add(new Option(label+" ("+unit+")",k));
    }
    $("field").value=result.yielded?"yieldedFraction":result.crushed?"crushedFraction":result.cracked?"crackedFraction":"magnitude";
    if(result.stages){
      $("stage").max=result.stages.length-1;
      $("stage").value=$("stage").max;
      $("path").hidden=false;
    }
    section();render();
  };
  worker.postMessage(p);
}
function showStage(i){
  const index=Math.max(0,Math.min(i,result.stages.length-1));
  $("stage").value=index;
  Object.assign(result,stage3D(result,p,index));
  render();
}
$("stage").oninput=()=>showStage(number("stage"));
$("previous").onclick=()=>showStage(number("stage")-1);
$("next").onclick=()=>showStage(number("stage")+1);
$("chart").onclick=e=>{if(e.target.dataset.i!=null)showStage(+e.target.dataset.i)};
function drawPath3D(){
  const path=result.stages,i=number("stage");
  $("previous").disabled=i===0;$("next").disabled=i===path.length-1;
  $("pathLabel").textContent="Step "+i+" / "+(path.length-1)+" · "+fmt(result.factor*100,2)+"% of target";
  $("counts").textContent=p.drive?"Travel "+fmt(p.drive.mm*result.factor,5)+" mm":"Force control";
  const xs=path.map(s=>p.drive?Math.abs(p.drive.mm*s.factor):s.maxU);
  const ys=path.map(s=>p.drive?Math.abs(s.driveForce):s.factor*100);
  const maxX=Math.max(...xs),maxY=Math.max(...ys);
  const X=j=>44+147*xs[j]/(maxX||1),Y=j=>92-76*ys[j]/(maxY||1);
  $("chart").innerHTML="<strong>"+(p.drive?"Reaction vs travel · absolute":"Load vs max displacement")+
    '</strong><svg viewBox="0 0 212 124"><text x="0" y="11">'+(p.drive?"kN":"%")+'</text>'+
    '<text x="39" text-anchor="end" y="23">'+fmt(maxY,1)+'</text><text x="30" y="96">0</text>'+
    '<path stroke="#dde4ea" d="M44 16H191M44 54H191M44 92H191"/><polyline stroke="#1654c4" stroke-width="2" fill="none" points="'+
    path.map((_,j)=>X(j)+","+Y(j)).join(" ")+'"/>'+path.map((_,j)=>'<circle data-i="'+j+'" cx="'+X(j)+'" cy="'+Y(j)+'" r="'+
    (i===j?5:2.5)+'" fill="'+(i===j?"#de5d17":"#1654c4")+'"/>').join("")+
    '<text x="42" y="110">0</text><text x="112" y="110">mm</text><text x="204" text-anchor="end" y="110">'+fmt(maxX,4)+'</text></svg>';
}
function render(){
  if(!result){
    $("response").innerHTML="<small>Solve to view stresses and movements in all three axes.</small>";
    $("probe").innerHTML="<small>Preview boxes in the editor. Inspect cell values after solving.</small>";
    $("balance").innerHTML=table([["Active voxels",p.voxels.filter(Boolean).length],["Cell size",fmt(p.pitch/p.depth)+" mm"]]);
  }else{
    const r=result,peak=k=>r.values.reduce((v,d)=>Math.max(v,d[k]||0),0);
    const metrics=[];
    if(r.values.some(v=>v.ratio!=null))metrics.push(["Steel / yield",fmt(peak("ratio")*100,1)+"%"]);
    if(r.values.some(v=>v.vm!=null))metrics.unshift(["Peak von Mises",fmt(peak("vm"),2)+" MPa"]);
    if(r.stages){
      const matrix=r.values.filter(v=>v.dt!=null).length;
      const reinforced=r.cells.filter(c=>{
        const m=p.materials[c.region-1];
        return m.law==="rc"&&m.rho.some(x=>x>0);
      }).length;
      const frac=(event,n)=>fmt(100*r.hits[event]/(r.nq*n),2)+"%";
      metrics.push(["Cracked volume",frac("cracked",matrix)],["Crushed volume",frac("crushed",matrix)]);
      if(reinforced)metrics.push(["Bar yield volume",frac("yielded",reinforced)]);
      if(r.maxOpening)metrics.push(["Max opening",fmt(r.maxOpening,5)+" mm"]);
      const samples=r.offsets?r.offsets.at(-1):matrix*r.nq;
      metrics.push(["Avg. points / cell",fmt(samples/matrix,2)]);
      if(r.adaptive&&r.nq>1)metrics.push([r.nq+"-point cells",fmt((samples-matrix)/(r.nq-1))]);
      if(p.drive)metrics.push(["Drive reaction",fmt(r.driveForce,2)+" kN"]);
      drawPath3D();
    }else if(r.values.some(v=>v.tension!=null))metrics.push(["Matrix tension / limit",fmt(peak("tension")*100,1)+"%"],["Matrix compression / limit",fmt(peak("compression")*100,1)+"%"]);
    $("response").innerHTML="<b>"+fmt(r.maxU,5)+" mm</b><small>Maximum nodal displacement</small>"+table(metrics);
    const flags=r.reason?[r.reason]:[];
    if(!r.stages&&peak("tension")>=1)flags.push("Matrix tensile strength exceeded. Choose nonlinear mode to analyse cracking.");
    if(!r.stages&&peak("compression")>=1)flags.push("Matrix compression exceeds the input strength.");
    if(r.values.some(v=>v.ratio>=1&&(!r.stages||!v.bars)))flags.push("Yield stress reached in an elastic material.");
    warn(flags.join(" "));
    $("balance").innerHTML=table([...r.total.map((v,i)=>["Support "+keys[i].toUpperCase(),fmt(v-(p.drive?.axis===keys[i]?r.driveForce:0))+" kN"]),
      ["Moment error",Math.hypot(...r.moment).toExponential(1)+" kN·m"],["Relative residual",r.error.toExponential(2)],
      ["V-cycles",r.totalCycles??r.cycles],["Grid levels",r.grids.length],["Nodes",fmt(r.nodes.length)],["Solve time",fmt(r.ms,0)+" ms"]]);
  }
  draw();
}
function inspect(id){
  if(!result)return;
  if(id<0){$("probe").innerHTML="<small>No active cells in this section.</small>";return}
  const c=result.cells[id],v=result.values[id],m=p.materials[c.region-1];
  const loc=keys.map(k=>fmt((c[k]+.5)*result.h,2)).join(", ");
  const rows=[["Ux",fmt(v.ux,5)+" mm"],["Uy",fmt(v.uy,5)+" mm"],["Uz",fmt(v.uz,5)+" mm"]];
  const field=$("field").value;
  if(field!=="material"){
    const value=fieldValue(id);
    rows.unshift(["Field value",value==null?"—":fields[field][1]==="flag"?(value?"Yes":"No"):fmt(value,5)+" "+fields[field][1]]);
  }
  for(const [label,k] of [["σx","sx"],["σy","sy"],["σz","sz"],["τxy","txy"],["τyz","tyz"],["τzx","tzx"]])
    rows.push([label,fmt(v[k])+" MPa"]);
  if(v.samples)rows.push(["Material samples",v.samples]);
  if(v.bars)rows.push(["Bar stress (MPa)",v.bars.map((x,i)=>m.rho[i]?fmt(x,1):"–").join(" / ")]);
  else if(v.vm!=null)rows.push(["von Mises",fmt(v.vm)+" MPa"]);
  if(v.dt!=null)rows.push(["Opening",fmt(v.opening,5)+" mm"],["Damage T / C",fmt(v.dt*100,1)+" / "+fmt(v.dc*100,1)+"%"],
    ...(v.bars?[["Bar plastic strain",fmt(v.plasticMax*100,4)+"%"]]:[]),["History",[v.cracked&&"Crack",v.crushed&&"Crush",v.yielded&&"Yield"].filter(Boolean).join(", ")||"No events"]);
  $("probe").innerHTML="<strong>#"+(id+1)+" · "+title(m)+"</strong><small>Centre ("+loc+") mm</small>"+table(rows);
}
function download(name,data){
  const a=document.createElement("a");
  a.href=URL.createObjectURL(new Blob([data],{type:"text/plain;charset=utf-8"}));a.download=name;a.click();
  setTimeout(()=>URL.revokeObjectURL(a.href),2000);
}
$("save").onclick=()=>download("solid.json",JSON.stringify(p,null,2));
$("open").onclick=()=>$("file").click();
$("file").onchange=async e=>{
  const file=e.target.files[0];if(!file)return;
  try{
    if(/\.stl$/i.test(file.name)){
      pending=readSTL3D(new Uint8Array(await file.arrayBuffer()));
      $("meshError").textContent="";$("meshImport").showModal();return;
    }
    const q=JSON.parse(await file.text());
    if(q.format==="multigrid-domain-1"){
      pending=q;$("fromPitch").textContent=q.pitch;$("extrusion").showModal();
    }else change(check3D(q),true);
  }catch(e){warn(e.message)}
  $("file").value="";
};
$("meshCancel").onclick=()=>$("meshImport").close();
$("meshImport").onclose=()=>{pending=null};
$("meshApply").onclick=()=>{
  try{
    const q=voxelize3D([pending],{scale:number("meshScale"),material:$("meshLaw").value,
      pitch:$("meshPitch").value?number("meshPitch"):undefined});
    if(change(q,true))$("meshImport").close();
  }catch(e){$("meshError").textContent=e.message}
};
$("back").onclick=()=>$("extrusion").close();
$("convert").onclick=()=>{
  $("extrusion").close();
  try{change(extrude3D(pending,number("layers")),true)}
  catch(e){warn(e.message)}
};
$("help").onclick=()=>$("method").showModal();
$("run").onclick=solve;
$("export").onclick=()=>{
  const r=result,rows=[];
  if(r.stages){
    rows.push("stage,factor,max_u_mm,travel_mm,drive_kN,total_rx_kN,total_ry_kN,total_rz_kN,cracked_cells,crushed_cells,bar_yield_cells,max_opening_mm,max_accumulated_bar_strain,residual,newton_iterations,correction_cycles,maximum_samples_per_cell,material_samples,cracked_samples,crushed_samples,yielded_samples");
    const reinforced=r.values.some(v=>v.bars),matrix=r.values.filter(v=>v.dt!=null).length;
    r.stages.forEach((s,i)=>rows.push([i,s.factor,s.maxU,p.drive?p.drive.mm*s.factor:null,p.drive?s.driveForce:null,...s.total,
      s.cracked,s.crushed,reinforced?s.yielded:null,s.maxOpening,reinforced?s.maxPlastic:null,s.error,s.iterations,s.cycles,r.nq,s.offsets?.at(-1)??matrix*r.nq,s.hits.cracked,s.hits.crushed,reinforced?s.hits.yielded:null].join(",")));
    rows.push("","selected_stage,"+number("stage"),"");
  }
  rows.push("cell,material,x_mm,y_mm,z_mm,ux_mm,uy_mm,uz_mm,sx_MPa,sy_MPa,sz_MPa,txy_MPa,tyz_MPa,tzx_MPa,s1_MPa,s2_MPa,s3_MPa,vm_steel_MPa,ex,ey,ez,gxy,gyz,gzx,steel_ratio,concrete_tension_ratio,concrete_compression_ratio,bar_x_MPa,bar_y_MPa,bar_z_MPa,cracked,crushed,yielded,tensile_damage,compression_damage,opening_mm,normal_x,normal_y,normal_z,plastic_x,plastic_y,plastic_z,acc_x,acc_y,acc_z,cracked_fraction,crushed_fraction,yielded_fraction,material_samples");
  r.cells.forEach((c,i)=>{
    const d=r.values[i],m=p.materials[c.region-1];
    rows.push([i+1,c.region,...keys.map(k=>(c[k]+.5)*r.h),d.ux,d.uy,d.uz,d.sx,d.sy,d.sz,d.txy,d.tyz,d.tzx,d.s1,d.s2,d.s3,d.vm,
      ...d.strain,d.ratio,d.tension,d.compression,...keys.map((_,j)=>m.law==="rc"&&m.rho[j]?d.bars[j]:null),
      d.cracked,d.crushed,d.yielded,d.dt,d.dc,d.opening,...(d.normal||[null,null,null]),...(d.plastic||[null,null,null]),...(d.acc||[null,null,null]),d.crackedFraction,d.crushedFraction,d.yieldedFraction,d.samples].join(","));
  });
  rows.push("","node,x_mm,y_mm,z_mm,ux_mm,uy_mm,uz_mm,fx_kN,fy_kN,fz_kN,lock_x,lock_y,lock_z,rx_kN,ry_kN,rz_kN");
  r.nodes.forEach(({x,y,z},i)=>{
    const triplet=(a,k=1)=>[0,1,2].map(j=>a[3*i+j]/k);
    rows.push([i+1,x,y,z,...triplet(r.u),...triplet(r.force,1000),...triplet(r.locked),...triplet(r.reaction,1000)].join(","));
  });
  download(r.stages?"solid-step-"+number("stage")+".csv":"solid.csv",rows.join("\r\n"));
};
