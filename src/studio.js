"use strict";
const $=id=>document.getElementById(id);
const engine=$("engine").textContent;
const {example,checkDomain}=Function(engine+"\nreturn {example,checkDomain}")();
const swatches=["#4779bf","#637181","#199f8f","#925fcb","#c78d24","#d25b62","#56a542","#826552","#337f9e"];
const fmt=(x,n=3)=>Number(x.toFixed(n)).toLocaleString("en-US",{maximumFractionDigits:n});
const name=m=>m.law==="steel"?"Steel":"RC "+m.law.slice(-4);
const number=k=>$(k).valueAsNumber;
const tbl=items=>"<dl>"+items.map(([k,v])=>"<dt>"+k+"</dt><dd>"+v+"</dd>").join("")+"</dl>";
let p=example(),result,stage=0,tool="inspect",region=1,worker,selected=-1,drag,projection;
const undo=[];
function alertText(t=""){$("alert").textContent=t;$("alert").hidden=!t}
function status(t,ok=false){$("state").textContent=t;$("state").className=ok?"ok":""}
function cancel(){
  worker?.terminate();worker=null;$("run").textContent="▶  Solve";
}
function edit(fn,full=false){
  const next=structuredClone(p);
  try{fn(next);checkDomain(next)}
  catch(e){alertText(e.message);sync();draw();return}
  undo.push(p);if(undo.length>60)undo.shift();
  p=next;clear();
  if(full) sync();else sidebar();
  render();
}
function clear(){
  cancel();result=null;stage=0;selected=-1;
  status("Ready");alertText();$("export").disabled=true;
  $("field").replaceChildren(new Option("Material regions","material"));
}
function replace(next){
  region=1;
  edit(q=>{for(const k of Object.keys(q))q[k]=structuredClone(next[k])},true);
  choose("draw");
}
$("undo").onclick=()=>{
  if(!undo.length)return;
  p=undo.pop();clear();sync();choose("draw");
};
document.addEventListener("keydown",e=>{
  if(e.key==="Escape"){drag=null;choose("inspect")}
  if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==="z"&&e.target.tagName!=="INPUT"){
    e.preventDefault();$("undo").click();
  }
});
$("preset").onchange=e=>{
  if(e.target.value) replace(example(e.target.value));
  e.target.value="";
};
$("resize").onclick=()=>edit(q=>{
  const x=number("nx"),y=number("ny");
  if(![x,y].every(n=>Number.isInteger(n)&&n>0&&n<=64))throw Error("Use 1–64 tiles per axis.");
  q.tiles=Array.from({length:x*y},(_,i)=>i%x<p.nx&&Math.floor(i/x)<p.ny?p.tiles[i%x+Math.floor(i/x)*p.nx]:0);
  Object.assign(q,{nx:x,ny:y,pitch:number("pitch")});
},true);
for(const k of ["depth","steps"]) $(k).onchange=()=>edit(q=>{q[k]=Number($(k).value)});
function sync(){
  region=Math.min(p.materials.length,region);
  for(const k of ["nx","ny","pitch","depth","steps"]) $(k).value=p[k];
  materialInputs();sidebar();
}
function sidebar(){
  const count=p.tiles.filter(Boolean).length;
  $("size").textContent=fmt(p.pitch*p.nx)+" × "+fmt(p.pitch*p.ny)+" mm";
  $("undo").disabled=!undo.length;
  $("title").textContent="Plane stress · "+fmt(count*p.depth**2)+" cells";
  $("palette").replaceChildren();
  p.materials.forEach((m,i)=>{
    const b=document.createElement("button");
    b.className=region===i+1?"active":"";
    b.innerHTML='<i style="background:'+swatches[i]+'"></i>'+(i+1)+" · "+name(m)+"<small>"+fmt(m.thickness)+" mm</small>";
    b.onclick=()=>{region=i+1;materialInputs();sidebar();choose("draw")};
    $("palette").append(b);
  });
  $("conditions").replaceChildren();
  for(const list of ["supports","loads"]) p[list].forEach((c,i)=>{
    const load=list==="loads",row=document.createElement("div");
    const label=load?"F = ("+fmt(c.fx)+", "+fmt(c.fy)+") kN":"Lock "+c.axis.toUpperCase();
    row.className="condition"+(load?" load":"");
    row.innerHTML="<i></i><div><strong>"+label+"</strong><small>("+c.a+")"+(c.a.join()===c.b.join()?"":" → ("+c.b+")")+"</small></div>";
    const del=document.createElement("button");del.textContent="×";del.title="Remove "+label;
    del.onclick=()=>edit(q=>q[list].splice(i,1));
    row.append(del);$("conditions").append(row);
  });
}
$("add").onclick=()=>{
  if(p.materials.length>=9){alertText("Up to nine material regions are supported.");return}
  edit(q=>q.materials.push({...q.materials[region-1]}));
  region=p.materials.length;sync();$("props").open=true;choose("draw");
};
$("law").onchange=()=>edit(q=>{
  const law=$("law").value,m=q.materials[region-1];
  const values=example().materials[law==="steel"?1:0];
  q.materials[region-1]={...values,...m,law};
},true);
function materialInputs(){
  const m=p.materials[region-1];
  $("law").value=m.law;$("matFields").replaceChildren();
  const inputs=m.law==="steel"?{steelE:"E (GPa)",nu:"Poisson ratio",steelYield:"Yield (MPa)"}:
    {E:"E input (GPa)",fc:"f′c (MPa)",fct:"Tension (MPa)",fy:"Bar yield (MPa)",rhoX:"ρx (%)",rhoY:"ρy (%)",
      spacingX:"Crack X (mm)",spacingY:"Crack Y (mm)",aggregate:"Aggregate mm",bond:"Bond mm"};
  for(const [k,label] of Object.entries({thickness:"Thickness mm",...inputs})){
    const l=document.createElement("label");l.textContent=label;
    const input=document.createElement("input");input.type="number";input.step="any";input.value=m[k];
    input.onchange=()=>edit(q=>{q.materials[region-1][k]=input.valueAsNumber});
    l.append(input);$("matFields").append(l);
  }
}

