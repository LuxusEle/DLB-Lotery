// Browser-only image geometry, QR parsing and OCR reconciliation. No storage or network calls.
function deadline(work, milliseconds, message) {
  let timer;
  const expiry = new Promise((_,reject) => {
    timer = setTimeout(() => reject(new Error(message)),milliseconds);
  });
  return Promise.race([work,expiry]).finally(() => clearTimeout(timer));
}

function splitRegion(source,corners,turnLeft) {
  const xs = corners.map(([x]) => x);
  const ys = corners.map(([,y]) => y);
  const x = Math.floor(Math.min(...xs));
  const y = Math.floor(Math.min(...ys));
  const width = Math.ceil(Math.max(...xs))-x+1;
  const height = Math.ceil(Math.max(...ys))-y+1;
  const canvas = document.createElement('canvas');
  canvas.width = turnLeft ? height : width;
  canvas.height = turnLeft ? width : height;
  const ctx = canvas.getContext('2d');
  if (turnLeft) {
    ctx.translate(0,width);
    ctx.rotate(-Math.PI/2);
  }
  ctx.fillStyle='#fff';
  ctx.fillRect(0,0,width,height);
  ctx.beginPath();
  for(const [px,py] of corners) ctx.lineTo(px-x,py-y);
  ctx.closePath();
  ctx.clip();
  ctx.drawImage(source,x,y,width,height,0,0,width,height);
  return canvas;
}

function sheetGutters(data,width,height) {
  function isLight(x,y) {
    const i = 4*(y*width+x);
    return Math.min(data[i],data[i+1],data[i+2]) >= 150;
  }
  function score(axis,line,from,to) {
    let count = 0;
    for (let i=from; i<to; i++) {
      count += axis === 'x' ? isLight(line,i) : isLight(i,line);
    }
    return count/(to-from);
  }
  function find(axis,expected,from,to) {
    const size = axis === 'x' ? width : height;
    const first = Math.round((expected-.038)*size);
    const last = Math.round((expected+.038)*size);
    const shoulder = Math.max(4,Math.round(.023*size));
    const candidates = [];
    for (let line=first; line<=last; line++) {
      const strength = score(axis,line,from,to);
      const contrast = strength-(score(axis,line-shoulder,from,to)+score(axis,line+shoulder,from,to))/2;
      if (strength >= .78 && contrast >= .16) candidates.push({line,strength,contrast});
    }
    if (!candidates.length) return null;
    const best = candidates.reduce((a,b) => b.strength+b.contrast > a.strength+a.contrast ? b : a);
    const nearby = candidates.filter(item => Math.abs(item.line-best.line) <= 2);
    return nearby.reduce((sum,item) => sum+item.line,0)/nearby.length;
  }
  const middle = find('y',.5,Math.round(.04*width),Math.round(.96*width));
  if (middle === null) return null;
  const rows = [];
  for (const [top,bottom] of [[0,middle],[middle,height-1]]) {
    const margin = Math.round((bottom-top)*.13);
    const edges = [.2,.4,.6,.8].map(at => find('x',at,Math.ceil(top+margin),Math.floor(bottom-margin)));
    if (edges.includes(null)) return null;
    rows.push({top,bottom,edges:[0,...edges,width-1]});
  }
  return rows;
}
function detectSheet(source) {
  if (source.width/source.height < 1.04 || source.width/source.height > 1.8) return null;
  const thumb = document.createElement('canvas');
  thumb.width = 320;
  thumb.height = Math.round(320*source.height/source.width);
  const ctx = thumb.getContext('2d');
  ctx.drawImage(source,0,0,thumb.width,thumb.height);
  const rows = sheetGutters(ctx.getImageData(0,0,thumb.width,thumb.height).data,thumb.width,thumb.height);
  if (!rows) return null;
  const sx = (source.width-1)/(thumb.width-1), sy = (source.height-1)/(thumb.height-1);
  return rows.flatMap(({top,bottom,edges}) => edges.slice(0,-1).map((left,index) => {
    const right = edges[index+1];
    return [[left*sx,top*sy],[right*sx,top*sy],[right*sx,bottom*sy],[left*sx,bottom*sy]];
  }));
}

