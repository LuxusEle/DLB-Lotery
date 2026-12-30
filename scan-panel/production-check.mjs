import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const html = fs.readFileSync(new URL('./index.html', import.meta.url), 'utf8');
const script = html.split('<script>')[1].split('</script>')[0];
const controls = new Map();
const cards = [];
const control = id => {
  if (!controls.has(id)) controls.set(id, {disabled:false, hidden:true, value:0, textContent:''});
  return controls.get(id);
};
control('shelf').value = 'QA shelf';
const context = vm.createContext({
  document:{getElementById:control, createElement:()=>({})},
  window:{},
  setTimeout,
  clearTimeout,
  cards
});
for(const file of ['ticket-data.js','library.js','codex-client.js'])
  vm.runInContext(fs.readFileSync(new URL(file,import.meta.url),'utf8'),context);
vm.runInContext(script,context);

// Loading two unavailable readers and failing the shelf write must still export a scan.
vm.runInContext(`
  getQrReader = () => Promise.reject(new Error('offline'));
  getOcrWorker = () => Promise.reject(new Error('offline'));
  splitRegion = () => ({});
  flatten = () => ({});
  labeledScan = (_, id) => ({id});
  png = async () => new Uint8Array([1]);
  saveTicket = async () => { throw new Error('storage unavailable'); };
  refreshLibrary = () => {};
  addResult = (scan, record) => cards.push({scan,record});
  sourceHash = 'abcdef1234';
`,context);
await context.processTickets({}, [[[0,0],[10,0],[10,20],[0,20]]],false);
assert.equal(cards.length,1);
assert.match(cards[0].scan.id,/^UNSAVED-/);
assert.match(control('status').textContent,/could not be saved/);
assert.match(control('status').textContent,/OCR unavailable/);
assert.equal(control('progress').value,4);
assert.equal(control('file').disabled,false);

await assert.rejects(context.deadline(new Promise(()=>{}),5,'test deadline'),/test deadline/);
assert.equal(context.tidyNumberSet('H 02 32 71 72 + 30'),'H 02 32 71 72 + 30');
assert.equal(context.auditNumberReads('3 25 40 41','',true).numberSet,'');
assert.equal(context.auditNumberReads('3 25 40 41','13 25 40 41',true).numberSet,'');
assert.equal(context.auditNumberReads('','23 25 40 41',true).numberSet,'');
assert.equal(context.auditNumberReads('13 25 40 41','13 25 40 41',true).numberSet,'13 25 40 41');
assert.equal(context.auditNumberReads('13 25 40 41','18 25 40 41',true).numberAudit,'OCR reads disagree');
assert.equal(context.auditNumberReads('13 25 40 41','13 25 40 41',true).numberAudit,'Two OCR reads agree');
assert.equal(context.displayNumberSet({numberSet:'3 25 40 41',numberReviewed:false}),'');
assert.equal(context.displayNumberSet({numberSet:'3 25 40 41',numberReviewed:true}),'3 25 40 41');

const upload = {target:{files:[{name:'same-file.jpg'}],value:'same-file.jpg'}};
await control('file').onchange(upload);
assert.equal(upload.target.value,'');
assert.equal(control('file').disabled,false);
assert.match(control('status').textContent,/HTTPS/);

console.log('PASS: degraded export, timeout, retry selection, and format checks');
