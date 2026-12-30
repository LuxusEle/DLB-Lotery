'use strict';
function lineFor(record) {
  return [record.shelf || 'Shelf unassigned',record.slot ?
    'P'+record.page+' · R'+(Math.floor((record.slot-1)/5)+1)+' / C'+((record.slot-1)%5+1) : 'Page '+record.page].join(' · ');
}
function ticketInfo(r) {
  const t=r.ticket;
  const printed=r.codexDetails;
  return [
    t && [t.board,t.lottery,'#'+t.draw,t.drawDate].join(' · '),
    t && 'QR numbers   '+qrNumbers(t),
    t?.extra && t.extraLabel+'   '+(t.extraLabel==='Zodiac' ? zodiacDisplay(t.extra) : t.extra),
    t && 'QR serial   '+t.serial,
    r.barcode && 'Barcode   '+r.barcode,
    r.serial && 'OCR serial   '+r.serial,
    r.numberSet && (r.numberReviewed?'Reviewed':'OCR')+'   '+r.numberSet,
    r.codexSet && 'Codex   '+r.codexSet,
    r.reviewedZodiac && 'Reviewed zodiac   '+zodiacDisplay(r.reviewedZodiac),
    r.ocrZodiac && 'Printed zodiac OCR   '+zodiacDisplay(r.ocrZodiac),
    r.codexZodiac && 'Codex zodiac suggestion   '+zodiacDisplay(r.codexZodiac),
    printed && 'Printed details suggested by Codex   '+[printed.board,printed.lottery,printed.draw&&'#'+printed.draw,
      printed.drawDate,printed.serial,printed.special&&'Special '+printed.special].filter(Boolean).join(' · '),
    r.manualSpecial && 'Reviewed special   '+r.manualSpecial,
    t && printedQrCheck(r).label,
    !r.numberSet && r.olderSuggestion && 'Previous suggestion · check original   '+r.olderSuggestion,
    checkLabel(r)
  ].filter(Boolean).join('\n');
}
function summaryFor(r) {
  const ticket=r.ticket || parseTicket(r.qr);
  const p=r.codexDetails;
  const id=ticket?[ticket.board,ticket.lottery,'#'+ticket.draw,ticket.drawDate,ticket.serial,
    ticket.extraLabel!=='Zodiac' && ticket.extra && ticket.extraLabel+' '+ticket.extra].filter(Boolean).join(' · '):
    [p?.board,p?.lottery,p?.draw&&'#'+p.draw,p?.drawDate,p?.serial&&'Ticket '+p.serial,
     p?.special&&'Special '+p.special,r.barcode?'Barcode '+r.barcode:r.serial?'OCR serial '+r.serial:'',
     p&&'Printed suggestion'].filter(Boolean).join(' · ');
  const {sign,source,conflict}=zodiacEvidence(r,ticket);
  const evidence=source==='QR' && !r.ticket?'QR recovered · open and save':source;
  return [id,sign && (conflict?'Zodiac readings disagree':zodiacDisplay(sign)+' · '+evidence)].filter(Boolean).join(' · ');
}
async function marked(record) {
  const bitmap=await createImageBitmap(record.scan);
  try {return labeledScan(bitmap,ticketId(record),record);}
  finally {bitmap.close();}
}
function showCard(figure,record,url) {
  const id=ticketId(record);
  figure.dataset.key=String(record.sequence || id);
  const image=new Image();
  image.alt='Corrected ticket '+id;
  image.src=url;
  const caption=document.createElement('figcaption');
  caption.textContent=record.verificationId || id;
  const location=document.createElement('p');
  location.className='ticket-meta';
  location.textContent=lineFor(record);
  const numbers=document.createElement('p');
  numbers.className='number-set';
  numbers.textContent=displayNumberSet(record) || 'Numbers need review';
  const summary=document.createElement('p');
  summary.className='ticket-meta';
  summary.textContent=summaryFor(record);
  const check=document.createElement('p');
  check.className='ticket-meta';
  check.textContent=checkLabel(record);
  if(record.temporaryId && !record.duplicateId) check.textContent=record.failure || 'Unsaved · download now';
  const actions=document.createElement('div');
  actions.append(downloadLink(url,id+'.png','Save PNG'));
  if(!record.temporaryId && !record.duplicateId) {
    const review=document.createElement('button');
    review.textContent=record.ticket?'Review':'Add QR / edit';
    review.onclick=()=>openDetails(record);
    actions.append(review);
  }
  figure.replaceChildren(image,caption,location,numbers,summary,check,actions);
}
function addResult(canvas,record) {
  const figure=document.createElement('figure');
  results.append(figure);
  canvas.toBlob(blob=>{
    if(!blob || !figure.isConnected) return;
    const url=URL.createObjectURL(blob);
    urls.push(url);
    showCard(figure,record,url);
  });
  return figure;
}
function loadRecords() {
  return openLibrary().then(db=>new Promise((resolve,reject)=>{
    const request=db.transaction('tickets').objectStore('tickets').getAll();
    request.onsuccess=()=>resolve(request.result);
    request.onerror=()=>reject(request.error);
  }));
}
function matchesSearch(record,query) {
  const text=[ticketId(record),record.verificationId,record.sourceName,record.shelf,record.qr,
    record.serial,record.barcode,record.printedSerial,record.manualDate,record.ticket?.drawDate,
    summaryFor(record),zodiacDisplay(record.ocrZodiac),zodiacDisplay(record.codexZodiac),
    displayNumberSet(record),lineFor(record)].filter(Boolean).join(' ').toLowerCase();
  return text.includes(query) || (/^[\d -]+$/.test(query) && compactSerial(query) &&
    [record.verificationId,record.ticket?.serial,record.barcode,record.printedSerial,record.serial]
      .some(s=>compactSerial(s).includes(compactSerial(query))));
}
async function matchedRecords() {
  const query=byId('find').value.trim().toLowerCase();
  return (await loadRecords()).filter(r=>matchesSearch(r,query));
}
async function refreshLibrary(limit=30) {
  const version=++libraryVersion, display=byId('library');
  try {
    const rows=await matchedRecords();
    if(version!==libraryVersion) return;
    byId('library-count').textContent=rows.length+' saved · '+rows.filter(r=>r.ticket).length+
      ' with QR details · exports include all matching tickets';
    display.replaceChildren();
    byId('more').hidden=rows.length<=limit;
    byId('more').onclick=()=>refreshLibrary(limit+30);
    for(const row of rows.reverse().slice(0,limit)) {
      const line=document.createElement('p'),description=document.createElement('span'),name=document.createElement('b');
      line.className='library-row';
      name.textContent=[row.verificationId,ticketId(row),lineFor(row)].filter(Boolean).join(' · ');
      description.append(name,[summaryFor(row),displayNumberSet(row),checkLabel(row)].filter(Boolean).join(' · '));
      const show=document.createElement('button');
      show.textContent='Open';
      show.onclick=()=>openDetails(row);
      line.append(description,show);
      display.append(line);
    }
  } catch {display.textContent='Shelf storage is unavailable. Close other scanner tabs and reload.';}
}
async function openDetails(record) {
  const dialog=byId('details'),note=byId('edit-status'),save=byId('edit-save');
  if(dialog.open) return;
  let url, revision=0, attached='', attachedMethod='', busy=false, ocrZodiac=record.ocrZodiac||'';
  const preview=byId('ticket-photo'), serial=byId('edit-serial'), date=byId('edit-date'), numbers=byId('edit-numbers'), qr=byId('edit-qr');
  const lottery=byId('edit-lottery'), zodiac=byId('edit-zodiac'), retry=byId('retry-saved-qr');
  const retryZodiac=byId('retry-saved-zodiac');
  retryZodiac.disabled=!record.scan;
  byId('ticket-form').reset();
  byId('detail-id').textContent=[record.verificationId,ticketId(record)].filter(Boolean).join(' · ');
  byId('detail-slot').textContent=lineFor(record)+' · '+(record.sourceName || 'Saved scan');
  byId('edit-shelf').value=record.shelf || '';
  serial.value=record.printedSerial || '';
  numbers.value=record.numberReviewed?record.numberSet:'';
  date.value=record.ticket?.drawDate || record.manualDate || '';
  byId('edit-lottery').value=record.manualLottery || '';
  byId('edit-draw').value=record.manualDraw || '';
  byId('edit-special').value=record.manualSpecial||'';
  byId('use-printed-details').hidden=!record.codexDetails;
  zodiac.value=record.reviewedZodiac || '';
  retry.disabled=!record.scan;
  byId('link-details').open=!record.ticket;
  byId('raw').textContent=[record.verification,record.numberAudit,record.qrMethod,record.qr,
    record.before && record.before!==record.qr && record.before,record.after && record.after!==record.qr && record.after].filter(Boolean).join('\n');
  save.disabled=false;
  note.textContent='';
  preview.removeAttribute('src');
  byId('download').hidden=true;
  const closeHandler=dialog.onclose=()=>{revision++;if(url) URL.revokeObjectURL(url);};
  byId('close-dialog').onclick=()=>dialog.close();
  byId('use-printed-details').onclick=()=>{
    const p=record.codexDetails;
    if(!p) return;
    if(!lottery.value && supportedGames.get(p.lottery)===p.board) lottery.value=p.lottery;
    if(!date.value) date.value=p.drawDate||'';
    if(!numbers.value) numbers.value=record.codexSet||record.numberSet||'';
    if(!serial.value) serial.value=p.serial||'';
    if(!byId('edit-draw').value) byId('edit-draw').value=p.draw||'';
    if(!byId('edit-special').value) byId('edit-special').value=p.special||'';
    if(!zodiac.value) zodiac.value=record.codexZodiac||record.ocrZodiac||'';
    update();
    note.textContent='Compare each filled field with the ticket before saving.';
  };
  dialog.showModal();
  function proposed() {
    return decodeRecord({...record,ocrZodiac,printedSerial:serial.value.trim(),qr:attached || qr.value.trim() || record.qr || ''});
  }
  function update() {
    const r=proposed();
    const reviewed=tidyNumberSet(numbers.value);
    if(reviewed) {r.numberSet=reviewed;r.numberReviewed=true;}
    r.reviewedZodiac=zodiac.value;
    byId('read-data').textContent=ticketInfo(r);
    byId('serial-check').textContent=compareSerial(r);
    date.disabled=Boolean(r.ticket || record.verificationId);
    byId('manual-draw-details').hidden=Boolean(r.ticket);
    const key=supportedGames.get(lottery.value)+'|'+lottery.value;
    byId('review-zodiac').hidden=!(r.ticket?r.ticket.extraLabel==='Zodiac':payoutRules[key]?.zodiac);
    if(r.ticket) date.value=r.ticket.drawDate;
    else if(record.ticket) date.value=record.manualDate || '';
    if(qr.value.trim()) note.textContent=!r.ticket?'Unknown QR format. Check the code.':
      barcodeConflict(r)?'This QR differs from the barcode.':'Compare the QR details with this image before saving.';
  }
  serial.oninput=update;
  numbers.oninput=zodiac.onchange=lottery.onchange=update;
  qr.oninput=()=>{attached='';update();};
  update();
  const capture=async (file,method)=>{
    if(!file || busy) return;
    attached='';qr.value='';update();
    busy=true; save.disabled=qr.disabled=retry.disabled=true;
    const run=++revision;
    note.textContent='Reading QR from '+(method==='Saved image'?'the saved image':'the close-up')+'…';
    let bitmap;
    try {
      bitmap=await createImageBitmap(file);
      const canvas=document.createElement('canvas');
      const ratio=Math.min(1,2200/Math.max(bitmap.width,bitmap.height));
      canvas.width=Math.round(bitmap.width*ratio);
      canvas.height=Math.round(bitmap.height*ratio);
      canvas.getContext('2d').drawImage(bitmap,0,0,canvas.width,canvas.height);
      const codes=await (await getQrReader())(canvas,'detail');
      if(run!==revision) return;
      if(codes.qrs.length!==1) throw new Error(codes.qrs.length?'More than one QR. Photograph just this ticket.':'QR unread. Move closer and avoid glare.');
      attached=codes.qrs[0];attachedMethod=method;qr.value=attached;
      update();
    } catch(error) {if(run===revision) note.textContent=error.message;}
    finally {bitmap?.close();if(run===revision){busy=false;save.disabled=qr.disabled=false;retry.disabled=!record.scan;}}
  };
  qr.disabled=false;
  retry.onclick=()=>capture(record.scan,'Saved image');
  retryZodiac.onclick=async()=>{
    if(!record.scan || busy || ocrBusy) return;
    busy=ocrBusy=true;
    retryZodiac.disabled=save.disabled=true;
    const run=++revision;
    note.textContent='Reading the printed zodiac…';
    let source,worker;
    try {
      source=await createImageBitmap(record.scan);
      worker=await getOcrWorker();
      const sign=await readPrintedZodiac(worker,source);
      if(run!==revision) return;
      if(!sign) {note.textContent='Could not read the printed zodiac. Check the image and choose the sign manually.';return;}
      ocrZodiac=sign;
      update();
      note.textContent='Printed zodiac read as '+zodiacDisplay(sign)+'. Check the image before confirming.';
    } catch(error) {if(run===revision) note.textContent=error.message;}
    finally {
      source?.close();
      if(worker) {void worker.terminate().catch(()=>{});ocrWorker=undefined;}
      ocrBusy=false;
      if(run===revision) {busy=false;retryZodiac.disabled=save.disabled=false;}
    }
  };
  byId('close-up').onchange=byId('camera').onchange=event=>{
    const file=event.target.files[0];
    event.target.value='';
    return capture(file,'Close-up');
  };
  byId('ticket-form').onsubmit=async event=>{
    event.preventDefault();
    if(busy || save.disabled) return;
    const r=proposed(), changed=r.qr!==(record.qr || '');
    const set=tidyNumberSet(numbers.value);
    if(numbers.value.trim() && !set) {note.textContent='Enter a complete number set.';return;}
    if(r.printedSerial && !/^\d{12,20}$/.test(compactSerial(r.printedSerial))) {
      note.textContent='Check the full printed serial, including leading zeros.';return;
    }
    if(changed && (!r.ticket || compareSerial(r)!=='Matches QR')) {
      note.textContent='Enter the matching printed serial before attaching a new QR.';return;
    }
    if(changed && drawIdentityConflict(r)) {
      note.textContent='The QR and reviewed draw details disagree. Check the original, then correct the reviewed details.';return;
    }
    if(changed) {
      r.qrMethod=attached?attachedMethod:'Typed';
      r.verification='Linked by printed serial';
    }
    if(set) {r.numberSet=set;r.numberReviewed=true;}
    r.shelf=byId('edit-shelf').value.trim();
    r.reviewedZodiac=byId('review-zodiac').hidden?'':zodiacName(zodiac.value);
    if(!r.ticket) {
      r.manualDate=drawDate(date.value);
      r.manualLottery=lottery.value;
      r.manualDraw=byId('edit-draw').value.trim();
      r.manualSpecial=byId('edit-special').value.trim().toUpperCase();
      if(r.manualSpecial && !/^(?:[A-Z]|\d{1,9})$/.test(r.manualSpecial)) {
        note.textContent='Check the printed special number or extra letter.';return;
      }
      if((r.manualLottery || r.manualDraw) && (!r.manualLottery || !/^\d{1,7}$/.test(r.manualDraw) ||
        !r.manualDate || !manualPlay(r.manualLottery,set,r.reviewedZodiac))) {
        note.textContent='Enter the printed draw date, draw number, four numbers and the required letter or zodiac.';return;
      }
    }
    save.disabled=true;
    try {
      await saveTicket(r,true);
      dialog.close();
      refreshLibrary();
      window.dispatchEvent(new Event('ticket-shelf-changed'));
      const card=results.querySelector('figure[data-key="'+r.sequence+'"]');
      if(card) {
        const photo=URL.createObjectURL(await png(await marked(r)));
        urls.push(photo);showCard(card,r,photo);
      }
      status('Saved '+ticketId(r)+' · '+checkLabel(r));
    } catch(error) {note.textContent=error.message;}
    finally {save.disabled=false;}
  };
  try {
    const blob=await png(await marked(record));
    if(!dialog.open || dialog.onclose!==closeHandler) return;
    url=URL.createObjectURL(blob);preview.src=url;
    const link=byId('download');
    link.href=url;link.download=ticketId(record)+'.png';link.hidden=false;
  } catch {note.textContent='Could not display the saved scan.';}
}
function downloadFile(data,mime,name) {
  const url=URL.createObjectURL(new Blob([data],{type:mime}));
  downloadLink(url,name,'').click();
  setTimeout(()=>URL.revokeObjectURL(url),30000);
}
function catalogRow(r) {
  const t=r.ticket;
  return {ticket_id:ticketId(r),verification_id:r.verificationId,shelf_folder:r.shelf,source_file:r.sourceName,
    source_sha256:r.sourceSlot.split(':')[0],page:r.page,row:r.slot?Math.floor((r.slot-1)/5)+1:'',
    column:r.slot?(r.slot-1)%5+1:'',board:t?.board,lottery:t?.lottery,draw_number:t?.draw,
    draw_date:t?.drawDate || r.manualDate,qr_serial:t?.serial,letter:t?.letter,numbers:t?.numbers.join(' '),
    extra:t?.extra,zodiac_ocr:r.ocrZodiac,zodiac_codex_suggestion:r.codexZodiac,zodiac_reviewed:r.reviewedZodiac,
    suggested_board:r.codexDetails?.board,suggested_lottery:r.codexDetails?.lottery,suggested_draw:r.codexDetails?.draw,
    suggested_date:r.codexDetails?.drawDate,suggested_serial:r.codexDetails?.serial,suggested_special:r.codexDetails?.special,
    reviewed_lottery:r.manualLottery,reviewed_draw:r.manualDraw,reviewed_special:r.manualSpecial,
    barcode:r.barcode,printed_serial:r.printedSerial,serial_comparison:compareSerial(r),
    ocr_serial:r.serial,printed_number_set:r.numberSet,printed_reviewed:r.numberReviewed?'Yes':'No',
    number_check:r.numberAudit,codex_numbers:r.codexSet,codex_check:r.codexChecked?reconcile(r).note:'',
    display_numbers:displayNumberSet(r),status:checkLabel(r),qr_source:r.qrMethod,qr_check:r.verification,
    raw_qr:r.qr,source_qr:r.before,corrected_qr:r.after,website:t?.website};
}
function initLibrary() {
  byId('find').oninput=()=>refreshLibrary();
  byId('catalog').onclick=async ()=>{
    try {
      const rows=(await matchedRecords()).map(catalogRow);
      if(!rows.length) throw new Error('No tickets to export.');
      const csv=value=>'"'+String(value??'').replace(/^(?=\s*[=+\-@\t\r\n])/,"'").replaceAll('"','""')+'"';
      downloadFile('\ufeff'+[Object.keys(rows[0]),...rows.map(row=>Object.values(row))].map(row=>row.map(csv).join(',')).join('\r\n'),
        'text/csv;charset=utf-8','ticket-catalog.csv');
    } catch(error) {byId('library-count').textContent=error.message;}
  };
  byId('report').onclick=async ()=>{
    const button=byId('report'),label=byId('library-count');
    button.disabled=true;
    try {
      const rows=await matchedRecords();
      if(!rows.length) throw new Error('No tickets to export.');
      const escape=value=>String(value??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
      const doc=['<!doctype html><meta charset="utf-8"><title>Ticket archive</title><style>body{font:15px system-ui;color:#18372b;max-width:900px;margin:auto}article{display:flex;gap:24px;border-top:1px solid #ccc;padding:16px;break-inside:avoid}img{width:29%;height:auto;align-self:flex-start}table{font-size:13px;overflow-wrap:anywhere}th{text-align:left;padding-right:10px}td,th{vertical-align:top;white-space:pre-wrap}</style><h1>Ticket archive</h1>'];
      for(const [i,row] of rows.entries()) {
        label.textContent='Preparing ticket '+(i+1)+' of '+rows.length;
        const canvas=await marked(row);
        const entries=Object.entries(catalogRow(row)).filter(([key,value])=>value && !['source_qr','corrected_qr','source_sha256'].includes(key));
        doc.push('<article><img alt="Marked ticket" src="'+canvas.toDataURL('image/png')+'"><div><h2>'+escape(row.verificationId || ticketId(row))+
          '</h2><table>'+entries.map(([key,value])=>'<tr><th>'+key.replaceAll('_',' ')+'</th><td>'+escape(value)+'</td></tr>').join('')+'</table></div></article>');
      }
      downloadFile(doc.join(''),'text/html;charset=utf-8','ticket-archive.html');
      label.textContent='Report prepared for '+rows.length+' tickets. Keep the file private.';
    } catch(error) {label.textContent=error.message;}
    finally {button.disabled=false;}
  };
  void refreshLibrary();
}
