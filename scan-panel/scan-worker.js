// Keep decoding off the UI thread. Only the crop, never a resynthesized QR, is decoded.
importScripts('zxing-reader.js');
ZXingWASM.prepareZXingModule({overrides:{locateFile:() => new URL('zxing_reader.wasm',self.location.href).href}});

function magnify(input, start, scale, green) {
  // Separable bicubic resampling preserves fine module transitions in small QRs.
  const w=input.width, h=input.height-start, width=w*scale, height=h*scale;
  const gray=new Uint8ClampedArray(w*h);
  for (let i=0,k=4*w*start;i<gray.length;i++,k+=4) {
    const d=input.data;
    gray[i]=green ? d[k+1] : .299*d[k]+.587*d[k+1]+.114*d[k+2];
  }
  function interpolate(src,dst,n,lines,stride,outStride,lineStep,outLineStep) {
    for (let j=0;j<n*scale;j++) {
      const v=(j+.5)/scale-.5, i=Math.floor(v), t=v-i, a=-.75;
      const w0=a*t*(1-t)*(1-t), w1=1-(a+3)*t*t+(a+2)*t*t*t;
      const w3=a*(1-t)*t*t, w2=1-w0-w1-w3;
      const clamp=x=>Math.min(n-1,Math.max(0,x))*stride;
      const c0=clamp(i-1),c1=clamp(i),c2=clamp(i+1),c3=clamp(i+2);
      for(let k=0,p=0,r=j*outStride;k<lines;k++,p+=lineStep,r+=outLineStep)
        dst[r]=src[p+c0]*w0+src[p+c1]*w1+src[p+c2]*w2+src[p+c3]*w3;
    }
  }
  const tmp=new Float32Array(width*h),pixels=new Uint8ClampedArray(width*height);
  interpolate(gray,tmp,w,h,1,1,w,width);
  interpolate(tmp,pixels,h,width,width,width,1,1);
  const data=new Uint8ClampedArray(width*height*4);
  for(let i=0;i<pixels.length;i++) {
    data[4*i]=data[4*i+1]=data[4*i+2]=pixels[i];data[4*i+3]=255;
  }
  return {width,height,data};
}
function sharpen(image) {
  const {width,height,data}=image;
  for(let y=2;y<height-2;y++) for(let x=2;x<width-2;x++) {
    const i=(y*width+x)*4;
    data[i+1]=1.95*data[i]-.2375*(data[i-8]+data[i+8]+data[i-8*width]+data[i+8*width]);
  }
  for(let i=0;i<data.length;i+=4) data[i]=data[i+2]=data[i+1];
}
// A linear barcode repeats across many rows. Average short bands to suppress
// JPEG artifacts, then read only Code 128 (which includes a checksum).
async function readBands(input,read) {
  const {data,width:w,height:h}=input;
  if(w>900 || h/w<1.5) return;
  const middle=Math.round(h*.83), spread=Math.ceil(h*.095);
  const scale=4, width=w*scale+64,height=80;
  const result={width,height,data:new Uint8ClampedArray(width*height*4)};
  const row=new Float32Array(w), line=new Uint8ClampedArray(width*4);
  line.fill(255);
  for(const pos of [0,-.03,.03,-.06,.06,-.09,.09]) {
    const y=middle+Math.round(h*pos);
    if(y-spread<0 || y+8>=h) continue;
    row.fill(0);
    for(let j=y-4;j<y+4;j++) for(let i=0;i<w;i++) row[i]+=data[4*(j*w+i)+1]/8;
    for(let i=1;i<w-2;i++) for(let k=0;k<scale;k++) {
      const value=x=>row[x]*1.85-.425*(row[x-1]+row[x+1]);
      const p=(32+i*scale+k)*4;
      line[p]=line[p+1]=line[p+2]=value(i)+(value(i+1)-value(i))*k/scale;
    }
    for(let j=0;j<height;j++) result.data.set(line,j*width*4);
    if(await read(result,['Code128'])) return;
  }
}
async function scanCodes(input,mode) {
  const qrs=new Set(),bars=new Set();
  async function read(image,formats,binarizer='LocalAverage') {
    const codes=await ZXingWASM.readBarcodes(image,{formats,textMode:'Plain',tryHarder:true,
      tryRotate:true,tryInvert:true,binarizer,maxNumberOfSymbols:12,minLineCount:3});
    for (const code of codes) {
      if (!code.isValid || !code.text.trim()) continue;
      if (code.format==='Code128') bars.add(code.text);
      else if (/QR/i.test(code.format)) qrs.add(code.text);
    }
    return bars.size;
  }
  const both=['QRCode','Code128'];
  await read(input,both);
  const start=input.width/input.height>.72 ? 0 : Math.round(input.height*.65);
  const max=Math.min(4, Math.floor(1700/Math.max(input.width,input.height-start)));
  if(!qrs.size || (!bars.size && mode!=='detail')) {
    for (const [scale,green] of [[3,false],[2,false],[4,true],[3,true],[1,false]]) {
      if(scale>max) continue;
      const zoom=magnify(input,start,scale,green);
      await read(zoom,bars.size ? ['QRCode'] : both);
      if(qrs.size) break;
      await read(zoom,['QRCode'],'GlobalHistogram');
      if(qrs.size) break;
      sharpen(zoom);
      await read(zoom,['QRCode']);
      if(qrs.size) break;
    }
  }
  if(!qrs.size && input.width/input.height<.66) {
    // Tight framing gives the small corner code more pixels during retries.
    const x=Math.floor(input.width*.60), y=Math.floor(input.height*.83);
    const width=input.width-x, height=input.height-y;
    const data=new Uint8ClampedArray(width*height*4);
    for(let row=0;row<height;row++) {
      const start=((row+y)*input.width+x)*4;
      data.set(input.data.subarray(start,start+4*width),row*width*4);
    }
    for(const [scale,green] of [[3,false],[3,true],[2,false]]) {
      const zoom=magnify({width,height,data},0,scale,green);
      await read(zoom,['QRCode']);
      if(qrs.size) break;
      sharpen(zoom);
      await read(zoom,['QRCode'],'GlobalHistogram');
      if(qrs.size) break;
    }
  }
  if(!bars.size && mode!=='detail') await readBands(input,read);
  return {qrs:[...qrs],bars:[...bars]};
}
self.onmessage=async ({data:{image,mode}})=>{
  try { self.postMessage(await scanCodes(image,mode)); }
  catch(error) { self.postMessage({error:error.message || 'Code reader failed.'}); }
};
