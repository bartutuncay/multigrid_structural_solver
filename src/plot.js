function ramp(t,colors){
  const z=Math.max(0,Math.min(1,t))*(colors.length-1),i=Math.min(colors.length-2,Math.floor(z));
  return "rgb("+colors[i].map((x,j)=>Math.round(x+(colors[i+1][j]-x)*(z-i))).join(",")+")";
}
function draw(){
  const ctx=canvas.getContext("2d"),w=canvas.clientWidth,h=canvas.clientHeight,dpr=devicePixelRatio||1;
  if(w<100||h<100)return;
  canvas.width=w*dpr;canvas.height=h*dpr;ctx.scale(dpr,dpr);
  const step=result?.steps[stage],key=$("field").value,material=key==="material";
  const s=Math.min((w-100)/p.nx,(h-108)/p.ny),x=(w-s*p.nx)/2,y=(h+s*p.ny)/2;
  const X=i=>x+i*s,Y=j=>y-j*s,hits=[];
  projection={s,x,y,hits};
  const warp=step?.maxU&&$("warp").checked?Math.min(1000,.055*p.pitch*Math.min(p.nx,p.ny)/step.maxU):0;
  const line=(a,b,c,d,stroke,width=1)=>{
    ctx.beginPath();ctx.moveTo(a,b);ctx.lineTo(c,d);ctx.strokeStyle=stroke;ctx.lineWidth=width;ctx.stroke();
  };
  const text=(v,a,b,col="#526b84")=>{ctx.fillStyle=col;ctx.fillText(v,a,b)};
  ctx.font="12px Segoe UI";ctx.textAlign="center";
  if(material||tool!=="inspect"){
    for(let i=0;i<=p.nx;i++)line(X(i),y,X(i),Y(p.ny),"#cfd9e6");
    for(let j=0;j<=p.ny;j++)line(x,Y(j),X(p.nx),Y(j),"#cfd9e6");
  }
  let peak=0,max=0,lo=0;
  if(step){
    for(let i=0;i<result.cells.length;i++){
      const v=value(i);
      if(Math.abs(v)>max){max=Math.abs(v);peak=i}
      if(v<0)lo=-1;
    }
    lo*=max;
  }
  const palette=lo<0?[[25,53,137],[36,130,198],[121,202,228],[238,242,235],[255,199,117],[231,92,43],[147,21,47]]:
    [[33,50,129],[26,106,189],[26,168,179],[120,207,143],[250,226,100],[244,145,52],[186,40,41]];
  if(!step){
    p.tiles.forEach((id,i)=>{
      if(!id)return;
      ctx.fillStyle=swatches[id-1];ctx.fillRect(X(i%p.nx)+.5,Y(1+Math.floor(i/p.nx))+.5,s-1,s-1);
    });
  }else{
    const points=result.nodes.map((v,i)=>[X((v.x+warp*step.u[2*i])/p.pitch),Y((v.y+warp*step.u[2*i+1])/p.pitch)]);
    const pick=selected>=0?selected:peak;
    result.cells.forEach((c,i)=>{
      const path=new Path2D();c.v.forEach(id=>path.lineTo(...points[id]));path.closePath();hits.push(path);
      const v=value(i);
      ctx.fillStyle=material?swatches[c.region-1]:v==null?"#d5dce4":ramp(max?(v-lo)/(max-lo):0,palette);
      ctx.fill(path);ctx.strokeStyle=$("lines").checked?"#172f4b4a":ctx.fillStyle;ctx.lineWidth=.65;ctx.stroke(path);
      if(key==="width"&&v>0){
        const [a,b]=points[c.v[0]],[u,vv]=points[c.v[2]],angle=step.values[i].angle;
        const r=.45*s/p.depth,dx=r*Math.sin(angle),dy=r*Math.cos(angle);
        line((a+u)/2-dx,(b+vv)/2-dy,(a+u)/2+dx,(b+vv)/2+dy,"#fff",1.3);
      }
    });
    if(tool==="inspect"){
      ctx.lineWidth=3;ctx.strokeStyle="#fff";ctx.stroke(hits[pick]);
      ctx.lineWidth=1.6;ctx.strokeStyle="#13233c";ctx.stroke(hits[pick]);probe(pick);
    }
  }
  if(material){
    $("scale").innerHTML=p.materials.map((m,i)=>'<span class="key"><i style="background:'+swatches[i]+'"></i>'+(i+1)+" · "+name(m)+"</span>").join("");
    if(!warp) {
      for(let i=0;i<=p.nx;i++)line(X(i),y,X(i),Y(p.ny),"#ebf3fb70");
      for(let j=0;j<=p.ny;j++)line(x,Y(j),X(p.nx),Y(j),"#ebf3fb70");
    }
  }else{
    const stops=max?palette:[palette[0],palette[0]];
    $("scale").innerHTML='<div class="bar" style="background:linear-gradient(90deg,'+stops.map(v=>"rgb("+v+")").join(",")+')"></div><div class="row"><span>'+fmt(lo,4)+'</span><span>'+fields[key][1]+(step.values.some((_,i)=>value(i)==null)?" · grey = N/A":"")+'</span><span>'+fmt(max,4)+'</span></div>';
  }
  const dim="#8da0b4";
  line(x,y+23,X(p.nx),y+23,dim);
  for(const i of [0,p.nx])line(X(i),y+19,X(i),y+27,dim);
  text(fmt(p.nx*p.pitch)+" mm",w/2,y+38);
  ctx.save();ctx.translate(x-20,h/2);ctx.rotate(-Math.PI/2);
  text(fmt(p.ny*p.pitch)+" mm",0,0);ctx.restore();
  if(warp)text("Deformation ×"+fmt(warp,1),w/2,14);
  for(const {a,b,axis} of p.supports){
    const color="#006651",dx=b[0]-a[0],dy=b[1]-a[1],len=Math.abs(dx)+Math.abs(dy);
    line(X(a[0]),Y(a[1]),X(b[0]),Y(b[1]),color,3);
    const n=Math.min(len,14);
    for(let i=0;i<=n;i++){
      const cx=X(a[0]+dx*i/(n||1)),cy=Y(a[1]+dy*i/(n||1));
      ctx.fillStyle=color;ctx.beginPath();ctx.arc(cx,cy,3,0,Math.PI*2);ctx.fill();
      if(axis.includes("y"))line(cx,cy,cx,cy+8,color,2);
      if(axis.includes("x"))line(cx,cy,cx-8,cy,color,2);
    }
  }
  for(const {a,b,fx,fy} of p.loads){
    const mag=Math.hypot(fx,fy)||1,ux=fx/mag,uy=-fy/mag;
    const n=Math.min(10,Math.abs(a[0]-b[0])+Math.abs(a[1]-b[1])),color="#dd5718";
    for(let i=0;i<=n;i++){
      const cx=X(a[0]+(b[0]-a[0])*i/(n||1)),cy=Y(a[1]+(b[1]-a[1])*i/(n||1));
      line(cx-ux*26,cy-uy*26,cx,cy,color,2);
      for(const sign of [-1,1])line(cx-ux*7+sign*uy*3.5,cy-uy*7-sign*ux*3.5,cx,cy,color,2);
    }
    line(X(a[0])-ux*26,Y(a[1])-uy*26,X(b[0])-ux*26,Y(b[1])-uy*26,color);
  }
  if(drag){
    const [i,j]=drag.a,[a,b]=drag.b;
    if(tool==="load"||tool==="support"){
      line(X(i),Y(j),X(a),Y(b),"#164fc9",4);ctx.fillStyle="#164fc9";ctx.fillRect(X(a)-4,Y(b)-4,8,8);
    }else{
      ctx.fillStyle=tool==="erase"?"#ea633377":"#2158d477";
      ctx.fillRect(X(Math.min(i,a)),Y(Math.max(j,b)+1),(Math.abs(i-a)+1)*s,(Math.abs(j-b)+1)*s);
    }
  }
}

