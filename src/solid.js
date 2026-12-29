"use strict";

const axes3="xyz";
// Illustrative homogenized unreinforced masonry, not a tested material card.
function masonry3D(){
  return {law:"masonry",E:4,nu:.18,ft:.2,fc:6,gf:.025,gc:2};
}
function example3D(key="bracket"){
  const materials=[
    {law:"steel",E:200,nu:.3,fy:355},
    {law:"rc",E:32,nu:.2,fy:500,fc:32,ft:2.6,rho:[.6,.6,1.6]}
  ];
  const p={format:"multigrid-solid-1",nx:12,ny:6,nz:8,pitch:35,depth:2,
    materials,supports:[],loads:[]};
  const lock=(a,b,axis="xyz")=>p.supports.push({a,b,axis});
  const force=(a,b,f)=>p.loads.push({a,b,f});
  let fill;
  if(key==="bracket"){
    // Top plate over two gussets and a solid back plate.
    fill=(x,y,z)=>x===0||z>=6||((y===0||y===5)&&x<=z+2)?1:0;
    lock([0,0,0],[0,6,8]);
    force([10,1,8],[12,5,8],[0,0,-85]);
  }else if(key==="pier"||key==="crackedPier"){
    Object.assign(p,{nx:8,ny:6,nz:12,pitch:125});
    fill=(x,y,z)=>z===11?1:z<2||(x>=2&&x<6&&y>=1&&y<5)?2:0;
    lock([0,0,0],[8,6,0]);force([1,1,12],[7,5,12],[45,20,-600]);
    if(key==="crackedPier"){
      Object.assign(p,{analysis:"nonlinear",steps:8});
      p.loads[0].f=[185,40,-600];
    }
  }else if(key==="wall"){
    Object.assign(p,{nx:12,ny:1,nz:10,pitch:200,steps:8,analysis:"nonlinear",
      materials:[masonry3D()]});
    fill=(x,y,z)=>x>=4&&x<8&&z>=2&&z<7?0:1;
    lock([0,0,0],[12,1,0]);
    force([0,0,10],[12,1,10],[0,0,-80]);
    p.drive={a:[0,0,10],b:[12,1,10],axis:"x",mm:.35};
  }else if(key==="bend"){
    Object.assign(p,{nx:6,ny:1,nz:2,pitch:40,steps:10,analysis:"nonlinear"});
    materials[1].rho=[3,1,1];
    fill=()=>2;
    lock([0,0,0],[0,1,2]);
    p.drive={a:[6,0,0],b:[6,1,2],axis:"z",mm:-2.5};
  }else if(key==="corner"){
    // Numerical symmetry check. Local response to a point force is mesh dependent.
    Object.assign(p,{nx:2,ny:2,nz:2,pitch:50,steps:6,analysis:"nonlinear"});
    materials[1].rho=[2,2,2];
    fill=()=>2;
    lock([0,0,0],[0,2,2],"x");lock([0,0,0],[2,0,2],"y");lock([0,0,0],[2,2,0],"z");
    force([2,2,2],[2,2,2],[1.2,1.2,1.2]);
  }else if(key==="tie"||key==="crush"){
    Object.assign(p,{nx:4,ny:2,nz:2,pitch:50,analysis:"nonlinear",steps:32});
    materials[1].rho=[2,0,0];
    fill=()=>2;
    lock([0,0,0],[0,2,2],"x");lock([0,0,0],[4,0,2],"y");lock([0,0,0],[4,2,0],"z");
    p.drive={a:[4,0,0],b:[4,2,2],axis:"x",mm:key==="tie" ? .8 : -1.2};
  }else if(key==="torsion"){
    Object.assign(p,{nx:14,ny:4,nz:4,pitch:25});
    fill=()=>1;
    lock([0,0,0],[0,4,4]);
    force([14,4,0],[14,4,4],[0,0,12]);
    force([14,0,0],[14,0,4],[0,0,-12]);
  }else if(key==="blank")fill=()=>0;
  else throw Error("Unknown 3D example.");
  p.voxels=Array.from({length:p.nx*p.ny*p.nz},(_,i)=>
    fill(i%p.nx,Math.floor(i/p.nx)%p.ny,Math.floor(i/(p.nx*p.ny))));
  return p;
}

