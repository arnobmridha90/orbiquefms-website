#!/usr/bin/env python3
"""Draws the FMS phone app's icons and splash screens (Android and iPhone) from the FMS mark: a gold ring and dot on
navy, the same as app/s/icon-512.png. Run from anywhere: python3 mobile/scripts/assets.py  (needs Pillow).
Writes: android res/mipmap-*/ic_launcher*.png, res/drawable*/splash.png, res/values/ic_launcher_background.xml,
ios App/Assets.xcassets/AppIcon.appiconset/AppIcon-512@2x.png and Splash.imageset/*.png."""
import os, glob
from PIL import Image, ImageDraw

HERE = os.path.dirname(os.path.abspath(__file__))
MOBILE = os.path.dirname(HERE)
RES = os.path.join(MOBILE, 'android', 'app', 'src', 'main', 'res')
IOS = os.path.join(MOBILE, 'ios', 'App', 'App', 'Assets.xcassets')
NAVY = (36, 64, 96, 255)
GOLD = (200, 164, 68, 255)
# radii as parts of the icon's width, measured on app/s/icon-512.png: dot 40, ring 82 to 121 (of 512)
DOT, RING_IN, RING_OUT = 40 / 512, 82 / 512, 121 / 512
SS = 4  # supersampling for smooth edges


def mark(draw, cx, cy, scale):
    """the ring and dot centred on (cx, cy); scale = the icon width the radii are measured against"""
    for r, c in ((RING_OUT, GOLD), (RING_IN, NAVY), (DOT, GOLD)):
        rr = r * scale
        draw.ellipse((cx - rr, cy - rr, cx + rr, cy + rr), fill=c)


def canvas(w, h, bg):
    im = Image.new('RGBA', (w * SS, h * SS), bg)
    return im, ImageDraw.Draw(im)


def done(im, w, h):
    return im.resize((w, h), Image.LANCZOS)


def square_icon(n, round_=False):
    im, d = canvas(n, n, (0, 0, 0, 0) if round_ else NAVY)
    if round_:
        d.ellipse((0, 0, n * SS - 1, n * SS - 1), fill=NAVY)
    mark(d, n * SS / 2, n * SS / 2, n * SS)
    return done(im, n, n)


def foreground(n):
    """adaptive icon foreground: 108dp canvas, 72dp shows; the mark as large in the visible part as on the web icon"""
    im, d = canvas(n, n, (0, 0, 0, 0))
    # transparent around the mark: the adaptive background layer and the Android 12 splash are navy
    mark(d, n * SS / 2, n * SS / 2, n * SS * 72 / 108 * 1.1)
    return done(im, n, n)


def splash(w, h):
    im, d = canvas(w, h, NAVY)
    mark(d, w * SS / 2, h * SS / 2, min(w, h) * SS * 0.55)
    return done(im, w, h).convert('RGB')


def save(im, path):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    im.save(path)
    print('wrote', os.path.relpath(path, MOBILE))


DENS = {'mdpi': 1, 'hdpi': 1.5, 'xhdpi': 2, 'xxhdpi': 3, 'xxxhdpi': 4}
for name, k in DENS.items():
    d = os.path.join(RES, 'mipmap-' + name)
    save(square_icon(round(48 * k)), os.path.join(d, 'ic_launcher.png'))
    save(square_icon(round(48 * k), True), os.path.join(d, 'ic_launcher_round.png'))
    save(foreground(round(108 * k)), os.path.join(d, 'ic_launcher_foreground.png'))
# splash.png keeps the size each folder already has (Capacitor's template)
for p in sorted(glob.glob(os.path.join(RES, 'drawable*', 'splash.png'))):
    w, h = Image.open(p).size
    save(splash(w, h), p)
with open(os.path.join(RES, 'values', 'ic_launcher_background.xml'), 'w') as f:
    f.write('<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <color name="ic_launcher_background">#244060</color>\n</resources>\n')
# iPhone: the 1024 px App Store icon (no transparency) and the splash images
if os.path.isdir(IOS):
    for p in glob.glob(os.path.join(IOS, 'AppIcon.appiconset', '*.png')):
        w, h = Image.open(p).size
        save(square_icon(w).convert('RGB'), p)
    for p in glob.glob(os.path.join(IOS, 'Splash.imageset', '*.png')):
        w, h = Image.open(p).size
        save(splash(w, h), p)
