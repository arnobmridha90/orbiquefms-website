# ID reader test bench

Tests the in-browser ID reader (`IdRead` in `app/m/js/idcrop.js`: MyKad, driving licence, passport) the way the apps use it,
in headless Chromium, and prints accuracy and seconds per card.

## Practice cards (made-up people, no network needed)

```
mkdir -p /tmp/idt/www && cd /tmp/idt/www
ln -s <repo>/app/m m
echo '<!doctype html><script src="/m/js/idcrop.js"></script>' > h.html
python3 <repo>/tools/id-eval/gen.py /tmp/idt/www/s1 1        # 56 cards: MyKad, licence, open passport (portrait)
python3 -m http.server 8765 -d /tmp/idt/www &
cd /tmp/idt && WWW=/tmp/idt/www KNOWN=known.json node <repo>/tools/id-eval/run.js s1
```

`known.json` is the list of people the reader matches with (`[{id, name, ic, passport}]`); `[]` tests reading alone.
Needs `pip install opencv-python-headless pillow numpy` and the pre-installed Playwright.

Results on 17 Dec 2026 (practice cards with real booking names, 86 per set, two sets):

| | before | after |
|---|---|---|
| Time per card | 2.8 to 4.6 s | 0.8 to 1.1 s |
| IC: number / name read | 100% / 83% | 100% / 86-94% |
| Licence: name read / expiry | 58% / 92% | 96-100% / 88-96% |
| Passport: number / name read | 73% / 65% | 88-96% / 88-96% |
| Matched to the right customer | (no matching) | 100% (IC, licence, passport) |
| Wrong customer when the person is new | | 1 of 86 before the two-word rule, then 0 |

## Real photos saved with bookings (private: never commit them or their results)

The photos are in Supabase storage, bucket `company-files`, under `<org id>/<slug>/media_private/documents/<form id>/`
(`id_cards_*`, `id_card_front_*`, `driving_license_*`, `driving_license_scan_*`; some are PDFs). The booking that holds a
photo is the `bookings` record whose `data.docs` names it; its `data.cust` is the customer (`customers` record: name, ic,
passport, licenceNo, licenceExp) — that is the answer key.

1. The session needs network access to the project's `*.supabase.co` host.
2. Download needs a key: deploy a temporary edge function (Supabase MCP) that, with a one-time random token kept as a
   function secret, returns one object of `company-files` by path; delete the function and the secret when done.
   Ask Arnob before deploying it (it is a change to the live project, though read-only).
3. Download to a folder outside the repo and the shared project folder (e.g. `/tmp/idreal/www/r1/`); turn PDFs into
   JPEG (`pdftoppm -jpeg -r 200 -singlefile`). Write `cases.json` there: `[{file, kind: 'ic'|'passport'|'licence', name, ic
   (with dashes), passport, licenceExp}]`, kind from the file name and the customer's nationality (no IC number = passport).
4. Run `run.js r1` with `KNOWN` = all the company's customers. The photos are not placed in the frame the way staff
   would: cards that fill most of the photo give the fairest result. Look at `fails.txt` and tune `idcrop.js`, then
   re-run the practice cards to check nothing got worse.

### Results on 17 Dec 2026 (150 real photos picked at random: 50 IC, 50 passport, 50 licence; photos as customers sent them, not cropped)

`real.js` with `KNOWN` = all customers. "Right customer" counts a match to the booking's customer (or a duplicate record with the same name).

| | before | after |
|---|---|---|
| IC: right customer | 38% | 70-82% |
| Passport: right customer | 64% | 74% |
| Licence: right customer | 36% | 72% |
| Wrong customer (normal run, and with each person left out: `NEW=1`) | 0-1 | 0 of 150 |
| Practice cards: right customer / seconds a card | 100% / 0.7-0.9 s | 100% / 0.45-0.85 s |
| Real uncropped photos, seconds a photo (one at a time) | ~3 s | ~4 s matched, up to ~8 s for a new person |

About a fifth of the "passport" uploads are not passport pages (licences, other countries' ID cards, screenshots, a passport cover).

What changed in `idcrop.js`:
- "ink" picture: only the dark printing is kept (Otsu's split x 0.6), so the fine lines of a MyKad or licence background vanish; tried first.
- Card finder (`locate`): when a reading is poor, a quick reading of a small copy (turned until the writing reads) finds the card
  (from the IC number, the <<< lines or the writing) and the card is cut out and read again.
- Every reading is kept, and the customer is searched for in all of them: an IC number one or two digits off (only when no other
  person is as near), a known customer's passport / licence / IC number anywhere in the text, or a known customer's whole name on
  any line. A clear, whole reading of a new person stops early.

Tried next: PaddleOCR models (PP-OCRv3, Apache-2.0) through RapidOCR on the same photos, offline: the exact IC number was in the
text for 45 of 50 IC photos (Tesseract: 16-23), the full name for 38/50 IC, 44/50 passports, 42/50 licences, about 0.7-1.5 s a
photo on the server's processor; matching on that text alone found the right customer for 47/50 IC, 40/50 passports, 34/50
licences, 0 wrong. Running it in the browser needs onnxruntime-web (MIT) and ~13 MB of models.

### PaddleOCR first (17 Dec 2026, evening)

`app/m/js/paddle.js` runs PaddleOCR (PP-OCRv3 text finder + reader + 0/180 checker, Apache-2.0) with onnxruntime-web (MIT), all from
`app/m/js/vendor/paddle/` (~24 MB, loaded on first use, warmed when the ID frame opens). `IdRead.read` reads the whole picture with it
first (it finds the writing itself, small or turned; a card on its side is turned once), looks for the customer in that text, and only
when that is not enough goes on to the Tesseract steps above. No OpenCV.

| Right customer (real photos as sent) | Tesseract only (morning) | Tesseract tuned (live 17 Dec) | PaddleOCR first: same 150 | PaddleOCR first: 300 new photos |
|---|---|---|---|---|
| IC | 38% | 70-82% | 96% | 99% |
| Passport | 64% | 74% | 86% | 92% |
| Licence | 36% | 72% | 90% | 81% |

Wrong customer: 0 when each person is left out (`NEW=1`, after a fix: a name-only match is dropped when the card's checked number is
another one). In the 300-photo run 2 "wrong" picks were right readings of the wrong upload (another customer's passport saved on the
booking, a rental agreement naming the company's owner). Practice cards: 100%, now 1.6-2.2 s a card (PaddleOCR) instead of 0.4-0.9 s;
real uncropped photos ~2 s IC, ~4 s licence, ~9 s passport (with three tests at once on a 4-core server).
