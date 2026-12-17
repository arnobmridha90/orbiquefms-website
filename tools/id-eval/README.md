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
