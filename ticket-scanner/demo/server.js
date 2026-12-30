import {createServer} from 'node:http';
import {readFile,readdir} from 'node:fs/promises';
import {signedIn,reviewSheet} from '../local/review.js';
const root=new URL('../',import.meta.url);
const host='127.0.0.1:43189';
const files=new Map([['/','demo/index.html'],['/demo.js','demo/demo.js'],['/index.js','index.js'],['/core.js','core.js']]);
for(const name of await readdir(new URL('assets/',root))) files.set('/ticket-scanner/'+name,'assets/'+name);
const mime={html:'text/html; charset=utf-8',mjs:'text/javascript',js:'text/javascript',wasm:'application/wasm',txt:'text/plain'};
let busy=false;
const starts=[];
const server=createServer({requestTimeout:16000,headersTimeout:8500},async(req,res)=>{
  function send(status,value){res.writeHead(status,{'Content-Type':'application/json'});res.end(JSON.stringify(value));}
  res.setHeader('X-Content-Type-Options','nosniff');
  res.setHeader('X-Frame-Options','DENY');
  res.setHeader('Referrer-Policy','no-referrer');
  res.setHeader('Cache-Control','no-store');
  if(req.headers.host!==host) return send(403,{error:'Local access only.'});
  if(req.method==='GET' && files.has(req.url)){
    try {
      const file=files.get(req.url);
      const bytes=await readFile(new URL(file,root));
      res.writeHead(200,{'Content-Type':mime[file.split('.').pop()]||'application/octet-stream'});
      res.end(bytes);
    }catch{send(404,{error:'Missing demo file.'});}
    return;
  }
  if(req.url!=='/review') return send(404,{error:'Not found'});
  if(req.method!=='POST'||req.headers.origin!=='http://'+host||req.headers['content-type']!=='application/json'||
     req.headers['x-ticket-review']!=='1') return send(403,{error:'Use the local demo.'});
  const length=Number(req.headers['content-length']);
  if(!Number.isSafeInteger(length)||length<1||length>2700000) return send(413,{error:'Invalid request size.'});
  if(busy) return send(429,{error:'One job is already running.'});
  busy=true;
  try {
    const chunks=[];
    for await (const chunk of req) chunks.push(chunk);
    const job=JSON.parse(Buffer.concat(chunks).toString());
    if(job.task==='status') return send(200,{available:await signedIn()});
    if(job.task!=='audit') return send(400,{error:'Unknown job.'});
    while(starts.length && Date.now()-starts[0]>60000) starts.shift();
    if(starts.length>=6) return send(429,{error:'Please wait before reviewing more pages.'});
    starts.push(Date.now());
    send(200,await reviewSheet(job));
  }catch{send(502,{error:'Codex review unavailable. Check the local CLI sign-in and image size.'});}
  finally{busy=false;}
});
server.on('error',error=>{console.error(error.code==='EADDRINUSE'?'Port 43189 is in use. Close the old demo first.':'Could not start the local demo.');process.exitCode=1;});
server.listen(43189,'127.0.0.1',async()=>{
  console.log('Ticket Scanner SDK demo  http://'+host+'/   Press Ctrl+C to stop.');
  if(process.platform==='darwin' && process.argv.includes('--open')) {
    const {execFile}=await import('node:child_process');
    execFile('/usr/bin/open',['http://'+host+'/'],()=>{});
  }
});
