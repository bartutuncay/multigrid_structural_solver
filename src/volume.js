"use strict";
const canvas=$("map"),ctx=canvas.getContext("2d");
let yaw=.64,elevation=.47,zoom=1,pan=[0,0],hits=[],drag=null,queued=false;
const corners=Array.from({length:8},(_,i)=>[i&1,(i>>1)&1,i>>2]);
const faces=[[0,2,6,4],[1,3,7,5],[0,1,5,4],[2,3,7,6],[0,1,3,2],[4,5,7,6]];
const palette=[[29,52,137],[28,108,199],[20,174,185],[109,211,152],[246,229,102],[243,132,43],[178,32,50]];
const diverging=[[28,58,150],[31,130,201],[129,207,235],[236,241,237],[255,200,128],[229,90,42],[157,19,48]];
function ramp(v,scale){
  const a=Math.min(1,Math.max(0,v))*(scale.length-1),j=Math.min(Math.floor(a),scale.length-2);
  return scale[j].map((x,k)=>x+(scale[j+1][k]-x)*(a-j));
}
const rgb=(a,m=1)=>"rgb("+a.map(v=>Math.round(v*m)).join(",")+")";
function section(){
  const axis=$("cut").value;
  const n=axis?p["n"+axis]*(result?p.depth:1):1;
  $("slider").disabled=!axis;$("slider").max=n;$("slider").value=Math.ceil(n/2);
  selected=-1;
}
function view(name){
  if(name==="iso"){yaw=.64;elevation=.47}
  if(name==="front"){yaw=0;elevation=0}
  if(name==="top"){yaw=0;elevation=Math.PI/2}
  if(name==="side"){yaw=Math.PI/2;elevation=0}
  pan=[0,0];zoom=1;
}
function paint(){
  if(!queued){queued=true;requestAnimationFrame(()=>{queued=false;draw()})}
}
function draw(){
  const W=canvas.clientWidth,H=canvas.clientHeight,dpr=devicePixelRatio||1;
  if(W<80||H<80)return;
  canvas.width=W*dpr;canvas.height=H*dpr;ctx.scale(dpr,dpr);
  ctx.font="12px Segoe UI";ctx.textAlign="center";ctx.lineJoin="round";
  const ca=Math.cos(yaw),sa=Math.sin(yaw),ce=Math.cos(elevation),se=Math.sin(elevation);
  const camera=[sa*ce,-ca*ce,se],right=[ca,sa,0],up=[-sa*se,ca*se,ce];
  const dims=[p.nx,p.ny,p.nz];
  const span=a=>a.reduce((s,v,j)=>s+Math.abs(v)*dims[j],0);
  const size=zoom*Math.min((W-95)/span(right),(H-112)/span(up));
  function project(x,y,z){
    x-=p.nx/2;y-=p.ny/2;z-=p.nz/2;
    return [W/2+pan[0]+size*(ca*x+sa*y),H/2+pan[1]-size*(-sa*se*x+ca*se*y+ce*z),sa*ce*x-ca*ce*y+se*z];
  }
  function line(a,b,color,width=1){
    ctx.beginPath();ctx.moveTo(a[0],a[1]);ctx.lineTo(b[0],b[1]);ctx.strokeStyle=color;ctx.lineWidth=width;ctx.stroke();
  }
  function box(a,b,color){
    const pts=corners.map(c=>project(...c.map((v,i)=>v?b[i]:a[i])));
    for(let j=0;j<8;j++)for(const k of [1,2,4])if(!(j&k))line(pts[j],pts[j+k],color,1.4);
    return pts;
  }
  const cut=$("cut").value,limit=+$("slider").value;
  const n=result?p.depth:1,step=p.pitch/n;
  $("slice").textContent=cut?cut.toUpperCase()+" ≤ "+fmt(limit*step)+" mm":"";
  const amp=result&&$("warp").checked&&result.maxU?Math.min(5000,.065*p.pitch*Math.max(...dims)/result.maxU):0;
  $("coord").textContent=amp?"Deformation ×"+fmt(amp,1):"";
  const nodes=result?.nodes.map(({x,y,z},i)=>project((x+amp*result.u[i*3])/p.pitch,(y+amp*result.u[3*i+1])/p.pitch,(z+amp*result.u[3*i+2])/p.pitch));
  const cells=result?.cells||p.voxels.flatMap((region,i)=>region?[{region,x:i%p.nx,y:Math.floor(i/p.nx)%p.ny,z:Math.floor(i/(p.nx*p.ny))}]:[]);
  const field=$("field").value,mat=field==="material";
  const visible=c=>!cut||c[cut]<limit;
  const code=(x,y,z)=>x+1+(p.nx*n+2)*(y+1+(p.ny*n+2)*(z+1));
  const solid=new Set(),surface=[];
  let hi=0,neg=false,peak=-1,na=false;
  cells.forEach((c,i)=>{
    if(!visible(c))return;
    solid.add(code(c.x,c.y,c.z));
    const v=mat?0:fieldValue(i);
    if(v==null){na=true;return}
    if(v<0)neg=true;
    if(peak<0||Math.abs(v)>hi){peak=i;hi=Math.abs(v)}
  });
  if(field==="samples")hi=result.nq;
  if(field==="dt"||field==="dc"||field.endsWith("Fraction"))hi=100;
  if(!mat&&fields[field][1]==="flag")hi=1;
  const scale=neg?diverging:palette,lo=neg?-hi:0;
  const pick=selected<0?peak:selected;
  if(!cells.length||$("preview").checked)box([0,0,0],dims,"#92a6bd88");
  cells.forEach((c,i)=>{
    if(!visible(c))return;
    const pos=[c.x,c.y,c.z],v=mat?0:fieldValue(i);
    const base=mat?colors[c.region-1].slice(1).match(/../g).map(t=>parseInt(t,16)):
      v==null?[198,209,222]:ramp(hi?(v-lo)/(hi-lo):0,scale);
    for(let j=0;j<3;j++){
      if(Math.abs(camera[j])<1e-7)continue;
      const dir=camera[j]>0?1:-1;
      pos[j]+=dir;
      const hidden=solid.has(code(...pos));
      pos[j]-=dir;
      if(hidden)continue;
      const ids=faces[2*j+(dir>0?1:0)];
      const pts=ids.map(k=>nodes?nodes[c.v[k]]:project(...corners[k].map((d,a)=>pos[a]+d)));
      const depth=pts.reduce((s,q)=>s+q[2],0);
      surface.push({pts,depth,i,axis:j,tone:rgb(base,mat?[.77,.92,1][j]:[.88,.96,1][j])});
    }
  });
  surface.sort((a,b)=>a.depth-b.depth);
  hits=[];
  for(const f of surface){
    const path=new Path2D();
    f.pts.forEach(q=>path.lineTo(q[0],q[1]));path.closePath();
    hits.push([path,f.i]);
    ctx.fillStyle=f.tone;ctx.fill(path);
    ctx.strokeStyle=$("lines").checked||!result?"#16365350":f.tone;ctx.lineWidth=.8;ctx.stroke(path);
    if(field==="opening"&&result.values[f.i].opening>0){
      // Trace of the peak tensile plane on this exposed cell face.
      const normal=result.values[f.i].normal;
      const a=(f.axis+1)%3,b=(f.axis+2)%3;
      const dx=right[a]*normal[b]-right[b]*normal[a],dy=up[b]*normal[a]-up[a]*normal[b];
      const length=Math.hypot(normal[a],normal[b]);
      if(length>1e-6){
        const x=f.pts.reduce((s,v)=>s+v[0]/4,0),y=f.pts.reduce((s,v)=>s+v[1]/4,0);
        const radius=size*.42/(length*n);
        line([x-radius*dx,y-radius*dy],[x+radius*dx,y+radius*dy],"#fff",1.3);
      }
    }
    if(result&&f.i===pick){ctx.strokeStyle="#142738";ctx.lineWidth=1.6;ctx.stroke(path)}
  }
  if($("bc").checked){
    for(const c of p.supports){
      const pts=box(c.a,c.b,"#006457");
      for(const pt of pts){
        ctx.beginPath();ctx.arc(pt[0],pt[1],3.4,0,2*Math.PI);ctx.fillStyle="#00b695";ctx.fill();ctx.strokeStyle="#005749";ctx.stroke();
      }
    }
    const conditions=p.loads.slice();
    if(p.drive)conditions.push({...p.drive,f:keys.map(k=>p.drive.axis===k?p.drive.mm:0)});
    for(const c of conditions){
      const red=c.mm?"#923dca":"#d85413",norm=Math.hypot(...c.f);
      if(!norm)continue;
      const end=box(c.a,c.b,red);
      const starts=corners.map(v=>project(...v.map((b,i)=>(b?c.b[i]:c.a[i])-c.f[i]*32/(norm*size))));
      for(let j=0;j<8;j++){
        if(corners[j].some((v,i)=>v&&c.a[i]===c.b[i]))continue;
        const a=starts[j],b=end[j],alpha=Math.atan2(b[1]-a[1],b[0]-a[0]);
        if(Math.hypot(a[0]-b[0],a[1]-b[1])<4){
          ctx.fillStyle=red;ctx.fillText(a[2]>b[2]?"⊗":"⊙",b[0],b[1]);continue;
        }
        line(a,b,red,2.2);
        for(const s of [-.5,.5])line(b,[b[0]-8*Math.cos(alpha+s),b[1]-8*Math.sin(alpha+s)],red,2.2);
      }
    }
  }
  if($("preview").checked){
    const [a,b]=endpoints();
    if([...a,...b].every(Number.isFinite)){
      ctx.setLineDash([5,3]);const pts=box(a,b,"#b21d92");ctx.setLineDash([]);
      for(const q of pts){ctx.fillStyle="#b21d92";ctx.fillRect(q[0]-2.5,q[1]-2.5,5,5)}
    }
  }
  for(let i=0;i<3;i++){
    const origin=[46,H-58],col=["#c34337","#06836e","#174ac5"][i];
    line(origin,[46+right[i]*25,H-58-up[i]*25],col,2);
    ctx.fillStyle=col;ctx.fillText(keys[i].toUpperCase(),46+right[i]*35,H-54-up[i]*35);
  }
  if(mat){
    $("scale").innerHTML=p.materials.map((m,i)=>'<span class="key"><i style="background:'+colors[i]+'"></i>'+(i+1)+" · "+title(m)+"</span>").join("");
  }else{
    const stops=hi?scale:[scale[0],scale[0]];
    $("scale").innerHTML='<div class="bar" style="background:linear-gradient(90deg,'+stops.map(v=>rgb(v)).join(",")+')"></div><div class="row"><span>'+fmt(lo,5)+'</span><span>'+fields[field][1]+(na?" · grey = N/A":"")+'</span><span>'+fmt(hi,5)+'</span></div>';
  }
  if(result)inspect(pick);
}
canvas.onpointerdown=e=>{
  if(e.button!==0)return;
  canvas.setPointerCapture(e.pointerId);
  drag={x:e.clientX,y:e.clientY,yaw,elevation,pan,shift:e.shiftKey};
};
canvas.onpointermove=e=>{
  if(!drag)return;
  const x=e.clientX-drag.x,y=e.clientY-drag.y;
  if(drag.shift)pan=[drag.pan[0]+x,drag.pan[1]+y];
  else {yaw=drag.yaw+x*.009;elevation=Math.max(-Math.PI/2,Math.min(Math.PI/2,drag.elevation+y*.009))}
  paint();
};
canvas.onpointerup=e=>{
  if(drag&&Math.hypot(e.clientX-drag.x,e.clientY-drag.y)<4&&result){
    const d=devicePixelRatio||1;
    for(let k=hits.length-1;k>=0;k--)if(ctx.isPointInPath(hits[k][0],e.offsetX*d,e.offsetY*d)){
      selected=hits[k][1];paint();break;
    }
  }
  drag=null;
};
canvas.onpointercancel=()=>{drag=null};
canvas.addEventListener("wheel",e=>{
  e.preventDefault();zoom=Math.max(.25,Math.min(6,zoom*Math.exp(-.001*e.deltaY)));paint();
},{passive:false});
for(const b of document.querySelectorAll("[data-view]"))b.onclick=()=>{view(b.dataset.view);draw()};
$("fit").onclick=()=>{view();draw()};
$("cut").onchange=()=>{section();draw()};
$("slider").oninput=()=>{selected=-1;paint()};
$("lines").onchange=$("warp").onchange=$("bc").onchange=paint;
$("field").onchange=$("peak").onclick=()=>{selected=-1;draw()};
new ResizeObserver(paint).observe($("plot"));
resetBox();sync();solve();
