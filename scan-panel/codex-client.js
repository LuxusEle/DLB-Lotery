'use strict';
// Only the local helper can access the signed-in CLI. Never send login data from the page.
const localScanner='http://127.0.0.1:43187';
async function callCodex(body,timeout=116000) {
  if(location.origin!==localScanner) throw Error('Open the local scanner to use Codex.');
  const response=await fetch(localScanner+'/api/codex',{
    method:'POST',credentials:'omit',redirect:'error',referrerPolicy:'no-referrer',
    headers:{'Content-Type':'application/json','X-Ticket-Scanner':'1'},
    signal:AbortSignal.timeout(timeout),body:JSON.stringify(body)
  });
  const answer=await response.json();
  if(!response.ok) throw Error(answer.error || 'Codex could not process this image.');
  return answer;
}
function initCodex() {
  if(typeof location==='undefined') return;
  if(location.protocol==='file:') {
    // A browser can't load the PDF modules or QR worker from a file URL.
    const main=document.querySelector('main');
    main.innerHTML='<h1>Ticket Scan Library</h1><p>Open <b>Open Ticket Scanner.cmd</b> in this folder to start the scanner and PDF reader.</p><div class="bar"><a href="http://127.0.0.1:43187/">Open local scanner</a><a href="https://scan-straightener.vercel.app/">Open online scanner</a></div>';
    fetch(localScanner+'/ready',{signal:AbortSignal.timeout(1500),credentials:'omit'}).then(async response=>{
      if(response.ok && (await response.json()).ticketScanner===1) location.replace(localScanner+'/');
    }).catch(()=>{});
    return;
  }
  if(location.origin!==localScanner) {
    // The shared website never reaches into a visitor's localhost or account.
    byId('vision-fallback').checked=false;
    byId('codex-local').hidden=true;
    byId('codex-shared').hidden=false;
    return;
  }
  let enabled=true;
  try {
    const choice=localStorage.getItem('ticket-scanner-codex-enabled');
    if(choice!==null) enabled=choice==='yes';
  } catch {}
  byId('vision-fallback').checked=enabled;
  if(!enabled) byId('connect').textContent='Connect Codex on this PC';
  void checkVision();
}
function setCodexPreference(enabled) {
  byId('vision-fallback').checked=enabled;
  try {localStorage.setItem('ticket-scanner-codex-enabled',enabled?'yes':'no');} catch {}
  byId('connect').textContent=enabled?'Check connection':'Connect Codex on this PC';
  return checkVision();
}
async function checkVision() {
  if(!byId('vision-fallback').checked) {
    visionAvailable=false;
    visionStatus('Codex off · OCR and QR only');
    updateVisionControls();
    return false;
  }
  try {
    const reply=await callCodex({task:'status'},5000);
    visionAvailable=reply.scanner===1 && reply.available===true;
    visionStatus(visionAvailable?'Codex connected · automatic review on':'Sign in to Codex on this PC. OCR and QR are available.');
  } catch {
    visionAvailable=false;
    visionStatus('OCR and QR only · start Open Ticket Scanner.cmd on this PC to connect Codex.');
  }
  updateVisionControls();
  return visionAvailable;
}
function smallJpeg(source,max) {
  const scale=Math.min(1,max/Math.max(source.width,source.height));
  const canvas=document.createElement('canvas');
  canvas.width=Math.round(source.width*scale);canvas.height=Math.round(source.height*scale);
  const ctx=canvas.getContext('2d');
  ctx.fillStyle='white';ctx.fillRect(0,0,canvas.width,canvas.height);
  ctx.drawImage(source,0,0,canvas.width,canvas.height);
  return canvas.toDataURL('image/jpeg',.92);
}
function reviewImage(source,regions) {
  // One contact sheet per upload. Numbered panels use the exact same quadrilaterals as the stored crops.
  const count=regions.length, columns=count>10?6:Math.min(5,count);
  const width=count===1?465:316, height=count===1?940:654;
  const detail=count>1?120:0, rowHeight=height+detail;
  const sheet=document.createElement('canvas');
  sheet.width=columns*width;sheet.height=Math.ceil(count/columns)*rowHeight;
  const ctx=sheet.getContext('2d');
  ctx.fillStyle='#eee';ctx.fillRect(0,0,sheet.width,sheet.height);
  ctx.font='bold 18px sans-serif';ctx.imageSmoothingQuality='high';
  regions.forEach((corners,i)=>{
    const x=i%columns*width, y=Math.floor(i/columns)*rowHeight;
    const ticket=flatten(source,corners,false,height);
    const factor=Math.min((width-8)/ticket.width,(height-34)/ticket.height);
    const tw=Math.round(ticket.width*factor),th=Math.round(ticket.height*factor);
    ctx.fillStyle='#142f29';ctx.fillRect(x+2,y,width-4,27);
    ctx.fillStyle='#fff';ctx.fillText('SLOT '+(i+1),x+12,y+20);
    ctx.drawImage(ticket,x+Math.round((width-tw)/2),y+29,tw,th);
    if(detail) {
      const sw=ticket.width*.36, sh=ticket.height*.185;
      const scale=Math.min((width-16)/sw,(detail-22)/sh);
      ctx.fillStyle='#fff';ctx.fillRect(x+2,y+height,width-4,detail-3);
      ctx.fillStyle='#142f29';ctx.fillText('DETAIL '+(i+1),x+12,y+height+17);
      ctx.drawImage(ticket,ticket.width*.02,ticket.height*.425,sw,sh,
        x+Math.round((width-sw*scale)/2),y+height+20,sw*scale,sh*scale);
    }
  });
  return sheet.toDataURL('image/jpeg',.93);
}
async function auditSheet(source,regions) {
  if(!await checkVision()) return null;
  visionStatus('Codex is checking '+regions.length+' ticket'+(regions.length===1?'':'s')+' in one request…');
  const reply=await callCodex({task:'audit',count:regions.length,image:reviewImage(source,regions)});
  if(!Array.isArray(reply.tickets)||reply.tickets.length!==regions.length ||
     reply.tickets.some((t,i)=>t.slot!==i+1)) throw Error('Ticket positions did not match.');
  return reply.tickets;
}
function readCodexSet(answer) {
  if(!answer || !Array.isArray(answer.groups) || answer.groups.length<3 || answer.groups.length>6 ||
      answer.groups.some(s=>typeof s!=='string' || !/^\d{1,2}$/.test(s) || s.length!==answer.groups[0].length) ||
      typeof answer.letter!=='string'||!/^[A-Z]?$/.test(answer.letter)||
      typeof answer.bonus!=='string'||!/^(\d{1,2})?$/.test(answer.bonus)) return '';
  return [answer.letter,...answer.groups,answer.bonus && '+ '+answer.bonus].filter(Boolean).join(' ');
}
function readCodexDetails(answer) {
  if(!answer) return null;
  const clean=(value,pattern)=>typeof value==='string'&&pattern.test(value.trim())?value.trim():'';
  const named=clean(answer.lottery,/^[A-Za-z0-9][A-Za-z0-9 -]{1,39}$/);
  const names={
    adakotipathi:'Ada Kotipathi',adakotipathy:'Ada Kotipathi',lagnawasana:'Lagna Wasana',
    lagnawasanawa:'Lagna Wasana',superball:'Super Ball',govisetha:'Govi Setha',handahana:'Handahana',
    dhananidhanaya:'Dhana Nidhanaya',nlbjaya:'NLB Jaya',lagnawaasi:'Lagna Wasi',lagnawasi:'Lagna Wasi'
  };
  const serial=compactSerial(clean(answer.serial,/^[\d -]{12,24}$/));
  const details={board:clean(answer.board,/^(NLB|DLB)$/),lottery:names[named.toLowerCase().replace(/[^a-z0-9]/g,'')]||named,
    draw:clean(answer.draw,/^\d{1,7}$/),drawDate:drawDate(answer.date),
    serial:/^\d{12,20}$/.test(serial)?serial:'',special:clean(answer.special,/^(?:[A-Z]|\d{1,9})$/)};
  return Object.values(details).some(Boolean)?details:null;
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