function perspective(corners) {
  const [a,b,c,d] = corners;
  const distance = (p,q) => Math.hypot(p[0]-q[0], p[1]-q[1]);
  const cross = (p,q,r) => (q[0]-p[0])*(r[1]-q[1]) - (q[1]-p[1])*(r[0]-q[0]);
  if (corners.some((p,i) => cross(p,corners[(i+1)%4],corners[(i+2)%4]) < 1))
    throw new Error('Select four distinct corners clockwise, starting at the top-left.');
  const width = Math.max(2, Math.round(Math.max(distance(a,b), distance(d,c))));
  const height = Math.max(2, Math.round(Math.max(distance(a,d), distance(b,c))));
  const [dx1,dy1] = [b[0]-c[0], b[1]-c[1]];
  const [dx2,dy2] = [d[0]-c[0], d[1]-c[1]];
  const [dx3,dy3] = [a[0]-b[0]+c[0]-d[0], a[1]-b[1]+c[1]-d[1]];
  const det = dx1*dy2 - dx2*dy1;
  const g = (dx3*dy2 - dx2*dy3)/det;
  const h = (dx1*dy3 - dx3*dy1)/det;
  const ax = (1+g)*b[0]-a[0], bx = (1+h)*d[0]-a[0];
  const ay = (1+g)*b[1]-a[1], by = (1+h)*d[1]-a[1];
  function project(u,v) {
    const denominator = 1+g*u+h*v;
    return [(a[0]+ax*u+bx*v)/denominator,(a[1]+ay*u+by*v)/denominator];
  }
  return {width,height,project};
}
function flatten(source, corners, sharpen=true, limit=1800) {
  const {width,height,project} = perspective(corners);
  const canvas = document.createElement('canvas');
  const scale = Math.min(1,limit/Math.max(width,height));
  canvas.width = Math.max(2,Math.round(width*scale));
  canvas.height = Math.max(2,Math.round(height*scale));
  const ctx = canvas.getContext('2d');
  const output = ctx.createImageData(canvas.width,canvas.height);
  const xs = corners.map(([x]) => x), ys = corners.map(([,y]) => y);
  const cropX = Math.max(0,Math.floor(Math.min(...xs)));
  const cropY = Math.max(0,Math.floor(Math.min(...ys)));
  const cropWidth = Math.min(source.width,Math.ceil(Math.max(...xs))+1)-cropX;
  const cropHeight = Math.min(source.height,Math.ceil(Math.max(...ys))+1)-cropY;
  const pixels = source.getContext('2d').getImageData(cropX,cropY,cropWidth,cropHeight).data;
  for (let y=0; y<canvas.height; y++) {
    const v = y/(canvas.height-1);
    for (let x=0; x<canvas.width; x++) {
      const u = x/(canvas.width-1);
      const [px,py] = project(u,v);
      const sx = Math.max(0, Math.min(cropWidth-1,px-cropX));
      const sy = Math.max(0, Math.min(cropHeight-1,py-cropY));
      const x0 = Math.floor(sx);
      const y0 = Math.floor(sy);
      const x1 = Math.min(x0+1,cropWidth-1);
      const y1 = Math.min(y0+1,cropHeight-1);
      const fx = sx-x0;
      const fy = sy-y0;
      const topLeft = 4*(y0*cropWidth+x0);
      const topRight = 4*(y0*cropWidth+x1);
      const bottomLeft = 4*(y1*cropWidth+x0);
      const bottomRight = 4*(y1*cropWidth+x1);
      const di = 4*(y*canvas.width+x);
      for (let channel=0; channel<4; channel++) {
        const top = pixels[topLeft+channel]*(1-fx)+pixels[topRight+channel]*fx;
        const bottom = pixels[bottomLeft+channel]*(1-fx)+pixels[bottomRight+channel]*fx;
        output.data[di+channel] = top*(1-fy)+bottom*fy;
      }
    }
  }
  if (sharpen) sharpenPrint(output);
  ctx.putImageData(output,0,0);
  return canvas;
}
function sharpenPrint({data,width,height}) {
  const luminance = new Float32Array(width*height);
  for (let i=0; i<luminance.length; i++) {
    const pixel = i*4;
    luminance[i] = .213*data[pixel]+.715*data[pixel+1]+.072*data[pixel+2];
  }
  for (let y=1; y<height-1; y++) {
    for (let x=1; x<width-1; x++) {
      const i = y*width+x;
      const neighbors = (luminance[i-1]+luminance[i+1]+luminance[i-width]+luminance[i+width])/4;
      const detail = luminance[i]-neighbors;
      if (Math.abs(detail) < 4) continue;
      const adjustment = Math.max(-6,Math.min(6,detail*.25));
      for (let channel=0; channel<3; channel++) data[i*4+channel] += adjustment;
    }
  }
}

