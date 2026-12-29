"use strict";

const zeros=n=>new Float64Array(n);
function dot(x,y) {
  let s=0;
  for(let i=0;i<x.length;i++) s+=x[i]*y[i];
  return s;
}
function axpy(x,a,y) {
  for(let i=0;i<x.length;i++) x[i]+=a*y[i];
}

function sparse(size) {
  return Array.from({length:size},()=>new Map());
}
function addEntry(row,j,a) {
  row.set(j,(row.get(j)||0)+a);
}

// The reference operator is the small-strain force stencil. Fixed support
// rows are empty. Restriction and interpolation omit fixed components.
function reference(g,t) {
  const rows=sparse(g.size);
  for(const c of g.cells) {
    const [a,b,d,e,f,h]=c.mat.D;
    for(let i=0;i<4;i++) {
      const I=2*c.v[i];
      if(g.nodes[I/2].fixed) continue;
      const x=(i===0||i===3?-1:1)/(2*c.dx),y=(i<2?-1:1)/(2*c.dy);
      const V=c.dx*c.dy*(c.mat.thickness??t);
      for(let j=0;j<4;j++) {
        const J=2*c.v[j];
        if(g.nodes[J/2].fixed) continue;
        const X=(j===0||j===3?-1:1)/(2*c.dx),Y=(j<2?-1:1)/(2*c.dy);
        const q=((i+j)%2?-1:1)*c.penalty;
        addEntry(rows[I],J,V*(x*(a*X+d*Y)+y*(d*X+h*Y))+q);
        addEntry(rows[I],J+1,V*(x*(b*Y+d*X)+y*(f*Y+h*X)));
        addEntry(rows[I+1],J,V*(y*(b*X+f*Y)+x*(d*X+h*Y)));
        addEntry(rows[I+1],J+1,V*(y*(e*Y+f*X)+x*(f*Y+h*X))+q);
      }
    }
  }
  for(let i=0;i<rows.length;i++){
    if(g.locked[i]) rows[i].clear();
    else for(const j of rows[i].keys()) if(g.locked[j]) rows[i].delete(j);
  }
  return rows;
}

function galerkin(rows,fine,coarse) {
  const out=sparse(coarse.size);
  for(let i=0;i<rows.length;i++){
    const left=fine.transfer[i>>1];
    for(const [j,a] of rows[i]) {
      const right=fine.transfer[j>>1], v=a/(left.length*right.length);
      if(!v) continue;
      for(const l of left) if(!coarse.locked[2*l+(i&1)])
        for(const r of right) if(!coarse.locked[2*r+(j&1)])
          addEntry(out[2*l+(i&1)],2*r+(j&1),v);
    }
  }
  return out;
}

// Choose the narrower band from two coordinate orderings.
function bottomSolver(rows,g) {
  let order,w=Infinity;
  const components=g.components||2;
  const orders=components===3?["xyz","xzy","yxz","yzx","zxy","zyx"]:["xy","yx"];
  for(const [a,b,c] of orders){
    const ids=g.nodes.map((_,i)=>i)
      .sort((i,j)=>g.nodes[i][a]-g.nodes[j][a]||g.nodes[i][b]-g.nodes[j][b]||(c?g.nodes[i][c]-g.nodes[j][c]:0))
      .flatMap(i=>components===3?[3*i,3*i+1,3*i+2]:[2*i,2*i+1]).filter(i=>!g.locked[i]);
    const index=new Int32Array(g.size);
    ids.forEach((v,i)=>index[v]=i);
    let width=1;
    ids.forEach((v,i)=>{for(const j of rows[v].keys()) width=Math.max(width,i-index[j]+1)});
    if(width<w){w=width;order=ids}
  }
  const n=order.length;
  const L=zeros(w*n);
  for(let i=0;i<n;i++){
    const lo=Math.max(0,i-w+1);
    for(let j=lo;j<=i;j++){
      let a=rows[order[i]].get(order[j])||0;
      for(let k=lo;k<j;k++) a-=L[i*w+i-k]*L[j*w+j-k];
      if(i===j && !(a>0)) throw Error("Singular coarse grid. Check geometry and restraints.");
      L[i*w+i-j]=i===j?Math.sqrt(a):a/L[j*w];
    }
  }
  return (b,x)=>{
    for(let i=0;i<n;i++){
      let a=b[order[i]];
      for(let j=Math.max(0,i-w+1);j<i;j++) a-=L[i*w+i-j]*x[order[j]];
      x[order[i]]=a/L[i*w];
    }
    for(let i=n-1;i>=0;i--){
      let a=x[order[i]];
      for(let j=i+1;j<Math.min(n,i+w);j++) a-=L[j*w+j-i]*x[order[j]];
      x[order[i]]=a/L[i*w];
    }
  };
}

