import {test} from "node:test";
import assert from "node:assert/strict";
import {readSTL3D,voxelize3D,solve3D} from "./solid.mjs";
import {readRhino3D} from "./import3d.mjs";
const points=Array.from({length:8},(_,i)=>[i&1?60:0,i&2?30:0,i&4?20:0]);
const faces=[[0,2,3,1],[4,5,7,6],[0,1,5,4],[1,3,7,5],[3,2,6,7],[2,0,4,6]];
const triangles=faces.flatMap(([a,b,c,d])=>[[a,b,c],[a,c,d]]).map(f=>f.map(i=>points[i]));
const ascii=Buffer.from("solid box\n"+triangles.map(t=>"facet normal 0 0 0\nouter loop\n"+t.map(v=>"vertex "+v.join(" ")).join("\n")+"\nendloop\nendfacet\n").join("")+"endsolid box\n");
const binary=Buffer.alloc(84+50*12);
binary.write("solid binary");binary.writeUInt32LE(12,80);
triangles.forEach((t,i)=>t.flat().forEach((x,j)=>binary.writeFloatLE(x,96+50*i+j*4)));
function check(p){
  assert.deepEqual([p.nx,p.ny,p.nz],[6,3,2]);
  assert.ok(p.voxels.every(Boolean));
  assert.deepEqual(p.loads,[]);assert.deepEqual(p.supports,[]);
  assert.deepEqual(p.geometry.originMM,[0,0,0]);
}
test("Both STL encodings give identical geometry and an editable, solvable project",()=>{
  const a=voxelize3D([readSTL3D(ascii)],{pitch:10});
  check(a);assert.deepEqual(a,voxelize3D([readSTL3D(binary)],{pitch:10}));
  a.supports.push({a:[0,0,0],b:[0,3,2],axis:"xyz"});
  a.loads.push({a:[6,0,0],b:[6,3,2],f:[0,0,-1]});
  assert.ok(solve3D(a).maxU>0);
});
test("Import preserves cavities, rejects open meshes, invalid scale and oversized grids",()=>{
  const inside=triangles.map(t=>t.map(v=>v.map((x,i)=>x*.5+[15,7.5,5][i])));
  const p=voxelize3D([[...triangles,...inside]],{pitch:5,material:"rc"});
  assert.equal(p.voxels.filter(Boolean).length,288-36);
  assert.equal(p.analysis,"nonlinear");
  assert.throws(()=>voxelize3D([triangles.slice(1)]),/watertight/);
  assert.throws(()=>voxelize3D([triangles],{scale:0}),/scale/);
  assert.throws(()=>voxelize3D([triangles],{pitch:.5}),/pitch/);
  assert.throws(()=>readSTL3D(binary.subarray(0,112)),/STL/);
});
test("Rhino files with quad meshes or unmeshed planar Breps preserve units and scale",async()=>{
  const r=await (await import("rhino3dm")).default();
  for(const kind of ["mesh","brep"]){
    const d=new r.File3dm();
    d.settings.modelUnitSystem=r.UnitSystem.Centimeters;
    if(kind==="mesh"){
      const m=new r.Mesh();
      for(const v of points)m.vertices.add(...v.map(x=>x/10));
      for(const face of faces)m.faces.addFace(...face);
      d.objects.addMesh(m);
    }else{
      const bounds=new r.BoundingBox({X:0,Y:0,Z:0},{X:6,Y:3,Z:2});
      d.objects.addBrep(r.Brep.createFromBox(new r.Box(bounds)));
    }
    const {groups,scale}=await readRhino3D(d.toByteArray());
    assert.equal(scale,10);check(voxelize3D(groups,{scale,pitch:10}));
    d.delete();
  }
});
