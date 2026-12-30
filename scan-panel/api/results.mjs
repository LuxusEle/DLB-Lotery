const dlb='https://www.dlb.lk';
const winway='https://api.winway.lk/api/v1/lotteries/public';
const games={'Ada Kotipathi':11,Shanida:1,'Lagna Wasana':2,'Supiri Dhana Sampatha':17,
  'Super Ball':3,Kapruka:12,Waasi:19,Sasiri:13,'Jaya Sampatha':18};
const signs={mesha:'ARIES',vrushabha:'TAURUS',mithuna:'GEMINI',kataka:'CANCER',sinha:'LEO',
  kanya:'VIRGO',thula:'LIBRA',vrushchika:'SCORPIO',dhanu:'SAGITTARIUS',makara:'CAPRICORN',
  kumba:'AQUARIUS',meena:'PISCES',wushaba:'TAURUS',vushchika:'SCORPIO',danu:'SAGITTARIUS'};
const months='Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' ');
function dlbPrizePages(html) {
  const links=html.match(/https:\/\/www\.dlb\.lk\/front_img\/[A-Za-z0-9_.-]+\.(?:png|jpe?g)(?=["'])/gi)||[];
  const special=links.find(url=>/special|second.chance|super.cash/i.test(url))||'';
  const payout=links.find(url=>url!==special&&/prize|result/i.test(url))||links.find(url=>url!==special)||'';
  return {payout,special};
}
async function get(url,options={}) {
  const response=await fetch(url,{...options,redirect:'error',signal:AbortSignal.timeout(9000)});
  if(!response.ok) throw Error('Board returned HTTP '+response.status);
  return response;
}
export function parseDlb(html) {
  return [...html.matchAll(/<h2\b[^>]*class="lot_m_re_heading"[^>]*>([^<]+)<\/h2>\s*<h3\b[^>]*>\s*Draw Number\s*-\s*(\d+)\s*\|\s*(\d{4})-([A-Za-z]{3})-(\d{2})[\s\S]*?<\/h3>[\s\S]*?<ul\b[^>]*class="result_detail_result"[^>]*>([\s\S]*?)<\/ul>/g)]
    .map(([,name,draw,year,month,day,body])=>{
      const lottery=name.trim(), m=months.indexOf(month);
      const tokens=[...body.matchAll(/<h6\b[^>]*>\s*([A-Z]|\d{1,8})\s*<\/h6>/gi)].map(v=>v[1].toUpperCase());
      const zodiac=[...body.matchAll(/\d+([a-z]+)\.(?:png|jpg)/gi)]
        .map(match=>signs[match[1].toLowerCase()]).find(Boolean);
      if(m<0 || !games[lottery] || !tokens.length) return null;
      return {board:'DLB',lottery,draw,drawDate:year+'-'+String(m+1).padStart(2,'0')+'-'+day,
        numbers:tokens.filter(x=>/^\d+$/.test(x)),letter:tokens.find(x=>/^[A-Z]$/.test(x))||'',
        extra:zodiac||'',source:dlb+'/result/en',rules:dlb+'/lottery/en',
        display:[zodiac,...tokens].filter(Boolean).join(' ')};
    }).filter(Boolean);
}
export function parseNlb(value) {
  if(!Array.isArray(value?.data)) throw Error('Unexpected NLB results format');
  return value.data.filter(row=>/^\d+$/.test(row.drawNumber) && /^\d{4}-\d\d-\d\dT/.test(row.drawDate) &&
    typeof row.lotteryName==='string' && Array.isArray(row.drawComponents)).map(row=>{
    const parts=row.drawComponents, lottery=row.lotteryName==='Govisetha'?'Govi Setha':row.lotteryName==='Jaya'?'NLB Jaya':row.lotteryName;
    return {board:'NLB',lottery,draw:row.drawNumber,drawDate:row.drawDate.slice(0,10),
      numbers:parts.filter(p=>p.type==='number' && /^\d{1,8}$/.test(p.value)).map(p=>String(p.value)),
      letter:parts.find(p=>p.type==='letter' && /^[A-Z]$/.test(p.value))?.value||'',
      extra:parts.find(p=>p.type==='badge' && /^[A-Z]+$/.test(p.value))?.value||'',
      display:parts.map(p=>String(p.value)).join(' '),
      source:'https://www.884.lk/results',rules:['Govi Setha','Handahana'].includes(lottery)?
        'https://documents.gov.lk/view/extra-gazettes/2024/6/2387-37_E.pdf#page='+(lottery==='Handahana'?'12':'5'):'https://www.nlb.lk/'};
  }).filter(row=>row.numbers.length);
}
async function boardResults(board,lottery,draw,date) {
  if(board==='NLB') {
    const path=date?'/results?date='+date+'&limit=50':'/latest-results';
    return parseNlb(await (await get(winway+path)).json());
  }
  if(draw && games[lottery]) {
    const body=new URLSearchParams({datepicker2:'',drawNo:draw,lot_id:String(games[lottery]),lastsegment:'en'});
    const html=await (await get(dlb+'/lottery/popup',{method:'POST',body})).text();
    const section=html.indexOf('<!-- ===');
    const pages=section<0?{}:dlbPrizePages(html.slice(section));
    return parseDlb(html).map(row=>({...row,...pages}));
  }
  return parseDlb(await (await get(dlb+'/result/en')).text());
}
const cache=new Map();
export async function GET(request) {
  const params=new URL(request.url).searchParams;
  const board=params.get('board')||'', lottery=params.get('lottery')||'',
    draw=params.get('draw')||'', date=params.get('date')||'';
  if(!['','DLB','NLB'].includes(board) || (draw && !/^\d{1,7}$/.test(draw)) ||
    (date && !/^\d{4}-\d\d-\d\d$/.test(date)) || lottery.length>50)
    return Response.json({error:'Invalid draw lookup.'},{status:400});
  const key=JSON.stringify([board,lottery,draw,date]), cached=cache.get(key);
  if(cached && cached.expires>Date.now()) return Response.json(cached.data);
  const boards=board?[board]:['DLB','NLB'];
  const results=await Promise.allSettled(boards.map(name=>boardResults(name,lottery,draw,date)));
  const data={draws:[],unavailable:[]};
  results.forEach((result,index)=>{
    if(result.status==='rejected' || (!result.value.length && !draw && !date)) data.unavailable.push(boards[index]);
    else data.draws.push(...result.value.filter(row=>(!lottery||row.lottery===lottery) &&
      (!draw||Number(row.draw)===Number(draw)) && (!date||row.drawDate===date)));
  });
  if(!data.unavailable.length) {
    if(cache.size>=100) cache.delete(cache.keys().next().value);
    cache.set(key,{data,expires:Date.now()+5*60_000});
  }
  return Response.json(data);
}