function png(canvas) {
  return new Promise((resolve,reject) => canvas.toBlob(blob => {
    if (blob) resolve(blob);
    else reject(new Error('Could not encode PNG.'));
  }));
}
function labeledScan(canvas,id,record={}) {
  const labelHeight = 60;
  const padding = 12;
  const exportCanvas = document.createElement('canvas');
  exportCanvas.width = 480;
  exportCanvas.height = 1080;
  const ctx = exportCanvas.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0,0,exportCanvas.width,exportCanvas.height);
  ctx.fillStyle = '#111';
  ctx.font = 'bold 24px monospace';
  ctx.fillText(id,16,40,record.slot?330:448);
  if(record.slot) {
    ctx.font='bold 19px monospace';
    ctx.fillText('R'+(Math.floor((record.slot-1)/5)+1)+' / C'+((record.slot-1)%5+1),365,40);
  }
  ctx.imageSmoothingQuality = 'high';
  const footer=record.verificationId || record.ticket ? 64 : 0;
  if(footer) {
    ctx.font='bold 20px monospace';
    ctx.fillText(record.verificationId || '',16,1034);
    ctx.font='18px monospace';
    if(record.ticket) ctx.fillText('QR '+record.ticket.serial,16,1061);
  }
  const availableHeight = exportCanvas.height-labelHeight-padding-footer;
  const scale = Math.min((exportCanvas.width-2*padding)/canvas.width,availableHeight/canvas.height);
  const width = Math.round(canvas.width*scale);
  const height = Math.round(canvas.height*scale);
  ctx.drawImage(canvas,Math.round((exportCanvas.width-width)/2),
    labelHeight+Math.round((availableHeight-height)/2),width,height);
  return exportCanvas;
}
function tidyNumberSet(text) {
  for (const line of text.toUpperCase().split(/\r?\n/)) {
    const normalized = line.trim().replace(/\s+/g,' ');
    const compact = normalized.match(/^([A-Z])\s*(\d{2})\s*(\d{2})\s*(\d{2})\s*(\d{2})$/);
    if (compact) return compact.slice(1).join(' ');
    const spaced = normalized.match(/^(?:([A-Z])\s*)?(\d{1,2}(?: \d{1,2}){2,5})(?:\s*\+\s*(\d{1,2}))?$/);
    if (spaced) return [spaced[1],spaced[2],spaced[3] && '+ '+spaced[3]].filter(Boolean).join(' ');
  }
  return '';
}
function auditNumberReads(ticketText,stripText,requireFourPairs=false) {
  function candidate(text) {
    for (const line of text.split(/\r?\n/)) {
      const set = tidyNumberSet(line);
      if (!set) continue;
      const groups = set.split('+')[0].match(/\d+/g);
      if (groups.some(group => group.length !== groups[0].length)) continue;
      if (requireFourPairs && (groups.length !== 4 || groups[0].length !== 2 || set.includes('+'))) continue;
      return set;
    }
    return '';
  }
  const full = candidate(ticketText);
  const strip = candidate(stripText);
  if (full && strip && full !== strip) return {numberSet:'',numberAudit:'OCR reads disagree'};
  if (requireFourPairs && (!full || !strip)) return {numberSet:'',numberAudit:full || strip ?
    'One OCR read could not be confirmed' : 'No complete OCR read'};
  return {numberSet:strip || full,numberAudit:full && strip ? 'Two OCR reads agree' :
    (full || strip ? 'One OCR read' : 'No complete OCR read')};
}

