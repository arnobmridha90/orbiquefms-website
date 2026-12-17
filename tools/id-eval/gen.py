"""Synthetic MyKad / licence / passport (open booklet, portrait) photos for testing the in-browser reader.
python3 gen.py OUTDIR [seed]  -> OUTDIR/*.jpg + OUTDIR/cases.json"""
import json, math, os, random, sys
import numpy as np, cv2
from PIL import Image, ImageDraw, ImageFont, ImageFilter
sys.path.insert(0, os.path.dirname(__file__))
from truth import MY, FX

OUT = sys.argv[1]; SEED = int(sys.argv[2]) if len(sys.argv) > 2 else 1
random.seed(SEED); np.random.seed(SEED)
os.makedirs(OUT, exist_ok=True)
F = '/usr/share/fonts/truetype/'
def font(name, size): return ImageFont.truetype(F + name, size)
SANS_B = ['liberation/LiberationSans-Bold.ttf', 'dejavu/DejaVuSans-Bold.ttf']
SANS = ['liberation/LiberationSans-Regular.ttf', 'dejavu/DejaVuSans.ttf']
MONO = ['dejavu/DejaVuSansMono.ttf', 'liberation/LiberationMono-Regular.ttf']
STREETS = ['NO 12 JALAN SS 2/24', 'LOT 45 KAMPUNG BARU', 'NO 7 LORONG MAWAR 3', 'A-12-3 PANGSAPURI SRI', 'NO 88 JALAN TAMAN MELATI']
TOWNS = ['47300 PETALING JAYA', '53100 KUALA LUMPUR', '81200 JOHOR BAHRU', '10450 GEORGETOWN', '93350 KUCHING']
STATES = ['SELANGOR', 'W.P KUALA LUMPUR', 'JOHOR', 'PULAU PINANG', 'SARAWAK']

def guilloche(w, h, c1, c2):
    y, x = np.mgrid[0:h, 0:w].astype(np.float32)
    t = x / w
    base = (np.array(c1)[None, None, :] * (1 - t[..., None]) + np.array(c2)[None, None, :] * t[..., None])
    for k in range(random.randint(3, 6)):
        f, ph, amp = random.uniform(.01, .05), random.uniform(0, 6), random.uniform(8, 40)
        ln = np.abs(np.sin(x * f + ph + np.sin(y * .02 * (k + 1)) * amp / 10) ) < .06
        base[ln] = base[ln] * .88
    base += np.random.normal(0, 4, base.shape)
    return Image.fromarray(np.clip(base, 0, 255).astype(np.uint8))

def wrap(name, n):
    words, lines, cur = name.split(), [], ''
    for wd in words:
        if len(cur) + len(wd) + 1 > n and cur: lines.append(cur); cur = wd
        else: cur = (cur + ' ' + wd).strip()
    lines.append(cur); return lines

def face(d, box):
    x0, y0, x1, y1 = box
    d.rectangle(box, fill=(200, 205, 210))
    cx, w = (x0 + x1) / 2, (x1 - x0)
    d.ellipse([cx - w * .22, y0 + (y1 - y0) * .18, cx + w * .22, y0 + (y1 - y0) * .62], fill=(150, 120, 100))
    d.ellipse([cx - w * .4, y0 + (y1 - y0) * .62, cx + w * .4, y1 + (y1 - y0) * .3], fill=(60, 60, 80))

def mykad(name, ic):
    W, H = 1012, 638
    im = guilloche(W, H, (205, 222, 240), (240, 214, 226)); d = ImageDraw.Draw(im)
    d.text((40, 28), 'MALAYSIA', font=font(SANS_B[0], 40), fill=(20, 40, 120))
    d.text((40, 76), 'KAD PENGENALAN', font=font(SANS_B[0], 24), fill=(20, 40, 120))
    d.text((40, 104), 'IDENTITY CARD', font=font(SANS[0], 18), fill=(20, 40, 120))
    d.text((800, 40), 'MyKad', font=font(SANS_B[0], 40), fill=(150, 30, 40))
    fb = random.choice(SANS_B)
    icf = ic[:6] + '-' + ic[6:8] + '-' + ic[8:]
    d.text((40, 160), icf, font=font(fb, 46), fill=(10, 10, 10))
    face(d, (640, 170, 930, 520))
    d.rectangle((60, 250, 170, 340), fill=(200, 180, 90))  # chip
    y = 380
    for ln in wrap(name.upper(), 24): d.text((40, y), ln, font=font(fb, 30), fill=(10, 10, 10)); y += 38
    y += 6
    i = random.randrange(5)
    for ln in [STREETS[i], 'TAMAN ' + random.choice(['SERI', 'INDAH', 'JAYA']), TOWNS[i], STATES[i]]:
        d.text((40, y), ln, font=font(SANS[0], 25), fill=(15, 15, 15)); y += 32
    d.text((700, 545), 'WARGANEGARA', font=font(SANS_B[0], 24), fill=(10, 10, 10))
    d.text((700, 578), random.choice(['LELAKI', 'PEREMPUAN']), font=font(SANS_B[0], 24), fill=(10, 10, 10))
    return im

