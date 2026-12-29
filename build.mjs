import {readFileSync,writeFileSync} from "node:fs";
import {source,domainSource} from "./model.mjs";
import {solidSource} from "./solid.mjs";

const read=path=>readFileSync(new URL(path,import.meta.url),"utf8");
const license=read("vendor/membcheck/NOTICE")+"\n"+read("vendor/membcheck/LICENSE");

function build(output,template,style,scripts,engine){
  const app=scripts.map(read).join("\n").replace("/*LICENSE*/",()=>JSON.stringify(license));
  const page=read(template).replace("/*CSS*/",()=>[style].flat().map(read).join("\n"))
    .replace("/*ENGINE*/",()=>engine).replace("/*APP*/",()=>app);
  if(process.argv.includes("--check")){
    if(read(output)!==page) throw Error("Run node build.mjs to update "+output);
  }else writeFileSync(new URL(output,import.meta.url),page);
}
build("index.html","src/studio.html","src/studio.css",["src/studio.js","src/plot.js"],domainSource);
build("frame.html","src/page.html","src/style.css",["src/app.js"],source);
build("solid.html","src/solid.html",["src/studio.css","src/solid.css"],["src/solid-app.js","src/volume.js"],solidSource);