function choose(key){
  tool=key;
  for(const b of document.querySelectorAll("[data-tool]")) b.classList.toggle("active",b.dataset.tool===tool);
  $("axis").hidden=tool!=="support";$("force").hidden=tool!=="load";
  $("hint").textContent=({inspect:"Click the solid to inspect a cell and its southwest node.",
    draw:"Drag a rectangle to fill with material "+region+".",erase:"Drag across tiles to cut an opening.",
    support:"Click a point or drag a line.",load:"Point or line total"})[key];
  if(tool!=="inspect"){$("warp").checked=false;$("field").value="material"}
  render();
}
for(const b of document.querySelectorAll("[data-tool]")) b.onclick=()=>choose(b.dataset.tool);
const canvas=$("map");
function position(e){
  const {s,x,y}=projection;
  const a=(e.offsetX-x)/s,b=(y-e.offsetY)/s;
  const line=["load","support"].includes(tool),round=line?Math.round:Math.floor;
  const v=[Math.min(p.nx-!line,Math.max(0,round(a))),Math.min(p.ny-!line,Math.max(0,round(b)))];
  if(drag&&line){
    const j=Math.abs(v[0]-drag.a[0])>Math.abs(v[1]-drag.a[1])?1:0;
    v[j]=drag.a[j];
  }
  return {a,b,v};
}
canvas.onpointerdown=e=>{
  if(e.button!==0||!projection)return;
  const {a,b,v}=position(e);
  if(tool==="inspect"){
    if(!result){const id=p.tiles[Math.floor(b)*p.nx+Math.floor(a)];if(id&&a>=0&&a<p.nx){region=id;sync()}return}
    const ctx=canvas.getContext("2d"),d=devicePixelRatio||1;
    const j=projection.hits.findIndex(path=>ctx.isPointInPath(path,e.offsetX*d,e.offsetY*d));
    if(j>=0){selected=j;render()}
    return;
  }
  if(a<-.4||b<-.4||a>p.nx+.4||b>p.ny+.4)return;
  canvas.setPointerCapture(e.pointerId);drag={a:v,b:v};draw();
};
canvas.onpointermove=e=>{
  if(!projection)return;
  const {a,b,v}=position(e);
  $("coord").textContent=fmt(a*p.pitch,0)+", "+fmt(b*p.pitch,0)+" mm";
  if(drag){drag.b=v;draw()}
};
canvas.onpointerleave=()=>$("coord").textContent="";
canvas.onpointercancel=()=>{drag=null;draw()};
canvas.onpointerup=e=>{
  if(!drag)return;
  const a=drag.a,b=position(e).v;drag=null;
  edit(q=>{
    if(tool==="load")q.loads.push({a,b,fx:number("fx"),fy:number("fy")});
    else if(tool==="support")q.supports.push({a,b,axis:$("axis").value});
    else for(let j=Math.min(a[1],b[1]);j<=Math.max(a[1],b[1]);j++)
      for(let i=Math.min(a[0],b[0]);i<=Math.max(a[0],b[0]);i++)
        q.tiles[j*q.nx+i]=tool==="erase"?0:region;
  });
  draw();
};

