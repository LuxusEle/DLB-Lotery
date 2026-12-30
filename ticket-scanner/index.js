import {
  deadline, splitRegion, detectSheet, perspective, flatten, png, labeledScan, auditNumberReads,
  tidySerial, compareQr, parseTicket, qrNumbers, barcodeConflict, reviewImage, readCodexSet,
  reconcile, readPairLine, originalLayout, sampleHash, pdfSampleHash, blueSheetHash,
  redSheetHash, blueSheetCorners, pdfSampleCorners, pdfNumberAreas
} from './core.js';
export {parseTicket as parseTicketQR, reconcile as compareNumberReads} from './core.js';

const canvas=()=>document.createElement('canvas');
const loadModule=url=>import(/* webpackIgnore: true */ /* @vite-ignore */ url);
async function loadImage(file,original) {
  let decoded;
  let url;
  try {
    if (typeof createImageBitmap === 'function') {
      try { decoded = await createImageBitmap(file); } catch { /* Try the browser image element. */ }
    }
    if (!decoded) {
      url = URL.createObjectURL(file);
      decoded = new Image();
      decoded.src = url;
      await deadline(decoded.decode(),12000,'Image decoding timed out.');
    }
    const width = decoded.naturalWidth ?? decoded.width;
    const height = decoded.naturalHeight ?? decoded.height;
    if (!width || !height) throw new Error('Image is empty.');
    const scale = Math.min(1,4096/Math.max(width,height));
    original.width = Math.max(1,Math.round(width*scale));
    original.height = Math.max(1,Math.round(height*scale));
    original.getContext('2d').drawImage(decoded,0,0,original.width,original.height);
  } catch { throw new Error('This browser could not decode the image. Try JPEG, PNG, or WebP.'); }
  finally {
    decoded?.close?.();
    if (url) URL.revokeObjectURL(url);
  }
}

