import assert from "node:assert/strict";

export const events=["cracked","crushed","yielded"];
const median=x=>[...x].sort((a,b)=>a-b)[Math.floor(x.length/2)];
export const timing=record=>{
  const grid=median(record.timings.grid),fe=median(record.timings.hex8);
  const center=median(record.timings.center);
  const auto=median(record.timings.auto);
  return {grid,fe,auto,center,speed:fe/grid,cost:grid/center,vsAuto:auto/grid};
};
const ordinate=(s,p)=>p.drive?s.driveForce:s.maxU;
const norm=a=>Math.sqrt(a.reduce((s,v)=>s+v*v,0));
function volume(p,r,event){
  return r.cells.filter(c=>{
    const m=p.materials[c.region-1];
    return event==="yielded"?m.law==="rc"&&m.rho.some(x=>x>0):m.law!=="steel";
  }).length;
}
export function summarize(r,p){
  const nq=r.nq;
  const denom=Object.fromEntries(events.map(e=>[e,volume(p,r,e)*nq]));
  const stages=r.stages.map(s=>{
    const external=[0,0,0];
    r.pattern.forEach((v,i)=>external[i%3]+=v*s.factor/1000);
    const imbalance=norm(s.total.map((v,i)=>v+external[i]));
    assert.ok(s.error<1e-7&&imbalance<.001&&norm(s.moment)<.001,"Failed equilibrium check");
    const entry={factor:s.factor,response:ordinate(s,p),maxU:s.maxU,driveForce:s.driveForce,
      maxOpening:s.maxOpening,maxPlastic:s.maxPlastic,error:s.error,imbalance,moment:norm(s.moment),
      iterations:s.iterations,cycles:s.cycles};
    const cells=denom.cracked/nq;
    entry.samples=s.counts?s.offsets.at(-1):cells*nq;
    entry.meanSamples=entry.samples/cells;
    entry.refinedCells=s.counts?s.counts.reduce((n,k)=>n+(k>1),0):nq>1?cells:0;
    for(const event of events)entry[event]=denom[event]?s.hits[event]/denom[event]:null;
    return entry;
  });
  const onset={};
  for(const event of events){
    const index=stages.findIndex(s=>s[event]>0);
    onset[event]=index<0?null:[stages[index-1].factor,stages[index].factor];
  }
  const meanSamples=stages.slice(1).reduce((s,x)=>s+x.meanSamples,0)/(stages.length-1);
  return {mask:r.mask,nq,meanSamples,cells:r.cells.length,nodes:r.nodes.length,points:stages.at(-1).samples,cycles:r.totalCycles,
    retries:r.retries,reason:r.reason,onset,stages};
}

// Use only actual common nominal targets, so a failed increment or a
// cutback cannot silently alter the comparison domain or weight.
export function compare(grid,fe,p){
  assert.deepEqual(grid.nodes,fe.nodes);
  const pairs=[];
  for(let i=1;i<=p.steps;i++){
    const at=r=>r.stages.find(s=>s.factor===i/p.steps);
    const a=at(grid),b=at(fe);
    if(!a||!b)break;
    pairs.push([a,b]);
  }
  if(!pairs.length)throw Error("No common loaded stage.");
  const [a,b]=pairs.at(-1);
  const diff=pairs.map(([x,y])=>ordinate(x,p)-ordinate(y,p));
  const ref=pairs.map(([,y])=>ordinate(y,p));
  const peak=r=>Math.max(...r.stages.filter(s=>s.factor<=a.factor).map(s=>Math.abs(ordinate(s,p))));
  const stats={commonSteps:pairs.length,lastFactor:a.factor,curveError:norm(diff)/norm(ref),
    peakGrid:peak(grid),peakFE:peak(fe),finalGrid:ordinate(a,p),finalFE:ordinate(b,p),
    finalNodeError:norm(a.u.map((v,i)=>v-b.u[i]))/norm(b.u),events:{}};
  // A sample on an unsplit axis represents both reference half-cells.
  const ids=Array.from({length:8},(_,i)=>i).filter(i=>(i&grid.mask)===i);
  const mapped=Array.from({length:8},(_,i)=>ids.indexOf(i&grid.mask));
  assert.equal(ids.length,grid.nq);
  for(const event of events){
    const denom=volume(p,grid,event);
    if(!denom){stats.events[event]=null;continue}
    const state=(s,i,m)=>{
      const j=11*i,limit=1e-10*m.E*1000;
      if(event==="cracked")return s.history[j]>m.ft+limit;
      if(event==="crushed")return s.history[j+1]>1.6*m.fc+limit;
      return Math.max(s.history[j+5],s.history[j+6],s.history[j+7])>1e-10;
    };
    let both=0,union=0;
    for(let i=0;i<grid.cells.length;i++){
      const m=p.materials[grid.cells[i].region-1];
      if(m.law==="steel")continue;
      for(let q=0;q<8;q++){
        const index=a.offsets?a.offsets[i]+(a.counts[i]===1?0:mapped[q]):grid.nq*i+mapped[q];
        const hit=state(a,index,m);
        const gp=state(b,8*i+q,m);
        if(hit&&gp)both++;
        if(hit||gp)union++;
      }
    }
    const fraction=x=>x.hits[event]/(denom*grid.nq);
    const reference=y=>y.hits[event]/(denom*8);
    const pathRMS=norm(pairs.map(([x,y])=>fraction(x)-reference(y)))/Math.sqrt(pairs.length);
    stats.events[event]={grid:fraction(a),fe:reference(b),overlap:union?both/union:null,pathRMS};
  }
  return stats;
}
