function grid(p,geo,n,coarse) {
  const nodes=[], index=new Map(), blocks=[], cells=[], transfer=[];
  const fine=n===p.depth, panels=new Map();
  function vertex(x,y) {
    const scale=geo.spacing?1/geo.spacing:1e6;
    const key=Math.round(x*scale)+","+Math.round(y*scale);
    if(!index.has(key)){
      index.set(key,nodes.length);
      nodes.push({x,y,fixed:false,...geo.vertex?.(x,y)});
    }
    return index.get(key);
  }
  for(const [k,b] of geo.blocks.entries()){
    const nx=b.nx*n,ny=b.ny*n,dx=b.w/nx,dy=b.h/ny, ids=[];
    blocks.push({ids,nx,ny});
    for(let j=0;j<=ny;j++) for(let i=0;i<=nx;i++) {
      const id=vertex(b.x+i*dx,b.y+j*dy);
      ids.push(id);
      if(coarse && !transfer[id]) {
        const parent=coarse.blocks[k], list=[];
        for(let y=j>>1;y<=Math.ceil(j/2);y++) for(let x=i>>1;x<=Math.ceil(i/2);x++)
          list.push(parent.ids[y*(parent.nx+1)+x]);
        transfer[id]=list;
      }
      if(!fine||!i||!j) continue;
      const t=ids.length-1;
      const v=[ids[t-nx-2],ids[t-nx-1],id,ids[t-1]];
      const [rx,ry]=b.mat?[b.rx,b.ry]:geo.ratios(p,b.kind,i-1,j-1,n,dx,dy);
      const key=rx+","+ry;
      if(!b.mat&&!panels.has(key)) panels.set(key,material(p,rx,ry));
      const mat=b.mat||panels.get(key);
      const cell={v,dx,dy,region:b.region,kind:b.kind,line:b.line,floor:b.floor,rx,ry,mat,history:[0,0],
        // Mixed difference penalty suppresses alternating displacements.
        penalty:mat.E*(mat.thickness??p.width)*(dx/dy+dy/dx)/24};
      cells.push(cell);
      if(geo.load) geo.load(b,n,v,nodes);
    }
  }
  const locked=Uint8Array.from(nodes.flatMap(v=>[+v.fixed,+v.fixed]));
  return {nodes,blocks,cells,transfer,n,size:2*nodes.length,locked};
}