function extrude3D(q,layers=1){
  if(q?.format!=="multigrid-domain-1"||!Number.isInteger(layers)||layers<1||layers>32)
    throw Error("Choose a 2D domain and 1–32 layers.");
  const materials=q.materials.map(m=>m.law==="steel"?
    {law:"steel",E:m.steelE,nu:m.nu,fy:m.steelYield}:
    {law:"rc",E:m.E,nu:.2,fy:m.fy,ft:m.fct||.3321819*Math.sqrt(m.fc),fc:m.fc,rho:[m.rhoX,m.rhoY,0]});
  // Extrude every in-plane restraint, adding a Z restraint at those supports.
  const p={format:"multigrid-solid-1",nx:q.nx,ny:q.ny,nz:layers,pitch:q.pitch,depth:2,
    voxels:Array.from({length:layers},()=>q.tiles).flat(),materials,
    supports:q.supports.map(s=>({a:[...s.a,0],b:[...s.b,layers],axis:s.axis+"z"})),
    loads:q.loads.map(l=>({a:[...l.a,0],b:[...l.b,layers],f:[l.fx,l.fy,0]}))};
  return check3D(p);
}

function check3D(p){
  const check=(test,msg)=>{if(!test)throw Error(msg)};
  const int=(v,lo,hi)=>Number.isInteger(v)&&v>=lo&&v<=hi;
  const positive=v=>Number.isFinite(v)&&v>0&&v<=1e6;
  check(p?.format==="multigrid-solid-1","Open a 3D solid or 2D domain JSON.");
  check(p.analysis===undefined||["elastic","nonlinear"].includes(p.analysis),"Unknown analysis type.");
  check(p.sampling===undefined||["adaptive","auto","center","full"].includes(p.sampling),"Unknown nonlinear sampling rule.");
  check(p.steps===undefined||int(p.steps,1,100),"Use 1–100 nominal load increments.");
  const dim=[p.nx,p.ny,p.nz];
  check(dim.every(n=>int(n,1,32))&&positive(p.pitch)&&p.pitch>=.1,"Use 1–32 voxels per axis and a pitch of at least 0.1 mm.");
  check([2,4,8].includes(p.depth),"Select a subdivision of 2, 4 or 8.");
  check(Array.isArray(p.materials)&&int(p.materials.length,1,9),"Use 1–9 material definitions.");
  for(const m of p.materials){
    check(["steel","rc","masonry"].includes(m.law)&&positive(m.E)&&(m.law==="masonry"||positive(m.fy))&&Number.isFinite(m.nu)&&m.nu>=0&&m.nu<.5,
      "Use positive E and yield stress, and a Poisson ratio from 0 to below 0.5.");
    if(m.law==="masonry"){
      check(positive(m.fc)&&positive(m.ft)&&positive(m.gf)&&positive(m.gc)&&m.rho===undefined,
        "Masonry requires positive strengths and energies and no reinforcement.");
    }
    if(m.law==="rc"){
      check(positive(m.gf??rcDefaults.gf)&&positive(m.gc??rcDefaults.gc)&&
        Number.isFinite(m.hardening??rcDefaults.hardening)&&(m.hardening??0)>=0&&(m.hardening??0)<100,
        "Use positive fracture and crushing energies, and bar hardening from 0 to below 100%.");
      check(positive(m.fc)&&positive(m.ft)&&Array.isArray(m.rho)&&m.rho.length===3&&
        m.rho.every(r=>Number.isFinite(r)&&r>=0)&&m.rho.reduce((a,b)=>a+b,0)<100,
        "Use positive concrete strengths and nonnegative bar ratios totalling under 100%.");
    }
  }
  check(Array.isArray(p.voxels)&&p.voxels.length===p.nx*p.ny*p.nz&&
    p.voxels.every(v=>int(v,0,p.materials.length)),"Invalid 3D material map.");
  for(const list of [p.supports,p.loads,p.drive?[p.drive]:[]]){
    check(Array.isArray(list)&&list.length<=200,"Invalid condition list.");
    for(const c of list){
      for(const v of [c.a,c.b]) check(Array.isArray(v)&&v.length===3&&v.every((x,i)=>int(x,0,dim[i])),
        "A condition lies outside the model. Check X, Y and Z.");
      check(c.a.some((v,i)=>v===c.b[i]),"Use a point, line or rectangular face with one constant coordinate.");
      if(c===p.drive)check(p.analysis==="nonlinear"&&["x","y","z"].includes(c.axis)&&positive(Math.abs(c.mm))&&Number.isFinite(c.mm),
        "Prescribed motion requires nonlinear mode, one axis and nonzero travel in mm.");
      else if(list===p.supports)check(typeof c.axis==="string"&&/^(x|y|z|xy|xz|yz|xyz)$/.test(c.axis),"Select the restrained directions.");
      else check(Array.isArray(c.f)&&c.f.length===3&&c.f.every(x=>Number.isFinite(x)&&Math.abs(x)<=1e8),
        "Enter finite X, Y and Z forces in kN.");
    }
  }
  return p;
}