def licence(name, ic):
    W, H = 1012, 638
    im = guilloche(W, H, (235, 228, 205), (214, 230, 214)); d = ImageDraw.Draw(im)
    d.text((40, 24), 'MALAYSIA', font=font(SANS_B[0], 34), fill=(30, 30, 110))
    d.text((40, 64), 'LESEN MEMANDU  DRIVING LICENCE', font=font(SANS_B[0], 24), fill=(30, 30, 110))
    face(d, (40, 130, 280, 430))
    x, y, lab, val = 320, 120, font(SANS[0], 17), font(random.choice(SANS_B), 27)
    rows = [('Nama / Name', wrap(name.upper(), 30)), ('No. Pengenalan / Identity No.', [ic[:6] + '-' + ic[6:8] + '-' + ic[8:]]), ('Warganegara / Nationality', ['MALAYSIA']), ('Kelas / Class', ['B2 D DA'])]
    yr = random.randint(2023, 2026); m = random.randint(1, 12); dd = random.randint(1, 28); exp = (yr + random.choice([1, 2, 3, 5]), m, dd)
    rows.append(('Tempoh / Validity', ['%02d/%02d/%d - %02d/%02d/%d' % (dd, m, yr, dd, m, exp[0])]))
    for l, vs in rows:
        d.text((x, y), l, font=lab, fill=(60, 60, 60)); y += 22
        for v in vs: d.text((x, y), v, font=val, fill=(10, 10, 10)); y += 33
        y += 8
    d.text((40, 560), random.choice(STREETS) + ' ' + random.choice(TOWNS), font=font(SANS[0], 22), fill=(20, 20, 20))
    return im, '%d-%02d-%02d' % (exp[0], exp[1], exp[2])

def mrz_check(s):
    v = lambda c: 0 if c == '<' else int(c) if c.isdigit() else ord(c) - 55
    return str(sum(v(c) * [7, 3, 1][i % 3] for i, c in enumerate(s)) % 10)