function compressRows(rows,size) {
  const start=new Int32Array(size+1),diag=zeros(size);
  const col=[],val=[];
  rows.forEach((row,i)=>{
    diag[i]=row.size?1/row.get(i):0;
    for(const [j,a] of row) if(i!==j&&a){col.push(j);val.push(a)}
    start[i+1]=col.length;
  });
  return {start,diag,J:Int32Array.from(col),A:Float64Array.from(val)};
}

function cycle(levels,t,levelMatrix) {
  const components=levels[0].components||2;
  function setup(k,rows) {
    const g=levels[k];
    if(k===levels.length-1) return bottomSolver(rows,g);
    const coarse=levels[k+1], bc=zeros(coarse.size),xc=zeros(coarse.size);
    const next=setup(k+1,levelMatrix?levelMatrix(coarse):galerkin(rows,g,coarse));
    const {start,diag,J,A}=rows.start?rows:compressRows(rows,g.size);
    function sweep(b,x,dir){
      for(let i=dir===1?0:g.size-1;i>=0&&i<g.size;i+=dir){
        let sum=b[i];
        for(let j=start[i];j<start[i+1];j++) sum-=A[j]*x[J[j]];
        x[i]=sum*diag[i];
      }
    }
    return (b,x)=>{
      x.fill(0);
      sweep(b,x,1);
      bc.fill(0);
      for(let i=0;i<g.size;i++) if(diag[i]){
        let r=b[i]-x[i]/diag[i];
        for(let j=start[i];j<start[i+1];j++) r-=A[j]*x[J[j]];
        const list=g.transfer[Math.floor(i/components)];
        for(const id of list) bc[components*id+i%components]+=r/list.length;
      }
      next(bc,xc);
      for(let i=0;i<g.size;i++) if(diag[i]){
        const list=g.transfer[Math.floor(i/components)];
        for(const id of list) x[i]+=xc[components*id+i%components]/list.length;
      }
      sweep(b,x,-1);
    };
  }
  return setup(0,levelMatrix?levelMatrix(levels[0]):reference(levels[0],t));
}

// Solve K du = residual. The V-cycle stays fixed across secant updates.
function pcg(apply,pre,b,tol,limit=250) {
  const x=zeros(b.length),r=b.slice(),z=zeros(b.length),p=zeros(b.length),q=zeros(b.length);
  let old=0;
  const goal=dot(b,b)*tol**2;
  if(!goal) return {x,it:0};
  for(let it=1;it<=limit;it++){
    pre(r,z);
    const rz=dot(r,z), beta=it===1?0:rz/old;
    for(let j=0;j<p.length;j++) p[j]=z[j]+beta*p[j];
    apply(p,q);
    const step=rz/dot(p,q);
    if(!(step>0&&Number.isFinite(step))) break;
    axpy(x,step,p);
    axpy(r,-step,q);
    if(dot(r,r)<=goal) return {x,it};
    old=rz;
  }
  throw Error("Linear correction did not converge.");
}
