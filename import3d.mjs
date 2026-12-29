// Convert closed STL meshes or Rhino solids to an editable 3D project.
import {readFileSync,writeFileSync} from "node:fs";
import {extname} from "node:path";
import {pathToFileURL} from "node:url";
import {readSTL3D,voxelize3D} from "./solid.mjs";

const xyz=p=>[p.X,p.Y,p.Z];
function meshTriangles(mesh){
  const v=mesh.vertices,f=mesh.faces,points=Array.from({length:v.count},(_,i)=>xyz(v.point3dAt(i)));
  const triangles=[];
  for(let i=0;i<f.count;i++){
    const {A,B,C,D}=f.get(i);
    triangles.push([points[A],points[B],points[C]]);
    if(D!==C)triangles.push([points[A],points[C],points[D]]);
  }
  return triangles;
}
function brepTriangles(brep,r){
  if(!brep?.isSolid)throw Error("Rhino Breps must be closed solids.");
  const faces=Array.from(brep.faces),meshes=faces.map(f=>f.getMesh(r.MeshType.Render));
  if(meshes.length&&meshes.every(Boolean))return meshes.flatMap(meshTriangles);
  const triangles=[];
  for(const face of faces){
    if(!face.isPlanar())throw Error("Curved Brep has no complete render mesh. Save with meshes in Rhino or export a closed mesh.");
    for(const loop of face.loops){
      const [ok,line]=loop.to3dCurve().tryGetPolyline();
      if(!ok)throw Error("Curved trim needs a saved render mesh.");
      // Fan triangles used only for parity. Overlapping sectors of concave
      // loops cancel, and inner loops subtract openings by the same rule.
      const points=Array.from({length:line.count-1},(_,i)=>xyz(line.get(i)));
      for(let i=1;i+1<points.length;i++)triangles.push([points[0],points[i],points[i+1]]);
    }
  }
  return triangles;
}
export async function readRhino3D(bytes,scale){
  let init;
  try{init=(await import("rhino3dm")).default}
  catch{throw Error("Install the Rhino reader with npm ci --ignore-scripts in the project folder.")}
  const r=await init(),doc=r.File3dm.fromByteArray(bytes);
  if(!doc)throw Error("Cannot decode Rhino file.");
  const groups=[];
  try{
    const units=doc.settings.modelUnitSystem;
    if(scale===undefined){
      if([r.UnitSystem.None,r.UnitSystem.CustomUnits,r.UnitSystem.Unset].includes(units))
        throw Error("Specify --scale in mm per Rhino unit for this file.");
      scale=r.RhinoMath.unitScale(units,r.UnitSystem.Millimeters);
    }
    let ignored=0;
    for(const obj of doc.objects){
      if(obj.attributes.isInstanceDefinitionObject)continue;
      const g=obj.geometry;
      if(g instanceof r.Mesh)groups.push(meshTriangles(g));
      else if(g instanceof r.Brep)groups.push(brepTriangles(g,r));
      else if(g instanceof r.Extrusion){
        const mesh=g.getMesh(r.MeshType.Render);
        groups.push(mesh?meshTriangles(mesh):brepTriangles(g.toBrep(true),r));
      }else if(g instanceof r.Curve||g instanceof r.Point||g instanceof r.AnnotationBase)ignored++;
      else throw Error("Unsupported Rhino geometry. Explode blocks and convert unsupported objects to closed meshes.");
    }
    if(ignored)console.warn("Ignored "+ignored+" non-solid drawing objects.");
    return {groups,scale};
  }finally{doc.delete()}
}
export async function convert3D(input,options={}){
  const bytes=readFileSync(input),ext=extname(input).toLowerCase();
  if(ext===".stl")return voxelize3D([readSTL3D(bytes)],options);
  if(ext!==".3dm")throw Error("Expected .stl or .3dm input.");
  const {groups,scale}=await readRhino3D(bytes,options.scale);
  return voxelize3D(groups,{...options,scale});
}
async function main(args){
  const [input,output,...flags]=args;
  if(input==="--help"||!input){
    console.log("node import3d.mjs model.stl|model.3dm output.json [--pitch mm] [--scale mmPerUnit] [--material steel|rc|masonry] [--depth 2|4|8]");
    return;
  }
  if(!output||extname(output).toLowerCase()!==".json")throw Error("Specify a new .json output file.");
  const opts={};
  for(let i=0;i<flags.length;i+=2){
    const arg=flags[i],v=flags[i+1];
    if(!["--scale","--pitch","--depth","--material"].includes(arg)||!v)throw Error("Invalid option "+arg);
    opts[arg.slice(2)]=arg==="--material"?v:Number(v);
  }
  const p=await convert3D(input,opts);
  writeFileSync(output,JSON.stringify(p,null,2)+"\n",{flag:"wx"});
  console.log("Wrote",output,[p.nx,p.ny,p.nz].join(" x "),"at",p.pitch,"mm.",p.voxels.filter(Boolean).length,"occupied voxels.");
  console.log("Input extents in mm",p.geometry.extentMM,"Origin in mm",p.geometry.originMM);
  console.log("Check units, voids and thin features. Set material properties, supports and loads in solid.html.");
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)
  main(process.argv.slice(2)).catch(e=>{console.error(e.message||"Unable to read geometry.");process.exitCode=1});
