# Sira Ticket Scanner SDK 1.0.0

A browser ES module for the main application. The browser processes a PDF page or image into corrected ticket PNGs and structured metadata. The main application owns authentication, storage, inventory IDs, locations, review decisions and exports. The SDK has no UI or database dependency. The demo is a small consumer of that same API.

## Test on a Mac

Install Node.js 22 or newer. Node 24 is the tested runtime. The package contains JavaScript and WebAssembly assets that work independently of the Mac CPU architecture. No npm install is needed for the demo.

From the extracted **scanner** directory, double-click **Start Mac.command** or run these commands in Terminal.

```sh
node --version
npm test
npm start
```

Open [the demo](http://127.0.0.1:43189/) if it did not open automatically. Leave Terminal running during the test. Press Control-C to stop. A browser opened directly on the HTML file cannot load the PDF or QR workers.

1. Choose a sharply focused JPEG or PNG of one ticket. The demo should return one PNG and a JSON record. Test a two-row, five-column sheet, then a PDF. Change the page number and choose **Scan again** to read another PDF page.
2. **Save JSON** downloads the page metadata. **Save PNG** downloads the corresponding 480 × 1080 image. Results stay in memory in this demo. Use test files you are authorized to process.
3. Optional Codex review uses the tester's own [Codex CLI sign-in](https://developers.openai.com/codex/auth/). Run `codex login status` from Terminal. If needed, run `codex login` and choose ChatGPT. Reload the demo, select **Add Codex review** and scan. The demo sends a reduced contact sheet to OpenAI through the local CLI. This consumes the signed-in plan's allowance. The kit contains no login or API key.
4. A code too small to resolve may remain unread even when a human can read the printed numbers. Compare against the original. Treat model and OCR readings as suggestions.

The package was tested on Windows in a Chromium browser. The Mac launch script was syntax-checked. A test on the receiving Mac is still necessary.

## Install in the main project

Place the included npm archive under your project's `vendor/` directory and run the following from the project root. The package is private and is not on the public npm registry.

```sh
npm install ./vendor/sira-ticket-scanner-1.0.0.tgz
mkdir -p public/ticket-scanner
cp -R node_modules/@sira/ticket-scanner/assets/. public/ticket-scanner/
```

Copy the assets again when upgrading. If your framework uses a different public directory, keep the URL mapping or set `assetBase`. For plain browser JavaScript, serve `index.js` and `core.js` together as ES modules, copy `assets/` to the same public asset location and import with a relative URL. There is no React or server-rendering dependency. For a native app, host this web module in a compatible browser view or build a separate adapter.

Serve the page over HTTPS or localhost. Serve JavaScript and .mjs modules with JavaScript MIME types, .wasm as application/wasm and .gz data as raw application/octet-stream without a Content-Encoding header. Allow same-origin workers and WebAssembly in the host security policy. Keep the Node entry point out of browser bundles.

## Browser example

```js
import { scanTickets, markTicket } from '@sira/ticket-scanner';

export async function processPage(file, page = 1, onProgress) {
  const batch = await scanTickets(file, {
    page, assetBase: '/ticket-scanner/', onProgress
  });
  return batch;
}

// After the host application assigns a physical ID and optional reference:
export async function makeInventoryImage(ticket, id, reference) {
  return markTicket(ticket.crop, {
    id, reference, serial: ticket.data.qr?.serial,
    slot: ticket.data.row ? ticket.data.slot : undefined
  });
}

// Multipart body for the host application's own authenticated upload route.
export function ticketBody(ticket) {
  const body = new FormData();
  body.append('metadata', JSON.stringify(ticket.data));
  body.append('image', ticket.image, 'ticket.png');
  body.append('crop', ticket.crop, 'corrected.png');
  return body;
}
```

Read **index.d.ts** for the full result contract and **demo/demo.js** for a working file picker and progress display. The browser import is safe to load during server rendering, but call `scanTickets` and `markTicket` in the browser only.

## Inputs and outputs

| Item | Contract |
| --- | --- |
| Input | A File or Blob. JPEG, PNG and other browser-decodable images, or PDF with a .pdf name or application/pdf type. PDF pages are one-based. |
| Options | `layout` accepts `auto`, `single` or `grid`. `rotation` accepts 0, 90, 180 or 270 clockwise degrees. `sharpen` and `ocr` default to true. `signal` supports cooperative cancellation between stages. |
| Geometry | If edges cannot be confirmed, catch `error.code === 'OUTLINES_NEEDED'` and show a crop editor. Supply `regions` as 1–12 quadrilaterals in the rotated image, normalized [x,y] coordinates from 0 to 1, clockwise from the top left. Ten outlines must be in shelf order, left-to-right across the upper row first. |
| Batch | `sourceHash`, `page`, `pageCount`, `layout`, `warnings`, `tickets`. Process one page at a time to bound memory. Progress callback receives `{ percent, message }`. |
| Ticket | `image` is a 480 × 1080 PNG Blob with proportional white padding. `crop` is the corrected PNG, capped at 1800 pixels on the longest side. `data` is JSON-safe. |
| Position | `slot` is one-based. `row` and `column` are assigned for ten-ticket sheets. `sourceKey` identifies this exact file, page, rotated geometry and slot. |
| Evidence | `qr` is a supported decoded record or null. `rawQR`, `sourceQR`, `correctedQR`, `barcode`, `printedSerialOCR`, `ocrNumbers` and `codexNumbers` are separate. Keep all identifiers as strings. |
| Decision | `numbers` is the proposed display set. A conflict can leave it blank or retain QR data. Check `conflict`, `numberStatus` and `qrStatus`. Every imported ticket starts with `needsReview: true`. |

Automatic splitting works best for clearly separated 2 × 5 sheets or portrait close-ups. The scanner also includes calibrated geometry for several earlier fixture hashes. Use `profiles: false` to test the generic detector on new layouts. No original photos are included. The SDK does not determine authenticity, prizes or winnings.

## Database handoff

Keep a permanent inventory ID and a separate draw-date reference in the host database. Use the stable source key to make identical imports idempotent. On a different photo, check the issuer and full QR serial for an existing ticket. Flag conflicting values for review and keep any previous confirmed record intact. Do not infer a missing QR serial from a barcode. Some barcodes include an extra digit.

Store the PNGs privately with their metadata and the host-provided shelf, folder and sheet ID. Use one transaction for the reference and inventory row. Allocate daily sequences using the confirmed draw date and a unique database constraint. Preserve leading zeros and the raw QR as text. Render raw values as text only. Mark the image after allocating the host's ID. The optional reference can use the format YYYYMMDD - 000001.

## Optional review adapter

The browser does no model work by default. To add automatic review, supply `review(job, { signal })`. It runs once per processed page with a JPEG data URL, a count and the literal task `audit`. Return `{ tickets: [{ slot: 1, letter: 'L', groups: ['01','07','08','23'], bonus: '' }] }` for a one-ticket job. Use ordered, unique one-based slots and an empty groups array when unreadable. Missing or malformed results leave local readings available.

The local Node adapter is exported as `@sira/ticket-scanner/local`. It includes `signedIn()` and `reviewSheet(job)`. The loopback example in **demo/server.js** accepts only local requests and uses the account on that computer. Keep it local. Never put your CLI login or this local job endpoint on a shared public server. For a deployed application, the main developer supplies an approved review service or omits the callback. The browser can still process QR and OCR without that service.
