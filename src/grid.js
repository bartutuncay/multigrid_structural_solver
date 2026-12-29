"use strict";

const defaults = {
  spans:[5.5,5.5], levels:3, height:3.2, column:600, beam:550, width:600,
  weight:600, shear:210, depth:4, steps:8, law:"mcft1987",
  E:32, fc:30, fct:2.9, fy:500, cover:35, top:4, bottom:4, numC:6,
  dt:20, db:20, dc:25, dia:10, pitch:100, jointPitch:80,
  spacingX:150, spacingY:150, aggregate:19, bond:100,
  steelE:200, steelYield:355, nu:0.3
};

function validate(input) {
  const p={...defaults,...input};
  if(!["mcft1987","mcft2014","steel"].includes(p.law)) throw Error("Unknown material");
  for(const key of Object.keys(defaults)) {
    if(["spans","law"].includes(key)) continue;
    const x=p[key];
    if(!Number.isFinite(x) || Math.abs(x)>1e6 ||
        (key!=="shear" && (["aggregate","weight","fct","cover","nu"].includes(key)?x<0:x<=0)))
      throw Error("Invalid input for "+key);
  }
  if(!Array.isArray(p.spans)||!p.spans.length||p.spans.length>4||
    !p.spans.every(s=>Number.isFinite(s)&&s*1000>p.column&&s<=30))
    throw Error("Enter 1–4 spans in metres, each wider than the column and at most 30 m.");
  for(const k of ["top","bottom","numC","levels","steps"])
    if(!Number.isInteger(p[k])) throw Error("Expected a whole number for "+k);
  if(Math.min(p.beam,p.column,p.width)<1||p.height*1000<=p.beam||p.height>12||p.levels>8||p.steps>60||p.nu>=0.5||
    ![2,4,8,16].includes(p.depth)) throw Error("Check storey height, levels, steps, grid or Poisson ratio.");
  if(p.law!=="steel") {
    for(const [n,d,h] of [[p.top,p.dt,p.beam],[p.bottom,p.db,p.beam],[p.numC,p.dc,p.column]]) {
      const band=2*(p.cover+p.dia)+d;
      if(2*band>h||p.width<band+(n-1)*d) throw Error("Bars do not fit the section. Check cover, diameters and counts.");
    }
  }
  return p;
}

function importProject(data) {
  if(data.version===5 && data.p) {
    const q=data.p;
    if(q.system!=="single"||q.source!=="manual"||q.legacyB||q.legacyC)
      throw Error("ConcreteFrame import requires a single frame, manual base shear and bar counts.");
    const p={...defaults};
    for(const k of "levels height column beam width weight shear E fc fct fy cover top bottom numC dt db dc dia pitch jointPitch".split(" ")) p[k]=q[k];
    if(!Number.isInteger(q.bays)||q.bays<1||q.bays>4) throw Error("Invalid number of bays.");
    p.spans=[q.left,q.right,q.x3,q.x4].slice(0,q.bays);
    if(["mcft1987","mcft2014"].includes(data.coupled)) p.law=data.coupled;
    if(data.panel) Object.assign(p,{spacingX:data.panel.x,spacingY:data.panel.y,aggregate:data.panel.aggregate,bond:data.panel.bond});
    return validate(p);
  }
  if(data.format!=="multigrid-1" || !data.inputs) throw Error("Choose a Multigrid or ConcreteFrame v5 project.");
  return validate(data.inputs);
}

// All geometry downstream is in mm. Each block has a fixed coarse grid,
// so refinement preserves joint faces, column centres and clear spans.
function geometry(p) {
  const blocks=[], xs=[0], H=p.height*1000, b=p.beam, c=p.column;
  for(const span of p.spans) xs.push(xs.at(-1)+1000*span);
  const length=xs.at(-1);
  const divisions=(w,h)=>Math.max(1,Math.round(w/h));
  const add=(kind,x,y,w,h,nx,ny,floor,line,share=0)=>{
    if(Math.max(w/nx,h/ny)>4*Math.min(w/nx,h/ny)) throw Error("Extreme cell aspect ratio. Revise member dimensions.");
    blocks.push({kind,x,y,w,h,nx,ny,floor,line,share});
  };
  for(let i=1;i<=p.levels;i++) {
    const y=i*H-b/2, h=H-(i===1?b/2:b);
    xs.forEach((x,j)=>{
      const share=((p.spans[j-1]||0)+(p.spans[j]||0))*500/length;
      add("joint",x-c/2,y,c,b,1,1,i,j,share);
      add("column",x-c/2,y-h,c,h,1,divisions(h,c),i,j);
      if(j<p.spans.length) {
        const w=xs[j+1]-x-c;
        add("beam",x+c/2,y,w,b,divisions(w,b),1,i,j);
      }
    });
  }
  const count=blocks.reduce((s,b)=>s+b.nx*b.ny,0);
  if(count*p.depth**2>50000||count>1000||count*p.depth**2*(p.steps+1)>600000)
    throw Error("Grid or history too large. Reduce resolution, levels or steps.");
  return {blocks,xs,H};
}

function ratios(p,kind,i,j,n,dx,dy) {
  if(p.law==="steel") return [0,0];
  const area=(d,count)=>Math.PI*d*d*count/4;
  const band=(d,count,index,size)=>{
    const width=2*(p.cover+p.dia)+d;
    const part=Math.max(0,Math.min(1,(width-index*size)/size));
    return part*area(d,count)/(p.width*width);
  };
  let x=0,y=0;
  if(kind!=="column") x=band(p.dt,p.top,n-1-j,dy)+band(p.db,p.bottom,j,dy);
  if(kind!=="beam") y=band(p.dc,p.numC,i,dx)+band(p.dc,p.numC,n-1-i,dx);
  const link=area(p.dia,2)/(p.width*(kind==="joint"?p.jointPitch:p.pitch));
  if(kind==="beam") y+=link;
  else x+=link;
  return [x,y];
}

function hierarchy(p) {
  const geo=geometry(p), levels=[];
  geo.ratios=ratios;
  geo.vertex=(x,y)=>({fixed:Math.abs(y)<1e-7,roof:Math.abs(y-geo.H*p.levels-p.beam/2)<1e-7});
  geo.load=(b,n,v,nodes)=>{
    if(b.kind!=="joint") return;
    for(const a of v) {
      const node=nodes[a], fraction=b.share/(4*n*n);
      node.gravity=(node.gravity||0)-1000*p.weight*fraction;
      node.lateral=(node.lateral||0)+1000*p.shear*fraction*2*b.floor/(p.levels*(p.levels+1));
    }
  };
  for(let n=1;n<=p.depth;n*=2) levels.unshift(grid(p,geo,n,levels[0]));
  return levels;
}

function solve(input,progress=()=>{}) {
  const p=validate(input);
  const result=equilibrate(p,hierarchy(p),progress);
  const roof=result.nodes.flatMap((n,i)=>n.roof?[i]:[]);
  const shift=s=>roof.reduce((a,i)=>a+s.u[2*i],0)/roof.length;
  const ref=shift(result.steps[0]);
  for(const s of result.steps) s.roof=shift(s)-ref;
  return result;
}
