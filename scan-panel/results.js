'use strict';
const payoutRules={
  'DLB|Ada Kotipathi':{plain:[0,40,200,4000,2000000],bonus:[40,200,2000,200000,null],max:76},
  'DLB|Super Ball':{plain:[0,40,200,4000,2000000],bonus:[40,200,2000,200000,null],max:80},
  'DLB|Lagna Wasana':{plain:[0,40,200,2000,1000000],bonus:[40,120,400,20000,null],zodiac:true,max:62},
  'NLB|Handahana':{plain:[0,40,200,2000,1000000],bonus:[40,120,500,25000,null],zodiac:true,max:62,firstDraw:535},
  'NLB|Govi Setha':{plain:[0,40,200,5000,2000000],bonus:[40,200,2000,250000,null],firstDraw:3409,max:80}
};
const supportedGames=new Map(Object.keys(payoutRules).map(key=>[key.split('|')[1],key.split('|')[0]]));
function manualPlay(lottery,value,sign) {
  const board=supportedGames.get(lottery), rule=payoutRules[board+'|'+lottery];
  const m=value?.match(/^(?:([A-Z]) )?(\d\d(?: \d\d){3})$/);
  if(!rule || !m || (rule.zodiac?!zodiacName(sign) || m[1]:!m[1])) return null;
  const numbers=m[2].split(' ');
  if(numbers.some(n=>Number(n)<1 || Number(n)>rule.max) || new Set(numbers).size!==4) return null;
  return {board,lottery,letter:m[1]||'',extra:rule.zodiac?zodiacName(sign):'',numbers};
}
function drawKey(entry) {
  return [entry.board,entry.lottery,Number(entry.draw),entry.drawDate].join('|');
}
function payableTicket(row) {
  if(row.duplicateId || ['Multiple codes','Payload mismatch'].includes(row.verification)) return null;
  if(row.ticket) {
    const serial=compareSerial(row);
    if(barcodeConflict(row) || serial==='Different serial' || drawIdentityConflict(row) || printedQrCheck(row).conflict ||
      (ocrSerialConflict(row) && serial!=='Matches QR')) return null;
    if(row.ticket.lottery==='Super Ball' && !row.ticket.letter) {
      const play=row.numberReviewed && manualPlay('Super Ball',row.numberSet,'');
      if(!play?.letter) return null;
      return {...row.ticket,letter:play.letter};
    }
    return row.ticket;
  }
  const manual=row.numberReviewed && manualPlay(row.manualLottery,row.numberSet,row.reviewedZodiac);
  if(manual && /^\d{1,7}$/.test(row.manualDraw) && drawDate(row.manualDate))
    return {...manual,draw:row.manualDraw,drawDate:row.manualDate};
  return null;
}
function suggestedPlay(row) {
  const d=row.codexDetails;
  if(row.ticket || row.duplicateId || ['Multiple codes','Payload mismatch'].includes(row.verification) ||
    !d?.serial || !/^\d{1,7}$/.test(d.draw) || !drawDate(d.drawDate) || !row.barcode ||
    barcodeConflict(row,d) || drawIdentityConflict(row,d) || (row.printedSerial && compactSerial(row.printedSerial)!==d.serial) ||
    zodiacEvidence(row).conflict) return null;
  if(d.board==='DLB' && !d.serial.startsWith(d.draw)) return null;
  if(d.board==='NLB' && d.lottery==='Govi Setha' && Number(d.serial.slice(4,8))!==Number(d.draw)) return null;
  const play=manualPlay(d.lottery,row.codexSet,row.codexZodiac||row.ocrZodiac);
  if(!play || play.board!==d.board || reconcile(row).conflict) return null;
  return {...play,draw:d.draw,drawDate:d.drawDate};
}
function evaluatePrize(ticket,draw) {
  if(drawKey(ticket)!==drawKey(draw)) return null;
  const rule=payoutRules[draw.board+'|'+draw.lottery];
  if(!rule || (rule.firstDraw && Number(draw.draw)<rule.firstDraw)) return null;
  const eligible=entry=>entry.numbers.length===4 &&
    entry.numbers.every(v=>/^\d{1,2}$/.test(v)&&Number(v)>=1&&Number(v)<=rule.max) &&
    new Set(entry.numbers.map(Number)).size===4;
  const field=rule.zodiac?'extra':'letter';
  const validBonus=value=>rule.zodiac?Boolean(zodiacName(value)):/^[A-Z]$/i.test(value||'');
  if(!eligible(ticket) || !eligible(draw) || !validBonus(ticket[field]) || !validBonus(draw[field])) return null;
  const winning=new Set(draw.numbers.map(Number));
  const matched=ticket.numbers.filter(n=>winning.has(Number(n)));
  const normalize=rule.zodiac?zodiacName:value=>value.toUpperCase();
  const bonus=normalize(ticket[field])===normalize(draw[field]);
  return {matched,bonus,amount:rule[bonus?'bonus':'plain'][matched.length],bonusLabel:rule.zodiac?'zodiac':'letter'};
}
function startResults() {
  const lottery=byId('edit-lottery'), zodiac=byId('edit-zodiac');
  for(const [game] of supportedGames) lottery.add(new Option(game,game));
  for(const sign of zodiacSigns) zodiac.add(new Option(zodiacDisplay(sign),sign));
  const scan=byId('scan-view'),panel=byId('draw-view'), scanButton=byId('scan-tab'),drawButton=byId('draw-tab');
  const refresh=byId('draw-refresh'),message=byId('draw-status'),list=byId('draw-list'),wins=byId('draw-winners');
  const watcher=byId('winner-listener');
  let repeat=false;
  let lastChecked=0;
  function show(draws) {
    scan.hidden=draws;panel.hidden=!draws;
    scanButton.setAttribute('aria-pressed',String(!draws));drawButton.setAttribute('aria-pressed',String(draws));
    if(draws && !refresh.disabled) void update();
  }
  scanButton.onclick=()=>show(false);
  drawButton.onclick=()=>show(true);
  refresh.onclick=()=>update();
  function recheck() {
    if(refresh.disabled) repeat=true;
    else void update();
  }
  window.addEventListener('ticket-shelf-changed',recheck);
  window.addEventListener('focus',()=>{if(Date.now()-lastChecked>5*60_000 && !refresh.disabled) recheck();});
  setInterval(()=>{if(!document.hidden && !refresh.disabled) recheck();},5*60_000);
  void update();
  function node(tag,value) {
    const element=document.createElement(tag);
    element.textContent=value;
    return element;
  }
  function link(label,href) {
    const a=node('a',label);a.href=href;a.target='_blank';a.rel='noopener noreferrer';return a;
  }
  for(const [key,rule] of Object.entries(payoutRules)) {
    const rules=byId('draw-rules');
    const [board,lottery]=key.split('|');
    const bonus=rule.zodiac?'zodiac':'letter';
    const money=amount=>amount===null?'Check draw payout':amount===0?'No prize':'LKR '+amount.toLocaleString('en-LK');
    rules.append(node('h3',lottery));
    const table=node('table','');
    const addRow=(tag,items)=>{
      const row=node('tr','');row.append(...items.map(item=>node(tag,item)));table.append(row);
    };
    addRow('th',['Matched numbers','Without '+bonus,'With '+bonus]);
    rule.plain.forEach((amount,count)=>addRow('td',[String(count),money(amount),money(rule.bonus[count])]));
    rules.append(table,node('p',''),link(board+' published rules',board==='DLB'?'https://www.dlb.lk/lottery/en':
      'https://documents.gov.lk/view/extra-gazettes/2024/6/2387-37_E.pdf#page='+(lottery==='Handahana'?'12':'5')));
  }
  async function fetchDraws(params={}) {
    const response=await fetch('/api/results?'+new URLSearchParams(params),{signal:AbortSignal.timeout(12000)});
    if(!response.ok) throw Error('The results service is unavailable.');
    return response.json();
  }
  async function update() {
    refresh.disabled=true;
    watcher.textContent='Checking saved tickets…';
    message.textContent='Fetching board results and reading the shelf…';
    list.replaceChildren();wins.replaceChildren();
    byId('draw-pending')?.remove();
    try {
      const [rows,feed]=await Promise.all([loadRecords(),fetchDraws()]);
      const sources=new Set(feed.unavailable), draws=new Map(feed.draws.map(draw=>[drawKey(draw),draw]));
      const records=rows.map(row=>({row,ticket:payableTicket(row),suggestion:suggestedPlay(row)}));
      const lookups=new Map();
      for(const {ticket,suggestion} of records) {
        const input=ticket||suggestion;
        if(!input || draws.has(drawKey(input))) continue;
        const key=input.board==='NLB'?'NLB|'+input.drawDate:drawKey(input);
        if(!lookups.has(key)) lookups.set(key,input.board==='NLB'?{board:'NLB',date:input.drawDate}:
          {board:'DLB',lottery:input.lottery,draw:input.draw,date:input.drawDate});
      }
      const pending=[...lookups.values()];let completed=0;
      async function lookup() {
        while(pending.length) {
          const query=pending.shift();
          try {
            const result=await fetchDraws(query);
            for(const board of result.unavailable) sources.add(board);
            for(const row of result.draws) draws.set(drawKey(row),row);
          } catch { sources.add(query.board); }
          message.textContent='Checked '+(++completed)+' of '+lookups.size+' archive lookups…';
        }
      }
      await Promise.all([lookup(),lookup(),lookup()]);
      let evaluated=0, candidates=0, suggested=0;
      const skipped=[];
      const specialPending=[];
      for(const {row,ticket,suggestion} of records) {
        const draw=ticket && draws.get(drawKey(ticket));
        const prize=draw && evaluatePrize(ticket,draw);
        if((row.ticket?.lottery||row.manualLottery||row.codexDetails?.lottery)==='Super Ball')
          specialPending.push(row);
        if(!prize) {
          const offered=suggestion&&draws.get(drawKey(suggestion));
          const estimate=offered&&evaluatePrize(suggestion,offered);
          if(estimate && estimate.amount!==0) {
            suggested++;
            const amount=estimate.amount===null?'jackpot tier':'LKR '+estimate.amount.toLocaleString('en-LK');
            wins.append(ticketLine(row,'Possible '+amount+' from unverified print · '+suggestion.lottery+' #'+suggestion.draw));
            continue;
          }
          const check=row.ticket && printedQrCheck(row);
          const reason=!ticket?(check?.conflict?check.label:row.ticket?checkLabel(row):'Check QR or enter the printed draw details'):
            !draw?'Exact draw unavailable':'Prize rule or winning symbol needs verification';
          skipped.push({row,reason});continue;
        }
        evaluated++;
        if(prize.amount===0) continue;
        candidates++;
        const title=prize.amount===null?'Jackpot tier · confirm draw payout':'LKR '+prize.amount.toLocaleString('en-LK');
        const evidence=[prize.matched.length?'Numbers '+prize.matched.join(' '):'',prize.bonus?'Matching '+prize.bonusLabel:''].filter(Boolean).join(' · ');
        wins.append(ticketLine(row,title+' · '+ticket.lottery+' #'+ticket.draw+' · '+evidence));
      }
      if(!candidates && !suggested) wins.append(node('p',evaluated?'No prize matches among the '+evaluated+' tickets checked.':
        rows.length?'No saved tickets had enough verified data for an automatic prize check.':'The shelf is empty.'));
      if(skipped.length) {
        const details=node('details','');
        details.append(node('summary',skipped.length+' tickets pending review'));
        for(const item of skipped) details.append(ticketLine(item.row,item.reason));
        wins.after(details);details.id='draw-pending';
      }
      if(specialPending.length) {
        const details=node('details','');
        details.append(node('summary',specialPending.length+' Super Ball special draws need manual checking'));
        for(const row of specialPending) details.append(ticketLine(row,'Check published special number · '+
          (row.ticket?.extra||row.manualSpecial||row.codexDetails?.special||'number unread')));
        wins.append(details);
      }
      for(const draw of [...draws.values()].sort((a,b)=>b.drawDate.localeCompare(a.drawDate))) {
        const entry=node('p','');entry.className='draw-row';
        entry.append(node('strong',draw.board+' · '+draw.lottery+' #'+draw.draw),
          node('span',draw.drawDate+' · '+(draw.display || [draw.letter,...draw.numbers,draw.extra].filter(Boolean).join(' '))),
          link('Result',draw.source),link('Prize guide',draw.rules));
        if(draw.payout) entry.append(link('Draw payouts',draw.payout));
        if(draw.special) entry.append(link('Special result',draw.special));
        list.append(entry);
      }
      if(!draws.size) list.textContent='No draw results available.';
      message.textContent=draws.size+' draws · '+evaluated+' of '+rows.length+' shelf tickets checked'+
        (sources.size?' · Feed or archive unavailable for '+[...sources].join(', '):'')+'. Verify matches with the board before payout.';
      lastChecked=Date.now();
      watcher.textContent=candidates+' main-draw matches · '+suggested+' print suggestions · '+skipped.length+' pending'+
        (specialPending.length?' · '+specialPending.length+' special checks':'');
    } catch(error) {message.textContent=error.message;watcher.textContent='Winnings check unavailable';}
    finally {
      refresh.disabled=false;
      if(repeat) {repeat=false;void update();}
    }
  }
  function ticketLine(row,label) {
    const line=node('p','');line.className='library-row';
    const text=node('span','');text.append(node('b',label),
      [row.verificationId||ticketId(row),lineFor(row),row.sourceName].filter(Boolean).join(' · '));
    const open=node('button','Open ticket');open.onclick=()=>openDetails(row);
    line.append(text,open);return line;
  }
}
