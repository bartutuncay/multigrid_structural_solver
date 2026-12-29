import {readFileSync} from "node:fs";
import {core} from "./domain.mjs";
export {domainSource,example,checkDomain,solveDomain,domainGrids} from "./domain.mjs";
export const source=core+"\n"+readFileSync(new URL("src/grid.js",import.meta.url),"utf8");
export const {solve,defaults,importProject,validate,grid,hierarchy,cycle,pcg,forces,reference,bottomSolver,sparse,addEntry,Materials}=
  Function(source+"\nreturn {solve,defaults,importProject,validate,grid,hierarchy,cycle,pcg,forces,reference,bottomSolver,sparse,addEntry,Materials}")();
