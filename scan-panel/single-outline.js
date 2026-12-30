'use strict';
function singleOutline(source) {
  if(source.height < source.width) return null;
  const thumb=document.createElement('canvas');
  thumb.width=256;
  thumb.height=Math.round(source.height*thumb.width/source.width);
  if(thumb.height>640) return null;
  const {width:w,height:h}=thumb;
  const ctx=thumb.getContext('2d');
  ctx.drawImage(source,0,0,w,h);
  const {data}=ctx.getImageData(0,0,w,h);
  const paper=(x,y)=>{
    const i=4*(y*w+x), r=data[i],g=data[i+1],b=data[i+2];
    return Math.min(r,g,b)>82 && Math.max(r,g,b)-Math.min(r,g,b)<28;
  };
  function edge(vertical,reverse) {
    const along=vertical?h:w, across=vertical?w:h, samples=[];
    for(let i=Math.round(along*(vertical?.24:.34));i<along*(vertical?.76:.66);i+=2) {
      let candidates=0;
      for(let j=1;j<across*.37;j++) {
        const k=reverse?across-1-j:j, previous=k+(reverse?1:-1), next=k+(reverse?-1:1);
        const isPaper=p=>vertical?paper(p,i):paper(i,p);
        if(!isPaper(previous) && isPaper(k) && isPaper(next)) {
          samples.push([i,k]);
          if(!vertical || !reverse || ++candidates===5) break;
        }
      }
    }
    const fit=(a,b)=>[(b[1]-a[1])/(b[0]-a[0]),a[1]-a[0]*(b[1]-a[1])/(b[0]-a[0])];
    let best=null,count=0;
    for(const a of samples) for(const b of samples) {
      if(b[0]-a[0]<along*.16) continue;
      const [slope,offset]=fit(a,b);
      if(Math.abs(slope)>.20) continue;
      let support=0,previous=-1;
      for(const [i,k] of samples) {
        if(i!==previous && Math.abs(k-i*slope-offset)<=1.5) {support++;previous=i;}
      }
      if(support>count) {best=[slope,offset];count=support;}
    }
    return count>along*.09?best:null;
  }
  const left=edge(true,false),right=edge(true,true),top=edge(false,false),bottom=edge(false,true);
  if(!left || !right || !top || !bottom) return null;
  function intersect([v,x0],[s,y0]) {
    const x=(v*y0+x0)/(1-v*s);
    return [x,s*x+y0];
  }
  const corners=[intersect(left,top),intersect(right,top),intersect(right,bottom),intersect(left,bottom)];
  const width=corners[1][0]-corners[0][0], height=corners[3][1]-corners[0][1];
  if(width<w*.28 || height<h*.48 || width/height<.34 || width/height>.64 ||
     corners.some(([x,y])=>x<0||y<0||x>=w||y>=h)) return null;
  return corners.map(([x,y],i)=>[(x+(i===0||i===3?-2:2))*source.width/w,
    (y+(i<2?-2:2))*source.height/h].map((v,j)=>Math.max(0,Math.min((j?source.height:source.width)-1,v))));
}
