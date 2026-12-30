'use strict';
const zodiacSigns='ARIES TAURUS GEMINI CANCER LEO VIRGO LIBRA SCORPIO SAGITTARIUS CAPRICORN AQUARIUS PISCES'.split(' ');
const zodiacAliases={
  MESHA:'ARIES',VRUSHABHA:'TAURUS',WUSHABA:'TAURUS',MITHUNA:'GEMINI',KATAKA:'CANCER',
  SINHA:'LEO',KANYA:'VIRGO',THULA:'LIBRA',VRUSHCHIKA:'SCORPIO',VUSHCHIKA:'SCORPIO',
  DHANU:'SAGITTARIUS',DANU:'SAGITTARIUS',MAKARA:'CAPRICORN',KUMBA:'AQUARIUS',MEENA:'PISCES',
  MEENAM:'PISCES','මීන':'PISCES','மீனம்':'PISCES'
};
function zodiacName(value) {
  const name=String(value||'').normalize('NFC').trim().toUpperCase();
  return zodiacSigns.includes(name)?name:Object.hasOwn(zodiacAliases,name)?zodiacAliases[name]:'';
}
function zodiacDisplay(value) {
  const sign=zodiacName(value);
  return sign==='PISCES'?'Meena (Pisces)':sign?sign[0]+sign.slice(1).toLowerCase():'';
}
function zodiacEvidence(record,ticket=record.ticket) {
  const qr=ticket?.extraLabel==='Zodiac'?zodiacName(ticket.extra):'';
  const reviewed=zodiacName(record.reviewedZodiac), ocr=zodiacName(record.ocrZodiac), codex=zodiacName(record.codexZodiac);
  const printed=reviewed?[reviewed]:[ocr,codex].filter(Boolean);
  const conflict=new Set([qr,...printed].filter(Boolean)).size>1;
  const sign=qr||reviewed||ocr||codex;
  const source=qr?'QR':reviewed?'reviewed':ocr?(codex===ocr?'OCR + Codex':'OCR suggestion'):'Codex suggestion';
  return {sign,source,conflict};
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
  let m=s.match(/^(LAGNA WASANAWA|LAGNA WASANA|SUPER BALL) (\d{3,6}) (\d{4}[./-]\d\d[./-]\d\d) (\d{16}) ((?:\d\d ){3}\d\d) ([\p{L}\p{M}]+|\d{1,5}) ((?:https?:\/\/)?(?:www\.)?dlb\.lk\/?)$/iu);
  if(m) {
    const [,name,draw,date,serial,nums,extra,website]=m;
    const zodiac=/^LAGNA/i.test(name);
    if(!drawDate(date) || !serial.startsWith(draw) ||
        !(zodiac ? zodiacName(extra) : /^\d{1,5}$/.test(extra))) return null;
    return {board:'DLB',lottery:zodiac?'Lagna Wasana':'Super Ball',draw,drawDate:drawDate(date),
      serial,letter:'',numbers:nums.split(' '),extra:zodiac?zodiacName(extra):extra,extraLabel:zodiac?'Zodiac':'Special number',website};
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
function printedQrCheck(record,ticket=record.ticket) {
  if(!ticket) return {conflict:false,label:'QR unavailable for comparison'};
  const evidence=[];
  for(const [label,text] of [[record.numberReviewed?'Reviewed numbers':'Printed OCR',record.numberSet],['Codex',record.codexSet]]) {
    const match=String(text||'').match(/^(?:([A-Z]) )?(\d{1,2}(?: \d{1,2})+)(?: \+ (\d{1,2}))?$/i);
    if(!match) continue;
    const groups=match[2].split(' ').map(Number), expected=ticket.numbers.map(Number);
    if(groups.length!==expected.length && label!=='Reviewed numbers') continue;
    if(['Lagna Wasana','Govi Setha','Ada Kotipathi','Shanida','Handahana','Super Ball'].includes(ticket.lottery)) {
      groups.sort((a,b)=>a-b);
      expected.sort((a,b)=>a-b);
    }
    if(groups.join(' ')!==expected.join(' ') ||
      (match[1] && ticket.letter && match[1].toUpperCase()!==ticket.letter.toUpperCase()) ||
      (match[3] && /^\d+$/.test(ticket.extra) && Number(match[3])!==Number(ticket.extra)))
      return {conflict:true,label:label+' differs from QR'};
    evidence.push(label);
  }
  if(ticket.extraLabel==='Zodiac') {
    if(zodiacEvidence(record,ticket).conflict) return {conflict:true,label:'Printed zodiac differs from QR · check the sign'};
    if(record.reviewedZodiac || record.ocrZodiac) evidence.push('Printed zodiac');
    else if(record.codexZodiac) evidence.push('Codex zodiac');
  }
  return {conflict:false,label:evidence.length?'QR agrees with '+evidence.join(' + '):'QR decoded · print comparison pending'};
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
function drawIdentityConflict(record,ticket=record.ticket) {
  return Boolean(ticket && (
    (record.manualLottery && record.manualLottery!==ticket.lottery) ||
    (record.manualDraw && Number(record.manualDraw)!==Number(ticket.draw)) ||
    (record.manualDate && record.manualDate!==ticket.drawDate)
  ));
}
function ocrSerialConflict(record,ticket=record.ticket) {
  return Boolean(record.serial && barcodeConflict({barcode:compactSerial(record.serial)},ticket));
}
function checkLabel(record) {
  if(record.duplicateId) return 'Already saved · '+record.duplicateId;
  if(record.verification==='Payload mismatch' || record.verification==='Multiple codes') return 'Conflicting codes · review crop';
  if(record.qr && !record.ticket) return 'Unknown QR · review';
  if(!record.ticket) {
    if(zodiacEvidence(record).conflict) return 'Zodiac readings differ · review';
    if(record.codexChecked) {
      const result=reconcile(record);
      return result.note+(result.conflict?' · review':' · QR unread');
    }
    const origin=record.numberReviewed?'Reviewed':record.numberSet?'Check numbers':'';
    return [origin,record.barcode?'Barcode only':'QR unread'].filter(Boolean).join(' · ');
  }
  if(barcodeConflict(record)) return 'Barcode differs · review';
  if(compareSerial(record)==='Different serial') return 'Different serial · review';
  if(drawIdentityConflict(record)) return 'Reviewed draw differs from QR · review';
  const printed=printedQrCheck(record);
  if(printed.conflict) return printed.label+' · review';
  if(ocrSerialConflict(record) && compareSerial(record)!=='Matches QR') return 'OCR serial differs · review';
  return printed.label+(compareSerial(record)==='Matches QR'?' · Serial matches':'');
}
function decodeRecord(record) {
  record.ticket=parseTicket(record.qr);
  if(record.ticket) record.identity=record.ticket.board+'-'+record.ticket.serial;
  else delete record.identity;
  return record;
}
function sameTicket(a,b) {
  return a.identity && a.identity===b.identity && a.ticket.drawDate===b.ticket.drawDate &&
    a.ticket.lottery===b.ticket.lottery && qrNumbers(a.ticket)===qrNumbers(b.ticket) && a.ticket.extra===b.ticket.extra;
}
function openLibrary() {
  database ??=new Promise((resolve,reject)=>{
    const req=indexedDB.open('ticket-shelf-library',2);
    req.onupgradeneeded=()=>{
      const db=req.result;
      let records;
      if(db.objectStoreNames.contains('tickets')) records=req.transaction.objectStore('tickets');
      else {
        records=db.createObjectStore('tickets',{keyPath:'sequence',autoIncrement:true});
        records.createIndex('sourceSlot','sourceSlot',{unique:true});
      }
      records.createIndex('identity','identity',{unique:true});
      records.createIndex('verificationId','verificationId',{unique:true});
      db.createObjectStore('drawCounters');
      // Old rows keep their original shelf key, PNG and reviews.
      const seen=new Set();
      const cursor=records.openCursor();
      cursor.onsuccess=()=>{
        const entry=cursor.result;
        if(!entry) return;
        const record=decodeRecord(entry.value);
        if(record.identity) {
          if(seen.has(record.identity)) {
            delete record.identity;
            record.verification='Multiple codes';
          } else seen.add(record.identity);
        }
        entry.update(record);
        entry.continue();
      };
    };
    req.onsuccess=()=>{
      req.result.onversionchange=()=>{ req.result.close(); database=undefined; };
      resolve(req.result);
    };
    req.onerror=()=>reject(req.error);
    req.onblocked=()=>reject(new Error('Close older scanner tabs and reload.'));
  }).catch(error=>{ database=undefined; throw error; });
  return database;
}
function ticketId(record) {
  if(record.temporaryId) return record.temporaryId;
  return record.date+'-'+String(record.sequence).padStart(8,'0');
}
function localDateStamp() {
  const d=new Date();
  return [d.getFullYear(),d.getMonth()+1,d.getDate()].map(part=>String(part).padStart(2,'0')).join('');
}
async function saveTicket(input,editing=false) {
  const db=await deadline(openLibrary(),4500,'Shelf database did not open.');
  return new Promise((resolve,reject)=>{
    const tx=db.transaction(['tickets','drawCounters'],'readwrite');
    const records=tx.objectStore('tickets'), counters=tx.objectStore('drawCounters');
    const row=decodeRecord({...input});
    let problem;
    const fail=message=>{ problem=message;tx.abort(); };
    const find=records.index('sourceSlot').get(row.sourceSlot);
    find.onsuccess=()=>{
      const previous=find.result;
      if(editing && (!previous || previous.sequence!==row.sequence || previous.revision!==row.revision))
        return fail('This record changed. Reopen it from the shelf.');
      if(previous) {
        const unchanged=previous.geometry===row.geometry || (!previous.geometry && !row.geometryChanged);
        if(!unchanged && (previous.numberReviewed || previous.qr || previous.verificationId || previous.printedSerial ||
           previous.barcode && previous.barcode!==row.barcode))
          return fail('Existing record has a different outline. Review it in the shelf library.');
        if(previous.qr && row.qr && previous.qr!==row.qr && !sameTicket(previous,row))
          return fail('A different QR is already linked to this image.');
        if(previous.barcode && row.barcode && previous.barcode!==row.barcode)
          return fail('The saved barcode differs. Check the crop.');
        row.sequence=previous.sequence;
        row.date=previous.date;
        if(!editing) {
          if(unchanged && previous.codexChecked) {
            row.codexSet=previous.codexSet;
            row.codexZodiac=previous.codexZodiac;
            row.codexDetails=previous.codexDetails;
            row.codexChecked=true;
          }
          for(const field of ['shelf','sourceName','barcode','serial','printedSerial','manualDate','manualLottery','manualDraw','manualSpecial','reviewedZodiac','verificationId'])
            if(!row[field]) row[field]=previous[field];
          if(unchanged && !row.ocrZodiac) row.ocrZodiac=previous.ocrZodiac;
          if(previous.numberReviewed) {
            for(const field of ['numberSet','numberReviewed','numberAudit']) row[field]=previous[field];
          }
          if(!row.numberSet && !row.qr && previous.numberSet && !previous.numberReviewed && unchanged)
            row.olderSuggestion=previous.numberSet;
          if(!row.qr && previous.qr) {
            if(['Multiple codes','Payload mismatch'].includes(row.verification))
              return fail('Conflicting codes. The original record was kept.');
            for(const field of ['qr','verification','qrMethod','before','after']) row[field]=previous[field];
            decodeRecord(row);
          }
        }
      }
      if(row.ticket && row.manualDate && row.ticket.drawDate!==row.manualDate)
        return fail('The QR draw date differs from the saved date. Check this ticket.');
      if(row.ticket && barcodeConflict(row)) {
        if(editing || previous?.ticket) return fail('Barcode and QR disagree. Check the original before linking.');
        row.verification='Payload mismatch';
        row.qr='';
        decodeRecord(row);
      }
      row.revision=(previous?.revision||0)+1;
      const write=()=>{
        const result=records.put(row);
        result.onsuccess=()=>{row.sequence=result.result;};
      };
      const allocate=()=>{
        const date=drawDate(row.ticket?.drawDate || row.manualDate);
        if(!date || row.verificationId) return write();
        const day=date.replaceAll('-','');
        const lookup=counters.get(day);
        lookup.onsuccess=()=>{
          const next=(lookup.result||0)+1;
          if(next>999999) return fail('Draw date sequence exhausted.');
          row.verificationId=day+' - '+String(next).padStart(6,'0');
          counters.put(next,day);
          write();
        };
      };
      if(!row.identity) return allocate();
      const lookup=records.index('identity').get(row.identity);
      lookup.onsuccess=()=>{
        const owner=lookup.result;
        if(!owner || owner.sequence===row.sequence) return allocate();
        if(editing || !sameTicket(owner,row)) return fail('Serial already saved under '+ticketId(owner)+'. Check the shelf.');
        row.duplicateId=ticketId(owner);
      };
    };
    const timer=setTimeout(()=>{try{tx.abort();}catch{}},8000);
    tx.oncomplete=()=>{clearTimeout(timer);Object.assign(input,row);resolve(input);};
    tx.onabort=()=>{clearTimeout(timer);reject(new Error(problem || tx.error?.message || 'Shelf write failed.'));};
  });
}
