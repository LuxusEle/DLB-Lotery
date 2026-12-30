import assert from 'node:assert/strict';
import {GET,POST} from './api/vision.mjs';

delete process.env.OPENAI_API_KEY;
delete process.env.SCAN_AI_ACCESS_CODE;
assert.deepEqual(await GET().json(),{available:false});
assert.equal((await POST(new Request('https://example.test/api/vision',{method:'POST'}))).status,503);
process.env.OPENAI_API_KEY = 'test-key';
process.env.SCAN_AI_ACCESS_CODE = 'test-access-code-long-enough';
const input = (task='read',access=process.env.SCAN_AI_ACCESS_CODE,image='data:image/jpeg;base64,/9j/AA==') =>
  new Request('https://example.test/api/vision',{
    method:'POST',headers:{'Content-Type':'application/json','X-Scan-Access':access},
    body:JSON.stringify({task,image})
  });
assert.equal((await POST(input('read','wrong'))).status,401);
assert.equal((await POST(input('read',process.env.SCAN_AI_ACCESS_CODE,'https://example.test/image.jpg'))).status,400);
assert.equal((await POST(input('read',process.env.SCAN_AI_ACCESS_CODE,'data:image/jpeg;base64,'+'A'.repeat(1_300_000)))).status,413);
let visionResponse;
globalThis.fetch = async (url,options) => {
  assert.equal(url,'https://api.openai.com/v1/responses');
  const body = JSON.parse(options.body);
  assert.equal(body.store,false);
  assert.equal(body.text.format.strict,true);
  return Response.json({status:'completed',output:[{content:[{type:'output_text',text:JSON.stringify(visionResponse)}]}]});
};
visionResponse = {letter:'H',groups:['01','24','48','79'],bonus:null};
assert.deepEqual(await (await POST(input())).json(),{status:'suggested',...visionResponse});
visionResponse = {letter:null,groups:['0?','25','40','41'],bonus:null};
assert.deepEqual(await (await POST(input())).json(),{status:'unreadable'});
visionResponse = {tickets:[{corners:[{x:.1,y:.1},{x:.4,y:.1},{x:.4,y:.9},{x:.1,y:.9}]}]};
assert.equal((await (await POST(input('locate'))).json()).status,'suggested');
visionResponse.tickets[0].corners[2].x = 1.1;
assert.equal((await (await POST(input('locate'))).json()).status,'unreadable');
console.log('PASS: AI availability, authorization, bounds, request contract, and response validation');
