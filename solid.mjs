import {readFileSync} from "node:fs";
export const solidSource=["src/multigrid.js","src/solid.js","src/elastic3d.js","src/concrete3d.js","src/tangent3d.js","src/sampling3d.js","src/voxelize3d.js","src/adaptive3d.js","src/path3d.js"]
  .map(f=>readFileSync(new URL(f,import.meta.url),"utf8")).join("\n");
export const {solve3D,check3D,example3D,extrude3D,levels3D,prepare3D,forces3D,principal3D,concrete3D,stage3D,
  equilibriumPath3D,constitutive3D,samplingRule3D,modalStencil3D,samplingMask3D,materialTangent3D,updateMaterial3D,adaptiveCycle3D,edgeBounds3D,elasticBox3D,readSTL3D,voxelize3D}=
  Function(solidSource+"\nreturn {solve3D,check3D,example3D,extrude3D,levels3D,prepare3D,forces3D,principal3D,concrete3D,stage3D,equilibriumPath3D,constitutive3D,samplingRule3D,modalStencil3D,samplingMask3D,materialTangent3D,updateMaterial3D,adaptiveCycle3D,edgeBounds3D,elasticBox3D,readSTL3D,voxelize3D}")();
