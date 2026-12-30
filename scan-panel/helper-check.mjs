import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {once} from 'node:events';
import {request} from 'node:http';
import {createCanvas} from '@napi-rs/canvas';
import {validateAnswer} from './codex-reader.mjs';
import {address,createScanner} from './scanner-server.mjs';
const ctx=vm.createContext({});
for(const f of ['codex-client.js','ticket-data.js']) vm.runInContext(fs.readFileSync(new URL(f,import.meta.url),'utf8'),ctx);
const slot={slot:1,letter:'L',groups:['01','07','08','23'],bonus:''};
assert.equal(ctx.readCodexSet(slot),'L 01 07 08 23');
assert.equal(ctx.readCodexSet({...slot,groups:['01','7','08','23']}),'');
const base={numberSet:'01 07 08 23',codexSet:'L 01 07 08 23',codexChecked:true};
assert.equal(ctx.reconcile(base).value,'L 01 07 08 23');
assert.equal(ctx.reconcile({...base,numberSet:'11 17 18 24'}).value,'');
assert.equal(ctx.reconcile({...base,numberSet:'11 17 18 24',numberReviewed:true}).value,'11 17 18 24');
assert.equal(ctx.reconcile({...base,numberSet:'',ticket:{numbers:['11','17','18','24']}}).value,'11 17 18 24');
assert.match(ctx.checkLabel({...base,numberSet:'11 17 18 24'}),/differ/);
assert.throws(()=>validateAnswer('audit',2,{tickets:[slot,slot]}));
assert.throws(()=>validateAnswer('audit',1,{tickets:[{...slot,slot:2}]}));
assert.throws(()=>validateAnswer('locate',1,{tickets:[{corners:[]}]}));
assert.equal(validateAnswer('audit',1,{tickets:[{...slot,groups:['17','18','?']}]}).tickets[0].groups.length,0);
assert.equal(validateAnswer('audit',1,{tickets:[{...slot,zodiac:'PISCES',groups:[]}]}).tickets[0].zodiac,'PISCES');
assert.equal(validateAnswer('audit',1,{tickets:[{...slot,zodiac:'OTHER'}]}).tickets[0].zodiac,'');
assert.equal(ctx.zodiacEvidence({ocrZodiac:'SCORPIO',codexZodiac:'PISCES'}).conflict,true);
assert.equal(ctx.zodiacEvidence({codexZodiac:'PISCES'}).source,'Codex suggestion');
let calls=0;
const server=createScanner({login:async()=>true,read:async job=>{
  calls++;
  assert.deepEqual(Object.keys(job).sort(),['bytes','count','task']);
  return {tickets:[slot]};
}});
server.listen(0,'127.0.0.1');
await once(server,'listening');
const send=(data,origin='http://'+address,host=address,path='/api/codex')=>new Promise((resolve,reject)=>{
  const req=request({host:'127.0.0.1',port:server.address().port,path,method:'POST',
    headers:{Host:host,Origin:origin,'Content-Type':'application/json','X-Ticket-Scanner':'1'}},res=>{
    let text='';res.on('data',b=>{text+=b;});res.on('end',()=>resolve({code:res.statusCode,body:JSON.parse(text)}));
  });
  req.on('error',reject);req.end(JSON.stringify(data));
});
try {
  const canvas=createCanvas(160,240);
  const job={task:'audit',count:1,image:canvas.toDataURL('image/jpeg')};
  assert.equal((await send(job,'null')).code,403);
  assert.equal((await send(job,'https://untrusted.example')).code,403);
  assert.equal((await send(job,undefined,'untrusted.example')).code,403);
  assert.equal((await send(job,undefined,undefined,'/codex-reader.mjs')).code,404);
  assert.equal((await send({...job,task:'other'})).code,400);
  assert.equal((await send({...job,count:100})).code,400);
  assert.equal((await send({...job,image:'https://example.test/a.jpg'})).code,400);
  assert.equal((await send({task:'status'})).body.available,true);
  assert.equal(calls,0);
  assert.equal((await send(job,'https://scan-straightener.vercel.app')).code,403);
  assert.equal((await send({...job,prompt:'ignored',model:'ignored'})).code,200);
  assert.equal(calls,1);
} finally { server.close(); }
console.log('PASS: Codex result merging, human and QR precedence, origin/host checks, fixed jobs and input validation');
