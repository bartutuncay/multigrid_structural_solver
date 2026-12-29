"use strict";

// Distances are in mm. Tile index increases rightwards, then upwards.
// A tile stores 0 for void or a one-based index into materials.
function example(name="wall"){
  const rc={law:"mcft1987",thickness:220,E:32,fc:32,fct:2.6,fy:500,
    rhoX:0.8,rhoY:1.2,spacingX:150,spacingY:150,aggregate:19,bond:100};
  const steel={law:"steel",thickness:25,steelE:200,nu:0.3,steelYield:355};
  const materials=[rc,steel,{...rc,rhoX:2,rhoY:2}];
  const p={format:"multigrid-domain-1",nx:20,ny:14,pitch:200,depth:2,steps:4,
    materials,supports:[],loads:[]};
  const support=(a,b,axis="xy")=>p.supports.push({a,b,axis});
  const load=(a,b,fx,fy)=>p.loads.push({a,b,fx,fy});
  let fill;
  if(name==="wall"){
    fill=(x,y)=>x>=6&&x<13&&y>=3&&y<10?0:x<2||x>=18?3:1;
    support([0,0],[20,0]);load([0,14],[20,14],350,-500);
  }else if(name==="bracket"){
    Object.assign(p,{pitch:40,steps:1,depth:4});
    fill=(x,y)=>x<4||y>=10||x<=y-1?2:0;
    support([0,0],[0,14]);load([17,14],[20,14],0,-28);
  }else if(name==="plate"){
    Object.assign(p,{pitch:25,steps:1,depth:4,nx:24,ny:12});
    fill=(x,y)=>Math.hypot(x-11.5,y-5.5)<2.8?0:2;
    support([0,0],[0,12],"x");support([0,6],[0,6],"y");
    load([24,0],[24,12],480,0);
  }else if(name==="beam"){
    Object.assign(p,{nx:24,ny:8,pitch:200});
    materials[1].thickness=200;
    fill=(x,y)=>y===7&&x>=10&&x<14?2:y<2?3:1;
    support([1,0],[3,0]);support([21,0],[23,0],"y");
    load([10,8],[14,8],0,-480);
  }else if(name==="blank") fill=()=>0;
  else throw Error("Unknown example.");
  p.tiles=Array.from({length:p.nx*p.ny},(_,i)=>fill(i%p.nx,Math.floor(i/p.nx)));
  return p;
}

function checkDomain(p) {
  const check=(ok,msg)=>{if(!ok) throw Error(msg)};
  const int=(v,min,max)=>Number.isInteger(v)&&v>=min&&v<=max;
  check(p?.format==="multigrid-domain-1","Open a Multigrid domain JSON. Use the frame app for frame files.");
  check(int(p.nx,1,64)&&int(p.ny,1,64)&&Number.isFinite(p.pitch)&&p.pitch>=.1&&p.pitch<=100000,
    "Use 1–64 tiles per axis and a tile size of 0.1 to 100,000 mm.");
  check([2,4,8,16].includes(p.depth)&&int(p.steps,1,60),"Choose a refinement of 2, 4, 8 or 16 and 1–60 steps.");
  check(Array.isArray(p.materials)&&int(p.materials.length,1,9),"Define 1–9 materials.");
  for(const m of p.materials){
    const steel=m.law==="steel";
    check(steel||["mcft1987","mcft2014"].includes(m.law),"Unsupported material.");
    for(const key of ["thickness",...(steel?["steelE","nu","steelYield"]:
        ["E","fc","fct","fy","rhoX","rhoY","spacingX","spacingY","aggregate","bond"])]){
      const v=m[key],zero=["nu","fct","rhoX","rhoY","aggregate"].includes(key);
      check(Number.isFinite(v)&&(zero?v>=0:v>0)&&v<=1e6,"Invalid material property "+key+".");
    }
    check(steel?m.nu<.5:Math.max(m.rhoX,m.rhoY)<100,"Check Poisson ratio or reinforcement percentages.");
  }
  check(Array.isArray(p.tiles)&&p.tiles.length===p.nx*p.ny&&p.tiles.every(m=>int(m,0,p.materials.length)),
    "Invalid tile array.");
  for(const list of [p.supports,p.loads]){
    check(Array.isArray(list)&&list.length<=500,"Invalid supports or forces.");
    for(const item of list){
      for(const v of [item.a,item.b])
        check(Array.isArray(v)&&v.length===2&&int(v[0],0,p.nx)&&int(v[1],0,p.ny),"A condition is outside the grid.");
      check(item.a[0]===item.b[0]||item.a[1]===item.b[1],"Use a horizontal or vertical segment.");
      if(list===p.supports) check(["x","y","xy"].includes(item.axis),"Unknown restraint.");
      else check([item.fx,item.fy].every(v=>Number.isFinite(v)&&Math.abs(v)<=1e7),"Enter finite forces in kN.");
    }
  }
  return p;
}