function connected3D(p){
  const {voxels,nx,ny,depth}=p,count=voxels.filter(Boolean).length;
  if(!count)throw Error("Add solid voxels before solving.");
  if(count*depth**3>20000||count>900)
    throw Error("Reduce the region or subdivision. Up to 900 solid voxels and 20,000 analysis cells are supported.");
  const seen=new Set([voxels.findIndex(Boolean)]);
  for(const i of seen){
    const x=i%nx,y=Math.floor(i/nx)%ny;
    for(const j of [x?i-1:-1,x<nx-1?i+1:-1,y?i-nx:-1,y<ny-1?i+nx:-1,i-nx*ny,i+nx*ny])
      if(voxels[j])seen.add(j);
  }
  if(seen.size!==count)throw Error("All solids must connect through faces. Check detached or edge-only regions.");
}

// Check that prescribed displacement components eliminate all six rigid modes.
function checkRestraints(g){
  const basis=[];
  for(let i=0;i<g.nodes.length;i++){
    const {x,y,z}=g.nodes[i];
    for(let a=0;a<3;a++)if(g.locked[3*i+a]){
      const v=[[1,0,0,0,z,-y],[0,1,0,-z,0,x],[0,0,1,y,-x,0]][a];
      for(const b of basis)axpy(v,-dot(v,b),b);
      const n=Math.sqrt(dot(v,v));
      if(n>1e-9)basis.push(v.map(x=>x/n));
      if(basis.length===6)return;
    }
  }
  throw Error("Supports leave rigid motion. Restrain all three translations and all three rotations.");
}

// Corner numbering uses the bits X=1, Y=2, Z=4.
const corners3=Array.from({length:8},(_,i)=>[i&1,(i>>1)&1,i>>2]);
function solidLevel(p,n,coarse){
  const h=p.pitch/n,nodes=[],cells=[],lookup=new Map(),transfer=[];
  const key=(x,y,z)=>x+(p.nx*n+1)*(y+(p.ny*n+1)*z);
  function vertex(x,y,z){
    const k=key(x,y,z);
    if(!lookup.has(k)){
      lookup.set(k,nodes.length);
      nodes.push({x:x*h,y:y*h,z:z*h});
      if(coarse){
        const list=[];
        for(let i=x>>1;i<=Math.ceil(x/2);i++)
          for(let j=y>>1;j<=Math.ceil(y/2);j++)
            for(let l=z>>1;l<=Math.ceil(z/2);l++)list.push(coarse.id(i,j,l));
        transfer.push(list);
      }
    }
    return lookup.get(k);
  }
  p.voxels.forEach((region,i)=>{
    if(!region)return;
    const x0=n*(i%p.nx),y0=n*(Math.floor(i/p.nx)%p.ny),z0=n*Math.floor(i/(p.nx*p.ny));
    for(let z=z0;z<z0+n;z++)for(let y=y0;y<y0+n;y++)for(let x=x0;x<x0+n;x++)
      cells.push({x,y,z,region,v:corners3.map(([a,b,c])=>vertex(x+a,y+b,z+c))});
  });
  const size=nodes.length*3,locked=new Uint8Array(size),force=zeros(size);
  const id=(x,y,z)=>lookup.get(key(x,y,z));
  function visit(c,fn){
    const lo=c.a.map((x,i)=>n*Math.min(x,c.b[i])),hi=c.a.map((x,i)=>n*Math.max(x,c.b[i]));
    const weight=(v,i)=>hi[i]===lo[i]?1:(v===lo[i]||v===hi[i] ? .5 : 1)/(hi[i]-lo[i]);
    for(let z=lo[2];z<=hi[2];z++)for(let y=lo[1];y<=hi[1];y++)for(let x=lo[0];x<=hi[0];x++){
      const j=id(x,y,z);
      if(j===undefined)throw Error("A load or support crosses a void at ("+[x/n,y/n,z/n].join(", ")+").");
      fn(3*j,weight(x,0)*weight(y,1)*weight(z,2));
    }
  }
  for(const s of p.supports)visit(s,i=>{for(const a of s.axis)locked[i+axes3.indexOf(a)]=1});
  const drive=zeros(size);
  if(p.drive)visit(p.drive,i=>{
    const j=i+axes3.indexOf(p.drive.axis);
    if(locked[j])throw Error("Prescribed movement conflicts with a support on the same axis.");
    locked[j]=1;drive[j]=p.drive.mm;
  });
  if(n===p.depth)for(const l of p.loads)visit(l,(i,w)=>{for(let j=0;j<3;j++)force[i+j]+=1000*l.f[j]*w});
  return {id,components:3,h,n,nodes,cells,transfer,locked,force,size,drive};
}

function levels3D(p){
  check3D(p);connected3D(p);
  const levels=[];
  for(let n=1;n<=p.depth;n*=2){
    const g=solidLevel(p,n,levels[0]);
    if(n===1)checkRestraints(g);
    levels.unshift(g);
  }
  return levels;
}