function tidySerial(text) {
  for (const line of text.split(/\r?\n/)) {
    const value = line.trim();
    if (/^\d{14,15}$|^\d{4}-\d{10}-\d-\d{2}$/.test(value)) return value;
  }
  return '';
}

function compareQr(available,before,after) {
  if (!available) return 'Reader unavailable';
  if (before && after) return before === after ? 'Payload preserved' : 'Payload mismatch';
  if (before) return 'Source only';
  if (after) return 'Corrected scan only';
  return 'Unreadable in both images';
}

function drawDate(value) {
  const date=String(value || '').replace(/[./]/g,'-');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return '';
  const parsed=new Date(date+'T00:00:00Z');
  return Number.isFinite(+parsed) && parsed.toISOString().slice(0,10)===date ? date : '';
}
function parseTicket(raw) {
  // Parse whole known layouts only. Preserve the received bytes as text on the record.
  const s=String(raw || '').trim().replace(/\s+/g,' ');
  let m=s.match(/^(LAGNA WASANA|SUPER BALL) (\d{3,6}) (\d{4}[./-]\d\d[./-]\d\d) (\d{16}) ((?:\d\d ){3}\d\d) ([A-Z]+|\d{1,5}) ((?:https?:\/\/)?(?:www\.)?dlb\.lk\/?)$/i);
  if(m) {
    const [,name,draw,date,serial,nums,extra,website]=m;
    const zodiac=/^LAGNA/i.test(name);
    if(!drawDate(date) || !serial.startsWith(draw) ||
        !(zodiac ? /^[A-Z]+$/i : /^\d{1,5}$/).test(extra)) return null;
    return {board:'DLB',lottery:zodiac?'Lagna Wasana':'Super Ball',draw,drawDate:drawDate(date),
      serial,letter:'',numbers:nums.split(' '),extra,extraLabel:zodiac?'Zodiac':'Special number',website};
  }
  const g=s.match(/^Govi Setha (\d{4}) (\d{4}[./-]\d\d[./-]\d\d) (\d{15}) ([A-Z]) ((?:\d\d ){3}\d\d) (https?:\/\/r\.nlb\.lk\/[A-Z0-9]+)$/i);
  const n=s.match(/^(Dhana Nidhanaya|NLB Jaya) (\d{4}) ([A-Z]) ((?:\d{1,2} ){3}\d{1,2})(?: ([A-Z]))? (\d{4}[./-]\d\d[./-]\d\d) (\d{15}) (https?:\/\/r\.nlb\.lk\/[A-Z0-9]+)$/i);
  if(!g && !n) return null;
  const lottery=g?'Govi Setha':/^Dhana/i.test(n[1])?'Dhana Nidhanaya':'NLB Jaya';
  const [draw,date,serial,letter,nums,extra,website]=g?[g[1],g[2],g[3],g[4],g[5],'',g[6]]:
    [n[2],n[6],n[7],n[3],n[4],n[5]||'',n[8]];
  const numbers=nums.split(' ');
  if(!drawDate(date) || serial.slice(4,8)!==draw ||
    (lottery==='Dhana Nidhanaya')!==Boolean(extra) ||
    numbers.some(num=>num.length!==(lottery==='NLB Jaya'?1:2)) ||
    website.split('/').pop()!==serial+letter+numbers.join('')+extra) return null;
  return {board:'NLB',lottery,draw,drawDate:drawDate(date),serial,letter,numbers,
    extra,extraLabel:extra?'Extra letter':'',website};
}
function qrNumbers(ticket) {
  return ticket ? [ticket.letter,...ticket.numbers].filter(Boolean).join(' ') : '';
}
function compactSerial(value) { return String(value || '').replace(/[\s-]/g,''); }
function compareSerial(record) {
  if(!record.ticket) return record.qr?'Unsupported QR':'QR unread';
  const input=compactSerial(record.printedSerial);
  if(!input) return 'Not compared';
  return input===record.ticket.serial?'Matches QR':'Different serial';
}
function barcodeConflict(record,ticket=record.ticket) {
  const code=record.barcode;
  if(!ticket || !code) return false;
  return code!==ticket.serial && !(ticket.board==='NLB' && /^\d{16}$/.test(code) && code.slice(0,15)===ticket.serial);
}

