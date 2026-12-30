'use strict';
// Find the large, evenly spaced pairs without including the smaller number
// spellings, dates and rules immediately above and below the row.
function pairLine(source,threshold=118) {
  const w=400,h=Math.round(source.height*w/source.width);
  if(h<640 || h>1060) return null;
  const image=document.createElement('canvas');
  image.width=w;image.height=h;
  const ctx=image.getContext('2d');
  ctx.drawImage(source,0,0,w,h);
  const data=ctx.getImageData(0,0,w,h).data;
  const ink=(x,y)=>data[4*(w*y+x)+1]<threshold;
  const start=Math.round(h*.46), end=Math.round(h*.73);
  let best;
  const seen=new Uint8Array(w*h);
  const chars=[];
  for(let y=start;y<end;y++) for(let x=10;x<w-10;x++) {
    const p=y*w+x;
    if(seen[p] || !ink(x,y)) continue;
    let left=x,right=x,top=y,bottom=y;
    const queue=[p]; seen[p]=1;
    for(let i=0;i<queue.length;i++){
      const pos=queue[i], a=pos%w,b=Math.floor(pos/w);
      left=Math.min(left,a);right=Math.max(right,a);top=Math.min(top,b);bottom=Math.max(bottom,b);
      for(const offset of [-1,1,-w,w]) {
        const q=pos+offset;
        if(q%w<6 || q%w>w-7 || q<w*start || q>=w*end || seen[q] || data[4*q+1]>=threshold) continue;
        seen[q]=1;queue.push(q);
      }
    }
    if(bottom-top<20 || bottom-top>48 || right-left<6 || right-left>58 || queue.length<95) continue;
    chars.push({left,right,top,bottom,cy:(top+bottom)/2});
  }
  for(const c of chars) {
    const row=chars.filter(x=>Math.abs(x.cy-c.cy)<9).sort((a,b)=>a.left-b.left);
    if(row.length<4 || row.length>10) continue;
    if(row.length===7 && row[1].left-row[0].right>25 &&
       row.every((x,i)=>x.right-x.left<32 && (i<2 ||
         (x.left-row[i-1].left>32 && x.left-row[i-1].left<62)))) {
      best={size:210,letter:row[0],pairs:row.slice(1),singles:true};
      break;
    }
    const hasLetter=row.length===9 && row[1].left-row[0].right>27;
    const bonus=row.length===10;
    const letter=hasLetter ? row.shift() : null;
    const pairs=[];
    for(const [index,x] of row.entries()) {
      const last=pairs.at(-1);
      if(last && (row.length>=8 ? index%2===1 && x.left-last.right<22 : x.left-last.right<18)) {
        last.right=x.right;last.top=Math.min(last.top,x.top);last.bottom=Math.max(last.bottom,x.bottom);
      } else pairs.push({...x});
    }
    if(pairs.length!==(bonus?5:4) || pairs.some(p=>p.right-p.left<25 || p.right-p.left>66)) continue;
    if(pairs.some((p,i)=>i && (p.left-pairs[i-1].left<54 || p.left-pairs[i-1].left>111))) continue;
    if(bonus && pairs[4].left-pairs[3].right < 27) continue;
    const size=pairs.reduce((sum,p)=>sum+p.bottom-p.top,0);
    if(!best || size>best.size) best={size,pairs,letter,bonus};
  }
  if(!best) return threshold===118?pairLine(source,142):null;
  const strip=function(binary) {
    const boxes=best.letter?[best.letter,...best.pairs]:best.pairs;
    const canvas=document.createElement('canvas');
    canvas.width=boxes.length*120+40;canvas.height=98;
    const out=canvas.getContext('2d');
    out.fillStyle='white';out.fillRect(0,0,canvas.width,98);
    boxes.forEach(({left,right,top,bottom},i)=>{
      const width=right-left+5,height=bottom-top+5;
      const dx=20+120*i;
      out.drawImage(image,left-2,top-2,width,height,dx,12,Math.min(110,Math.round(width*74/height)),74);
    });
    const pic=out.getImageData(0,0,canvas.width,98);
    for(let i=0;i<pic.data.length;i+=4) {
      const g=pic.data[i+1];
      pic.data[i]=pic.data[i+1]=pic.data[i+2]=binary?(g<threshold+6?0:255):2*(g-threshold+63);
    }
    out.putImageData(pic,0,0);
    return canvas;
  };
  strip.type=best.singles?'singles':best.letter?'letter':best.bonus?'bonus':'pairs';
  return strip;
}
async function readPairLine(worker,source,corrected) {
  const original=pairLine(source), flat=pairLine(corrected);
  if(!original && !flat) return null;
  if(original && flat && original.type!==flat.type) return null;
  const type=(original||flat).type;
  const allowed=type==='letter' || type==='singles'?'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789 ':'0123456789 ';
  await deadline(worker.setParameters({tessedit_pageseg_mode:'7',tessedit_char_whitelist:allowed}),3000,'OCR setup timed out.');
  const readings=[];
  const attempts=[[original||flat,false],[flat||original,true]];
  if(original && flat) attempts.push([flat,false],[original,true]);
  for(const [make,binary] of attempts) {
    const {data}=await deadline(worker.recognize(make(binary)),5000,'Number reading timed out.');
    const raw=data.text.replace(/\s+/g,'');
    if(type==='singles') {
      if(/^[A-Z]\d{6}$/.test(raw)) readings.push([...raw].join(' '));
      continue;
    }
    if(!(type==='bonus'?/^\d{10}$/:type==='letter'?/^[A-Z]\d{8}$/:/^\d{8}$/).test(raw)) continue;
    const digits=type==='letter'?raw.slice(1):raw;
    const groups=digits.match(/\d\d/g);
    if(groups.slice(0,4).some((s,i)=>s==='00' || (i && s<=groups[i-1]))) continue;
    if(type==='bonus') groups.splice(4,0,'+');
    if(type==='letter') groups.unshift(raw[0]);
    readings.push(groups.join(' '));
  }
  if(readings.length>=2 && new Set(readings).size===1) return {value:readings[0],count:readings.length};
  return null;
}
function readZodiacText(value) {
  const signs=new Set((String(value||'').match(/[\p{L}\p{M}]+/gu)||[]).map(zodiacName).filter(Boolean));
  return signs.size===1?[...signs][0]:'';
}
async function readPrintedZodiac(worker,source) {
  if(source.width/source.height>.68) return '';
  const {width,height}=source;
  async function read([left,top,right,bottom],mode) {
    const crop=document.createElement('canvas');
    const w=(right-left)*width,h=(bottom-top)*height,scale=Math.min(5,740/w);
    crop.width=Math.ceil(w*scale)+20;crop.height=Math.ceil(h*scale)+20;
    const context=crop.getContext('2d');
    context.fillStyle='white';
    context.fillRect(0,0,crop.width,crop.height);
    context.imageSmoothingQuality='high';
    context.drawImage(source,left*width,top*height,w,h,10,10,w*scale,h*scale);
    await deadline(worker.setParameters({tessedit_pageseg_mode:mode,tessedit_char_whitelist:''}),
      3000,'Zodiac OCR setup timed out.');
    const {data}=await deadline(worker.recognize(crop),6000,'Zodiac reading timed out.');
    return readZodiacText(data.text);
  }
  try {
    const narrow=await read([.145,.520,.30,.535],'8');
    const padded=await read([.14,.519,.30,.541],'8');
    if(narrow && padded) return narrow===padded?narrow:'';
    const wide=await read([.02,.425,.38,.607],'11');
    const lower=await read([.035,.545,.37,.603],'7');
    const values=[narrow,padded,wide,lower].filter(Boolean);
    return values.length>=2 && new Set(values).size===1?values[0]:'';
  } finally {
    await deadline(worker.setParameters({tessedit_pageseg_mode:'3',tessedit_char_whitelist:''}),
      3000,'OCR reset timed out.');
  }
}
