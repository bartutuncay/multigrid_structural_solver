"use strict";
const $=id=>document.getElementById(id);
const engine=$("engine").textContent;
const {defaults,validate,importProject}=Function(engine+"\nreturn {defaults,validate,importProject}")();
let worker,result,stage=0,selected=-1,hits=[],dirty=false;
const spec={
  geometry:{levels:"Storeys",height:"Height / storey (m)",column:"Column (mm)",beam:"Beam (mm)",width:"Thickness (mm)"},
  loads:{weight:"Floor weight (kN)",shear:"Base shear (kN)"},
  settings:{steps:"Load steps"},
  concrete:{fc:"f′c (MPa)",fct:"Tension (MPa)",E:"E input (GPa)",fy:"Bar yield (MPa)",spacingX:"Crack X (mm)",spacingY:"Crack Y (mm)",bond:"Bond (mm)",aggregate:"Aggregate (mm)"},
  steel:{steelE:"E (GPa)",nu:"Poisson ratio",steelYield:"Yield (MPa)"},
  reinforcement:{top:"Top bars",dt:"Top Ø (mm)",bottom:"Bottom bars",db:"Bottom Ø (mm)",numC:"Bars / col. face",dc:"Column Ø (mm)",cover:"Cover (mm)",dia:"Link Ø (mm)",pitch:"Links (mm)",jointPitch:"Joint links (mm)"}
};
for(const [group,obj] of Object.entries(spec)) for(const [key,title] of Object.entries(obj))
  $(group).insertAdjacentHTML("beforeend",'<label>'+title+'<input type="number" required step="any" id="'+key+'"></label>');
function materialInputs(){
  const steel=$("law").value==="steel";
  for(const k of ["steel","concrete","bars"]){
    $(k).hidden=k==="steel"?!steel:steel;
    for(const input of $(k).querySelectorAll("input")) input.disabled=$(k).hidden;
  }
}
function populate(p){
  for(const k of Object.keys(defaults)) $(k).value=k==="spans"?p.spans.join(", "):p[k];
  materialInputs();
}
function inputs(){
  const p={};
  for(const k of Object.keys(defaults)){
    const v=$(k).value;
    p[k]=k==="spans"?v.split(",").map(Number):k==="law"?v:$(k).disabled&&!v?defaults[k]:v===""?NaN:Number(v);
  }
  return validate(p);
}
function status(label,warn=false){
  $("status").textContent=label;$("status").className=warn?"warn":"";
}
function stop(){
  worker?.terminate();worker=null;$("run").textContent="Run analysis";
}
function invalidate(){
  stop();dirty=true;status(result?"Previous results":"Ready",true);
  $("csv").disabled=true;$("message").textContent="";
}
$("inputs").oninput=()=>{invalidate();materialInputs()};
$("inputs").onsubmit=e=>{e.preventDefault();if(worker){invalidate();return}run()};
$("reset").onclick=()=>{populate(defaults);run()};
function run(note=""){
  invalidate();
  let p;
  try{p=inputs()}catch(e){$("message").textContent=e.message;return}
  $("message").textContent=note;
  status("Solving…",true);
  $("run").textContent="Stop analysis";
  const code=engine+`
onmessage=({data})=>{
  try{postMessage({result:solve(data,progress=>postMessage({progress}))})}
  catch(e){postMessage({error:e.message})}
};`;
  const url=URL.createObjectURL(new Blob([code],{type:"text/javascript"}));
  worker=new Worker(url);URL.revokeObjectURL(url);
  function failure(msg){
    stop();status(result?"Failed · Previous results":"Failed",true);$("message").textContent=msg;
  }
  worker.onerror=e=>failure(e.message||"Worker failed");
  worker.onmessage=({data})=>{
    if(data.error){failure(data.error);return}
    if(data.progress){status("Solved "+Math.round(data.progress.factor*100)+"%"+(result?" · Previous plot":""),true);return}
    stop();result=data.result;dirty=false;
    const partial=!!result.reason;
    status(partial?"Partial path":"Converged",partial);
    $("message").textContent=[note,result.reason].filter(Boolean).join(" ");
    $("case").textContent=p.spans.length+" bay"+(p.spans.length===1?"":"s")+" · "+p.levels+" storey"+(p.levels===1?"":"s")+" · "+$("law").selectedOptions[0].textContent;
    $("csv").disabled=false;
    const old=$("field").value;
    $("field").replaceChildren();
    for(const [key,[label,unit]] of Object.entries(fields)) {
      if(p.law==="steel"?["compression","width","peakStrain"].includes(key):key==="vm") continue;
      $("field").add(new Option(label+" ("+unit+")",key));
    }
    if([...$("field").options].some(o=>o.value===old)) $("field").value=old;
    $("slider").max=result.steps.length-1;
    selected=-1;show(result.steps.length-1);
  };
  worker.postMessage(p);
}

