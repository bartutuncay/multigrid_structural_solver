"use strict";

// Triangle groups are independent closed objects. Within a group, even-odd
// filling retains cavities. Independent objects are united after filling.
function readSTL3D(bytes){
  const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
  const count=view.byteLength>=84?view.getUint32(80,true):0;
  const triangles=[];
  if(count&&84+50*count===view.byteLength){
    for(let i=0;i<count;i++){
      let k=96+50*i;
      const v=()=>{const a=view.getFloat32(k,true);k+=4;return a};
      triangles.push([[v(),v(),v()],[v(),v(),v()],[v(),v(),v()]]);
    }
  }else{
    const source=new TextDecoder().decode(bytes);
    if(!/^\s*solid\b/i.test(source)||!(/\bendsolid\b/i.test(source)))throw Error("Invalid or truncated STL.");
    let face=[];
    for(const line of source.split(/\r?\n|\r/)){
      const parts=line.trim().split(/\s+/);
      if(parts[0].toLowerCase()==="vertex"){
        if(parts.length!==4)throw Error("Malformed STL vertex.");
        face.push(parts.slice(1).map(Number));
      }else if(parts[0].toLowerCase()==="endfacet"){
        if(face.length!==3)throw Error("Each STL facet needs three vertices.");
        triangles.push(face);face=[];
      }
    }
    if(face.length)throw Error("Incomplete STL facet.");
  }
  if(!triangles.length)throw Error("No STL triangles.");
  return triangles;
}
function closedMesh3D(triangles){
  const vertices=new Map(),edges=new Map();
  function id(v){
    const key=v.join(",");
    if(!vertices.has(key))vertices.set(key,vertices.size);
    return vertices.get(key);
  }
  for(const t of triangles){
    if(t.length!==3||t.some(v=>v.length!==3||!v.every(Number.isFinite)))
      throw Error("Mesh contains invalid coordinates.");
    const ids=t.map(id);
    for(let j=0;j<3;j++){
      const a=ids[j],b=ids[(j+1)%3];
      if(a===b)throw Error("Mesh contains a collapsed triangle.");
      const key=a<b?a+","+b:b+","+a;
      edges.set(key,(edges.get(key)||0)+1);
    }
  }
  if(!edges.size||Array.from(edges.values()).some(n=>n!==2))
    throw Error("Mesh must be watertight. Repair open or non-manifold edges and weld matching vertices.");
}

// Cast parallel X rays through the centre of each YZ column. A tiny shared
// offset avoids exact vertex hits. Half-open edges count each diagonal once.
function fillMesh3D(triangles,origin,h,dim,voxels){
  const [nx,ny,nz]=dim,columns=Array.from({length:ny*nz},()=>[]);
  const edge=(a,b,y,z)=>(b[1]-a[1])*(z-a[2])-(b[2]-a[2])*(y-a[1]);
  function inside(w,a,b){
    return w>0||w===0&&(b[2]>a[2]||b[2]===a[2]&&b[1]<a[1]);
  }
  for(const t of triangles){
    let [a,b,c]=t.map(v=>v.map((s,i)=>(s-origin[i])/h));
    let area=edge(a,b,c[1],c[2]);
    if(!area)continue;
    if(area<0){[b,c]=[c,b];area=-area}
    const y0=Math.max(0,Math.floor(Math.min(a[1],b[1],c[1]))),y1=Math.min(ny-1,Math.floor(Math.max(a[1],b[1],c[1])));
    const z0=Math.max(0,Math.floor(Math.min(a[2],b[2],c[2]))),z1=Math.min(nz-1,Math.floor(Math.max(a[2],b[2],c[2])));
    for(let k=z0;k<=z1;k++)for(let j=y0;j<=y1;j++){
      const y=j+.500000013,z=k+.500000031;
      const A=edge(b,c,y,z),B=edge(c,a,y,z),C=edge(a,b,y,z);
      if(inside(A,b,c)&&inside(B,c,a)&&inside(C,a,b))
        columns[k*ny+j].push((a[0]*A+b[0]*B+c[0]*C)/area);
    }
  }
  let found=false;
  columns.forEach((xs,j)=>{
    if(xs.length%2)throw Error("Odd surface crossing count. Check mesh closure and scale.");
    xs.sort((a,b)=>a-b);
    for(let k=0;k<xs.length;k+=2)
      for(let x=Math.max(0,Math.ceil(xs[k]-.5));x<nx&&x+.5<xs[k+1];x++){
        voxels[x+j*nx]=1;found=true;
      }
  });
  if(!found)throw Error("A solid disappeared at this pitch. Reduce voxel size or isolate the object.");
}
function voxelize3D(groups,{scale=1,pitch,depth=2,material="steel"}={}){
  if(!groups.length)throw Error("No solid geometry found.");
  if(!Number.isFinite(scale)||scale<=0||![2,4,8].includes(depth))throw Error("Use a positive scale and depth 2, 4 or 8.");
  if(pitch!==undefined&&(!Number.isFinite(pitch)||pitch<.1))throw Error("Pitch must be at least 0.1 mm.");
  const m=material==="masonry"?masonry3D():example3D().materials.find(m=>m.law===material);
  if(!m)throw Error("Choose steel, rc or masonry.");
  const low=[Infinity,Infinity,Infinity],high=low.map(x=>-x);
  for(const group of groups){
    closedMesh3D(group);
    for(const t of group)for(const v of t)for(let i=0;i<3;i++){
      low[i]=Math.min(low[i],v[i]);high[i]=Math.max(high[i],v[i]);
    }
  }
  const span=high.map((x,i)=>(x-low[i])*scale);
  if(!span.every(v=>v>0&&Number.isFinite(v)))throw Error("Geometry must have nonzero extent on every axis.");
  const longest=Math.max(...span);
  for(let n=24;n>=1;n--){
    const h=pitch??Math.max(.1,longest/n);
    const dim=span.map(x=>Math.max(1,Math.ceil(x/h-1e-9)));
    if(Math.max(...dim)>32)throw Error("Choose a larger pitch. Maximum dimension is 32 voxels.");
    const origin=low.map((v,i)=>v+(span[i]-dim[i]*h)/(2*scale));
    const [nx,ny,nz]=dim,voxels=Array(nx*ny*nz).fill(0);
    for(const group of groups)fillMesh3D(group,origin,h/scale,dim,voxels);
    const count=voxels.reduce((a,b)=>a+b,0);
    if(count>900||count*depth**3>20000){
      if(pitch!==undefined)throw Error("Increase pitch or reduce subdivisions to fit the solver limits.");
      continue;
    }
    const p={format:"multigrid-solid-1",nx,ny,nz,pitch:h,depth,voxels,materials:[m],
      supports:[],loads:[],analysis:material==="steel"?"elastic":"nonlinear",sampling:"adaptive",
      geometry:{originMM:origin.map(x=>x*scale),extentMM:span,mmPerUnit:scale,solids:groups.length}};
    check3D(p);connected3D(p);
    return p;
  }
  throw Error("Geometry exceeds voxel limits.");
}
