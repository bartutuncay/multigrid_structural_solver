// Independent, fully integrated Q4 reference for rectangular elastic plates.
// Only the geometry, load vector and band solver are shared with the grid code.
import {example,domainGrids,forces,cycle,pcg,bottomSolver,sparse,addEntry,reference} from "./model.mjs";
import assert from "node:assert/strict";

function stiffness(c){
  const {dx,dy,mat}=c;
  const [a,b,,d,,g]=mat.D;
  const K=new Float64Array(64);
  const q=1/Math.sqrt(3);
  for(const xi of [-q,q])for(const eta of [-q,q]){
    const B=[];
    for(const [i,j] of [[-1,-1],[1,-1],[1,1],[-1,1]]){
      const x=i*(1+j*eta)/(2*dx),y=j*(1+i*xi)/(2*dy);
      B.push([x,0,y],[0,y,x]);
    }
    B.forEach(([x,y,z],i)=>B.forEach(([X,Y,Z],j)=>{
      K[i*8+j]+=(x*(a*X+b*Y)+y*(b*X+d*Y)+z*g*Z)*dx*dy*mat.thickness/4;
    }));
  }
  return K;
}
function finiteElements(grid){
  const rows=sparse(grid.size),K=stiffness(grid.cells[0]);
  for(const c of grid.cells){
    assert.equal(c.mat,grid.cells[0].mat);
    const v=c.v.flatMap(i=>[2*i,2*i+1]);
    for(let i=0;i<8;i++) if(!grid.locked[v[i]])
      for(let j=0;j<8;j++) if(!grid.locked[v[j]])addEntry(rows[v[i]],v[j],K[8*i+j]);
  }
  return rows;
}

function solveOnce(method,levels,b){
  const g=levels[0],start=performance.now();
  let x,it,rows;
  const apply=(v,r)=>forces(g,null,v,r,true);
  if(method==="MG"){
    ({x,it}=pcg(apply,cycle(levels),b,1e-9));
  }else{
    rows=method==="FE"?finiteElements(g):reference(g);
    x=new Float64Array(g.size);
    bottomSolver(rows,g)(b,x);
  }
  const ms=performance.now()-start;
  const r=new Float64Array(g.size);
  if(method==="FE"){
    rows.forEach((row,i)=>{for(const [j,a] of row)r[i]+=a*x[j]});
  }else apply(x,r);
  let norm=0,err=0,work=0,total=0;
  for(let i=0;i<g.size;i++){
    norm+=b[i]*b[i];err+=(r[i]-b[i])**2;
    work+=b[i]*x[i];total+=b[i];
  }
  assert.ok(Math.sqrt(err/norm)<2e-9);
  return {ms,x,it,shift:work/total};
}

const median=a=>a.sort((a,b)=>a-b)[Math.floor(a.length/2)];
const methods=["MG","FE","FD"];
console.log("subdivision,cells,dofs,mg_ms,fe_direct_ms,fd_direct_ms,mg_cycles,mg_mean_ux_mm,fe_mean_ux_mm");
for(const depth of [2,4,8]){
  const p=example("plate");
  p.depth=depth;
  const levels=domainGrids(p),g=levels[0];
  const b=Float64Array.from(g.nodes.flatMap(v=>[v.lateral||0,v.vertical||0]));
  const times={MG:[],FE:[],FD:[]};
  let result;
  for(let pass=-1;pass<5;pass++){
    result={};
    for(let j=0;j<3;j++){
      const k=methods[(j+pass+3)%3];
      result[k]=solveOnce(k,levels,b);
      if(pass>=0) times[k].push(result[k].ms);
    }
    const {MG,FD,FE}=result;
    assert.ok(Math.abs(MG.shift/FE.shift-1)<.03);
    assert.ok(MG.x.every((x,i)=>Math.abs(x-FD.x[i])<1e-7));
  }
  console.log([depth,g.cells.length,g.size,...methods.map(k=>median(times[k]).toFixed(1)),
    result.MG.it,result.MG.shift,result.FE.shift].join(","));
}
