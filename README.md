<div align="center">

<img src="build/icon.png" width="96" alt="Screenshot Scrubber icon">

# Screenshot Scrubber

**Hide your personal stuff in a screenshot before you share it.**<br>
Emails, IP addresses, API keys, paths with your name, phone numbers, QR codes. 100% offline.

[Download](https://github.com/XODpedro/scrubber/releases/latest) · [What it finds](#what-it-finds) · [How it works](#how-it-works) · [Build from source](#build-from-source)

</div>

---

## What it does

- **Drop, paste or open.** Drag a screenshot onto the window, press **Ctrl+V** (⌘V on a Mac) right after taking it, or open a file.
- **It reads the image.** Scrubber reads the text in the screenshot on your computer (OCR) and finds what you probably don't want to share. It also finds QR codes and barcodes.
- **You decide.** Every find gets a coloured box and a line in the side panel. Untick what you want to keep, click a box to switch it off, or drag on the image to hide anything else by hand.
- **Share the clean copy.** **Copy clean image** puts it on the clipboard, ready to paste into Discord, Slack or an email. **Save as…** writes a PNG. The original file is never changed.
- **Nothing leaves your computer.** No upload, no account, no tracking. The app window can't reach the network at all.

## Screenshots

<p align="center"><img src="docs/editor.png" width="860" alt="Screenshot Scrubber found 13 things to hide"></p>
<p align="center"><img src="docs/exported.png" width="700" alt="The exported clean image"></p>
<p align="center"><sub>A test screenshot with fake keys, a card, an IBAN, a JWT and a barcode, and the clean copy it exports. Tested on Windows 11 with a real screenshot too.</sub></p>

## What it finds

| Kind | Examples |
| --- | --- |
| Email addresses | `maria.silva@example.com` |
| IP and MAC addresses | `192.168.1.37` (local), `84.91.203.17` (public), IPv6, `3C-52-82-4A-9B-1F` |
| Keys and tokens | GitHub `ghp_…` / `github_pat_…`, OpenAI and Anthropic `sk-…`, AWS `AKIA…`, Google `AIza…`, Slack `xox…`, Stripe, JWTs `eyJ…`, long hex and base64 secrets, `password = …` |
| Secret links | the value of `?k=`, `token=`, `key=`, `sig=`, `password=`, session ids and more; `user:password@` in links |
| Paths with your name | `C:\Users\NAME\`, `/Users/NAME/`, `/home/NAME/` (only the name is hidden) |
| This computer | your user name and computer name (like `LAPTOP-6RIHA6CR`), found automatically |
| Phone numbers | international (`+351 912 345 678`) and Portuguese 9-digit numbers |
| Card numbers and IBANs | checked with the Luhn and IBAN checksums, so random numbers aren't hidden |
| Tax numbers | Portuguese NIF, checksum checked |
| Postal codes | `9000-216` |
| Your own words | your name, company, street… added in **Settings** and saved on this computer |
| QR codes and barcodes | always hidden, whatever they hold. QR codes often carry links with keys in them |

Each kind can be turned off in **Settings**.

**Faces (experimental, off by default).** On Windows and macOS, Scrubber can use the face detector that's built into the system (through Chromium's Shape Detection API), so nothing is downloaded and no model is bundled. It isn't available on Linux, and it's less tested than the rest: check the result. If you need reliable face blurring, draw a box by hand.

## How it hides

Pick a style at the top of the side panel:

- **Pixelate** (default). Every block is at least **1.4× the height of the text**, so each block mixes several letters into one colour and the text can't be rebuilt.
- **Blur.** A light blur can often be undone, so Scrubber's blur is heavy on purpose: it pixelates first, then blurs on top. It looks softer but hides just as much.
- **Box.** A solid dark box.

Hidden areas get a small margin, so no edge of a letter peeks out. The exported PNG is drawn fresh from pixels, so it carries no EXIF data (no camera info, no GPS).

## How it works

| Part | What it does |
| --- | --- |
| OCR | [tesseract.js](https://github.com/naptha/tesseract.js) runs in a worker thread with its WebAssembly engine and the English and Portuguese language data **bundled inside the app**. Before reading, the image is turned grey, dark areas (terminals, dark themes) are flipped to dark-on-light, and small screenshots are enlarged 2–2.5×, which is what Tesseract reads best. A 1280×800 screenshot takes about 2 seconds. |
| Finding things | Regular expressions plus checks (Luhn, IBAN mod-97, NIF check digit, entropy for unknown secrets) run on each line of text. OCR mistakes are expected: `O`/`0` and `l`/`1` are evened out next to digits, names are compared with a little slack, and lines the OCR cut in two are joined back. Matches are mapped back to the word boxes from the OCR, so only the right part of a word is hidden. |
| Codes | [jsQR](https://github.com/cozmo/jsQR) finds QR codes, [ZXing](https://github.com/zxing-js/library) finds barcodes (Code 128, EAN, UPC, PDF417, Data Matrix, Aztec…). |
| Privacy | The window blocks every `http`, `https`, `ws` and `wss` request and its content security policy forbids network access. Chromium's background networking and component updates are switched off. Settings and your word list are a small JSON file in the app's settings folder. |

```
src/
  main.js          window, settings, IPC, saving and copying
  preload.js       the bridge the window may use
  core/
    ocr.js         tesseract.js worker, image preparation
    detect.js      what counts as sensitive, checksums, text → boxes
    codes.js       QR codes and barcodes
    scan.js        one scan: codes + OCR + detection
  ui/
    app.js         opening, pasting, the editor, the side panel, settings
    render.js      pixelate, blur and box
test/
  detect.test.js   the rules on plain text, checksums, boxes
  ocr.test.js      end to end on fake screenshots in test/fixtures
scripts/
  ui-check.js      opens the app under Playwright and takes screenshots
  icon.py          draws build/icon.png
```

## What it can't catch

Scrubber is a helper, not a guarantee. **Always look at the clean image before you share it.**

- **OCR misses things.** Very small text, blurry or low-contrast text, text over photos, fancy fonts and rotated text can be read wrongly or not at all. If the OCR can't read it, Scrubber can't find it.
- **Handwriting** isn't read.
- **Only what has a pattern.** Names, addresses and other free text are only found if you add them to **Your own words**. A secret that looks like a normal word won't be noticed.
- **Text split over two lines** (like a long link that wraps) is matched line by line, so only the part that still looks like a secret is hidden.
- **Languages:** the bundled language data is English and Portuguese. Other Latin-script languages mostly work; other scripts don't.
- **Images in images:** a photo of a card, a screenshot inside a screenshot, or text in a video frame is read like any other text, so the same limits apply.
- **Faces** only on Windows and macOS, and only as an experiment.

Found something it should have caught? Open an issue with a made-up example (never a real secret).

## Download

Get the latest version from [Releases](https://github.com/XODpedro/scrubber/releases/latest):

| System | File |
| --- | --- |
| Windows | `ScreenshotScrubber-x.y.z-setup.exe` (installer) or `ScreenshotScrubber-x.y.z-portable.exe` (no install) |
| macOS (Apple Silicon) | `ScreenshotScrubber-x.y.z-mac-arm64.dmg` |
| macOS (Intel) | `ScreenshotScrubber-x.y.z-mac-x64.dmg` |
| Linux | `.AppImage` or `.deb` |

The app isn't signed yet. On **Windows**, SmartScreen may say "Windows protected your PC": click **More info → Run anyway**. On **macOS**, right-click the app and choose **Open** the first time.

## Build from source

You need [Node.js](https://nodejs.org/) 20 or newer.

```bash
git clone https://github.com/XODpedro/scrubber.git
cd scrubber
npm install
npm start          # run it
npm test           # rules + OCR on the test screenshots
npm run dist:win   # or dist:mac / dist:linux
```

`node test/fixtures/make.js <path to playwright>` redraws the fake test screenshots. Releases are built for every system by GitHub Actions when a version tag is pushed.

## License

[AGPL-3.0](LICENSE). You can use, change and share Screenshot Scrubber. If you share a changed version, keep the "Made by XODpedro" credit visible in the app (see [NOTICE](NOTICE)).

<div align="center"><sub>Made by <a href="https://github.com/XODpedro">XODpedro</a></sub></div>