const fields={magnitude:["Displacement","mm"],ux:["Horizontal movement","mm"],uy:["Vertical movement","mm"],
  sx:["Normal stress X","MPa"],sy:["Normal stress Y","MPa"],tau:["Shear stress","MPa"],
  major:["Principal stress 1","MPa"],minor:["Principal stress 2","MPa"],vm:["Steel von Mises","MPa"],
  width:["Crack width","mm"],compression:["Concrete compression","MPa"],ratio:["Steel / yield","%"],
  peakStrain:["Compression strain / peak","%"]};
function value(i){
  const s=result.steps[stage].values[i],key=$("field").value;
  if(key==="material")return result.cells[i].region;
  if(key==="magnitude")return Math.hypot(s.ux,s.uy);
  if(key==="vm"&&s.width!==undefined)return null;
  if(key==="major"||key==="minor")return (s.sx+s.sy)/2+(key==="major"?1:-1)*Math.hypot((s.sx-s.sy)/2,s.tau);
  return s[key]===undefined?null:s[key]*(fields[key][1]==="%"?100:1);
}
function solve(){
  if(worker){cancel();status("Stopped");return}
  clear();choose("inspect");status("Solving…");$("run").textContent="Stop";
  const url=URL.createObjectURL(new Blob([engine,`
onmessage=({data})=>{
  try{
    const start=performance.now(),r=solveDomain(data,progress=>postMessage({progress}));
    postMessage({result:r,ms:performance.now()-start});
  }catch(e){postMessage({error:e.message})}
};`],{type:"text/javascript"}));
  worker=new Worker(url);URL.revokeObjectURL(url);
  const fail=msg=>{cancel();status("Check model");alertText(msg)};
  worker.onerror=e=>fail(e.message||"Worker failed.");
  worker.onmessage=({data})=>{
    if(data.error){fail(data.error);return}
    if(data.progress){status("Solved "+fmt(data.progress.factor*100,1)+"%");return}
    cancel();result=data.result;result.ms=data.ms;
    status(result.reason?"Partial path":"Converged",!result.reason);
    $("export").disabled=false;
    const laws=new Set(p.tiles.filter(Boolean).map(v=>p.materials[v-1].law));
    const rc=[...laws].some(k=>k!=="steel");
    for(const [key,[title,unit]] of Object.entries(fields)){
      if(!rc&&["width","compression","peakStrain"].includes(key)||key==="vm"&&!laws.has("steel"))continue;
      $("field").add(new Option(title+" ("+unit+")",key));
    }
    $("field").value=rc?"major":"vm";
    stage=result.steps.length-1;render();
  };
  worker.postMessage(p);
}
$("run").onclick=solve;
$("field").onchange=()=>{selected=-1;choose("inspect")};
$("lines").onchange=()=>draw();
$("warp").onchange=()=>choose("inspect");
$("peak").onclick=()=>{selected=-1;render()};
$("prev").onclick=()=>{stage--;render()};
$("next").onclick=()=>{stage++;render()};
$("slider").oninput=e=>{stage=+e.target.value;render()};

