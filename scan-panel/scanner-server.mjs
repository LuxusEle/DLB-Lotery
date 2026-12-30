import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {signedIn,runReader} from './codex-reader.mjs';
import {GET as getResults} from './api/results.mjs';

export const address='127.0.0.1:43187';
const origins=new Set(['http://'+address]);
const files=new Set(['index.html','ticket-data.js','library.js','number-row.js','scan-worker.js','codex-client.js',
  'results.js','single-outline.js',
  'pdf.min.mjs','pdf.worker.min.mjs','zxing-reader.js','zxing_reader.wasm','zxing-license.txt','pdfjs-license.txt']);
const types={html:'text/html; charset=utf-8',js:'text/javascript',mjs:'text/javascript',wasm:'application/wasm',txt:'text/plain'};
const ocrAssets=new Set(['tesseract.esm.min.js','worker.min.js','tesseract-core-lstm.wasm.js',
  'tesseract-core-simd-lstm.wasm.js','eng.traineddata.gz','tesseract-core-license.txt','tesseract-license.txt']);
export function parseUpload(value) {
  const {task,count,image}=value || {};
  if(!['audit','locate'].includes(task) || !Number.isInteger(count) || count<1 || count>12 ||
     (task==='locate' && count!==1) || typeof image!=='string' ||
     !/^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/.test(image)) throw Error('Invalid input');
  const bytes=Buffer.from(image.slice(image.indexOf(',')+1),'base64');
  if(bytes.length<128 || bytes.length>2_000_000 || bytes.readUInt16BE(0)!==0xffd8 || bytes.readUInt16BE(bytes.length-2)!==0xffd9)
    throw Error('Invalid JPEG');
  let pos=2;
  while(pos+9<bytes.length && bytes[pos]===255) {
    const marker=bytes[pos+1],size=bytes.readUInt16BE(pos+2);
    if(size<2 || pos+2+size>bytes.length) break;
    if(marker===192 || marker===194) {
      const w=bytes.readUInt16BE(pos+7),h=bytes.readUInt16BE(pos+5);
      if(w>=48 && h>=48 && w<=2304 && h<=2304 && w*h<=4_000_000) return {task,count,bytes};
      break;
    }
    pos+=2+size;
  }
  throw Error('Unsupported JPEG dimensions');
}
export function createScanner({login=signedIn,read=runReader}={}) {
  let busy=false;
  const starts=[];
  return createServer({requestTimeout:15000,headersTimeout:8000},async(req,res)=>{
    const send=(status,data)=>{res.writeHead(status,{'Content-Type':'application/json'});res.end(JSON.stringify(data));};
    res.setHeader('Cache-Control','no-store');
    res.setHeader('X-Content-Type-Options','nosniff');
    res.setHeader('X-Frame-Options','DENY');
    res.setHeader('Referrer-Policy','no-referrer');
    if(req.headers.host!==address) return send(403,{error:'Local host required.'});
    if(req.method==='GET' && req.url.startsWith('/ocr/')) {
      const file=req.url.slice(5);
      if(!ocrAssets.has(file)) return send(404,{error:'Not found'});
      try {
        const bytes=await readFile(new URL('../ticket-scanner/assets/'+file,import.meta.url));
        res.writeHead(200,{'Content-Type':types[file.split('.').pop()]||'application/octet-stream'});
        res.end(bytes);
      } catch {send(503,{error:'Bundled OCR assets are unavailable.'});}
      return;
    }
    if(req.method==='GET' && /^\/api\/results(?:\?|$)/.test(req.url)) {
      try {
        const result=await getResults(new Request('http://'+address+req.url));
        res.writeHead(result.status,{'Content-Type':'application/json'});
        res.end(await result.text());
      } catch {send(502,{error:'The board feeds are unavailable.'});}
      return;
    }
    if(req.url==='/ready' && req.method==='GET') {
      if(req.headers.origin==='null') {
        res.setHeader('Access-Control-Allow-Origin','null');
        res.setHeader('Access-Control-Allow-Private-Network','true');
      }
      return send(200,{ticketScanner:1});
    }
    if(req.url!=='/api/codex') {
      const file=req.url==='/'?'index.html':req.url.slice(1);
      if(req.method!=='GET'||!files.has(file)) return send(404,{error:'Not found'});
      try {
        const bytes=await readFile(new URL('./public/'+file,import.meta.url));
        res.writeHead(200,{'Content-Type':types[file.split('.').pop()]});res.end(bytes);
      } catch { send(503,{error:'Rebuild the scanner files.'}); }
      return;
    }
    const origin=req.headers.origin;
    if(!origins.has(origin)) return send(403,{error:'Scanner origin required.'});
    if(req.method!=='POST'||req.headers['content-type']!=='application/json'||req.headers['x-ticket-scanner']!=='1')
      return send(403,{error:'Invalid request.'});
    const length=Number(req.headers['content-length']);
    if(!Number.isSafeInteger(length)||length<=0||length>2_700_000) return send(413,{error:'Preview is too large.'});
    let job;
    try {
      const chunks=[];
      for await (const chunk of req) chunks.push(chunk);
      const body=JSON.parse(Buffer.concat(chunks).toString());
      if(body?.task==='status') return send(200,{available:await login(),scanner:1});
      job=parseUpload(body);
    } catch {return send(400,{error:'Expected a valid ticket preview.'});}
    while(starts.length && Date.now()-starts[0]>=60000) starts.shift();
    if(busy || starts.length>=6) return send(429,{error:'Codex busy. Local scanning continues.'});
    busy=true;starts.push(Date.now());
    try {send(200,await read(job));}
    catch(error) {
      const reason=/^(Codex |Sign in to Codex |This Codex )/.test(error.message)?error.message:'Invalid Codex result. Review the original.';
      send(502,{error:reason});
    } finally {busy=false;}
  });
}
if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  const server=createScanner();
  server.on('error',error=>{console.error(error.code==='EADDRINUSE'?'Scanner port already in use.':'Scanner could not start.');process.exitCode=1;});
  server.listen(43187,'127.0.0.1',()=>console.log('Ticket scanner listening on http://'+address));
}