def passport(name, no, nat):
    W, H = 1000, 1408
    words = name.upper().replace("'", '').split()
    sur, giv = (words[-1], words[:-1]) if len(words) > 1 else (words[0], [])
    dob = (random.randint(1965, 2004), random.randint(1, 12), random.randint(1, 28)); exp = (random.randint(2027, 2035), random.randint(1, 12), random.randint(1, 28))
    sex = random.choice('MF')
    l1 = ('P<' + (nat + '<<<')[:3] + sur + '<<' + '<'.join(giv)).ljust(44, '<')[:44]
    nod = no.ljust(9, '<')[:9]; d6 = lambda t: '%02d%02d%02d' % (t[0] % 100, t[1], t[2])
    opt = '<' * 14
    l2 = nod + mrz_check(nod) + (nat + '<<<')[:3] + d6(dob) + mrz_check(d6(dob)) + sex + d6(exp) + mrz_check(d6(exp)) + opt + mrz_check(opt)
    l2 += mrz_check(l2[0:10] + l2[13:20] + l2[21:43])
    top = guilloche(W, H // 2, (226, 232, 220), (236, 226, 214)); bot = guilloche(W, H // 2, (230, 222, 236), (214, 230, 240))
    im = Image.new('RGB', (W, H), 'white'); im.paste(top, (0, 0)); im.paste(bot, (0, H // 2)); d = ImageDraw.Draw(im)
    d.line((0, H // 2, W, H // 2), fill=(120, 120, 120), width=3)
    d.text((80, 140), 'OBSERVATIONS', font=font(SANS[0], 26), fill=(120, 110, 120))
    y0 = H // 2 + 30
    d.text((300, y0), 'PASSPORT / PASPORT', font=font(SANS_B[0], 30), fill=(40, 40, 90))
    face(d, (40, y0 + 70, 270, y0 + 360))
    lab, val = font(SANS[0], 16), font(random.choice(SANS_B), 25)
    MON = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC']
    rows = [('Type / Code / Passport No.', 'P   %s   %s' % (nat, no)), ('Surname', sur), ('Given names', ' '.join(giv) or '-'), ('Nationality', nat),
            ('Date of birth', '%02d %s %d' % (dob[2], MON[dob[1] - 1], dob[0])), ('Sex', sex), ('Date of expiry', '%02d %s %d' % (exp[2], MON[exp[1] - 1], exp[0]))]
    y = y0 + 60
    for l, v in rows: d.text((300, y), l, font=lab, fill=(70, 70, 70)); d.text((300, y + 18), v, font=val, fill=(15, 15, 15)); y += 52
    mf = font(random.choice(MONO), 35)
    tw = d.textlength(l1, font=mf); x = (W - tw) / 2
    d.text((x, H - 140), l1, font=mf, fill=(10, 10, 10)); d.text((x, H - 85), l2, font=mf, fill=(10, 10, 10))
    return im, {'expiry': '%d-%02d-%02d' % exp, 'dob': '%d-%02d-%02d' % dob, 'sex': sex}

def photo(im, outw):
    """make it look like a phone photo placed in the frame: slight turn/perspective, blur, noise, light, JPEG"""
    a = np.array(im).astype(np.float32); h, w = a.shape[:2]
    j = lambda s: random.uniform(-s, s) * w
    src = np.float32([[0, 0], [w, 0], [w, h], [0, h]]); dst = np.float32([[j(.02), j(.02)], [w + j(.02), j(.02)], [w + j(.02), h + j(.02)], [j(.02), h + j(.02)]])
    M = cv2.getPerspectiveTransform(src, dst); a = cv2.warpPerspective(a, M, (w, h), borderMode=cv2.BORDER_REPLICATE)
    ang = random.uniform(-2.5, 2.5); R = cv2.getRotationMatrix2D((w / 2, h / 2), ang, 1); a = cv2.warpAffine(a, R, (w, h), borderMode=cv2.BORDER_REPLICATE)
    # light: a gradient shadow and sometimes a glare
    yy, xx = np.mgrid[0:h, 0:w]; g = 1 + random.uniform(-.25, .1) * (xx / w) + random.uniform(-.2, .1) * (yy / h); a *= g[..., None]
    if random.random() < .35:
        cx, cy, r = random.uniform(.2, .8) * w, random.uniform(.2, .8) * h, random.uniform(.08, .2) * w
        gl = np.exp(-(((xx - cx) ** 2 + (yy - cy) ** 2) / (2 * r * r))) * random.uniform(60, 130); a += gl[..., None]
    a = np.clip(a * random.uniform(.8, 1.05) + random.uniform(-10, 15), 0, 255)
    s = random.uniform(.0, 1.4)
    if s > .2: a = cv2.GaussianBlur(a, (0, 0), s)
    a += np.random.normal(0, random.uniform(2, 8), a.shape)
    im2 = Image.fromarray(np.clip(a, 0, 255).astype(np.uint8))
    # the photo's own resolution, then back to the crop size the app makes (2000 wide)
    small = im2.resize((outw, round(h * outw / w)), Image.LANCZOS)
    return small.resize((2000, round(h * 2000 / w)), Image.BICUBIC)

cases = []
def save(im, kind, truth, i):
    fn = '%s-%02d.jpg' % (kind, i); im.save(os.path.join(OUT, fn), quality=random.randint(60, 88)); truth.update(file=fn, kind=kind); cases.append(truth)
for i, (n, ic) in enumerate(MY):
    save(photo(mykad(n, ic), random.choice([700, 900, 1200, 1600])), 'ic', {'name': n, 'ic': ic[:6] + '-' + ic[6:8] + '-' + ic[8:]}, i)
for i, (n, ic) in enumerate(MY[:24]):
    im, exp = licence(n, ic); save(photo(im, random.choice([700, 900, 1200, 1600])), 'licence', {'name': n, 'ic': ic[:6] + '-' + ic[6:8] + '-' + ic[8:], 'licenceExp': exp}, i)
for i, (n, no, nat) in enumerate(FX):
    im, x = passport(n, no, nat); t = {'name': n, 'passport': no}; t.update(x); save(photo(im, random.choice([800, 1000, 1300, 1700])), 'passport', t, i)
json.dump(cases, open(os.path.join(OUT, 'cases.json'), 'w'), indent=1)
print(len(cases), 'cases')
