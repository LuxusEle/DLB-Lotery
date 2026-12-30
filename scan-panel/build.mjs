import {mkdirSync,copyFileSync} from 'node:fs';
mkdirSync('public',{recursive:true});
for (const file of ['index.html','ticket-data.js','scan-worker.js','library.js','number-row.js','codex-client.js','results.js','single-outline.js'])
  copyFileSync(file,'public/'+file);
for (const [source,target] of Object.entries({
  'zxing-wasm/dist/iife/reader/index.js':'zxing-reader.js',
  'zxing-wasm/dist/reader/zxing_reader.wasm':'zxing_reader.wasm',
  'zxing-wasm/LICENSE':'zxing-license.txt',
  'pdfjs-dist/build/pdf.min.mjs':'pdf.min.mjs',
  'pdfjs-dist/build/pdf.worker.min.mjs':'pdf.worker.min.mjs',
  'pdfjs-dist/LICENSE':'pdfjs-license.txt'
})) copyFileSync('node_modules/'+source,'public/'+target);
