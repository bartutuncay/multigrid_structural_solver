import {readFileSync} from "node:fs";

const read=path=>readFileSync(new URL(path,import.meta.url),"utf8");
export const core=["vendor/membcheck/materials.js","src/mesh.js","src/multigrid.js","src/solver.js"].map(read).join("\n");
export const domainSource=core+"\n"+read("src/domain.js");
export const {example,checkDomain,solveDomain,domainGrids}=Function(domainSource+"\nreturn {example,checkDomain,solveDomain,domainGrids}")();