function reviewImage(source,regions) {
  // One contact sheet per upload. Numbered panels use the exact same quadrilaterals as the stored crops.
  const count=regions.length, columns=count>10?6:Math.min(5,count);
  const width=count===1?465:316, height=count===1?940:654;
  const sheet=document.createElement('canvas');
  sheet.width=columns*width;sheet.height=Math.ceil(count/columns)*height;
  const ctx=sheet.getContext('2d');
  ctx.fillStyle='#eee';ctx.fillRect(0,0,sheet.width,sheet.height);
  ctx.font='bold 18px sans-serif';ctx.imageSmoothingQuality='high';
  regions.forEach((corners,i)=>{
    const x=i%columns*width, y=Math.floor(i/columns)*height;
    const ticket=flatten(source,corners,false,height);
    const factor=Math.min((width-8)/ticket.width,(height-34)/ticket.height);
    const tw=Math.round(ticket.width*factor),th=Math.round(ticket.height*factor);
    ctx.fillStyle='#142f29';ctx.fillRect(x+2,y,width-4,27);
    ctx.fillStyle='#fff';ctx.fillText('SLOT '+(i+1),x+12,y+20);
    ctx.drawImage(ticket,x+Math.round((width-tw)/2),y+29,tw,th);
  });
  return sheet.toDataURL('image/jpeg',.93);
}

function readCodexSet(answer) {
  if(!answer || !Array.isArray(answer.groups) || answer.groups.length<3 || answer.groups.length>6 ||
      answer.groups.some(s=>typeof s!=='string' || !/^\d{1,2}$/.test(s) || s.length!==answer.groups[0].length) ||
      typeof answer.letter!=='string'||!/^[A-Z]?$/.test(answer.letter)||
      typeof answer.bonus!=='string'||!/^(\d{1,2})?$/.test(answer.bonus)) return '';
  return [answer.letter,...answer.groups,answer.bonus && '+ '+answer.bonus].filter(Boolean).join(' ');
}
function reconcile(r) {
  // Retain the independent reads. Missing letters and bonus values can be supplied
  // as suggestions but a conflicting value never silently replaces a printed read.
  const manual=r.numberReviewed ? r.numberSet : '';
  const qr=qrNumbers(r.ticket);
  const base=manual||qr||r.numberSet||'';
  const suggested=r.codexSet;
  if(!suggested) return {value:base,note:r.codexChecked?'Codex uncertain':''};
  if(!base) return {value:suggested,note:'Codex suggestion'};
  const fields=v=>({groups:v.split('+')[0].match(/\d+/g)?.join(' '),letter:v.match(/^[A-Z]/)?.[0],bonus:v.split('+')[1]?.trim()});
  const a=fields(base),b=fields(suggested);
  const reader=manual?'Reviewed':qr?'QR':'OCR';
  if(a.groups!==b.groups || (a.letter && b.letter && a.letter!==b.letter) || (a.bonus && b.bonus && a.bonus!==b.bonus))
    return {value:manual||qr||'',note:reader+' and Codex differ',conflict:true};
  if(base===suggested) return {value:base,note:reader+' + Codex agree'};
  const bonus=a.bonus||b.bonus;
  const merged=[a.letter||b.letter,a.groups,bonus && '+ '+bonus].filter(Boolean).join(' ');
  return {value:manual||qr||merged,note:reader+' + Codex · check extras'};
}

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