const fields={tau:["Shear stress","MPa"],ux:["Horizontal displacement","mm"],uy:["Vertical displacement","mm"],
  width:["Crack width","mm"],compression:["Concrete compression","MPa"],ratio:["Steel stress / yield","%"],
  peakStrain:["Compression strain / peak","%"],vm:["von Mises stress","MPa"],sx:["Normal stress X","MPa"],sy:["Normal stress Y","MPa"]};
const fmt=(v,n=2)=>Number(v.toFixed(n)).toLocaleString("en-US",{maximumFractionDigits:n});
const peak=(values,key)=>values.reduce((i,v,j)=>Math.abs(v[key])>Math.abs(values[i][key])?j:i,0);
const table=rows=>"<dl>"+rows.map(([k,v])=>"<dt>"+k+"</dt><dd>"+v+"</dd>").join("")+"</dl>";
function show(i){
  if(!result) return;
  const {steps,p,grids}=result;
  stage=Math.max(0,Math.min(steps.length-1,i));
  const s=steps[stage],V=s.values,steel=p.law==="steel";
  const warnings=[];
  if(V.some(v=>v.ratio>=1-1e-10)) warnings.push(steel?"Yield stress reached or exceeded. Results remain elastic.":"A bar layer reached yield.");
  if(!steel&&V.some(v=>v.peakStrain>=1)) warnings.push("Concrete reached its peak compression strain.");
  $("limits").hidden=!warnings.length;
  $("limits").textContent=warnings.join(" ");
  $("slider").value=stage;
  $("stage").textContent=stage?"Lateral load · "+fmt(s.factor*100)+"%":"Gravity only";
  $("step").textContent="Step "+stage+" / "+(steps.length-1);
  $("prev").disabled=!stage;$("next").disabled=stage===steps.length-1;
  const stats=[["Roof shift",fmt(s.roof,3),"mm"],["Base shear",fmt(p.shear*s.factor),"kN"],
    steel?["Peak von Mises",fmt(V[peak(V,"vm")].vm),"MPa"]:["Max. crack width",fmt(V[peak(V,"width")].width,4),"mm"],
    ["Peak steel / yield",fmt(V[peak(V,"ratio")].ratio*100,1),"%"]];
  $("stats").innerHTML=stats.map(([k,v,u])=>"<div>"+k+"<b>"+v+" <em>"+u+"</em></b></div>").join("");
  $("diagnostics").innerHTML=table([["Relative residual",s.error.toExponential(2)],["V-cycles this step",s.cycles],
    ["Grid levels",grids.length],["Finest grid",fmt(V.length)+" cells"],
    ["Reaction X",fmt(s.baseX)+" kN"],["Reaction Y",fmt(s.baseY)+" kN"]]);
  chart();draw();
}
function chart(){
  const {steps,p}=result;
  const X=steps.map(s=>s.roof),Y=steps.map(s=>s.factor*p.shear);
  const left=Math.min(0,...X),low=Math.min(0,...Y);
  const right=Math.max(0,...X)===left?left+1:Math.max(0,...X);
  const high=Math.max(0,...Y)===low?low+1:Math.max(0,...Y);
  const x=v=>43+170*(v-left)/(right-left),y=v=>110-84*(v-low)/(high-low);
  let svg='<svg viewBox="0 0 232 143" role="img" aria-label="Roof shift in mm versus applied shear in kN"><text x="5" y="12">kN</text><text x="114" y="139">mm</text>';
  for(const f of [0,.5,1]){
    const a=left+f*(right-left),b=low+f*(high-low);
    svg+='<path stroke="#dbe3ec" d="M43 '+y(b)+'h170"/><text x="37" y="'+(y(b)+4)+'" text-anchor="end">'+fmt(b,1)+'</text><text x="'+x(a)+'" y="126" text-anchor="middle">'+fmt(a,2)+'</text>';
  }
  svg+='<polyline points="'+steps.map((s,i)=>x(X[i])+","+y(Y[i])).join(" ")+'" fill="none" stroke="#1668cd" stroke-width="2"/>';
  steps.forEach((s,i)=>{svg+='<circle style="cursor:pointer" data-stage="'+i+'" cx="'+x(X[i])+'" cy="'+y(Y[i])+'" r="'+(i===stage?5:2.5)+'" fill="'+(i===stage?"#f07928":"#1668cd")+'"/>'});
  $("curve").innerHTML=svg+"</svg>";
}
$("curve").onclick=e=>{if(e.target.dataset.stage)show(+e.target.dataset.stage)};
function inspect(i){
  const c=result.cells[i],s=result.steps[stage].values[i];
  const rows=[["σx / σy (MPa)",fmt(s.sx)+" / "+fmt(s.sy)],["Shear",fmt(s.tau,3)+" MPa"],
    ["εx / εy (µε)",fmt(s.ex*1e6,1)+" / "+fmt(s.ey*1e6,1)],["γxy (µε)",fmt(s.gamma*1e6,1)],
    ["Ux / Uy (mm)",fmt(s.ux,3)+" / "+fmt(s.uy,3)]];
  if(result.p.law==="steel") rows.push(["von Mises",fmt(s.vm)+" MPa"]);
  else rows.push(["ρx / ρy (%)",fmt(100*c.rx,3)+" / "+fmt(100*c.ry,3)],["Bar X / Y (MPa)",[s.barX,s.barY].map(v=>v==null?"–":fmt(v,1)).join(" / ")],["Crack width",fmt(s.width,5)+" mm"]);
  $("probe").innerHTML="<strong>L"+c.floor+" · "+c.kind+" "+(c.line+1)+" · #"+(i+1)+"</strong>"+table(rows);
}
function colour(t,colors){
  const u=Math.min(1,Math.max(0,t))*(colors.length-1), i=Math.min(Math.floor(u),colors.length-2);
  return "rgb("+colors[i].map((a,j)=>Math.round(a+(colors[i+1][j]-a)*(u-i))).join(",")+")";
}
function draw(){
  if(!result) return;
  const {p,cells,nodes,steps}=result,s=steps[stage],V=s.values,key=$("field").value;
  const pick=selected<0?peak(V,key):selected;
  inspect(pick);
  const canvas=$("frame"),W=canvas.clientWidth,H=canvas.clientHeight,ratio=devicePixelRatio||1;
  canvas.width=W*ratio;canvas.height=H*ratio;
  const ctx=canvas.getContext("2d");ctx.scale(ratio,ratio);
  const length=p.spans.reduce((a,b)=>a+b*1000,0),top=p.height*1000*p.levels+p.beam/2;
  const mag=s.u.reduce((m,x)=>Math.max(m,Math.abs(x)),0);
  const amp=$("warp").checked&&mag?Math.min(500,Math.min(top,length)*.05/mag):0;
  const scale=Math.min((W-110)/(length+p.column+2*mag*amp),(H-90)/(top+2*mag*amp));
  const X=x=>W/2+(x-length/2)*scale,Y=y=>H/2+(top/2-y)*scale;
  const points=nodes.map((n,i)=>[X(n.x+s.u[2*i]*amp),Y(n.y+s.u[2*i+1]*amp)]);
  const max=Math.abs(V[peak(V,key)][key]),min=V.some(d=>d[key]<0)?-max:0;
  const palette=min<0?[[20,59,137],[43,133,203],[149,211,235],[231,238,240],[255,203,139],[236,113,56],[169,36,38]]:
    [[208,231,245],[113,192,203],[29,152,170],[29,94,163],[33,41,105]];
  const mesh=$("mesh").checked;
  hits=[];
  cells.forEach((c,i)=>{
    const path=new Path2D();
    c.v.forEach(j=>path.lineTo(...points[j]));path.closePath();hits.push(path);
    ctx.fillStyle=colour(max?(V[i][key]-min)/(max-min):0,palette);
    ctx.fill(path);ctx.lineWidth=.7;ctx.strokeStyle=mesh?"#142f4b4d":ctx.fillStyle;ctx.stroke(path);
    if(key==="width"&&V[i].width>0){
      const [x,y]=points[c.v[0]],[a,b]=points[c.v[2]];
      const r=Math.min(a-x,y-b)*.5,dx=r*Math.sin(V[i].angle),dy=r*Math.cos(V[i].angle);
      ctx.beginPath();ctx.moveTo((x+a)/2-dx,(y+b)/2-dy);ctx.lineTo((x+a)/2+dx,(y+b)/2+dy);
      ctx.strokeStyle="white";ctx.lineWidth=1.2;ctx.stroke();
    }
  });
  ctx.strokeStyle="#11263a";ctx.lineWidth=2;ctx.stroke(hits[pick]);
  ctx.font="12px Segoe UI";ctx.textAlign="center";ctx.fillStyle="#55667a";
  function line(x,y,u,v,color="#75889c"){
    ctx.strokeStyle=color;ctx.lineWidth=1;ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(u,v);ctx.stroke();
  }
  let x=0;
  for(const span of [...p.spans,0]){
    const a=X(x-p.column/2),b=X(x+p.column/2),bottom=Y(0);
    line(a,bottom,b,bottom,"#193e64");
    for(let t=a+3;t<=b;t+=5) line(t,bottom,t-4,bottom+5);
    if(span){
      line(X(x),bottom+18,X(x+span*1000),bottom+18);
      for(const xx of [x,x+span*1000])line(X(xx),bottom+15,X(xx),bottom+21);
      ctx.fillText(span+" m",X(x+span*500),bottom+33);
    }
    x+=span*1000;
  }
  for(let i=1;i<=p.levels;i++){
    const y=Y(i*p.height*1000);
    const dir=Math.sign(p.shear), end=dir>0?X(-p.column/2)-6:X(length+p.column/2)+6;
    if(s.factor&&dir){
      line(end-dir*(10+23*i/p.levels),y,end,y,"#1664cb");
      for(const d of [-4,4]) line(end-dir*6,y+d,end,y,"#1664cb");
    }
    ctx.fillText("L"+i,dir>=0?X(length+p.column/2)+20:X(-p.column/2)-20,y+4);
  }
  if(amp) ctx.fillText("Deformation ×"+fmt(amp,1),W/2,18);
  const unit=fields[key][1],label=v=>fmt(v*(unit==="%"?100:1),key==="width"?5:3);
  $("legend").innerHTML='<div style="background:linear-gradient(90deg,'+(max?palette:[palette[0],palette[0]]).map(c=>"rgb("+c+")").join(",")+')"></div><div class="row"><span>'+label(min)+'</span><span>'+unit+'</span><span>'+label(max)+'</span></div>';
}
$("frame").onclick=e=>{
  const ctx=e.target.getContext("2d"),r=devicePixelRatio||1;
  const id=hits.findIndex(path=>ctx.isPointInPath(path,e.offsetX*r,e.offsetY*r));
  if(id>=0){selected=id;draw()}
};
$("peak").onclick=()=>{selected=-1;draw()};
$("field").onchange=$("peak").onclick;
$("mesh").onchange=$("warp").onchange=draw;
$("slider").oninput=e=>show(+e.target.value);
$("prev").onclick=()=>show(stage-1);
$("next").onclick=()=>show(stage+1);
new ResizeObserver(draw).observe($("plot"));
function download(name,data){
  const a=document.createElement("a");
  a.href=URL.createObjectURL(new Blob([data],{type:"text/plain;charset=utf-8"}));
  a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),2000);
}
$("open").onclick=()=>$("file").click();
$("file").onchange=async e=>{
  const file=e.target.files[0];if(!file)return;
  try{
    const data=JSON.parse(await file.text());
    populate(importProject(data));
    run(data.version===5?"Imported geometry, bars and manual loads. Using height loading, full input shear and "+$("law").selectedOptions[0].textContent+".":"");
  }catch(e){$("message").textContent=e.message}
  $("file").value="";
};
$("save").onclick=()=>{
  try{download("multigrid.json",JSON.stringify({format:"multigrid-1",inputs:inputs()},null,2))}
  catch(e){$("message").textContent=e.message}
};
$("csv").onclick=()=>{
  if(!result||dirty)return;
  const {p,steps,cells,nodes}=result,s=steps[stage];
  const rows=["stage,factor,shear_kN,roof_mm,reaction_x_kN,reaction_y_kN,moment_error_kNm,residual,v_cycles,max_crack_mm,max_steel_ratio"];
  steps.forEach((r,i)=>rows.push([i,r.factor,r.factor*p.shear,r.roof,r.baseX,r.baseY,r.momentError,r.error,r.cycles,r.values[peak(r.values,"width")].width,r.values[peak(r.values,"ratio")].ratio].join(",")));
  rows.push("","stage,cell,kind,floor,line,x_mm,y_mm,rho_x,rho_y,ux_mm,uy_mm,sx_MPa,sy_MPa,tau_MPa,ex,ey,gamma,bar_x_MPa,bar_y_MPa,crack_mm,steel_ratio,vm_steel_MPa,concrete_compression_MPa,compression_strain_ratio");
  cells.forEach((c,i)=>{
    const d=s.values[i],a=nodes[c.v[0]],b=nodes[c.v[2]];
    rows.push([stage,i+1,c.kind,c.floor,c.line+1,(a.x+b.x)/2,(a.y+b.y)/2,c.rx,c.ry,d.ux,d.uy,d.sx,d.sy,d.tau,d.ex,d.ey,d.gamma,d.barX,d.barY,d.width,d.ratio,p.law==="steel"?d.vm:null,d.compression,d.peakStrain].join(","));
  });
  download("frame-step-"+stage+".csv",rows.join("\r\n"));
};
$("help").onclick=()=>$("method").showModal();
$("license").onclick=()=>download("MembCheck-license.txt",/*LICENSE*/);
$("source").onclick=()=>download("materials.js",engine.slice(0,engine.indexOf('"use strict";',20)));
populate(defaults);run();