function download(name,data){
  const a=document.createElement("a");
  a.href=URL.createObjectURL(new Blob([data],{type:"text/plain;charset=utf-8"}));
  a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),2000);
}
$("open").onclick=()=>$("file").click();
$("file").onchange=async e=>{
  const file=e.target.files[0];if(!file)return;
  try{const q=checkDomain(JSON.parse(await file.text()));replace(q);choose("inspect")}
  catch(e){alertText(e.message)}
  e.target.value="";
};
$("save").onclick=()=>download("domain.json",JSON.stringify(p,null,2));
$("export").onclick=()=>{
  const s=result.steps[stage],rows=["stage,factor,max_u_mm,reaction_x_kN,reaction_y_kN,moment_error_kNm,residual,cycles"];
  result.steps.forEach((v,i)=>rows.push([i,v.factor,v.maxU,v.baseX,v.baseY,v.momentError,v.error,v.cycles].join(",")));
  rows.push("","stage,cell,material,x_mm,y_mm,ux_mm,uy_mm,sx_MPa,sy_MPa,tau_MPa,ex,ey,gamma,bar_x_MPa,bar_y_MPa,crack_mm,steel_ratio,vm_steel_MPa,concrete_compression_MPa,compression_strain_ratio");
  result.cells.forEach(({region,v},i)=>{
    const d=s.values[i],a=result.nodes[v[0]],b=result.nodes[v[2]];
    rows.push([stage,i+1,region,(a.x+b.x)/2,(a.y+b.y)/2,d.ux,d.uy,d.sx,d.sy,d.tau,d.ex,d.ey,d.gamma,d.barX,d.barY,d.width,d.ratio,d.width==null?d.vm:null,d.compression,d.peakStrain].join(","));
  });
  const reactions=new Map(s.reactions.map(v=>[v.node,v]));
  rows.push("","stage,node,x_mm,y_mm,ux_mm,uy_mm,fx_kN,fy_kN,locked_x,locked_y,rx_kN,ry_kN");
  result.nodes.forEach((v,i)=>{
    const r=reactions.get(i);
    rows.push([stage,i+1,v.x,v.y,s.u[2*i],s.u[2*i+1],(v.lateral||0)*s.factor/1000,(v.vertical||0)*s.factor/1000,+v.lockX,+v.lockY,r?.x,r?.y].join(","));
  });
  download("domain-step-"+stage+".csv",rows.join("\r\n"));
};
$("help").onclick=()=>$("method").showModal();
$("license").onclick=()=>download("MembCheck-license.txt",/*LICENSE*/);
$("source").onclick=()=>download("materials.js",engine.slice(0,engine.indexOf("function grid(")));
new ResizeObserver(draw).observe($("plot"));
sync();solve();
