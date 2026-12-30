import {scanTickets} from './index.js';
const el=id=>document.getElementById(id);
let current, urls=[], latest;
async function review(job,{signal}={}) {
  const reply=await fetch('/review',{method:'POST',headers:{'Content-Type':'application/json','X-Ticket-Review':'1'},body:JSON.stringify(job),signal});
  if(!reply.ok) throw Error('Codex unavailable');
  return reply.json();
}
review({task:'status'}).then(({available})=>{
  el('cli').textContent=available?'Codex signed in · optional':'OCR + QR ready · Codex CLI not signed in';
  el('codex').disabled=!available;
}).catch(()=>{el('cli').textContent='OCR + QR ready';});
function link(blob,filename,label) {
  const a=document.createElement('a');
  a.href=URL.createObjectURL(blob);urls.push(a.href);a.download=filename;a.textContent=label;
  return a;
}
async function scan() {
  if(!current) return;
  for(const u of urls) URL.revokeObjectURL(u);
  urls=[];el('grid').replaceChildren();el('json').disabled=true;
  const controls=['scan','file','layout','page','codex'].map(el);
  const disabled=controls.map(c=>c.disabled);
  controls.forEach(c=>c.disabled=true);
  const progress=document.querySelector('progress');
  try {
    const result=await scanTickets(current,{
      layout:el('layout').value,page:Number(el('page').value),review:el('codex').checked?review:undefined,
      onProgress:({percent,message})=>{progress.value=percent;el('status').textContent=message;}
    });
    latest={...result,tickets:result.tickets.map(t=>t.data)};
    for(const {data,image} of result.tickets){
      const card=document.createElement('article');
      const download=link(image,'p'+data.page+'-ticket-'+data.slot+'.png','Save PNG');
      const photo=document.createElement('img');photo.src=download.href;photo.alt='Ticket '+data.slot;
      const where=document.createElement('small');where.textContent=data.row?'R'+data.row+' · C'+data.column:'Ticket '+data.slot;
      const numbers=document.createElement('strong');numbers.textContent=data.numbers||'Review numbers';
      const status=document.createElement('small');status.textContent=[data.numberStatus,data.qrStatus].join(' · ');
      const more=document.createElement('details'),summary=document.createElement('summary'),pre=document.createElement('pre');
      summary.textContent='View ticket JSON';pre.textContent=JSON.stringify(data,null,2);more.append(summary,pre);
      card.append(photo,where,numbers,status,more,download);el('grid').append(card);
    }
    el('json').disabled=false;
    el('status').textContent='Page '+result.page+' of '+result.pageCount+' · '+result.tickets.length+' tickets · '+
      result.tickets.filter(t=>t.data.qr).length+' QR details · '+result.tickets.filter(t=>t.data.codexNumbers).length+
      ' Codex reads'+(result.warnings.length?' · '+result.warnings.join(' · '):'');
  } catch(error) {progress.value=0;el('status').textContent=error.message;}
  finally {controls.forEach((c,i)=>c.disabled=disabled[i]);el('scan').disabled=false;}
}
el('file').onchange=e=>{current=e.target.files[0];if(current) void scan();};
el('scan').onclick=scan;
el('json').onclick=()=>link(new Blob([JSON.stringify(latest,null,2)],{type:'application/json'}),'ticket-metadata.json','').click();