function domainGrids(p) {
  checkDomain(p);
  const {nx,tiles,pitch,depth}=p;
  const count=tiles.filter(Boolean).length;
  if(!count) throw Error("Draw a connected solid before solving.");
  if(count*depth**2>50000||count*depth**2*(p.steps+1)>600000)
    throw Error("Reduce refinement or steps. Limit 50,000 cells and 600,000 stored cell states.");
  // Reject disconnected bodies including lone corner contacts.
  const seen=new Set([tiles.findIndex(Boolean)]);
  for(const i of seen) for(const j of [i-nx,i+nx,i%nx?i-1:-1,i%nx<nx-1?i+1:-1])
    if(tiles[j]) seen.add(j);
  if(seen.size!==count) throw Error("Join all regions along edges. Detached tiles and corner-only links are unsupported.");
  const mats=p.materials.map(m=>{
    const steel=m.law==="steel",rx=steel?0:m.rhoX/100,ry=steel?0:m.rhoY/100;
    const mat={...material(m,rx,ry),yield:steel?m.steelYield:m.fy,thickness:m.thickness};
    return {mat,rx,ry};
  });
  const blocks=[];
  tiles.forEach((region,i)=>{
    if(region) blocks.push({region,x:i%nx*pitch,y:Math.floor(i/nx)*pitch,w:pitch,h:pitch,
      nx:1,ny:1,...mats[region-1]});
  });
  const levels=[];
  for(let n=1;n<=depth;n*=2){
    const g=grid(p,{blocks,spacing:pitch/n},n,levels[0]);
    const ids=new Map(g.nodes.map(({x,y},i)=>[[Math.round(n*x/pitch),Math.round(n*y/pitch)].join(),i]));
    function segment({a,b},fn){
      const dx=b[0]-a[0],dy=b[1]-a[1],N=n*(Math.abs(dx)+Math.abs(dy));
      for(let k=0;k<=N;k++){
        const id=ids.get([n*a[0]+Math.sign(dx)*k,n*a[1]+Math.sign(dy)*k].join());
        if(id===undefined) throw Error("A load or support crosses empty space. Move it onto the solid.");
        fn(id,N===0?1:(k===0||k===N ? .5 : 1)/N);
      }
    }
    const xRows=new Set(),yCols=new Set();
    for(const s of p.supports) segment(s,i=>{
      if(s.axis.includes("x")){g.locked[2*i]=1;xRows.add(g.nodes[i].y)}
      if(s.axis.includes("y")){g.locked[2*i+1]=1;yCols.add(g.nodes[i].x)}
    });
    if(!xRows.size||!yCols.size||xRows.size+yCols.size<3)
      throw Error("Restrain X, Y and rotation. Try a fixed edge or a pin and a separated roller.");
    if(n===depth){
      for(const load of p.loads) segment(load,(i,w)=>{
        const v=g.nodes[i];
        v.lateral=(v.lateral||0)+1000*load.fx*w;
        v.vertical=(v.vertical||0)+1000*load.fy*w;
      });
      if(!g.nodes.some((v,i)=>(v.lateral&&!g.locked[2*i])||(v.vertical&&!g.locked[2*i+1])))
        throw Error("Apply a nonzero force to a free direction.");
      g.nodes.forEach((v,i)=>{v.lockX=!!g.locked[2*i];v.lockY=!!g.locked[2*i+1]});
    }
    levels.unshift(g);
  }
  return levels;
}

function solveDomain(project,progress=()=>{}){
  const levels=domainGrids(project);
  const law=levels[0].cells.some(c=>c.mat.panel)?"rc":"steel";
  const result=equilibrate({recordReactions:true,law,steps:project.steps},levels,progress);
  result.p=project;
  for(const step of result.steps){
    let max=0;
    for(let j=0;j<step.u.length;j+=2) max=Math.max(max,Math.hypot(step.u[j],step.u[j+1]));
    step.maxU=max;
  }
  return result;
}
