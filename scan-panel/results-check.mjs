import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {parseDlb,parseNlb} from './api/results.mjs';

const ctx=vm.createContext({});
for(const file of ['ticket-data.js','number-row.js','codex-client.js','results.js'])
  vm.runInContext(readFileSync(new URL(file,import.meta.url),'utf8'),ctx);

const {parseTicket,printedQrCheck,payableTicket,evaluatePrize}=ctx;
const qr='LAGNA WASANA\r4990\r2026/09/08\r4990000000000102\r07 21 26 34\rPisces\rWWW.DLB.LK';
const ticket=parseTicket(qr);
assert.equal(ticket.extra,'PISCES');
for(const text of ['MEENA','MEENAM','මීන','மீனம்']) {
  assert.equal(parseTicket(qr.replace('Pisces',text)).extra,'PISCES');
  assert.equal(ctx.readZodiacText('Sign\n'+text+'\n'), 'PISCES');
}
assert.equal(ctx.readZodiacText('ARIES PISCES'),'');
assert.equal(ctx.readZodiacText('MEEN'),'');
assert.equal(ctx.zodiacDisplay(ticket.extra),'Meena (Pisces)');
assert.equal(printedQrCheck({ticket,ocrZodiac:'MEENA'}).conflict,false);
assert.equal(printedQrCheck({ticket,ocrZodiac:'ARIES'}).conflict,true);
assert.equal(parseTicket(qr.replace('Pisces','Unknown')),null);
const record={ticket,numberSet:'34 26 21 07',reviewedZodiac:'Pisces'};
assert.equal(printedQrCheck(record).conflict,false);
assert.equal(payableTicket(record),ticket);
assert.equal(payableTicket({...record,reviewedZodiac:'Aries'}),null);
assert.equal(payableTicket({...record,codexSet:'07 21 26 35'}),null);
assert.equal(payableTicket({...record,printedSerial:'4990000000000103'}),null);
assert.equal(payableTicket({...record,serial:'4990-000000000-1-03'}),null);
assert.equal(payableTicket({...record,serial:'4990-000000000-1-03',printedSerial:ticket.serial}),ticket);
assert.equal(payableTicket({...record,manualDraw:'4991'}),null);
assert.equal(payableTicket({...record,manualLottery:'Ada Kotipathi'}),null);
assert.equal(payableTicket({...record,manualDate:'2026-09-09'}),null);

const govi=parseTicket('Govi Setha 4546 2026/09/08 081045460000001 E 31 44 71 72 https://r.nlb.lk/081045460000001E31447172');
assert.equal(payableTicket({ticket:govi,numberSet:'31 44 71 72'}),govi,
  'OCR with no letter can corroborate the numbers from a QR with a letter');
assert.equal(payableTicket({ticket:govi,numberSet:'F 31 44 71 72'}),null);

const lagna={...ticket,extra:'CAPRICORN',numbers:['06','20','60','61']};
const draw={...lagna,numbers:['6','20','45','55']};
assert.equal(evaluatePrize(lagna,draw).amount,400);
assert.equal(evaluatePrize({...lagna,extra:'MEENA'},{...draw,extra:'PISCES'}).amount,400);
assert.equal(evaluatePrize({...lagna,extra:'PISCES'},draw).amount,200);
assert.equal(evaluatePrize({...lagna,numbers:['05','07','60','61']},draw).amount,40);
assert.equal(evaluatePrize({...lagna,numbers:['06','20','60','63']},draw),null);
assert.equal(evaluatePrize(lagna,{...draw,draw:'4991'}),null);
assert.equal(evaluatePrize(draw,draw).amount,null);
const printOnly={barcode:'4990000000000102',codexSet:'05 07 60 61',codexZodiac:'PISCES',
  codexDetails:{board:'DLB',lottery:'Lagna Wasana',draw:'4990',drawDate:'2026-09-08',serial:'4990000000000102'}};
assert.equal(payableTicket(printOnly),null);
assert.equal(evaluatePrize(ctx.suggestedPlay(printOnly),{...draw,extra:'PISCES'}).amount,40);
assert.equal(ctx.suggestedPlay({...printOnly,barcode:'4990000000000103'}),null);
assert.equal(ctx.suggestedPlay({...printOnly,codexDetails:{...printOnly.codexDetails,board:'NLB'}}),null);
assert.equal(ctx.readCodexDetails({board:'DLB',lottery:'Super Ball',draw:'3277',date:'2026-09-07',
  serial:'3277-000000000-1-01',special:'92314'}).special,'92314');
const superBall={board:'DLB',lottery:'Super Ball',draw:'3277',drawDate:'2026-09-07',letter:'L',numbers:['25','38','55','74']};
assert.equal(evaluatePrize({...superBall,numbers:['25','38','55','75']},superBall).amount,200000);

const [handahana]=parseNlb({data:[{
  drawNumber:'1725',drawDate:'2026-12-29T00:00:00.000Z',lotteryName:'Handahana',
  drawComponents:[{type:'badge',value:'CAPRICORN'},...draw.numbers.map(value=>({type:'number',value}))]
}]});
const reviewed={manualLottery:'Handahana',manualDraw:'1725',manualDate:'2026-12-29',
  numberReviewed:true,numberSet:'06 20 60 61',reviewedZodiac:'Capricorn'};
assert.equal(evaluatePrize(payableTicket(reviewed),handahana).amount,500);
assert.equal(evaluatePrize(payableTicket({...reviewed,numberSet:'06 20 45 61'}),handahana).amount,25000);
assert.equal(payableTicket({...reviewed,reviewedZodiac:''}),null);
assert.equal(payableTicket({...reviewed,numberReviewed:false}),null);
assert.equal(evaluatePrize({...handahana,draw:'534'},{...handahana,draw:'534'}),null);

for(const [file,sign] of [['wushaba','TAURUS'],['vushchika','SCORPIO'],['danu','SAGITTARIUS']]) {
  const [result]=parseDlb('<h2 class="lot_m_re_heading">Lagna Wasana</h2>'+
    '<h3>Draw Number - 5079 | 2026-Dec-06 Sunday</h3><ul class="result_detail_result">'+
    '<img src="https://www.dlb.lk/front_img/123'+file+'.png"><h6>01</h6><h6>02</h6><h6>03</h6><h6>04</h6></ul>');
  assert.equal(result.extra,sign);
}
console.log('PASS: QR comparisons, zodiac aliases and mismatches, draw identity, and distinct DLB/NLB prize tiers');