function render(){
  const s=result?.steps[stage];
  $("warp").disabled=$("peak").disabled=$("slider").disabled=!result;
  $("prev").disabled=!stage;$("next").disabled=!result||stage===result.steps.length-1;
  $("slider").max=result?result.steps.length-1:0;$("slider").value=stage;
  $("factor").textContent=s?"Applied load · "+fmt(100*s.factor,1)+"%":"Load path";
  $("counter").textContent=s?"Step "+stage+" / "+(result.steps.length-1):"Unsolved";
  $("chart").innerHTML="";
  if(!s){
    $("response").innerHTML="<small>Solve the model to see displacement and stress contours.</small>";
    $("balance").innerHTML=tbl([["Refinement",p.depth+" × "+p.depth],["Material tiles",p.tiles.filter(Boolean).length]]);
    $("probe").innerHTML="<small>Selected material "+region+" · "+name(p.materials[region-1])+"</small>";
    draw();return;
  }
  const {steps,grids}=result;
  const warnings=[result.reason];
  if(s.values.some(v=>v.ratio>=1-1e-10))warnings.push("Steel reached yield. Plate response stays elastic.");
  if(s.values.some(v=>v.peakStrain>=1))warnings.push("Concrete reached peak compression strain.");
  alertText(warnings.filter(Boolean).join(" "));
  const max=k=>s.values.reduce((v,d)=>Math.max(v,d[k]||0),0);
  const items=[["Peak steel / yield",fmt(100*max("ratio"),1)+"%"]];
  if(s.values.some(v=>v.width!=null))items.push(["Max crack width",fmt(max("width"),5)+" mm"]);
  $("response").innerHTML="<b>"+fmt(s.maxU,4)+" mm</b><small>Max nodal displacement</small>"+tbl(items);
  $("balance").innerHTML=tbl([["Reaction X",fmt(s.baseX)+" kN"],["Reaction Y",fmt(s.baseY)+" kN"],
    ["Moment error",s.momentError.toExponential(1)+" kN·m"],["Relative residual",s.error.toExponential(2)],
    ["V-cycles at step",s.cycles],["Grid levels",grids.length],["Nodes",fmt(grids[0])],["Path time",fmt(result.ms,0)+" ms"]]);
  const hi=steps.reduce((a,v)=>Math.max(a,v.maxU),1e-10),x=i=>30+155*steps[i].maxU/hi,y=i=>94-74*steps[i].factor;
  $("chart").innerHTML='<svg viewBox="0 0 204 124"><text x="2" y="11">Load %</text><text x="2" y="25">100</text><text x="15" y="98">0</text><path d="M30 20H185M30 57H185M30 94H185" stroke="#dde4ea"/><polyline fill="none" stroke="#1654c4" stroke-width="2" points="'+steps.map((_,i)=>x(i)+","+y(i)).join(" ")+'"/>'+
    steps.map((_,i)=>'<circle style="cursor:pointer" data-i="'+i+'" cx="'+x(i)+'" cy="'+y(i)+'" r="'+(i===stage?5:3)+'" fill="'+(i===stage?"#df6828":"#1654c4")+'"/>').join("")+
    '<text x="26" y="111">0</text><text x="102" y="111" text-anchor="middle">mm</text><text x="198" y="111" text-anchor="end">'+fmt(hi,4)+'</text></svg>';
  draw();
}
$("chart").onclick=e=>{if(e.target.dataset.i){stage=+e.target.dataset.i;render()}};
function probe(id){
  const c=result.cells[id],s=result.steps[stage],d=s.values[id],a=result.nodes[c.v[0]],b=result.nodes[c.v[2]];
  const j=c.v[0],rows=[["Centre (mm)",fmt((a.x+b.x)/2,1)+", "+fmt((a.y+b.y)/2,1)],
    ["Ux / Uy (mm)",fmt(d.ux,4)+" / "+fmt(d.uy,4)],["σx / σy (MPa)",fmt(d.sx)+" / "+fmt(d.sy)],["Shear",fmt(d.tau)+" MPa"],
    ["εx / εy (µε)",fmt(d.ex*1e6,1)+" / "+fmt(d.ey*1e6,1)],["γxy",fmt(d.gamma*1e6,1)+" µε"]];
  if(d.width==null)rows.push(["von Mises",fmt(d.vm)+" MPa"]);
  else rows.push(["Crack width",fmt(d.width,5)+" mm"],["Bars (MPa)",[d.barX,d.barY].map(v=>v==null?"–":fmt(v,1)).join(" / ")]);
  if($("field").value!=="material")rows.unshift(["Field value",value(id)==null?"—":fmt(value(id),5)+" "+fields[$("field").value][1]]);
  $("probe").innerHTML="<strong>#"+(id+1)+" · "+name(p.materials[c.region-1])+"</strong>"+tbl(rows)+
    "<small>SW node "+(j+1)+" · ("+fmt(s.u[2*j],4)+", "+fmt(s.u[2*j+1],4)+") mm</small>";
}
