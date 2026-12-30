# Ticket Scan Library

On this Windows PC, double-click **Open Ticket Scanner.cmd**. It starts the local helper if needed and opens [the local scanner](http://127.0.0.1:43187/). After a restart, open the launcher again. Opening the HTML file directly will point you to the running local app. Keep using the same browser profile and address for a given inventory.

The [shared scanner](https://scan-straightener.vercel.app/) supports OCR and QR without an account. Choose **Open OCR + Codex on this PC** before uploading to switch to the local scanner. Your shared website and local scanner have separate browser libraries. Sharing the website does not share your Codex session.

## Automatic review

With **OCR + Codex** selected, the browser checks whether the local helper is available. Each processed page sends a reduced sheet of numbered crops to Codex through your existing ChatGPT sign-in. This uses your plan allowance. An unrecognized layout may also send a reduced photo for outline suggestions. Check any outlines before processing them. Clear the checkbox before uploading to keep the images on the device.

The helper listens only on 127.0.0.1, accepts browser jobs from the exact local scanner origin, and uses the Windows x64 npm installation of Codex. It submits a fixed task with a temporary JPEG and a JSON schema. It removes its temporary input, output and schema after the CLI exits. It does not copy sign-in credentials to the browser or the website. See [Codex non-interactive mode](https://developers.openai.com/codex/noninteractive/).

If OCR and Codex disagree on a digit, review the image and the two readings. A human-reviewed number set or a decoded QR remains available for comparison. A letter or bonus supplied only by Codex is a suggestion. Codex cannot recover a QR payload that the scanner failed to decode.

## Development

Use Node 24, run `npm ci --ignore-scripts`, `npm test` and `npm run build` in this directory. For a foreground server, use `npm start` with no other helper running. Vercel serves the website build only.

## Scanning and finding a ticket

1. Enter the shelf or folder, then choose an image or PDF. For a new layout, select the corners if the scanner cannot confirm the boundaries. Use the page controls for a multipage PDF.
2. Compare each corrected image against the physical ticket. A four-pair OCR suggestion may exclude a separately printed letter or zodiac. Check the original before relying on any suggestion.
3. Choose **Add QR / edit** on the matching crop. Take a close-up of just its QR code or paste scanner text. Compare the original printed serial, keeping leading zeros. A matching serial is required to attach a new QR. Check any extra field before saving.
4. If the QR cannot be read, a manually entered draw date can supply the reference date. Confirm it before saving. The original shelf ID remains separate from the per-draw reference. A Code 128 barcode and a QR serial can have different lengths.
5. Use the shelf search and **Open** to recover a saved image, update its location or check its numbers. Export matching rows as CSV or a standalone HTML report with 480 × 1080 marked PNGs. Import identifier columns as text in spreadsheet software.

## Storage and limits

The database is IndexedDB on the current site, in the current browser profile. Each profile has its own counters. Clearing site data, using private browsing or changing origins can make a library unavailable. Keep regular reports in a private location. Exports are for external use and are not a database restore file.

OCR downloads Tesseract and its English language model. QR and PDF readers ship with the app. No winning result, authenticity check, buyer assignment or paid claim is performed.

The application preserves unsupported QR payloads for review. Never treat OCR, manual QR text or a matched printed serial as proof of authenticity. For small, compressed or glared codes, capture a closer, sharp, evenly lit photograph.
