import {runReader} from './reader.js';
export {signedIn,validateAnswer} from './reader.js';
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

// For trusted local callers only. The browser cannot choose a command, path, model, or prompt.
export async function reviewSheet(request) {
  return runReader(parseUpload(request));
}