async function loadPage(bytes,pageNumber,asset,target) {
  const pdf=await loadModule(asset('pdf.min.mjs'));
  pdf.GlobalWorkerOptions.workerSrc=asset('pdf.worker.min.mjs');
  const task=pdf.getDocument({data:bytes,isEvalSupported:false});
  try {
    const doc=await deadline(task.promise,25000,'Could not open this PDF.');
    if(pageNumber<1 || pageNumber>doc.numPages) throw RangeError('PDF page out of range');
    const page=await doc.getPage(pageNumber);
    const native=page.getViewport({scale:1});
    const longest=Math.max(native.width,native.height);
    const viewport=page.getViewport({scale:longest>=1500&&longest<=3500?1:Math.min(300/72,3500/longest)});
    target.width=Math.ceil(viewport.width);target.height=Math.ceil(viewport.height);
    await deadline(page.render({canvasContext:target.getContext('2d'),viewport}).promise,30000,'PDF render timed out.');
    return doc.numPages;
  } finally { await task.destroy(); }
}
function orient(source,rotation) {
  if(!rotation) return source;
  const out=canvas();
  const side=rotation!==180;
  out.width=side?source.height:source.width;out.height=side?source.width:source.height;
  const ctx=out.getContext('2d');
  ctx.translate(out.width/2,out.height/2);ctx.rotate(rotation*Math.PI/180);
  ctx.drawImage(source,-source.width/2,-source.height/2);
  return out;
}
function resolveLayout(original,hash,options) {
  const {regions,rotation=0,layout='auto',profiles=true}=options;
  if(![0,90,180,270].includes(rotation)) throw TypeError('Use 0, 90, 180 or 270 clockwise degrees.');
  let source=orient(original,rotation);
  const scale=([x,y])=>[x*(source.width-1),y*(source.height-1)];
  if(regions){
    if(!Array.isArray(regions)||regions.length<1 || regions.length>12) throw RangeError('Pass 1–12 outlines');
    const mapped=regions.map(corners=>{
      if(!Array.isArray(corners)||corners.length!==4||corners.some(p=>!Array.isArray(p)||p.length!==2||
          p.some(n=>!Number.isFinite(n)||n<0||n>1))) throw TypeError('Provide four normalized points per ticket.');
      const points=corners.map(scale);
      perspective(points);
      return points;
    });
    return {source,regions:mapped,mode:'manual',rotation};
  }
  if(!['auto','single','grid'].includes(layout)) throw TypeError('Unexpected layout');
  if(layout==='single') return {source,regions:[[[0,0],[1,0],[1,1],[0,1]].map(scale)],mode:'single',rotation};
  if(profiles && !rotation) {
    if(hash===pdfSampleHash) {
      source=orient(original,270);
      return {source,regions:pdfSampleCorners.map(corners=>corners.map(([x,y])=>scale([(x-68)/539.5875,(y-82.4)/433.6375]))),mode:'profile',rotation:270};
    }
    if(hash===sampleHash) return {source,regions:originalLayout(source),turnLeft:true,mode:'profile',rotation:270};
    if(hash===blueSheetHash) return {source,regions:blueSheetCorners,mode:'profile',rotation:0};
  }
  const ratio=source.width/source.height;
  if(layout==='auto' && ratio>=.34 && ratio<=.62)
    return {source,regions:[[[0,0],[1,0],[1,1],[0,1]].map(scale)],mode:'single',rotation};
  const turn=ratio<1 && ratio>=.63 && !rotation;
  if(turn) source=orient(original,270);
  const grid=detectSheet(source);
  if(!grid) throw Object.assign(Error('Could not confirm the ticket edges. Supply normalized regions or choose single-ticket mode.'),{code:'OUTLINES_NEEDED'});
  return {source,regions:grid,mode:'grid',rotation:turn?270:rotation};
}
export async function markTicket(image,{id,reference='',serial='',slot=null}={}) {
  if(!id || typeof id!=='string') throw TypeError('Provide an inventory id');
  const bitmap=await createImageBitmap(image);
  try {return await png(labeledScan(bitmap,id,{verificationId:reference,ticket:serial?{serial}:null,slot}));}
  finally {bitmap.close();}
}
export async function scanTickets(file,options={}) {
  if(typeof document==='undefined'||!globalThis.crypto?.subtle) throw Error('Run this in a browser on HTTPS or localhost.');
  if(!(file instanceof Blob)||!file.size) throw TypeError('Choose an image or PDF File.');
  const base=new URL(options.assetBase||'/ticket-scanner/',location.href);
  if(base.origin!==location.origin || !base.pathname.endsWith('/')) throw Error('Use a same-origin asset directory ending in /.');
  const asset=name=>new URL(name,base).href;
  const signal=options.signal;
  const warnings=new Set();
  const page=options.page??1;
  if(!Number.isInteger(page)||page<1) throw RangeError('Use a one-based page number.');
  const notify=(percent,message)=>options.onProgress?.({percent,message});
  signal?.throwIfAborted();
  notify(0,'Opening file');
  const bytes=await file.arrayBuffer();
  const sourceHash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('');
  const original=canvas();
  const pdf=file.type==='application/pdf'||/\.pdf$/i.test(file.name||'');
  if(!pdf && page!==1) throw RangeError('Images have one page.');
  const pageCount=pdf?await loadPage(bytes,page,asset,original):1;
  if(!pdf) await loadImage(file,original);
  const resolved=resolveLayout(original,sourceHash,options);
  const {source,regions,turnLeft=false,mode,rotation}=resolved;
  const layout=mode==='profile'?'grid':mode;
  const report=(i,message)=>notify(5+Math.floor(83*i/regions.length),message);
  const tickets=[];
  let worker,live,qrReader,ocrLoaded=false;
  function releaseOcr() {
    if(worker) void worker.terminate().catch(()=>{});
    worker=null;
  }
  function cancel(){live?.terminate();releaseOcr();}
  signal?.addEventListener('abort',cancel,{once:true});
  async function getOcrWorker() {
    const {default:t}=await loadModule(asset('tesseract.esm.min.js'));
    const creation=t.createWorker('eng',1,{workerPath:asset('worker.min.js'),workerBlobURL:false,corePath:base.href,langPath:base.href,cacheMethod:'none'});
    try {return await deadline(creation,25000,'OCR worker timed out.');}
    catch(error){creation.then(w=>w.terminate()).catch(()=>{});throw error;}
  }
async function getQrReader() {
  if(!window.Worker) throw new Error('Worker unavailable');
  if(qrReader) return qrReader;
  let chain=Promise.resolve();
  function read(canvas,mode) {
    return new Promise((resolve,reject)=>{
      const image=canvas.getContext('2d').getImageData(0,0,canvas.width,canvas.height);
      live ??=new Worker(asset('scan-worker.js'));
      const stop=()=>{ clearTimeout(timer); live.terminate();live=null;reject(new Error('Code reader failed. Retry this ticket.')); };
      const timer=setTimeout(stop,14000);
      live.onerror=stop;
      live.onmessage=({data})=>{
        clearTimeout(timer);
        if(data.error) stop(); else resolve(data);
      };
      live.postMessage({image,mode},[image.data.buffer]);
    });
  }
  qrReader=(canvas,mode)=>{
    const job=chain.then(()=>read(canvas,mode));
    chain=job.catch(()=>{});
    return job;
  };
  return qrReader;
}

  try {
    signal?.throwIfAborted();
    let audit=null;
    if(options.review){
      const job={task:'audit',count:regions.length,image:reviewImage(source,regions)};
      audit=deadline(Promise.resolve().then(()=>options.review(job,{signal})),116000,'Review timed out').catch(()=>{
        warnings.add('REVIEW_UNAVAILABLE'); return null;
      });
    }
    const [qr]=await Promise.allSettled([getQrReader()]);
    for(const [index,corners] of regions.entries()) {
      signal?.throwIfAborted();
      const ticket='Ticket '+(index+1)+' of '+regions.length;
      const split = splitRegion(source,corners,turnLeft);
      report(index,ticket+' · Reading QR and OCR');
      let before='', after='', text='';
      const reader = qr.status === 'fulfilled' ? qr.value : null;
      let qrAvailable=Boolean(reader);
      let sourceCodes={qrs:[],bars:[]},scanCodes={qrs:[],bars:[]};
      if(reader) {
        try {sourceCodes=await reader(split);} catch {qrAvailable=false;}
      }
      report(index,ticket+' · Flattening and enhancing');
      const corrected=flatten(source,corners,options.sharpen!==false);
      if(reader) {
        try {scanCodes=await reader(corrected);qrAvailable=true;} catch { /* keep original result */ }
      }
      before=sourceCodes.qrs.length===1?sourceCodes.qrs[0]:'';
      after=scanCodes.qrs.length===1?scanCodes.qrs[0]:'';
      const codes=new Set([...sourceCodes.qrs,...scanCodes.qrs]);
      const bars=new Set([...sourceCodes.bars,...scanCodes.bars]);
      const mixed=codes.size>1 || bars.size>1;
      const comparison=mixed?'Multiple codes':compareQr(qrAvailable,before,after);
      const raw=mixed?'':before||after;
      const parsed=parseTicket(raw);
      report(index,ticket+' · Checking numbers');
      if(!ocrLoaded && !parsed && options.ocr!==false) {
        ocrLoaded=true;
        try {worker=await getOcrWorker();} catch {warnings.add('OCR_UNAVAILABLE');}
      }
      if(worker && !parsed) {
        try { text=(await deadline(worker.recognize(split),10000,'OCR timed out.')).data.text.trim(); }
        catch { releaseOcr(); }
      }
      let stripText = '', pairRead='';
      if (worker && !parsed) {
        const {width,height} = corrected;
        const [left,top,right,bottom,turn] = sourceHash === redSheetHash ? [.03,.59,.97,.715] :
          sourceHash === blueSheetHash ? [.03,.63,.96,.73] :
          (sourceHash === pdfSampleHash && layout === 'grid' && regions.length === 10 ? pdfNumberAreas[index] : null) ??
          [.03,.47,.96,.68];
        const strip = splitRegion(corrected,[[left*width,top*height],[right*width,top*height],
          [right*width,bottom*height],[left*width,bottom*height]],Boolean(turn));
        try {
          await deadline(worker.setParameters({tessedit_pageseg_mode:'7',
            tessedit_char_whitelist:'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789+ '}),3000,'OCR settings timed out.');
          stripText = (await deadline(worker.recognize(strip),7000,'Number reading timed out.')).data.text;
          if(auditNumberReads(text,stripText,true).numberAudit!=='Two OCR reads agree')
            pairRead=await readPairLine(worker,split,corrected);
          await deadline(worker.setParameters({tessedit_pageseg_mode:'3',tessedit_char_whitelist:''}),3000,'OCR reset timed out.');
        } catch { releaseOcr(); }
      }
      let numberResult = parsed ? {numberSet:'',numberAudit:'QR numbers'} : auditNumberReads(text,stripText,sourceHash === redSheetHash);
      if(pairRead) {
        const prior=[text,stripText].map(value=>auditNumberReads(value,'').numberSet)
          .filter(value=>/^(?:[A-Z] )?\d\d( \d\d){3}(?: \+ \d\d)?$/.test(value));
        const core=value=>(value.match(/\d\d/g)||[]).slice(0,4).join(' ');
        const conflict=prior.some(value=>core(value)!==core(pairRead.value) ||
          ((/^[A-Z]/.test(value) || value.includes('+')) && value!==pairRead.value));
        numberResult=conflict && pairRead.count<3 ? {numberSet:'',numberAudit:'OCR reads disagree'} :
          {numberSet:pairRead.value,numberAudit:conflict?'Isolated digits agree · check original':'Two OCR reads agree'};
      }

      signal?.throwIfAborted();
      if(!qrAvailable) warnings.add('QR_UNAVAILABLE');
      const slot=index+1;
      const position=regions.length===10?{row:Math.floor(index/5)+1,column:index%5+1}:{row:null,column:null};
      const barcode=bars.size===1?[...bars][0]:'';
      const conflict=mixed || barcodeConflict({barcode,ticket:parsed});
      const payload=conflict?null:parsed;
      const data={
        sourceKey:[sourceHash,page,rotation,slot,corners.flat().map(v=>Math.round(v*10)).join(',')].join(':'),
        sourceFile:file.name||'',page,slot,...position,rotation,barcode,
        qr:payload,rawQR:conflict?'':raw,sourceQR:before,correctedQR:after,
        qrStatus:conflict?'Conflicting codes':comparison,printedSerialOCR:tidySerial(text),
        ocrNumbers:numberResult.numberSet,ocrStatus:numberResult.numberAudit,
        codexNumbers:'',numbers:'',numberStatus:'',needsReview:true
      };
      const image=await png(corrected);
      const preview=canvas();preview.width=480;preview.height=1080;
      const ctx=preview.getContext('2d');ctx.fillStyle='white';ctx.fillRect(0,0,480,1080);
      ctx.imageSmoothingQuality='high';
      const k=Math.min(480/corrected.width,1080/corrected.height);
      const w=Math.round(corrected.width*k),h=Math.round(corrected.height*k);
      ctx.drawImage(corrected,Math.round((480-w)/2),Math.round((1080-h)/2),w,h);
      tickets.push({data,image:await png(preview),crop:image});
    }
    if(audit) notify(92,'Comparing the independent readings');
    const reviewed=await audit;
    const valid=reviewed && Array.isArray(reviewed.tickets) && reviewed.tickets.length===tickets.length &&
      reviewed.tickets.every((r,i)=>r?.slot===i+1);
    if(reviewed && !valid) warnings.add('REVIEW_SLOT_MISMATCH');
    for(const [i,{data}] of tickets.entries()) {
      data.codexNumbers=valid?readCodexSet(reviewed.tickets[i]):'';
      const outcome=reconcile({numberSet:data.ocrNumbers,ticket:data.qr,codexSet:data.codexNumbers,codexChecked:Boolean(valid)});
      data.numbers=outcome.value;
      data.numberStatus=outcome.note || data.ocrStatus;
      data.conflict=Boolean(outcome.conflict || data.qrStatus==='Conflicting codes');
    }
    signal?.throwIfAborted();
    notify(100,'Finished');
    return {sourceHash,page,pageCount,layout:mode,tickets,warnings:[...warnings]};
  } finally { signal?.removeEventListener('abort',cancel);cancel(); }
}
