/* ---------------- PaddleOCR in this browser: finds and reads every line of writing in a picture ----------------
   PaddleRead.lines(canvas, {maxSide}) -> Promise<[{text, conf, box: [x0, y0, x1, y1]}]> (top to bottom, left to right)
   PaddleRead.ready() -> Promise<boolean> (false when this device cannot run it; the ID reader then uses Tesseract alone)
   Models: PP-OCRv3 text finder + reader and the 0/180 turn checker (PaddleOCR, Apache-2.0), run with onnxruntime-web (MIT),
   all from /m/js/vendor/paddle/, loaded on first use. Nothing is sent anywhere. */
var PaddleRead = (function () {
  var BASE = (window.FMS_VENDOR || '/m/js/vendor/') + 'paddle/';
  var boot = null, det = null, rec = null, cls = null, keys = null;
  function loadScript(src) {
    return new Promise(function (res, rej) {
      if (window.ort) return res();
      var s = document.createElement('script'); s.src = src; s.onload = function () { res(); }; s.onerror = function () { rej(new Error('no ort')); };
      document.head.appendChild(s);
    });
  }
  function ready() {
    if (boot) return boot;
    boot = loadScript(BASE + 'ort.wasm.min.js').then(function () {
      var ort = window.ort;
      ort.env.wasm.wasmPaths = BASE; ort.env.wasm.numThreads = 1; ort.env.logLevel = 'error';
      var opt = { executionProviders: ['wasm'], graphOptimizationLevel: 'all' };
      return Promise.all([
        ort.InferenceSession.create(BASE + 'det.onnx', opt), ort.InferenceSession.create(BASE + 'rec.onnx', opt), ort.InferenceSession.create(BASE + 'cls.onnx', opt),
        fetch(BASE + 'keys.txt').then(function (r) { if (!r.ok) throw new Error('no keys'); return r.text(); })
      ]);
    }).then(function (a) { det = a[0]; rec = a[1]; cls = a[2]; keys = ['#'].concat(a[3].split('\n')).concat([' ']); return true; }, function () { return false; });
    return boot;
  }
  function pix(src, sx, sy, sw, sh, w, h) {
    var c = document.createElement('canvas'); c.width = w; c.height = h;
    var x = c.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(src, sx, sy, sw, sh, 0, 0, w, h);
    return x.getImageData(0, 0, w, h).data;
  }
  /* the picture as the models want it: channels B, G, R, normalised */
  function tensor(d, w, h, W, mean, std) {
    var t = new Float32Array(3 * h * W), n = h * W;
    for (var y = 0; y < h; y++) for (var x = 0; x < w; x++) {
      var i = (y * w + x) * 4, o = y * W + x;
      t[o] = (d[i + 2] / 255 - mean[0]) / std[0]; t[n + o] = (d[i + 1] / 255 - mean[1]) / std[1]; t[2 * n + o] = (d[i] / 255 - mean[2]) / std[2];
    }
    return t;
  }
  /* ---------- where the writing is: the text map, cut into boxes ---------- */
  function find(src, maxSide) {
    var s = Math.min(1, (maxSide || 1280) / Math.max(src.width, src.height));
    s = Math.max(s, Math.min(2, 640 / Math.min(src.width, src.height))); /* small pictures made bigger */
    var w = Math.max(32, Math.round(src.width * s / 32) * 32), h = Math.max(32, Math.round(src.height * s / 32) * 32);
    var d = pix(src, 0, 0, src.width, src.height, w, h);
    var input = new window.ort.Tensor('float32', tensor(d, w, h, w, [.485, .456, .406], [.229, .224, .225]), [1, 3, h, w]);
    var feeds = {}; feeds[det.inputNames[0]] = input;
    return det.run(feeds).then(function (out) {
      var p = out[det.outputNames[0]].data, n = w * h, bin = new Uint8Array(n), i;
      for (i = 0; i < n; i++) bin[i] = p[i] > .3 ? 1 : 0;
      /* a little thicker (as PaddleOCR does), then the joined parts */
      var dil = new Uint8Array(n);
      for (var y = 0; y < h; y++) for (var x = 0; x < w; x++) { var k = y * w + x; if (bin[k] || (x + 1 < w && bin[k + 1]) || (y + 1 < h && bin[k + w]) || (x + 1 < w && y + 1 < h && bin[k + w + 1])) dil[k] = 1; }
      var lab = new Int32Array(n), boxes = [], stack = [];
      for (i = 0; i < n; i++) {
        if (!dil[i] || lab[i]) continue;
        var id = boxes.length + 1, x0 = w, y0 = h, x1 = 0, y1 = 0, sum = 0, cnt = 0;
        lab[i] = id; stack.push(i);
        while (stack.length) {
          var q = stack.pop(), qx = q % w, qy = (q - qx) / w;
          if (qx < x0) x0 = qx; if (qx > x1) x1 = qx; if (qy < y0) y0 = qy; if (qy > y1) y1 = qy; sum += p[q]; cnt++;
          if (qx > 0 && dil[q - 1] && !lab[q - 1]) { lab[q - 1] = id; stack.push(q - 1); }
          if (qx + 1 < w && dil[q + 1] && !lab[q + 1]) { lab[q + 1] = id; stack.push(q + 1); }
          if (qy > 0 && dil[q - w] && !lab[q - w]) { lab[q - w] = id; stack.push(q - w); }
          if (qy + 1 < h && dil[q + w] && !lab[q + w]) { lab[q + w] = id; stack.push(q + w); }
        }
        boxes.push({ x0: x0, y0: y0, x1: x1 + 1, y1: y1 + 1, score: sum / cnt, cnt: cnt });
      }
      var res = [];
      boxes.forEach(function (b) {
        var bw = b.x1 - b.x0, bh = b.y1 - b.y0; if (Math.min(bw, bh) < 3 || b.score < .5) return;
        /* grow the box back to the whole letters (unclip 1.6) */
        var dd = bw * bh * 1.6 / (2 * (bw + bh));
        var fx = src.width / w, fy = src.height / h;
        res.push([Math.max(0, (b.x0 - dd) * fx), Math.max(0, (b.y0 - dd) * fy), Math.min(src.width, (b.x1 + dd) * fx), Math.min(src.height, (b.y1 + dd) * fy)]);
      });
      return res;
    });
  }
  /* ---------- turned upside down? (per line) ---------- */
  function flips(src, boxes) {
    if (!boxes.length) return Promise.resolve([]);
    var H = 48, W = 192, t = new Float32Array(boxes.length * 3 * H * W);
    boxes.forEach(function (b, k) {
      var bw = b[2] - b[0], bh = b[3] - b[1], rw = Math.max(1, Math.min(W, Math.ceil(H * bw / bh)));
      var d = pix(src, b[0], b[1], bw, bh, rw, H), one = tensor(d, rw, H, W, [.5, .5, .5], [.5, .5, .5]);
      t.set(one, k * 3 * H * W);
    });
    var feeds = {}; feeds[cls.inputNames[0]] = new window.ort.Tensor('float32', t, [boxes.length, 3, H, W]);
    return cls.run(feeds).then(function (out) { var p = out[cls.outputNames[0]].data; return boxes.map(function (b, k) { return p[k * 2 + 1] > .9; }); });
  }
  /* ---------- read the boxes: all at once, each padded to the widest ---------- */
  function readAll(src, boxes, fl) {
    if (!boxes.length) return Promise.resolve([]);
    var H = 48, ws = boxes.map(function (b) { return Math.max(8, Math.min(1600, Math.ceil(H * (b[2] - b[0]) / (b[3] - b[1])))); });
    /* lines of about the same length together, so little time goes on padding */
    var order = boxes.map(function (b, k) { return k; }).sort(function (a, b) { return ws[a] - ws[b]; }), groups = [], g = null;
    order.forEach(function (k) { if (!g || g.length >= 8 || ws[k] > ws[g[0]] * 1.5 + 16) { g = []; groups.push(g); } g.push(k); });
    var res = new Array(boxes.length);
    return groups.reduce(function (pr, grp) {
      return pr.then(function () {
        return readGroup(src, grp.map(function (k) { return boxes[k]; }), grp.map(function (k) { return fl[k]; }), grp.map(function (k) { return ws[k]; }))
          .then(function (rs) { rs.forEach(function (r, i) { res[grp[i]] = r; }); });
      });
    }, Promise.resolve()).then(function () { return res; });
  }
  function readGroup(src, boxes, fl, ws) {
    var H = 48, W = Math.max(64, Math.max.apply(null, ws)), t = new Float32Array(boxes.length * 3 * H * W);
    boxes.forEach(function (b, k) {
      var rw = ws[k], c = document.createElement('canvas'); c.width = rw; c.height = H;
      var x = c.getContext('2d'); x.imageSmoothingQuality = 'high';
      if (fl[k]) { x.translate(rw, H); x.rotate(Math.PI); }
      x.drawImage(src, b[0], b[1], b[2] - b[0], b[3] - b[1], 0, 0, rw, H);
      var one = tensor(x.getImageData(0, 0, rw, H).data, rw, H, W, [.5, .5, .5], [.5, .5, .5]);
      for (var ch = 0; ch < 3; ch++) for (var y = 0; y < H; y++) for (var xx = rw; xx < W; xx++) one[ch * H * W + y * W + xx] = 0; /* padding: as PaddleOCR (zeros) */
      t.set(one, k * 3 * H * W);
    });
    var feeds = {}; feeds[rec.inputNames[0]] = new window.ort.Tensor('float32', t, [boxes.length, 3, H, W]);
    return rec.run(feeds).then(function (out) {
      var o = out[rec.outputNames[0]], T = o.dims[1], C = o.dims[2], p = o.data;
      return boxes.map(function (b, k) {
        var last = 0, s = '', conf = 0, n = 0, base = k * T * C;
        for (var t2 = 0; t2 < T; t2++) {
          var bi = 0, bv = -1; for (var c2 = 0; c2 < C; c2++) { var v = p[base + t2 * C + c2]; if (v > bv) { bv = v; bi = c2; } }
          if (bi && bi !== last) { s += keys[bi] || ''; conf += bv; n++; }
          last = bi;
        }
        return { text: s, conf: n ? conf / n : 0 };
      });
    });
  }
  function lines(src, opts) {
    opts = opts || {};
    return ready().then(function (ok) {
      if (!ok) return null;
      return find(src, opts.maxSide).then(function (boxes) {
        boxes = boxes.filter(function (b) { return b[3] - b[1] >= 6 && b[2] - b[0] >= 6; });
        /* sideways writing (a card turned on its side): the caller turns the picture and asks again */
        var tall = boxes.filter(function (b) { return (b[3] - b[1]) > 1.5 * (b[2] - b[0]); }).length;
        boxes = boxes.filter(function (b) { return (b[2] - b[0]) >= (b[3] - b[1]) * .8; });
        boxes.sort(function (a, b) { return Math.abs(a[1] - b[1]) < Math.min(a[3] - a[1], b[3] - b[1]) * .5 ? a[0] - b[0] : a[1] - b[1]; });
        boxes = boxes.slice(0, 60);
        return flips(src, boxes).then(function (fl) {
          return readAll(src, boxes, fl).then(function (rs) {
            var out = [];
            rs.forEach(function (r, k) { if (r.text && r.conf >= .5) out.push({ text: r.text, conf: r.conf, box: boxes[k], flip: fl[k] }); });
            out.tall = tall; out.flipped = fl.filter(Boolean).length; out.n = boxes.length; return out;
          });
        });
      });
    });
  }
  return { ready: ready, lines: lines, find: find };
})();