// Optional calibration profiles for the original scanner fixtures. No ticket imagery.
const presetCorners = [
 [[482,105],[932,100],[932,321],[481,318]], [[480,325],[939,330],[928,551],[478,537]],
 [[480,539],[935,562],[923,773],[472,739]], [[472,742],[920,777],[897,978],[463,938]],
 [[460,940],[896,980],[879,1177],[453,1141]], [[65,117],[476,105],[475,318],[64,320]],
 [[64,325],[476,325],[473,535],[62,528]], [[60,531],[472,539],[465,739],[58,721]],
 [[57,727],[464,743],[455,938],[54,920]], [[55,923],[453,940],[449,1140],[59,1106]]
];
const sampleHash = '182bde58555cd05c5c1856a01c1687d45b5518dc36f5d94e2aa25490614b9479';

const pdfSampleHash = 'e0d7e5158a915cf6867d467ef836cf9834db8b0bb2a803727b531117e8a98823';
const blueSheetHash = '3a3b44628c811fc2aee4d4fa506df925e7f811cf64cebd385082f3ad74cd36d2';
const redSheetHash = '46df13d0b8cffa7f8c16b78db97e7e376b060ba92a1ce760d672a19fb097caa7';
const blueSheetCorners = [
  [[0,7],[201,6],[201,449],[1,450]],
  [[209,6],[414,4],[415,447],[216,450]],
  [[423,5],[625,4],[624,445],[428,447]],
  [[635,4],[838,3],[835,443],[640,447]],
  [[849,3],[1057,0],[1056,440],[854,444]],
  [[0,465],[205,463],[210,901],[0,902]],
  [[217,463],[421,460],[426,901],[219,902]],
  [[430,462],[633,459],[636,899],[434,902]],
  [[642,459],[845,457],[849,896],[646,899]],
  [[853,456],[1057,453],[1059,895],[862,898]]
];
// Independently measured paper corners for the exact a1.pdf page, in upright preview coordinates.
const pdfSampleCorners = [
  [[70,86],[165,83],[171,295],[71,296]],
  [[169,83],[277,82],[273,295],[175,295]],
  [[283,85],[381,83],[382,294],[282,294]],
  [[390,85],[490,83],[487,293],[390,294]],
  [[499,83],[596,83],[598,295],[493,294]],
  [[72,302],[170,301],[169,506],[71,506]],
  [[177,301],[274,302],[272,506],[176,506]],
  [[283,302],[381,306],[380,510],[281,508]],
  [[391,307],[488,307],[486,511],[389,511]],
  [[496,305],[598,307],[593,511],[494,510]]
];
const pdfNumberAreas = [
  [.04,.62,.98,.72], [.40,.47,.57,.81,true], [.02,.52,.98,.66],
  [.03,.54,.98,.68], [.03,.62,.98,.72], [.03,.62,.98,.72],
  [.03,.51,.98,.66], [.03,.52,.98,.67], [.03,.53,.98,.68], [.03,.52,.98,.67]
];

function originalLayout(original) {
  return presetCorners.map(([a,b,c,d]) => [b,c,d,a].map(([x,y]) =>
    [x*original.width/960,y*original.height/1280]));
}

export {deadline,splitRegion,detectSheet,perspective,flatten,png,labeledScan,auditNumberReads,tidySerial,compareQr,parseTicket,qrNumbers,barcodeConflict,reviewImage,readCodexSet,reconcile,readPairLine,presetCorners,originalLayout,sampleHash,pdfSampleHash,blueSheetHash,redSheetHash,blueSheetCorners,pdfSampleCorners,pdfNumberAreas};
