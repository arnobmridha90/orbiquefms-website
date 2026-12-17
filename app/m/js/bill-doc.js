/* ---------------- INVOICE AND RECEIPT DOCUMENTS (shared by the phone app and the computer app) ----------------
   A line-for-line port of the reference invoice and payment receipt (a ReportLab layout): the same page,
   the same blocks, sizes, gaps, fonts (Bitstream Vera; Liberation Serif for the receipt) and the same wording. Only the
   logo and the brand colours come from the company's settings.

   The layout engine below does what ReportLab's platypus does for these two documents (paragraph line breaking, tables with
   paddings and alignments, keep-together blocks, page breaks, the "squeeze" steps that keep an invoice on one page) and
   draws into a list of shapes in PDF points. The same shapes become the on-screen preview (SVG) and the PDF file (jsPDF).
   No app globals are used here.

     BillDoc.layout(input)                -> {pages: [[op...]], w, h}
     BillDoc.pdf(input, jsPDF, fonts)     -> ArrayBuffer of the PDF (fonts = window.BILL_FONTS from bill-fonts.js)
     BillDoc.svg(input, fonts)            -> html string, one <svg> per page
     BillDoc.fromRecord(kind, rec, brand) -> input, from an invoice or receipt record (the record shape every company uses)
     BillDoc.amountInWords(n)             -> 'Ringgit Malaysia One Hundred and Fifty Only'

   input = { kind: 'invoice'|'receipt', company: {trading_name, legal_name, registration_no, tax_id, address, phone, email, website,
               bank_name, bank_account_name, bank_account_no, payment_note}, brand: {name, primary, dark, logo: {src, w, h}, ownLogo: {src, w, h}},
             doc: {...the fields of an invoice / receipt...} } */
var BILL_METRICS = {"codes":[32,33,34,35,36,37,38,39,40,41,42,43,44,45,46,47,48,49,50,51,52,53,54,55,56,57,58,59,60,61,62,63,64,65,66,67,68,69,70,71,72,73,74,75,76,77,78,79,80,81,82,83,84,85,86,87,88,89,90,91,92,93,94,95,96,97,98,99,100,101,102,103,104,105,106,107,108,109,110,111,112,113,114,115,116,117,118,119,120,121,122,123,124,125,126,160,161,162,163,164,165,166,167,168,169,170,171,172,173,174,175,176,177,178,179,180,181,182,183,184,185,186,187,188,189,190,191,192,193,194,195,196,197,198,199,200,201,202,203,204,205,206,207,208,209,210,211,212,213,214,215,216,217,218,219,220,221,222,223,224,225,226,227,228,229,230,231,232,233,234,235,236,237,238,239,240,241,242,243,244,245,246,247,248,249,250,251,252,253,254,255,338,339,352,353,376,381,382,402,710,732,8211,8212,8216,8217,8218,8220,8221,8222,8224,8225,8226,8230,8240,8249,8250,8364,8482],"Vera":[759.765625,[317.871,400.879,459.961,837.891,636.23,950.195,779.785,274.902,390.137,390.137,500.0,837.891,317.871,360.84,317.871,336.914,636.23,636.23,636.23,636.23,636.23,636.23,636.23,636.23,636.23,636.23,336.914,336.914,837.891,837.891,837.891,530.762,1000.0,684.082,686.035,698.242,770.02,631.836,575.195,774.902,751.953,294.922,294.922,655.762,557.129,862.793,748.047,787.109,603.027,787.109,694.824,634.766,610.84,731.934,684.082,988.77,685.059,610.84,685.059,390.137,336.914,390.137,837.891,500.0,500.0,612.793,634.766,549.805,634.766,615.234,352.051,634.766,633.789,277.832,277.832,579.102,277.832,974.121,633.789,611.816,634.766,634.766,411.133,520.996,392.09,633.789,591.797,817.871,591.797,591.797,524.902,636.23,336.914,636.23,837.891,317.871,400.879,636.23,636.23,636.23,636.23,336.914,500.0,500.0,1000.0,471.191,611.816,837.891,360.84,1000.0,500.0,500.0,837.891,400.879,400.879,500.0,636.23,636.23,317.871,500.0,400.879,471.191,611.816,969.238,969.238,969.238,530.762,684.082,684.082,684.082,684.082,684.082,684.082,974.121,698.242,631.836,631.836,631.836,631.836,294.922,294.922,294.922,294.922,774.902,748.047,787.109,787.109,787.109,787.109,787.109,837.891,787.109,731.934,731.934,731.934,731.934,610.84,604.98,629.883,612.793,612.793,612.793,612.793,612.793,612.793,981.934,549.805,615.234,615.234,615.234,615.234,277.832,277.832,277.832,277.832,611.816,633.789,611.816,611.816,611.816,611.816,611.816,837.891,611.816,633.789,633.789,633.789,633.789,591.797,634.766,591.797,1069.824,1022.949,634.766,520.996,610.84,685.059,524.902,636.23,500.0,500.0,500.0,1000.0,317.871,317.871,317.871,518.066,518.066,518.066,500.0,500.0,589.844,1000.0,1341.797,399.902,399.902,636.23,1000.0]],"Vera-Bold":[759.765625,[348.145,456.055,520.996,837.891,695.801,1001.953,872.07,306.152,457.031,457.031,522.949,837.891,379.883,415.039,379.883,365.234,695.801,695.801,695.801,695.801,695.801,695.801,695.801,695.801,695.801,695.801,399.902,399.902,837.891,837.891,837.891,580.078,1000.0,773.926,762.207,733.887,830.078,683.105,683.105,820.801,836.914,372.07,372.07,774.902,637.207,995.117,836.914,850.098,732.91,850.098,770.02,720.215,682.129,812.012,773.926,1103.027,770.996,724.121,725.098,457.031,365.234,457.031,837.891,500.0,500.0,674.805,715.82,592.773,715.82,678.223,435.059,715.82,711.914,342.773,342.773,665.039,342.773,1041.992,711.914,687.012,715.82,715.82,493.164,595.215,478.027,711.914,651.855,923.828,645.02,651.855,582.031,711.914,365.234,711.914,837.891,348.145,456.055,695.801,695.801,636.23,695.801,365.234,500.0,500.0,1000.0,563.965,645.996,837.891,415.039,1000.0,500.0,500.0,837.891,437.988,437.988,500.0,735.84,636.23,379.883,500.0,437.988,563.965,645.996,1035.156,1035.156,1035.156,580.078,773.926,773.926,773.926,773.926,773.926,773.926,1084.961,733.887,683.105,683.105,683.105,683.105,372.07,372.07,372.07,372.07,837.891,836.914,850.098,850.098,850.098,850.098,850.098,837.891,850.098,812.012,812.012,812.012,812.012,724.121,737.793,719.238,674.805,674.805,674.805,674.805,674.805,674.805,1047.852,592.773,678.223,678.223,678.223,678.223,342.773,342.773,342.773,342.773,687.012,711.914,687.012,687.012,687.012,687.012,687.012,837.891,687.012,711.914,711.914,711.914,711.914,651.855,715.82,651.855,1166.992,1094.238,720.215,595.215,724.121,725.098,582.031,695.801,500.0,500.0,500.0,1000.0,379.883,379.883,379.883,657.227,657.227,657.227,500.0,500.0,639.16,1000.0,1439.941,412.109,412.109,695.801,1000.0]],"Vera-Italic":[759.765625,[317.871,400.879,459.961,837.891,636.23,950.195,779.785,274.902,390.137,390.137,500.0,837.891,317.871,360.84,317.871,336.914,636.23,636.23,636.23,636.23,636.23,636.23,636.23,636.23,636.23,636.23,336.914,336.914,837.891,837.891,837.891,530.762,1000.0,684.082,686.035,698.242,770.02,631.836,575.195,774.902,751.953,294.922,294.922,655.762,557.129,862.793,748.047,787.109,603.027,787.109,694.824,634.766,610.84,731.934,684.082,988.77,685.059,610.84,685.059,390.137,336.914,390.137,837.891,500.0,500.0,612.793,634.766,549.805,634.766,615.234,352.051,634.766,633.789,277.832,277.832,579.102,277.832,974.121,633.789,611.816,634.766,634.766,411.133,520.996,392.09,633.789,591.797,817.871,591.797,591.797,524.902,636.23,336.914,636.23,837.891,317.871,400.879,636.23,636.23,636.23,636.23,336.914,500.0,500.0,1000.0,471.191,617.188,837.891,360.84,1000.0,500.0,500.0,837.891,400.879,400.879,500.0,636.23,636.23,317.871,500.0,400.879,471.191,617.188,969.238,969.238,969.238,530.762,684.082,684.082,684.082,684.082,684.082,684.082,974.121,698.242,631.836,631.836,631.836,631.836,294.922,294.922,294.922,294.922,774.902,748.047,787.109,787.109,787.109,787.109,787.109,837.891,787.109,731.934,731.934,731.934,731.934,610.84,607.91,629.883,612.793,612.793,612.793,612.793,612.793,612.793,995.117,549.805,615.234,615.234,615.234,615.234,277.832,277.832,277.832,277.832,611.816,633.789,611.816,611.816,611.816,611.816,611.816,837.891,611.816,633.789,633.789,633.789,633.789,591.797,634.766,591.797,1069.824,1027.832,634.766,520.996,610.84,685.059,524.902,636.23,500.0,500.0,500.0,1000.0,317.871,317.871,317.871,518.066,518.066,518.066,500.0,500.0,589.844,1000.0,1350.098,399.902,399.902,636.23,1000.0]],"Serif":[693.359375,[250.0,333.008,408.203,500.0,500.0,833.008,777.832,180.176,333.008,333.008,500.0,563.965,250.0,333.008,250.0,277.832,500.0,500.0,500.0,500.0,500.0,500.0,500.0,500.0,500.0,500.0,277.832,277.832,563.965,563.965,563.965,443.848,920.898,722.168,666.992,666.992,722.168,610.84,556.152,722.168,722.168,333.008,389.16,722.168,610.84,889.16,722.168,722.168,556.152,722.168,666.992,556.152,610.84,722.168,722.168,943.848,722.168,722.168,610.84,333.008,277.832,333.008,469.238,500.0,333.008,443.848,500.0,443.848,500.0,443.848,333.008,500.0,500.0,277.832,277.832,500.0,277.832,777.832,500.0,500.0,500.0,500.0,333.008,389.16,277.832,500.0,500.0,722.168,500.0,500.0,443.848,479.98,200.195,479.98,541.016,250.0,333.008,500.0,500.0,500.0,500.0,200.195,500.0,333.008,759.766,275.879,500.0,563.965,333.008,759.766,500.0,399.902,548.828,299.805,299.805,333.008,576.172,453.125,333.008,333.008,299.805,310.059,500.0,750.0,750.0,750.0,443.848,722.168,722.168,722.168,722.168,722.168,722.168,889.16,666.992,610.84,610.84,610.84,610.84,333.008,333.008,333.008,333.008,722.168,722.168,722.168,722.168,722.168,722.168,722.168,563.965,722.168,722.168,722.168,722.168,722.168,722.168,556.152,500.0,443.848,443.848,443.848,443.848,443.848,443.848,666.992,443.848,443.848,443.848,443.848,443.848,277.832,277.832,277.832,277.832,500.0,500.0,500.0,500.0,500.0,500.0,500.0,548.828,500.0,500.0,500.0,500.0,500.0,500.0,500.0,500.0,889.16,722.168,556.152,389.16,722.168,610.84,443.848,500.0,333.008,333.008,500.0,1000.0,333.008,333.008,333.008,443.848,443.848,443.848,500.0,500.0,350.098,1000.0,1000.0,333.008,333.008,500.0,979.98]],"Serif-Bold":[677.24609375,[250.0,333.008,555.176,500.0,500.0,1000.0,833.008,277.832,333.008,333.008,500.0,569.824,250.0,333.008,250.0,277.832,500.0,500.0,500.0,500.0,500.0,500.0,500.0,500.0,500.0,500.0,333.008,333.008,569.824,569.824,569.824,500.0,930.176,722.168,666.992,722.168,722.168,666.992,610.84,777.832,777.832,389.16,500.0,777.832,666.992,943.848,722.168,777.832,610.84,777.832,722.168,556.152,666.992,722.168,722.168,1000.0,722.168,722.168,666.992,333.008,277.832,333.008,581.055,500.0,333.008,500.0,556.152,443.848,556.152,443.848,333.008,500.0,556.152,277.832,333.008,556.152,277.832,833.008,556.152,500.0,556.152,556.152,443.848,389.16,333.008,556.152,500.0,722.168,500.0,500.0,443.848,394.043,220.215,394.043,520.02,250.0,333.008,500.0,500.0,500.0,500.0,220.215,500.0,333.008,747.07,299.805,500.0,569.824,333.008,747.07,500.0,399.902,548.828,299.805,299.805,333.008,576.172,540.039,333.496,333.008,299.805,330.078,500.0,750.0,750.0,750.0,500.0,722.168,722.168,722.168,722.168,722.168,722.168,1000.0,722.168,666.992,666.992,666.992,666.992,389.16,389.16,389.16,389.16,722.168,722.168,777.832,777.832,777.832,777.832,777.832,569.824,777.832,722.168,722.168,722.168,722.168,722.168,610.84,556.152,500.0,500.0,500.0,500.0,500.0,500.0,722.168,443.848,443.848,443.848,443.848,443.848,277.832,277.832,277.832,277.832,500.0,556.152,500.0,500.0,500.0,500.0,500.0,548.828,500.0,556.152,556.152,556.152,556.152,500.0,556.152,500.0,1000.0,722.168,556.152,389.16,722.168,666.992,443.848,500.0,333.008,333.008,500.0,1000.0,333.008,333.008,333.008,500.0,500.0,500.0,500.0,500.0,350.098,1000.0,1000.0,333.008,333.008,500.0,1000.0]],"Serif-Italic":[694.3359375,[250.0,333.008,419.922,500.0,500.0,833.008,777.832,213.867,333.008,333.008,500.0,674.805,250.0,333.008,250.0,277.832,500.0,500.0,500.0,500.0,500.0,500.0,500.0,500.0,500.0,500.0,333.008,333.008,674.805,674.805,674.805,500.0,919.922,610.84,610.84,666.992,722.168,610.84,610.84,722.168,722.168,333.008,443.848,666.992,556.152,833.008,666.992,722.168,610.84,722.168,610.84,500.0,556.152,722.168,610.84,833.008,610.84,556.152,556.152,389.16,277.832,389.16,421.875,500.0,333.008,500.0,500.0,443.848,500.0,443.848,277.832,500.0,500.0,277.832,277.832,443.848,277.832,722.168,500.0,500.0,500.0,500.0,389.16,389.16,277.832,500.0,443.848,666.992,443.848,443.848,389.16,399.902,274.902,399.902,541.016,250.0,389.16,500.0,500.0,500.0,500.0,274.902,500.0,333.008,759.766,275.879,500.0,674.805,333.008,759.766,500.0,399.902,548.828,299.805,299.805,333.008,576.172,522.949,250.0,333.008,299.805,310.059,500.0,750.0,750.0,750.0,500.0,610.84,610.84,610.84,610.84,610.84,610.84,889.16,666.992,610.84,610.84,610.84,610.84,333.008,333.008,333.008,333.008,722.168,666.992,722.168,722.168,722.168,722.168,722.168,674.805,722.168,722.168,722.168,722.168,722.168,556.152,610.84,500.0,500.0,500.0,500.0,500.0,500.0,500.0,666.992,443.848,443.848,443.848,443.848,443.848,277.832,277.832,277.832,277.832,500.0,500.0,500.0,500.0,500.0,500.0,500.0,548.828,500.0,500.0,500.0,500.0,500.0,443.848,500.0,443.848,943.848,666.992,500.0,389.16,556.152,556.152,389.16,500.0,333.008,333.008,500.0,889.16,333.008,333.008,333.008,556.152,556.152,556.152,500.0,500.0,350.098,889.16,1000.0,333.008,333.008,500.0,979.98]],"Times-Bold":[676.0,[250.0,333.0,555.0,500.0,500.0,1000.0,833.0,278.0,333.0,333.0,500.0,570.0000000000001,250.0,333.0,250.0,278.0,500.0,500.0,500.0,500.0,500.0,500.0,500.0,500.0,500.0,500.0,333.0,333.0,570.0000000000001,570.0000000000001,570.0000000000001,500.0,930.0,722.0,667.0,722.0,722.0,667.0,611.0,778.0,778.0,389.0,500.0,778.0,667.0,944.0000000000001,722.0,778.0,611.0,778.0,722.0,556.0,667.0,722.0,722.0,1000.0,722.0,722.0,667.0,333.0,278.0,333.0,581.0,500.0,333.0,500.0,556.0,444.0,556.0,444.0,333.0,500.0,556.0,278.0,333.0,556.0,278.0,833.0,556.0,500.0,556.0,556.0,444.0,389.0,333.0,556.0,500.0,722.0,500.0,500.0,444.0,394.0,220.0,394.0,520.0,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1,-1]]};
var BillDoc = (function () {
  var MT = BILL_METRICS, CODE_IX = {};
  MT.codes.forEach(function (c, i) { CODE_IX[c] = i; });
  var mm = 72 / 25.4;
  var PAGE_W = 595.2755905511812, PAGE_H = 841.8897637795277, MARGIN_X = 16 * mm, CONTENT_W = PAGE_W - 2 * MARGIN_X;

  /* ---------- fonts ---------- */
  var VERA = ['Vera', 'Vera-Bold', 'Vera-Italic'], SERIF = ['Serif', 'Serif-Bold', 'Serif-Italic'];
  var REGULAR = 'Vera', BOLD = 'Vera-Bold', ITALIC = 'Vera-Italic', TITLE_FONT = 'Times-Bold';
  function useFamily(f) { REGULAR = f[0]; BOLD = f[1]; ITALIC = f[2]; }
  function charW(font, code) { var i = CODE_IX[code], t = MT[font]; if (i === undefined || !t) return -1; return t[1][i]; }
  function sw(s, font, size) { var n = 0; for (var i = 0; i < s.length; i++) { var w = charW(font, s.charCodeAt(i)); n += w < 0 ? charW(font, 63) : w; } return n * size / 1000; }
  function ascent(font) { return MT[font][0] / 1000; }

  /* ---------- the drawing colours (the reference palette by job; the brand ones come from the company) ---------- */
  function rgb(h) { h = String(h || '#000').replace('#', ''); if (h.length === 3) h = h.split('').map(function (c) { return c + c; }).join(''); return [0, 2, 4].map(function (i) { return parseInt(h.slice(i, i + 2), 16) || 0; }); }
  function hex(a) { return '#' + a.map(function (v) { v = Math.max(0, Math.min(255, Math.round(v))); return (v < 16 ? '0' : '') + v.toString(16); }).join('').toUpperCase(); }
  function mix(a, b, t) { var x = rgb(a), y = rgb(b); return hex(x.map(function (v, i) { return v + (y[i] - v) * t; })); }
  function lum(h) { var c = rgb(h).map(function (v) { v /= 255; return v <= .03928 ? v / 12.92 : Math.pow((v + .055) / 1.055, 2.4); }); return .2126 * c[0] + .7152 * c[1] + .0722 * c[2]; }
  var BAND, BLACK, RED, RED_DEEP, RED_TINT, INK, MUTED, RULE, TINT, WHITE = '#FFFFFF';
  function palette(brand) {
    var red = /^#?[0-9a-f]{6}$/i.test((brand && brand.primary) || '') ? '#' + brand.primary.replace('#', '').toUpperCase() : '#C60C1F';
    var band = /^#?[0-9a-f]{6}$/i.test((brand && brand.dark) || '') ? '#' + brand.dark.replace('#', '').toUpperCase() : '#1F1F1F';
    /* the bands carry white text: a dark colour that is too light for it is darkened */
    var i = 0; while (lum(band) > .12 && i < 30) { band = mix(band, '#000000', .1); i++; }
    RED = red; BAND = band; BLACK = '#000000'; INK = '#171717'; MUTED = '#6B6B6B'; RULE = '#DDDDDD'; TINT = '#F5F5F5';
    /* The reference red keeps its own darker and lighter shades; any other colour gets the same steps */
    RED_DEEP = red === '#C60C1F' ? '#9A0916' : mix(red, '#000000', .22);
    RED_TINT = red === '#C60C1F' ? '#FBE6E8' : mix(red, '#FFFFFF', .9);
  }

  /* ---------- squeeze steps (how tightly an invoice is set) ---------- */
  var SQUEEZE_STEPS = [{ gap: 1, pad: 1, font: 1 }, { gap: .6, pad: .7, font: 1 }, { gap: .3, pad: .45, font: 1 }, { gap: .3, pad: .3, font: .88 }];
  var SQ = SQUEEZE_STEPS[0];
  var SQUEEZED_STYLES = ['body', 'cell', 'cell_right', 'head', 'head_right', 'total_label', 'total', 'charges_label', 'charges', 'grand_label', 'grand', 'kv_key', 'kv_value', 'car_label', 'car_value'];

  var TOP_BAND = 7 * mm, RED_LINE = 1.2 * mm;
  var OWN_LOGO_BOX = [60 * mm, 16 * mm], BRAND_LOGO_BOX = [36 * mm, 18 * mm], TITLE_W = 90 * mm, TITLE_SIZE = 21, TITLE_SPACE = 2.2;
  var RECEIPT_LOGO_BOX = [38 * mm, 17 * mm], RECEIPT_TITLE_W = 100 * mm, RECEIPT_TITLE_SIZE = 19, RECEIPT_LOGO_DROP = 1.7 * mm;
  var CAR_GAP = 4 * mm, CAR_PAD_X = [4 * mm, 3 * mm], WRAPPING_CELLS = ['Model', 'Colour', 'Vehicle'], KEY_W = 25 * mm;
  var STATEMENT_LINES = 3, FOOTER_ADDRESS_CHARS = 300;

  /* ---------- text helpers (as the reference) ---------- */
  function txt(v) {
    if (v == null) return '';
    var s = String(v).replace(/\r\n/g, '\n').replace(/\r/g, '\n'), out = '';
    for (var i = 0; i < s.length; i++) { var c = s.charAt(i); out += (c === '\n' || c === '\t' || charW(REGULAR, s.charCodeAt(i)) >= 0) ? c : '?'; }
    return out;
  }
  function pyStrip(s) { return String(s).replace(/^[\s\u0085]+|[\s\u0085]+$/g, '').replace(/^\u00a0+|\u00a0+$/g, function (m) { return m; }); }
  function clip(v, maxLines, maxChars) {
    maxLines = maxLines || 8; maxChars = maxChars || 400;
    var t = txt(v).trim();
    if (t.length > maxChars) t = t.slice(0, maxChars).replace(/\s+$/, '') + '...';
    var lines = t.split('\n');
    if (lines.length > maxLines) t = lines.slice(0, maxLines).join('\n') + '...';
    return t;
  }
  function oneLine(v, maxChars) { var t = txt(v).split(/\s+/).filter(Boolean).join(' '); return t.length <= maxChars ? t : t.slice(0, maxChars).replace(/\s+$/, '') + '...'; }
  function fit(t, font, size, width) {
    if (sw(t, font, size) <= width) return t;
    while (t && sw(t + '...', font, size) > width) t = t.slice(0, -1);
    return t.replace(/[ ,|]+$/, '') + '...';
  }

  /* ---------- money, numbers, dates (Malaysia time) ---------- */
  function money(v) { var n = Number(v) || 0, s = n < 0 ? -1 : 1; n = Math.abs(n); return s * Math.round(n * 100 + 1e-7) / 100; }
  function fmtMoney(v) { var n = money(v), p = Math.abs(n).toFixed(2).split('.'); return (n < 0 ? '-' : '') + p[0].replace(/\B(?=(\d{3})+(?!\d))/g, ',') + '.' + p[1]; }
  function fmtQty(v) { var n = Number(v) || 0; return String(+n.toFixed(6)); }
  var MON = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  var DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  /* the wall-clock parts in the company's time zone (tz.js; Malaysia when there is none): a time with a zone is moved there, a time without one is already company time */
  function my(v) {
    if (!v) return null;
    if (v instanceof Date) { if (isNaN(v)) return null; var t = new Date(v.getTime() + (window.fmsTz ? fmsTz.wall(v).off : 480) * 6e4); return { y: t.getUTCFullYear(), mo: t.getUTCMonth(), d: t.getUTCDate(), h: t.getUTCHours(), mi: t.getUTCMinutes(), wd: t.getUTCDay() }; }
    var s = String(v).trim(), m = /^(\d{4})-(\d\d)-(\d\d)(?:[T ](\d\d):(\d\d)(?::(\d\d)(?:\.\d+)?)?)?(Z|[+-]\d\d:?\d\d)?$/.exec(s);
    if (!m) return my(new Date(s));
    if (m[7]) return my(new Date(s.replace(' ', 'T')));
    var u = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +(m[4] || 0), +(m[5] || 0)));
    return { y: u.getUTCFullYear(), mo: u.getUTCMonth(), d: u.getUTCDate(), h: u.getUTCHours(), mi: u.getUTCMinutes(), wd: u.getUTCDay() };
  }
  function p2(n) { return (n < 10 ? '0' : '') + n; }
  function fmtDate(v) { var t = my(v); return t ? p2(t.d) + ' ' + MON[t.mo].slice(0, 3) + ' ' + t.y : '-'; }
  function fmtLongDate(v) { var t = my(v); return t ? DAYS[t.wd] + ', ' + t.d + ' ' + MON[t.mo] + ' ' + t.y : '-'; }
  function fmtDateTime(v) { var t = my(v); return t ? p2(t.d) + ' ' + MON[t.mo].slice(0, 3) + ' ' + t.y + ', ' + p2(t.h % 12 || 12) + ':' + p2(t.mi) + ' ' + (t.h < 12 ? 'AM' : 'PM') : '-'; }
  var ONES = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
  var TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];
  function below1000(n) {
    var parts = [];
    if (n >= 100) { parts.push(ONES[Math.floor(n / 100)] + ' Hundred'); n %= 100; if (n) parts.push('and'); }
    if (n >= 20) { var w = TENS[Math.floor(n / 10)]; if (n % 10) w += '-' + ONES[n % 10]; parts.push(w); } else if (n) parts.push(ONES[n]);
    return parts.join(' ');
  }
  function numberInWords(n) {
    n = Math.floor(n); if (n === 0) return 'Zero';
    var parts = [];
    [[1e6, 'Million'], [1e3, 'Thousand']].forEach(function (s) { if (n >= s[0]) { parts.push(below1000(Math.floor(n / s[0])) + ' ' + s[1]); n %= s[0]; } });
    if (n) { if (parts.length && n < 100) parts.push('and'); parts.push(below1000(n)); }
    return parts.join(' ');
  }
  function amountInWords(a) {
    a = money(a); var ringgit = Math.floor(a), sen = Math.round((a - ringgit) * 100);
    var t = 'Ringgit Malaysia ' + numberInWords(ringgit);
    if (sen) t += ' and ' + numberInWords(sen) + ' Sen';
    return t + ' Only';
  }

  /* ---------- styles ---------- */
  function style(name, o) { var b = { name: name, font: REGULAR, size: 9, leading: 12.5, color: INK, align: 'L' }; for (var k in o) b[k] = o[k]; return b; }
  function baseStyles() {
    return {
      body: style('body', {}),
      small: style('small', { size: 8, leading: 11, color: MUTED }),
      bold: style('bold', { font: BOLD, color: BLACK }),
      number: style('number', { font: BOLD, size: 11.5, leading: 15, align: 'R', color: BLACK }),
      meta: style('meta', { size: 8.5, leading: 12, align: 'R' }),
      cell: style('cell', { size: 8.5, leading: 11.5 }),
      cell_right: style('cell_right', { size: 8.5, leading: 11.5, align: 'R' }),
      head: style('head', { font: BOLD, size: 8, leading: 10.5, color: WHITE }),
      head_right: style('head_right', { font: BOLD, size: 8, leading: 10.5, align: 'R', color: WHITE }),
      total_label: style('total_label', { size: 9, leading: 12.5 }),
      total: style('total', { size: 9, leading: 12.5, align: 'R' }),
      charges_label: style('charges_label', { font: BOLD, size: 10, leading: 13.5, color: BLACK }),
      charges: style('charges', { font: BOLD, size: 10, leading: 13.5, align: 'R', color: BLACK }),
      grand_label: style('grand_label', { font: BOLD, size: 10, leading: 13.5, color: WHITE }),
      grand: style('grand', { font: BOLD, size: 10.5, leading: 13.5, align: 'R', color: WHITE }),
      note_right: style('note_right', { font: ITALIC, size: 7.5, leading: 10.5, color: MUTED, align: 'R' }),
      note: style('note', { font: ITALIC, size: 8, leading: 11, color: MUTED }),
      thanks: style('thanks', { font: ITALIC, size: 8.5, leading: 12, color: MUTED, align: 'C' }),
      fine: style('fine', { size: 7.5, leading: 10.5, color: MUTED, align: 'C' }),
      statement: style('statement', { size: 7.5, leading: 10.5, color: MUTED, align: 'C' }),
      tax_note: style('tax_note', { size: 7.5, leading: 10.5, color: MUTED, align: 'R' }),
      'void': style('void', { size: 9, leading: 12.5, color: RED_DEEP }),
      kv_key: style('kv_key', { size: 8, leading: 11.5, color: MUTED }),
      car_label: style('car_label', { size: 7.5, leading: 10, color: MUTED }),
      car_value: style('car_value', { font: BOLD, size: 9.5, leading: 12.5, color: BLACK }),
      kv_value: style('kv_value', { size: 8.5, leading: 11.5 }),
      account: style('account', { font: BOLD, size: 12, leading: 15, color: BLACK }),
      amount_label: style('amount_label', { font: BOLD, size: 8, leading: 11, color: WHITE }),
      amount: style('amount', { font: BOLD, size: 22, leading: 27, color: WHITE }),
      words: style('words', { font: ITALIC, size: 9.5, leading: 13, color: WHITE })
    };
  }
  function styles() {
    var s = baseStyles(), k = SQ.font;
    if (k !== 1) SQUEEZED_STYLES.forEach(function (n) { s[n].size *= k; s[n].leading *= k; });
    return s;
  }
  function boldOf(font) { return font === REGULAR ? BOLD : font; }

  /* ---------- flowables ---------- */
  var OPS = null; /* the page being drawn */
  function op(o) { OPS.push(o); }

  function Spacer(h) { return { wrap: function () { return [0, h]; }, draw: function () {}, spacer: true }; }
  function gap(h) { return Spacer(h * SQ.gap); }
  function pad(v) { return v * SQ.pad; }

  /* Paragraph: runs = [{t, b (bold), c (colour)}]; '\n' in a run is a line break. Lines are broken the way ReportLab breaks them. */
  function Para(runs, st) {
    if (typeof runs === 'string') runs = [{ t: runs }];
    var self = { st: st, lines: null, aw: 0 };
    /* words: each a list of pieces {t, f, c}; a hard break ends a line */
    function words() {
      var out = [], cur = null, brk = false;
      var all = [];
      runs.forEach(function (r) { var f = r.b ? boldOf(st.font) : (r.f || st.font), c = r.c || st.color; String(r.t).split('').forEach(function (ch) { all.push({ ch: ch, f: f, c: c }); }); });
      /* strip leading and trailing whitespace (not no-break spaces) */
      var isWs = function (ch) { return /[\t\n\x0b\x0c\r \x1c-\x1f\x85\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000]/.test(ch); };
      var a = 0, z = all.length;
      while (a < z && isWs(all[a].ch) && all[a].ch !== '\n') a++;
      while (z > a && isWs(all[z - 1].ch) && all[z - 1].ch !== '\n') z--;
      all = all.slice(a, z);
      all.forEach(function (x) {
        if (x.ch === '\n') { out.push({ br: true }); cur = null; return; }
        if (isWs(x.ch)) { cur = null; return; }
        if (!cur) { cur = { pieces: [] }; out.push(cur); }
        var last = cur.pieces[cur.pieces.length - 1];
        if (last && last.f === x.f && last.c === x.c) last.t += x.ch; else cur.pieces.push({ t: x.ch, f: x.f, c: x.c });
      });
      return out;
    }
    function wordW(w) { return w.pieces.reduce(function (n, p) { return n + sw(p.t, p.f, st.size); }, 0); }
    self.wrap = function (aw) {
      self.aw = aw;
      var ws = words(), lines = [], line = [], cw = 0, space = sw(' ', st.font, st.size), shrink = .05 * space;
      var push = function () { lines.push({ words: line, w: Math.max(0, cw) }); line = []; cw = 0; };
      var i = 0;
      while (i < ws.length) {
        var w = ws[i];
        if (w.br) { push(); i++; continue; }
        var wW = wordW(w), nw = line.length ? cw + space + wW : wW, lim = aw + shrink * line.length;
        if (nw > lim && wW > aw && w.pieces.length === 1) {
          /* a word longer than the line: cut it into pieces that fit (ReportLab splitLongWords) */
          var p = w.pieces[0], start = line.length ? cw + space : 0, piece = '', parts = [], lw = start, max = aw;
          for (var k = 0; k < p.t.length; k++) { var c = p.t.charAt(k), cW = sw(c, p.f, st.size); if (lw + cW > max && piece) { parts.push(piece); piece = ''; lw = 0; } piece += c; lw += cW; }
          if (piece) parts.push(piece);
          if (parts.length > 1) {
            parts.slice(0, -1).forEach(function (pt, j) { var ww = { pieces: [{ t: pt, f: p.f, c: p.c }] }; if (j === 0 && line.length) { line.push(ww); cw = cw + space + wordW(ww); } else { line.push(ww); cw = wordW(ww); } push(); });
            ws[i] = { pieces: [{ t: parts[parts.length - 1], f: p.f, c: p.c }] };
            continue;
          }
        }
        if (nw <= lim || !line.length) { line.push(w); cw = nw; i++; }
        else push();
      }
      if (line.length) push();
      self.lines = ws.length ? lines : [];
      return [aw, self.lines.length * st.leading];
    };
    self.draw = function (x, y) { /* y = bottom */
      var h = self.lines.length * st.leading, space = sw(' ', st.font, st.size);
      self.lines.forEach(function (ln, n) {
        /* ReportLab (paraFontSizeHeightOffset): the first baseline sits one font size below the top */
        var by = y + h - st.size - n * st.leading;
        var lx = st.align === 'R' ? x + self.aw - ln.w : st.align === 'C' ? x + (self.aw - ln.w) / 2 : x;
        /* one text run per stretch of the same font and colour, spaces included, as ReportLab writes it */
        var runs = [], cur = null;
        ln.words.forEach(function (w, k) {
          w.pieces.forEach(function (p, j) {
            var lead = k && !j ? ' ' : '';
            if (cur && cur.f === p.f && cur.c === p.c) { cur.s += lead + p.t; }
            else { if (lead && cur) cur.s += lead; else if (lead) lx += space; cur = { s: p.t, f: p.f, c: p.c, x: null }; runs.push(cur); }
          });
        });
        runs.forEach(function (r) { r.x = lx; lx += sw(r.s, r.f, st.size); op({ k: 'text', s: r.s.replace(/\u00a0/g, ' '), x: r.x, y: by, f: r.f, size: st.size, c: r.c }); });
      });
    };
    return self;
  }

  /* one line of letter-spaced text, optionally with a short accent bar under it; shrinks to fit */
  function SpacedText(text, font, size, color, space, align, underline) {
    var h = size * 1.25 + (underline ? underline[1] + underline[2] : 0), aw = 0;
    var width = function (s) { return sw(text, font, s) + (space || 0) * Math.max(text.length - 1, 0); };
    return {
      wrap: function (w) { aw = w; return [w, h]; },
      draw: function (x0, y0) {
        var s = size; while (width(s) > aw && s > 8) s -= .5;
        var w = width(s), x = { L: 0, R: aw - w, C: (aw - w) / 2 }[align || 'L'];
        op({ k: 'text', s: text, x: x0 + x, y: y0 + h - s * .95, f: font, size: s, c: color, cs: space || 0 });
        if (underline) op({ k: 'rect', x: x0 + (align !== 'R' ? x : x + w - underline[0]), y: y0, w: underline[0], h: underline[2], fill: underline[3] });
      }
    };
  }
  function Bar(width, thickness, color, align) {
    var aw = 0;
    return { wrap: function (w) { aw = w; return [w, thickness]; }, draw: function (x0, y0) { op({ k: 'rect', x: x0 + (align === 'R' ? aw - width : 0), y: y0, w: width, h: thickness, fill: color }); } };
  }
  function label(t) { return SpacedText(t, BOLD, 7.5, RED_DEEP, 1.3, 'L', [10 * mm, 1.4 * mm, 1.1, RED]); }
  function Img(logo, maxW, maxH) {
    if (!logo || !logo.src || !(logo.w > 0) || !(logo.h > 0)) return null;
    var s = Math.min(maxW / logo.w, maxH / logo.h), w = logo.w * s, h = logo.h * s;
    return { img: true, wrap: function () { return [w, h]; }, draw: function (x, y) { op({ k: 'img', src: logo.src, x: x, y: y, w: w, h: h }); } };
  }

  /* Table: rows of cells (a flowable, a list of flowables or ''), column widths, ReportLab style commands */
  function Table(rows, colWidths, cmds, opts) {
    opts = opts || {};
    var self = { rows: rows, cw: colWidths, cmds: (cmds || []).slice(), hAlign: opts.hAlign || 'C', repeatRows: opts.repeatRows || 0, table: true };
    self.setStyle = function (c) { self.cmds = self.cmds.concat(c); };
    var nR = function () { return self.rows.length; }, nC = colWidths.length;
    function rng(a, b) { var c0 = a[0] < 0 ? nC + a[0] : a[0], r0 = a[1] < 0 ? nR() + a[1] : a[1], c1 = b[0] < 0 ? nC + b[0] : b[0], r1 = b[1] < 0 ? nR() + b[1] : b[1]; return [c0, r0, c1, r1]; }
    function cellStyle(c, r) {
      var s = { lp: 6, rp: 6, tp: 3, bp: 3, align: 'LEFT', valign: 'BOTTOM' };
      self.cmds.forEach(function (cm) {
        var k = cm[0], g = rng(cm[1], cm[2]); if (c < g[0] || c > g[2] || r < g[1] || r > g[3]) return;
        if (k === 'VALIGN') s.valign = cm[3]; else if (k === 'ALIGN') s.align = cm[3];
        else if (k === 'LEFTPADDING') s.lp = cm[3]; else if (k === 'RIGHTPADDING') s.rp = cm[3]; else if (k === 'TOPPADDING') s.tp = cm[3]; else if (k === 'BOTTOMPADDING') s.bp = cm[3];
      });
      return s;
    }
    function list(v) { return v === '' || v == null ? null : Array.isArray(v) ? v.filter(Boolean) : [v]; }
    self.wrap = function () {
      self.styles = []; self.geo = []; self.rh = [];
      self.rows.forEach(function (row, r) {
        var h = 0, st = [], geo = [];
        row.forEach(function (v, c) {
          var s = cellStyle(c, r), l = list(v), ch = 0, g = [];
          if (l) l.forEach(function (f) { var wh = f.wrap(self.cw[c] - s.lp - s.rp); g.push(wh); ch += wh[1]; }); else ch = 12;
          st.push(s); geo.push(g); h = Math.max(h, ch + s.tp + s.bp);
        });
        self.styles.push(st); self.geo.push(geo); self.rh.push(h);
      });
      self.w = self.cw.reduce(function (a, b) { return a + b; }, 0); self.h = self.rh.reduce(function (a, b) { return a + b; }, 0);
      return [self.w, self.h];
    };
    self.draw = function (x, y) { /* y = bottom */
      var colX = [x]; self.cw.forEach(function (w, i) { colX.push(colX[i] + w); });
      var rowTop = [y + self.h]; self.rh.forEach(function (h, i) { rowTop.push(rowTop[i] - h); });
      /* backgrounds */
      self.cmds.forEach(function (cm) {
        var g = rng(cm[1], cm[2]);
        if (cm[0] === 'BACKGROUND') op({ k: 'rect', x: colX[g[0]], y: rowTop[g[3] + 1], w: colX[g[2] + 1] - colX[g[0]], h: rowTop[g[1]] - rowTop[g[3] + 1], fill: cm[3] });
        else if (cm[0] === 'ROWBACKGROUNDS') for (var r = g[1]; r <= g[3]; r++) { var col = cm[3][(r - g[1] + (self.rbOffset || 0)) % cm[3].length]; if (col) op({ k: 'rect', x: colX[g[0]], y: rowTop[r + 1], w: colX[g[2] + 1] - colX[g[0]], h: self.rh[r], fill: col }); }
      });
      /* cells */
      self.rows.forEach(function (row, r) {
        row.forEach(function (v, c) {
          var l = list(v); if (!l) return;
          var s = self.styles[r][c], geo = self.geo[r][c], h = geo.reduce(function (a, g) { return a + g[1]; }, 0), rp = rowTop[r + 1], rh = self.rh[r], cx = colX[c], cw = self.cw[c];
          var yy = s.valign === 'TOP' ? rp + rh - s.tp : s.valign === 'BOTTOM' ? rp + s.bp + h : rp + (rh + s.bp - s.tp + h) / 2;
          l.forEach(function (f, i) {
            var w = geo[i][0], fx = s.align === 'RIGHT' ? cx + cw - s.rp - w : (s.align === 'CENTER' || s.align === 'CENTRE') ? cx + (cw + s.lp - s.rp - w) / 2 : cx + s.lp;
            yy -= geo[i][1]; f.draw(fx, yy);
          });
        });
      });
      /* lines */
      self.cmds.forEach(function (cm) {
        var g = rng(cm[1], cm[2]), w = cm[3], col = cm[4], r, c;
        if (cm[0] === 'LINEABOVE') for (r = g[1]; r <= g[3]; r++) op({ k: 'line', x1: colX[g[0]], y1: rowTop[r], x2: colX[g[2] + 1], y2: rowTop[r], lw: w, c: col });
        else if (cm[0] === 'LINEBELOW') for (r = g[1]; r <= g[3]; r++) op({ k: 'line', x1: colX[g[0]], y1: rowTop[r + 1], x2: colX[g[2] + 1], y2: rowTop[r + 1], lw: w, c: col });
        else if (cm[0] === 'LINEBEFORE') for (c = g[0]; c <= g[2]; c++) op({ k: 'line', x1: colX[c], y1: rowTop[g[1]], x2: colX[c], y2: rowTop[g[3] + 1], lw: w, c: col });
      });
    };
    /* split at a row boundary (tables with a repeated header row) */
    self.split = function (avail) {
      if (!self.repeatRows || self.rows.length <= self.repeatRows + 1) return null;
      self.wrap(); var used = 0, n = 0;
      for (var r = 0; r < self.rows.length; r++) { if (used + self.rh[r] > avail + 1e-6) break; used += self.rh[r]; n = r + 1; }
      if (n <= self.repeatRows) return null;
      var head = self.rows.slice(0, self.repeatRows);
      var a = Table(self.rows.slice(0, n), self.cw, self.cmds, opts), b = Table(head.concat(self.rows.slice(n)), self.cw, self.cmds, opts);
      b.rbOffset = (n - self.repeatRows) % 2;
      return [a, b];
    };
    return self;
  }
  function KeepTogether(list) { return { keep: list }; }

  /* ---------- building blocks of the page (as the reference) ---------- */
  function companyName(co) { return co.trading_name || co.legal_name || ''; }
  function companyLines(co) {
    var name = companyName(co), legal = co.legal_name || '', lines = [];
    if (legal && legal !== name) lines.push(legal);
    if (co.registration_no) lines.push('Company Reg. No.: ' + co.registration_no);
    if (co.tax_id) lines.push('SST no.: ' + co.tax_id);
    if (co.address) lines.push(clip(co.address));
    if (co.phone) lines.push('Tel: ' + co.phone);
    if (co.email) lines.push(co.email);
    if (co.website) lines.push(co.website);
    return lines;
  }
  function footerSub(co) {
    var addr = txt(co.address).split('\n').map(function (l) { return l.split(/\s+/).filter(Boolean).join(' ').replace(/[,;]+$/, ''); }).filter(Boolean).join(', ').slice(0, FOOTER_ADDRESS_CHARS).replace(/\s+$/, '');
    var email = txt(co.email).split(/\s+/).filter(Boolean).join(' ');
    return [addr, email].filter(Boolean).join('  |  ');
  }
  function operatorStatement(co, brandName) {
    var legal = oneLine(co.legal_name, 80); if (!legal) return '';
    var reg = oneLine(co.registration_no, 60), trading = oneLine(co.trading_name, 50) || brandName;
    var who = reg ? legal + ' (Company Registration No. ' + reg + ')' : legal;
    return brandName + ' is operated by ' + who + ', a company duly incorporated and lawfully operating in Malaysia, trading under the brand name ' + trading + '.';
  }
  function receiptStatement(co, brandName) {
    var legal = oneLine(co.legal_name, 80); if (!legal) return '';
    var reg = oneLine(co.registration_no, 60), trading = oneLine(co.trading_name, 50) || brandName;
    var who = reg ? legal + ' (' + reg + ')' : legal;
    return trading + ' is operated by ' + who + ', a company duly incorporated and lawfully operating in Malaysia, trading under the brand name ' + trading + '.';
  }
  function meta(st, lab, val) { return Para([{ t: lab, c: MUTED }, { t: '\u00a0\u00a0' + txt(val).trim() }], st.meta); }
  function voidCard(st, doc) {
    var when = doc.voided_at ? ' on ' + fmtDate(doc.voided_at) : '', reason = doc.void_reason ? ': ' + doc.void_reason : '';
    return accentCard([Para([{ t: 'VOID', b: true }, { t: '\u00a0\u00a0' + txt('This document was voided' + when + reason + '. It is no longer valid.').trim() }], st['void'])], CONTENT_W, { bar: RED_DEEP, fill: RED_TINT, padY: 2.5 * mm });
  }
  function receiptHeader(story, st, d, brand) {
    var logo = Img(brand.logo, RECEIPT_LOGO_BOX[0], RECEIPT_LOGO_BOX[1]);
    var right = [SpacedText('PAYMENT RECEIPT', TITLE_FONT, RECEIPT_TITLE_SIZE, BLACK, TITLE_SPACE, 'R'), gap(1 * mm), Bar(20 * mm, 1.6, RED, 'R'), gap(1.8 * mm),
      Para(txt(d.number).trim(), st.number), meta(st, 'Date:', fmtLongDate(d.issued_at))];
    if (d.booking_ref) right.push(meta(st, 'Booking ID:', d.booking_ref));
    story.push(Table([[logo ? [logo] : '', right]], [CONTENT_W - RECEIPT_TITLE_W, RECEIPT_TITLE_W], [
      ['VALIGN', [0, 0], [-1, -1], 'TOP'], ['ALIGN', [1, 0], [1, 0], 'RIGHT'], ['LEFTPADDING', [0, 0], [-1, -1], 0], ['RIGHTPADDING', [0, 0], [-1, -1], 0],
      ['TOPPADDING', [0, 0], [0, 0], RECEIPT_LOGO_DROP], ['TOPPADDING', [1, 0], [1, 0], 0], ['BOTTOMPADDING', [0, 0], [-1, -1], 0]]));
    story.push(gap(3.5 * mm));
    if (d.voided) { story.push(voidCard(st, d)); story.push(gap(4 * mm)); }
  }
  function header(story, st, d, brand) {
    var own = Img(brand.ownLogo, OWN_LOGO_BOX[0], OWN_LOGO_BOX[1]), mark = Img(brand.logo, BRAND_LOGO_BOX[0], BRAND_LOGO_BOX[1]);
    var right = (mark ? [mark, gap(1.5 * mm)] : []).concat([SpacedText('INVOICE', TITLE_FONT, TITLE_SIZE, BLACK, TITLE_SPACE, 'R'), gap(1.4 * mm), Bar(20 * mm, 1.6, RED, 'R'), gap(2.2 * mm),
      Para(txt(d.number).trim(), st.number), meta(st, 'Date', fmtDate(d.issued_at))]);
    if (d.booking_ref) right.push(meta(st, 'Booking ID', d.booking_ref));
    story.push(Table([[own ? [own] : '', right]], [CONTENT_W - TITLE_W, TITLE_W], [
      ['VALIGN', [0, 0], [-1, -1], 'TOP'], ['ALIGN', [1, 0], [1, 0], 'RIGHT'], ['LEFTPADDING', [0, 0], [-1, -1], 0], ['RIGHTPADDING', [0, 0], [-1, -1], 0],
      ['TOPPADDING', [0, 0], [-1, -1], 0], ['BOTTOMPADDING', [0, 0], [-1, -1], 0]]));
    story.push(gap(4.5 * mm));
    if (d.voided) { story.push(voidCard(st, d)); story.push(gap(5 * mm)); }
  }
  function partyBlock(st, lab, lines) {
    var items = [label(lab), gap(1.8 * mm)];
    lines.forEach(function (l, i) { items.push(Para(clip(l), i === 0 ? st.bold : st.body)); });
    return items;
  }
  function parties(st, fromLines, toLabel, toLines) {
    return Table([[partyBlock(st, 'FROM', fromLines), partyBlock(st, toLabel, toLines)]], [CONTENT_W * .5, CONTENT_W * .5], [
      ['VALIGN', [0, 0], [-1, -1], 'TOP'], ['LEFTPADDING', [0, 0], [0, 0], 0], ['RIGHTPADDING', [0, 0], [0, 0], 6 * mm], ['LEFTPADDING', [1, 0], [1, 0], 7 * mm],
      ['RIGHTPADDING', [1, 0], [1, 0], 0], ['TOPPADDING', [0, 0], [-1, -1], 0], ['BOTTOMPADDING', [0, 0], [-1, -1], 0], ['LINEBEFORE', [1, 0], [1, 0], .6, RULE]]);
  }
  function posInt(v) { var n = parseInt(v, 10); return n > 0 ? n : null; }
  function carCells(name, plate, details) {
    details = details && typeof details === 'object' ? details : {};
    var make = oneLine(details.make, 40), model = oneLine(details.model, 40), year = posInt(details.year), cap = posInt(details.engine_capacity_cc);
    var cells = make || model ? [['Make', make], ['Model', model]] : [['Vehicle', oneLine(name, 60)]];
    cells = cells.concat([['Year', year ? String(year) : ''], ['Engine capacity', cap ? cap.toLocaleString('en-US') + ' cc' : ''], ['Colour', oneLine(details.colour, 30)], ['Plate number', oneLine(plate, 30)]]);
    return cells.filter(function (c) { return c[1]; });
  }
  function cellSizes(lab, val) {
    var lw = sw(lab, REGULAR, 7.5), whole = Math.max(lw, sw(val, BOLD, 9.5)) + CAR_GAP + 1;
    if (WRAPPING_CELLS.indexOf(lab) < 0) return [whole, whole];
    var word = Math.max.apply(null, [0].concat(val.split(/\s+/).filter(Boolean).map(function (p) { return sw(p, BOLD, 9.5); })));
    return [whole, Math.max(lw, word) + CAR_GAP + 1];
  }
  function fitColumns(sizes, avail) {
    var widest = sizes.reduce(function (a, s) { return a + s[0]; }, 0);
    if (widest <= avail) { var extra = (avail - widest) / sizes.length; return sizes.map(function (s) { return s[0] + extra; }); }
    var give = sizes.map(function (s) { return s[0] - s[1]; }), tg = give.reduce(function (a, b) { return a + b; }, 0), short = widest - avail;
    if (short > tg) return null;
    return sizes.map(function (s, i) { return s[0] - short * give[i] / tg; });
  }
  function carLayout(cells, avail) {
    var sizes = cells.map(function (c) { return cellSizes(c[0], c[1]); }), widths = fitColumns(sizes, avail);
    if (widths) return [[cells], widths];
    var half = Math.ceil(cells.length / 2), rows = [cells.slice(0, half), cells.slice(half)].filter(function (r) { return r.length; }), cols = [];
    for (var col = 0; col < half; col++) { var a = 0, b = 0; for (var i = col; i < cells.length; i += half) { a = Math.max(a, sizes[i][0]); b = Math.max(b, sizes[i][1]); } cols.push([a, b]); }
    widths = fitColumns(cols, avail);
    if (!widths) { var tot = cols.reduce(function (s, c) { return s + c[0]; }, 0); widths = cols.map(function (c) { return c[0] * avail / tot; }); }
    return [rows, widths];
  }
  function dateWidths(widths, dates, avail, oneEach) {
    var need = dates.map(function (d) { return cellSizes(d[0], d[1])[0]; }), first;
    if (widths.length < 2) first = avail / 2; else first = widths.slice(0, oneEach ? 1 : Math.ceil(widths.length / 2)).reduce(function (a, b) { return a + b; }, 0);
    first = Math.max(first, need[0]);
    if (dates.length === 1) return [first];
    return [first, Math.max(avail - first, need[1])];
  }
  function cellRow(st, cells, widths) {
    return Table([cells.map(function (c) { return [Para(c[0], st.car_label), gap(.9 * mm), Para(txt(c[1]).trim(), st.car_value)]; })], widths, [
      ['VALIGN', [0, 0], [-1, -1], 'TOP'], ['LEFTPADDING', [0, 0], [-1, -1], 0], ['RIGHTPADDING', [0, 0], [-1, -1], CAR_GAP], ['TOPPADDING', [0, 0], [-1, -1], 0], ['BOTTOMPADDING', [0, 0], [-1, -1], 0]], { hAlign: 'L' });
  }
  function carBlock(st, d) {
    var cells = carCells(d.car_name, d.car_plate, d.car_details), dates = [];
    [['Pick-up', d.rental_start], ['Return', d.rental_end]].forEach(function (x) { if (x[1]) dates.push([x[0], fmtDateTime(x[1])]); });
    if (!cells.length && !dates.length) return null;
    var avail = CONTENT_W - CAR_PAD_X[0] - CAR_PAD_X[1], lay = cells.length ? carLayout(cells, avail) : [[], []], rows = lay[0], widths = lay[1];
    var content = [label('CAR'), gap(1.8 * mm)];
    rows.forEach(function (row, i) { if (i) content.push(gap(2.2 * mm)); content.push(cellRow(st, row, widths.slice(0, row.length))); });
    if (dates.length) {
      if (cells.length) content.push(gap(1.8 * mm), Bar(avail, .5, RULE), gap(1.8 * mm));
      content.push(cellRow(st, dates, dateWidths(widths, dates, avail, rows.length > 1)));
    }
    return Table([[content]], [CONTENT_W], [['BACKGROUND', [0, 0], [-1, -1], TINT], ['LINEABOVE', [0, 0], [-1, 0], 1.2, RED], ['VALIGN', [0, 0], [-1, -1], 'TOP'],
      ['LEFTPADDING', [0, 0], [-1, -1], CAR_PAD_X[0]], ['RIGHTPADDING', [0, 0], [-1, -1], CAR_PAD_X[1]], ['TOPPADDING', [0, 0], [-1, -1], pad(2.4 * mm)], ['BOTTOMPADDING', [0, 0], [-1, -1], pad(2.6 * mm)]]);
  }
  function customerLines(name, address, phone, email) {
    var l = [name || '-']; if (address) l.push(address); if (phone) l.push('Tel: ' + phone); if (email) l.push(email); return l;
  }
  function fromLines(co) { return [companyName(co) || 'Company name not set'].concat(companyLines(co)); }
  function itemsTable(rows, widths) {
    var cmds = [['BACKGROUND', [0, 0], [-1, 0], BAND], ['LINEBELOW', [0, -1], [-1, -1], 1, BAND], ['VALIGN', [0, 0], [-1, -1], 'TOP'], ['TOPPADDING', [0, 0], [-1, -1], pad(4)],
      ['BOTTOMPADDING', [0, 0], [-1, -1], pad(4)], ['LEFTPADDING', [0, 0], [-1, -1], 6], ['RIGHTPADDING', [0, 0], [-1, -1], 6]];
    if (rows.length > 2) cmds.push(['ROWBACKGROUNDS', [0, 1], [-1, -1], [WHITE, TINT]]);
    return Table(rows, widths, cmds, { repeatRows: 1 });
  }
  function accentCard(content, width, o) {
    var bw = o.barW || 1.2 * mm, padX = o.padX || 4 * mm, padY = o.padY == null ? 3.5 * mm : o.padY;
    return Table([['', content]], [bw, width - bw], [['BACKGROUND', [0, 0], [0, 0], o.bar], ['BACKGROUND', [1, 0], [1, 0], o.fill], ['VALIGN', [0, 0], [-1, -1], 'TOP'],
      ['LEFTPADDING', [0, 0], [0, 0], 0], ['RIGHTPADDING', [0, 0], [0, 0], 0], ['LEFTPADDING', [1, 0], [1, 0], padX], ['RIGHTPADDING', [1, 0], [1, 0], padX - 1 * mm],
      ['TOPPADDING', [0, 0], [-1, -1], padY], ['BOTTOMPADDING', [0, 0], [-1, -1], padY]]);
  }
  function paymentCard(co, st, width) {
    var pairs = [];
    if (co.bank_name) pairs.push(['Bank', Para(clip(co.bank_name, 2, 80), st.kv_value)]);
    if (co.bank_account_name) pairs.push(['Account name', Para(clip(co.bank_account_name, 2, 80), st.kv_value)]);
    if (co.bank_account_no) pairs.push(['Account no.', Para(clip(co.bank_account_no, 1, 60), st.account)]);
    var note = clip(co.payment_note, 6, 400);
    if (!pairs.length && !note) return null;
    var inner = width - 1.2 * mm - 4 * mm - 3 * mm, items = [label('PAYMENT DETAILS'), gap(1.8 * mm)];
    if (pairs.length) items.push(Table(pairs.map(function (p) { return [Para(p[0], st.kv_key), p[1]]; }), [KEY_W, inner - KEY_W], [['VALIGN', [0, 0], [-1, -1], 'MIDDLE'],
      ['LEFTPADDING', [0, 0], [-1, -1], 0], ['RIGHTPADDING', [0, 0], [-1, -1], 0], ['TOPPADDING', [0, 0], [-1, -1], pad(1.5)], ['BOTTOMPADDING', [0, 0], [-1, -1], pad(1.5)]]));
    if (note) { items.push(gap(2 * mm)); items.push(Para(note, st.note)); }
    return accentCard(items, width, { bar: RED, fill: TINT, padY: pad(3 * mm) });
  }
  function statementPara(statement, st) {
    var build = function (t, size) { var s = {}; for (var k in st.statement) s[k] = st.statement[k]; s.size = size; s.leading = size + 3; var p = Para(t, s); p.wrap(CONTENT_W); return p; };
    var sizes = [7.5, 7, 6.5];
    for (var i = 0; i < sizes.length; i++) { var p = build(statement, sizes[i]); if (p.lines.length <= STATEMENT_LINES) return p; }
    var lo = 0, hi = statement.length;
    while (lo < hi) { var mid = Math.floor((lo + hi + 1) / 2); if (build(statement.slice(0, mid).replace(/\s+$/, '') + '...', 6.5).lines.length <= STATEMENT_LINES) lo = mid; else hi = mid - 1; }
    return build(statement.slice(0, lo).replace(/\s+$/, '') + '...', 6.5);
  }
  function footerText(text, st, kind, statement) {
    var out = [gap(4 * mm), Bar(CONTENT_W, .6, RED), gap(2.5 * mm)];
    if (String(text || '').trim()) out.push(Para(txt(text).trim(), st.thanks));
    if (statement) out.push(gap(1 * mm), statementPara(statement, st), gap(1.3 * mm));
    out.push(Para('This is a computer-generated ' + kind + '. No signature is required.', st.fine));
    return [KeepTogether(out)];
  }
  function oneLineStyle(s, text, width, smallest) {
    smallest = smallest || 5.5;
    var nat = sw(text, s.font, s.size); if (nat <= width) return s;
    var size = Math.max(smallest, s.size * width / nat), o = {}; for (var k in s) o[k] = s[k];
    o.size = size; o.leading = Math.max(size * 1.3, s.leading * .8); return o;
  }
  function paymentsSection(st, payments, totalPayable) {
    var paid = payments.reduce(function (a, p) { return a + money(p.amount); }, 0); paid = money(paid);
    var due = Math.max(money(totalPayable - paid), 0), over = Math.max(money(paid - totalPayable), 0);
    var out = [gap(5 * mm), label('PAYMENTS RECEIVED'), gap(1.8 * mm)];
    if (payments.length) {
      var rows = [[Para('Paid on', st.head), Para('Description', st.head), Para('Method', st.head), Para('Reference', st.head), Para('Amount (RM)', st.head_right)]];
      var widths = [24 * mm, CONTENT_W - 134 * mm, 28 * mm, 54 * mm, 28 * mm];
      payments.forEach(function (p) {
        var ref = txt(p.reference || '-').trim() || '-';
        rows.push([Para(fmtDate(p.paid_at), st.cell), Para(txt(p.description).trim(), st.cell), Para(txt(p.method).trim(), st.cell), Para(ref, oneLineStyle(st.cell, p.reference || '-', widths[3] - 12)), Para(fmtMoney(p.amount), st.cell_right)]);
      });
      var t = itemsTable(rows, widths); t.setStyle([['TOPPADDING', [0, 1], [-1, -1], pad(2.5)], ['BOTTOMPADDING', [0, 1], [-1, -1], pad(2.5)]]);
      out.push(t);
    } else out.push(Para('No payment has been received yet.', st.body));
    out.push(gap(2 * mm));
    var sum = [[Para('Total paid', st.total_label), Para('RM ' + fmtMoney(paid), st.total)]];
    if (over > 0) sum.push([Para('Overpaid', st.grand_label), Para('RM ' + fmtMoney(over), st.grand)]);
    else if (due > 0) sum.push([Para('Balance due', st.grand_label), Para('RM ' + fmtMoney(due), st.grand)]);
    else sum.push([Para('Balance due', st.grand_label), Para('Paid in full', st.grand)]);
    out.push(KeepTogether([Table(sum, [60 * mm, 32 * mm], [['VALIGN', [0, 0], [-1, -1], 'MIDDLE'], ['BACKGROUND', [0, -1], [-1, -1], RED], ['TOPPADDING', [0, 0], [-1, -1], pad(4)],
      ['BOTTOMPADDING', [0, 0], [-1, -1], pad(4)], ['LEFTPADDING', [0, 0], [-1, -1], 6], ['RIGHTPADDING', [0, 0], [-1, -1], 6]], { hAlign: 'R' })]));
    return out;
  }

  /* ---------- page building (BaseDocTemplate + NumberedCanvas) ---------- */
  function build(story, number, co, isVoid) {
    var top = TOP_BAND + RED_LINE + 6 * mm, bottom = 19.5 * mm, frameTop = PAGE_H - top, pages = [], y;
    var newPage = function () { OPS = []; pages.push(OPS); decor(); y = frameTop; };
    var atTop = function () { return Math.abs(y - frameTop) < 1e-6; };
    var place = function (f) {
      var wh = f.wrap(CONTENT_W, y - bottom), w = wh[0], h = wh[1];
      if (y - h < bottom - 1e-6 && !atTop()) {
        if (f.split) { var parts = f.split(y - bottom); if (parts) { place(parts[0]); newPage(); place(parts[1]); return; } }
        newPage(); wh = f.wrap(CONTENT_W, y - bottom); w = wh[0]; h = wh[1];
        if (f.spacer) return;
      }
      var x = MARGIN_X + (f.hAlign === 'R' ? CONTENT_W - w : f.hAlign === 'C' ? (CONTENT_W - w) / 2 : 0);
      y -= h; f.draw(x, y);
    };
    var flow = function (list) {
      list.forEach(function (f) {
        if (f.keep) {
          var h = f.keep.reduce(function (a, g) { return a + g.wrap(CONTENT_W, y - bottom)[1]; }, 0);
          if (y - h < bottom - 1e-6 && !atTop() && h <= frameTop - bottom) newPage();
          flow(f.keep); return;
        }
        place(f);
      });
    };
    newPage(); flow(story);
    /* the VOID mark over the content, then the footer on every page */
    if (isVoid) pages.forEach(function (pg) { pg.push({ k: 'void', c: RED_DEEP, f: BOLD }); });
    var name = companyName(co), left = txt(name ? name + '  |  ' + number : number), sub = footerSub(co);
    pages.forEach(function (pg, i) {
      OPS = pg;
      op({ k: 'line', x1: MARGIN_X, y1: 15 * mm, x2: PAGE_W - MARGIN_X, y2: 15 * mm, lw: .7, c: RED });
      op({ k: 'text', s: fit(left, BOLD, 7.5, CONTENT_W - 30 * mm), x: MARGIN_X, y: 11 * mm, f: BOLD, size: 7.5, c: BLACK });
      var pt = 'Page ' + (i + 1) + ' of ' + pages.length;
      op({ k: 'text', s: pt, x: PAGE_W - MARGIN_X - sw(pt, REGULAR, 7.5), y: 11 * mm, f: REGULAR, size: 7.5, c: BLACK });
      if (sub) op({ k: 'text', s: fit(sub, REGULAR, 7, CONTENT_W), x: MARGIN_X, y: 7.4 * mm, f: REGULAR, size: 7, c: MUTED });
    });
    return pages;
  }
  function decor() {
    op({ k: 'rect', x: 0, y: PAGE_H - TOP_BAND, w: PAGE_W, h: TOP_BAND, fill: BAND });
    op({ k: 'rect', x: 0, y: PAGE_H - TOP_BAND - RED_LINE, w: PAGE_W, h: RED_LINE, fill: RED });
    op({ k: 'rect', x: 0, y: 0, w: PAGE_W, h: 3.2 * mm, fill: BAND });
  }

  /* ---------- the two documents ---------- */
  function renderInvoice(inp) {
    var d = inp.doc, co = inp.company || {}, brand = inp.brand || {}, st = styles(), story = [];
    header(story, st, d, brand);
    story.push(parties(st, fromLines(co), 'BILL TO', customerLines(d.customer_name, d.customer_address, d.customer_phone, d.customer_email)));
    story.push(gap(4.5 * mm));
    var car = carBlock(st, d); if (car) { story.push(car); story.push(gap(4.5 * mm)); }
    var rows = [[Para('Description', st.head), Para('Qty', st.head_right), Para('Unit price (RM)', st.head_right), Para('Amount (RM)', st.head_right)]];
    (d.lines || []).forEach(function (l) { rows.push([Para(txt(l.description).trim(), st.cell), Para(fmtQty(l.qty), st.cell_right), Para(fmtMoney(l.unit), st.cell_right), Para(fmtMoney(l.amount), st.cell_right)]); });
    story.push(itemsTable(rows, [CONTENT_W - 78 * mm, 14 * mm, 30 * mm, 34 * mm]));
    story.push(gap(3 * mm));
    var totalsW = 92 * mm, labelW = 60 * mm, totals = [[Para('Subtotal', st.total_label), Para('RM ' + fmtMoney(d.subtotal), st.total)]];
    var taxed = +d.tax_amount > 0;
    if (taxed) totals.push([Para(txt((d.tax_name || 'Tax') + ' (' + fmtQty(d.tax_rate) + '%)').trim(), st.total_label), Para('RM ' + fmtMoney(d.tax_amount), st.total)]);
    totals.push([Para('Total charges', st.charges_label), Para('RM ' + fmtMoney(d.total_charges), st.charges)]);
    var ci = totals.length - 1;
    totals.push([Para('Security deposit (refundable)', st.total_label), Para('RM ' + fmtMoney(d.deposit_amount), st.total)]);
    totals.push([Para('Total (charges + deposit)', st.grand_label), Para('RM ' + fmtMoney(d.total_payable), st.grand)]);
    var block = Table(totals, [labelW, totalsW - labelW], [['VALIGN', [0, 0], [-1, -1], 'MIDDLE'], ['BACKGROUND', [0, ci], [-1, ci], RED_TINT], ['LINEABOVE', [0, ci], [-1, ci], 1.2, RED],
      ['BACKGROUND', [0, -1], [-1, -1], RED], ['TOPPADDING', [0, 0], [-1, -1], pad(4)], ['BOTTOMPADDING', [0, 0], [-1, -1], pad(4)], ['LEFTPADDING', [0, 0], [-1, -1], 6], ['RIGHTPADDING', [0, 0], [-1, -1], 6]]);
    var right = [block, gap(1.8 * mm), Para(taxed ? 'Amounts are exclusive of any taxes other than the SST shown above.' : 'All amounts are exclusive of SST and other applicable taxes.', st.tax_note),
      Para('Deposit is refundable and is not a rental charge.', st.note_right)];
    var card = paymentCard(co, st, CONTENT_W - totalsW - 6 * mm);
    story.push(Table([[card ? [card] : '', right]], [CONTENT_W - totalsW, totalsW], [['VALIGN', [0, 0], [-1, -1], 'TOP'], ['LEFTPADDING', [0, 0], [-1, -1], 0], ['RIGHTPADDING', [0, 0], [0, 0], 6 * mm],
      ['RIGHTPADDING', [1, 0], [1, 0], 0], ['TOPPADDING', [0, 0], [-1, -1], 0], ['BOTTOMPADDING', [0, 0], [-1, -1], 0]]));
    if (d.payments) story = story.concat(paymentsSection(st, d.payments, d.total_payable));
    if (String(d.notes || '').trim()) { story.push(gap(4 * mm)); story.push(KeepTogether([label('NOTES'), gap(1.8 * mm), Para(txt(d.notes).trim(), st.body)])); }
    story = story.concat(footerText(d.footer, st, 'invoice', operatorStatement(co, brand.name || companyName(co))));
    return build(story, d.number, co, !!d.voided);
  }
  function renderReceipt(inp) {
    var d = inp.doc, co = inp.company || {}, brand = inp.brand || {}, st = styles(), story = [];
    receiptHeader(story, st, d, brand);
    story.push(parties(st, fromLines(co), 'RECEIVED FROM', customerLines(d.customer_name, '', d.customer_phone, d.customer_email)));
    story.push(gap(3.5 * mm));
    var car = carBlock(st, d); if (car) { story.push(car); story.push(gap(3.5 * mm)); }
    var rows = [[Para('Sl.', st.head), Para('Description', st.head), Para('Method', st.head), Para('Paid on', st.head), Para('Reference', st.head), Para('Amount (RM)', st.head_right)]];
    var lines = d.lines && d.lines.length ? d.lines : [d];
    lines.forEach(function (l, i) {
      rows.push([Para((i + 1) + '.', st.cell), Para(txt(l.description).trim(), st.cell), Para(txt(l.method).trim(), st.cell), Para(fmtDateTime(l.paid_at), st.cell), Para(txt(l.reference || '-').trim() || '-', st.cell), Para(fmtMoney(l.amount), st.cell_right)]);
    });
    story.push(itemsTable(rows, [10 * mm, CONTENT_W - 136 * mm, 29 * mm, 41 * mm, 28 * mm, 28 * mm]));
    story.push(gap(5 * mm));
    story.push(KeepTogether([accentCard([Para('AMOUNT RECEIVED', st.amount_label), gap(.8 * mm), Para('RM ' + fmtMoney(d.amount), st.amount), gap(1 * mm), Para(amountInWords(d.amount), st.words)],
      CONTENT_W, { bar: RED, fill: BAND, barW: 2 * mm, padX: 6 * mm, padY: 4 * mm })]));
    story = story.concat(footerText(d.footer, st, 'receipt', receiptStatement(co, brand.name || companyName(co))));
    return build(story, d.number, co, !!d.voided);
  }
  function layout(inp) {
    palette(inp.brand);
    var pages;
    if (inp.kind === 'receipt') { useFamily(SERIF); SQ = SQUEEZE_STEPS[0]; try { pages = renderReceipt(inp); } finally { useFamily(VERA); } }
    else {
      useFamily(VERA);
      for (var i = 0; i < SQUEEZE_STEPS.length; i++) { SQ = SQUEEZE_STEPS[i]; pages = renderInvoice(inp); if (pages.length <= 1) break; }
      SQ = SQUEEZE_STEPS[0];
    }
    return { pages: pages, w: PAGE_W, h: PAGE_H };
  }

  /* ---------- output: PDF (jsPDF) ---------- */
  var FONT_FILES = { 'Vera': 'Vera', 'Vera-Bold': 'Vera-Bold', 'Vera-Italic': 'Vera-Italic', 'Serif': 'Serif', 'Serif-Bold': 'Serif-Bold', 'Serif-Italic': 'Serif-Italic' };
  function pdf(inp, JsPDF, fonts) {
    var L = layout(inp), doc = new JsPDF({ unit: 'pt', format: [PAGE_W, PAGE_H], compress: true, putOnlyUsedFonts: true });
    Object.keys(FONT_FILES).forEach(function (f) { if (fonts && fonts[f]) { doc.addFileToVFS(f + '.ttf', fonts[f]); doc.addFont(f + '.ttf', f, 'normal', 'Identity-H'); } });
    var title = (inp.kind === 'receipt' ? 'Payment receipt ' : 'Invoice ') + (inp.doc.number || '');
    doc.setProperties({ title: title, subject: inp.kind === 'receipt' ? 'Payment receipt' : 'Invoice', author: companyName(inp.company || {}), creator: (inp.brand && inp.brand.name) || 'Orbique FMS' });
    var col = function (c) { var a = rgb(c); return a; };
    L.pages.forEach(function (ops, i) {
      if (i) doc.addPage([PAGE_W, PAGE_H]);
      ops.forEach(function (o) {
        if (o.k === 'rect') { var f = col(o.fill); doc.setFillColor(f[0], f[1], f[2]); doc.rect(o.x, PAGE_H - o.y - o.h, o.w, o.h, 'F'); }
        else if (o.k === 'line') { var c = col(o.c); doc.setDrawColor(c[0], c[1], c[2]); doc.setLineWidth(o.lw); doc.line(o.x1, PAGE_H - o.y1, o.x2, PAGE_H - o.y2); }
        else if (o.k === 'text') {
          var t = col(o.c); doc.setTextColor(t[0], t[1], t[2]);
          if (o.f === 'Times-Bold') doc.setFont('times', 'bold'); else doc.setFont(o.f, 'normal');
          doc.setFontSize(o.size);
          doc.text(o.s, o.x, PAGE_H - o.y, o.cs ? { charSpace: o.cs, baseline: 'alphabetic' } : { baseline: 'alphabetic' });
        }
        else if (o.k === 'img') { try { var fmt = /^data:image\/jpe?g/i.test(o.src) ? 'JPEG' : 'PNG'; doc.addImage(o.src, fmt, o.x, PAGE_H - o.y - o.h, o.w, o.h, undefined, 'FAST'); } catch (e) {} }
        else if (o.k === 'void') {
          var v = col(o.c); doc.saveGraphicsState(); if (doc.GState) doc.setGState(new doc.GState({ opacity: .13 })); doc.setTextColor(v[0], v[1], v[2]); doc.setFont(o.f, 'normal'); doc.setFontSize(120);
          var vw = sw('VOID', o.f, 120), a = 42 * Math.PI / 180, cx = PAGE_W / 2, cy = PAGE_H / 2;
          /* centred on the page, turned 42 degrees: start of the text at (-vw/2, -40) in the turned frame */
          var sx = cx + (-vw / 2) * Math.cos(a) - (-40) * Math.sin(a), sy = cy + (-vw / 2) * Math.sin(a) + (-40) * Math.cos(a);
          doc.text('VOID', sx, PAGE_H - sy, { angle: 42, baseline: 'alphabetic' }); doc.restoreGraphicsState();
        }
      });
    });
    return doc.output('arraybuffer');
  }

  /* ---------- output: SVG (the on-screen preview, the same shapes) ---------- */
  function esc(s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
  var FAMILY = { 'Vera': ['BillVera', 400, 'normal'], 'Vera-Bold': ['BillVera', 700, 'normal'], 'Vera-Italic': ['BillVera', 400, 'italic'], 'Serif': ['BillSerif', 400, 'normal'], 'Serif-Bold': ['BillSerif', 700, 'normal'], 'Serif-Italic': ['BillSerif', 400, 'italic'], 'Times-Bold': ['BillSerif', 700, 'normal'] };
  function fontCss(fonts) {
    return Object.keys(FONT_FILES).map(function (f) { var m = FAMILY[f]; return fonts && fonts[f] ? '@font-face{font-family:' + m[0] + ';font-weight:' + m[1] + ';font-style:' + m[2] + ';src:url(data:font/ttf;base64,' + fonts[f] + ') format("truetype")}' : ''; }).join('');
  }
  function svg(inp, fonts) {
    var L = layout(inp), css = fontCss(fonts);
    return L.pages.map(function (ops) {
      var out = '<svg class="bill-page" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + PAGE_W.toFixed(2) + ' ' + PAGE_H.toFixed(2) + '" width="100%" style="display:block;background:#fff">' + (css ? '<style>' + css + '</style>' : '');
      ops.forEach(function (o) {
        if (o.k === 'rect') out += '<rect x="' + o.x.toFixed(2) + '" y="' + (PAGE_H - o.y - o.h).toFixed(2) + '" width="' + o.w.toFixed(2) + '" height="' + o.h.toFixed(2) + '" fill="' + o.fill + '"/>';
        else if (o.k === 'line') out += '<line x1="' + o.x1.toFixed(2) + '" y1="' + (PAGE_H - o.y1).toFixed(2) + '" x2="' + o.x2.toFixed(2) + '" y2="' + (PAGE_H - o.y2).toFixed(2) + '" stroke="' + o.c + '" stroke-width="' + o.lw + '"/>';
        else if (o.k === 'text') {
          var m = FAMILY[o.f] || FAMILY.Vera, fam = o.f === 'Times-Bold' ? '"Times New Roman",Times,serif' : m[0];
          out += '<text x="' + o.x.toFixed(2) + '" y="' + (PAGE_H - o.y).toFixed(2) + '" font-family=\'' + fam + '\' font-weight="' + m[1] + '" font-style="' + m[2] + '" font-size="' + o.size + '" fill="' + o.c + '"' + (o.cs ? ' letter-spacing="' + o.cs + '"' : '') + ' xml:space="preserve">' + esc(o.s) + '</text>';
        }
        else if (o.k === 'img') out += '<image href="' + esc(o.src) + '" x="' + o.x.toFixed(2) + '" y="' + (PAGE_H - o.y - o.h).toFixed(2) + '" width="' + o.w.toFixed(2) + '" height="' + o.h.toFixed(2) + '" preserveAspectRatio="none"/>';
        else if (o.k === 'void') out += '<g transform="translate(' + (PAGE_W / 2).toFixed(2) + ' ' + (PAGE_H / 2).toFixed(2) + ') rotate(-42)"><text x="0" y="40" text-anchor="middle" font-family="BillVera" font-weight="700" font-size="120" fill="' + o.c + '" fill-opacity=".13">VOID</text></g>';
      });
      return out + '</svg>';
    }).join('');
  }

  /* ---------- from a record (the one shape of every company's invoices and receipts) ---------- */
  function details(v) { if (!v) return {}; if (typeof v === 'object') return v; try { return JSON.parse(v) || {}; } catch (e) { return {}; } }
  function fromRecord(kind, r, ctx) {
    ctx = ctx || {};
    var co = Object.assign({}, r.company || ctx.company || {}), to = r.to || {}, car = r.car || {};
    /* a document keeps the company details it was made with; the phone number is filled in from today's when it has none */
    if (!String(co.phone || '').trim() && ctx.company && ctx.company.phone) co.phone = ctx.company.phone;
    var base = { number: r.no, issued_at: r.at, booking_ref: r.bookingRef || ctx.bookingRef || '', voided: !!r.voided, void_reason: r.voidReason || '', voided_at: r.voidedAt || null,
      customer_name: to.name || '', customer_phone: to.phone || '', customer_email: to.email || '', car_name: car.name || '', car_plate: car.plate || '', car_details: details(car.details),
      rental_start: r.start || null, rental_end: r.end || null, footer: r.footer == null ? (kind === 'invoice' ? ctx.invoiceFooter : ctx.receiptFooter) || '' : r.footer };
    var doc;
    if (kind === 'invoice') {
      var tax = r.tax || {}, sub = r.subtotal != null ? +r.subtotal : (r.lines || []).reduce(function (a, l) { return a + (+l.amt || 0); }, 0);
      doc = Object.assign(base, { customer_address: to.address || '', lines: (r.lines || []).map(function (l) { return { description: l.text || '', qty: l.qty == null ? 1 : l.qty, unit: l.unit == null ? l.amt : l.unit, amount: l.amt }; }),
        subtotal: sub, tax_amount: +tax.amt || 0, tax_name: tax.name || '', tax_rate: +tax.rate || 0, total_charges: r.charges != null ? +r.charges : sub + (+tax.amt || 0),
        deposit_amount: +r.deposit || 0, total_payable: r.payable != null ? +r.payable : (r.charges != null ? +r.charges : sub) + (+r.deposit || 0), notes: r.notes || r.note || '', payments: ctx.payments || null });
    } else {
      doc = Object.assign(base, { amount: +r.amt || 0, lines: (r.lines || []).map(function (l) { return { description: l.description || '', method: l.method || '', paid_at: l.paid_at || l.paidAt || null, reference: l.reference || '', amount: +l.amount || 0 }; }),
        description: r.text || '', method: r.method || '', paid_at: r.paidAt || r.at, reference: r.ref || '' });
    }
    return { kind: kind, company: co, brand: ctx.brand || {}, doc: doc };
  }

  /* ---------- making the records (the reference rules for invoices and receipts) ---------- */
  var DESCR = { 'Security deposit': 'Security deposit (refundable)', 'Rental payment': 'Rental payment', 'Extension payment': 'Extension payment', 'Delivery charge': 'Delivery charge', 'Return charge': 'Return charge', 'Damage coverage': 'Damage coverage' };
  var KIND = { 'Security deposit': 'deposit', 'Rental payment': 'rent', 'Extension payment': 'extension', 'Delivery charge': 'delivery', 'Return charge': 'return', 'Damage coverage': 'coverage' };
  var TOTAL_KINDS = ['Security deposit', 'Rental payment', 'Delivery charge', 'Return charge', 'Damage coverage'];
  /* a time as the company's wall clock with its zone: 2026-12-16T05:47:50+08:00 */
  function myIso(v) { if (window.fmsTz) { var z = fmsTz.iso(v || new Date()); if (z) return z; } var t = my(v || new Date()); if (!t) return null; var d = v instanceof Date ? v : new Date(v), s = isNaN(d) ? 0 : new Date(d.getTime() + 8 * 36e5).getUTCSeconds(); return t.y + '-' + p2(t.mo + 1) + '-' + p2(t.d) + 'T' + p2(t.h) + ':' + p2(t.mi) + ':' + p2(s) + '+08:00'; }
  /* the company details a document keeps, from the company settings (the settings record of the phone app) */
  function snapshot(st) {
    st = st || {}; var bank = st.bank || {};
    return { legal_name: st.legalName || '', trading_name: st.name || '', registration_no: st.regNo || '', tax_id: st.taxId || '', address: String(st.address || '').replace(/\r/g, ''), phone: st.phone || '',
      email: st.email || '', website: st.site || '', bank_name: bank.name || '', bank_account_name: bank.accName || '', bank_account_no: bank.accNo || '', payment_note: st.paymentNote || '' };
  }
  function carSnap(c) { c = c || {}; return { name: ((c.make || '') + ' ' + (c.model || '')).trim(), plate: c.plate || '', details: JSON.stringify({ make: c.make || '', year: +c.year || null, model: String(c.model || '').trim(), colour: String(c.colour || c.color || '').trim(), engine_capacity_cc: +c.cc || null }) }; }
  function custSnap(c) { c = c || {}; return { ic: '', name: String(c.name || '').trim(), email: String(c.email || '').trim(), phone: String(c.phone || '').trim(), address: String(c.address || '').trim() }; }
  /* the booking's one receipt brought in step with its payments (one receipt per booking). x = {id, code, cust, car, start, end, pays: [{id, at, method, ref, note, voided, items: [{kind, amt}]}]} */
  function fillReceipt(r, x, settings) {
    var pays = (x.pays || []).filter(function (p) { return !p.voided; }).sort(function (a, b) { return new Date(a.at) - new Date(b.at); }), lines = [];
    pays.forEach(function (p) { (p.items || []).forEach(function (it) { if (!(+it.amt)) return; lines.push({ kind: KIND[it.kind] || 'other', amount: money(it.amt), method: p.method || '', paid_at: myIso(p.at), position: lines.length, reference: p.ref || '', payment_id: p.id, description: DESCR[it.kind] || it.kind || 'Payment received' }); }); });
    var descr = []; lines.forEach(function (l) { if (descr.indexOf(l.description) < 0) descr.push(l.description); });
    var last = lines[lines.length - 1];
    r.booking = x.id; r.bookingRef = x.code || ''; r.to = custSnap(x.cust); delete r.to.address; r.car = carSnap(x.car); r.start = myIso(x.start); r.end = myIso(x.end);
    r.company = snapshot(settings); r.footer = (settings || {}).receiptFooter || null; r.lines = lines;
    r.text = descr.join(', ').slice(0, 300) || 'Payment received'; r.amt = money(lines.reduce(function (a, l) { return a + l.amount; }, 0));
    r.method = last ? last.method : r.method || ''; r.paidAt = last ? last.paid_at : r.paidAt || null; r.ref = last ? (last.reference || null) : null;
    r.payment = r.payment || (pays[0] && pays[0].id) || null;
    return r;
  }
  function countText(n, w) { var t = String(+(+n).toFixed(2)); return t + ' ' + w + (t === '1' ? '' : 's'); }
  /* an invoice record for a booking. lines = [{text, qty, unit, amt}] made by the app from the booking (the reference wording) */
  function invoiceRecord(inv, x, lines, settings) {
    var st = settings || {}, tax = st.tax || {}, sub = money(lines.reduce(function (a, l) { return a + (+l.amt || 0); }, 0)), rate = tax.on && +tax.rate > 0 ? money(tax.rate) : 0, tAmt = rate ? money(sub * rate / 100) : 0;
    inv.booking = x.id; inv.bookingRef = x.code || ''; inv.to = custSnap(x.cust); inv.car = carSnap(x.car); inv.start = myIso(x.start); inv.end = myIso(x.end);
    inv.lines = lines.map(function (l) { return { amt: money(l.amt), qty: l.qty == null ? 1 : +l.qty, text: l.text, unit: money(l.unit == null ? l.amt : l.unit) }; });
    inv.subtotal = sub; inv.tax = { amt: tAmt, name: rate ? tax.name || 'Tax' : '', rate: rate }; inv.charges = money(sub + tAmt); inv.deposit = money(x.deposit || 0); inv.payable = money(inv.charges + inv.deposit);
    inv.company = snapshot(st); inv.footer = st.invoiceFooter || null; inv.status = inv.voided ? 'void' : 'issued';
    return inv;
  }
  /* what an invoice lists as received: the booking's live payments for the deposit, rent, delivery, return and damage cover */
  function invoicePayments(pays) {
    var out = [];
    (pays || []).filter(function (p) { return !p.voided; }).sort(function (a, b) { return new Date(a.at) - new Date(b.at); }).forEach(function (p) {
      (p.items || []).forEach(function (it) { if (TOTAL_KINDS.indexOf(it.kind) >= 0 && +it.amt) out.push({ description: DESCR[it.kind], method: p.method || '', paid_at: p.at, reference: p.ref || '', amount: money(it.amt) }); });
    });
    return out;
  }

  /* ---------- loading what a document needs (fonts, jsPDF, the logo as a picture) ---------- */
  var FONTS = null, JS = null;
  function script(src) { return new Promise(function (res, rej) { var s = document.createElement('script'); s.src = src; s.onload = res; s.onerror = rej; document.head.appendChild(s); }); }
  function loadFonts(base) { if (window.BILL_FONTS) return Promise.resolve(window.BILL_FONTS); if (!FONTS) FONTS = script((base || '/m/js/') + 'bill-fonts.js').then(function () { return window.BILL_FONTS; }, function (e) { FONTS = null; throw e; }); return FONTS; }
  function loadJsPDF(src) { if (window.jspdf) return Promise.resolve(window.jspdf.jsPDF); if (!JS) JS = script(src || '/m/js/vendor/jspdf-2.5.1.umd.min.js').then(function () { return window.jspdf.jsPDF; }, function (e) { JS = null; throw e; }); return JS; }
  var IMG = {};
  /* any picture (a link, a data URL) as a PNG data URL with its size; null when it cannot be read */
  function loadImage(url) {
    if (!url) return Promise.resolve(null);
    if (!IMG[url]) IMG[url] = new Promise(function (res) {
      var draw = function (src, done) {
        var i = new Image(); i.onload = function () {
          try { var w = i.naturalWidth, h = i.naturalHeight, k = Math.min(1, 1600 / Math.max(w, h)), c = document.createElement('canvas'); c.width = Math.round(w * k); c.height = Math.round(h * k); c.getContext('2d').drawImage(i, 0, 0, c.width, c.height); res({ src: c.toDataURL('image/png'), w: c.width, h: c.height }); }
          catch (e) { res(null); } done();
        }; i.onerror = function () { res(null); done(); }; i.src = src;
      };
      if (/^data:/.test(url)) { draw(url, function () {}); return; }
      fetch(url).then(function (r) { if (!r.ok) throw new Error(r.status); return r.blob(); }).then(function (b) { var u = URL.createObjectURL(b); draw(u, function () { URL.revokeObjectURL(u); }); }).catch(function () { delete IMG[url]; res(null); });
    });
    return IMG[url];
  }

  /* the fonts as @font-face rules in the page, once, so on-screen previews (svg(inp) without fonts) use them */
  function installFonts(fonts) {
    if (typeof document === 'undefined' || document.getElementById('bill-fonts-css') || !fonts) return;
    var st = document.createElement('style'); st.id = 'bill-fonts-css'; st.textContent = fontCss(fonts); document.head.appendChild(st);
  }
  /* the company's look on its documents: o = {name, primary, dark, logo, own, url}. logo is the brand logo (Settings > Brand),
     own the company's own uploaded logo printed top left on the invoice when it is a different picture. url(ref) -> Promise<link> */
  function brandFrom(o) {
    var url = o.url || function (x) { return Promise.resolve(x); }, own = o.own && o.own !== o.logo ? o.own : null, logo = o.logo || o.own || null;
    if (logo === o.own) own = null;
    var pic = function (ref) { return ref ? url(ref).then(function (u) { return u ? loadImage(u) : null; }, function () { return null; }) : Promise.resolve(null); };
    return Promise.all([pic(logo), pic(own)]).then(function (r) { return { name: o.name || '', primary: o.primary || '#244060', dark: o.dark || '', logo: r[0], ownLogo: r[1] }; });
  }
  /* everything a document needs before it can be drawn: fonts, jsPDF (only when asked), the logos */
  function ready(brandOpts, wantPdf, base) {
    return Promise.all([loadFonts(base), wantPdf ? loadJsPDF(base ? base + 'vendor/jspdf-2.5.1.umd.min.js' : null) : null, brandFrom(brandOpts)]).then(function (r) { installFonts(r[0]); return { fonts: r[0], jsPDF: r[1], brand: r[2] }; });
  }

  return { layout: layout, installFonts: installFonts, brandFrom: brandFrom, ready: ready, pdf: pdf, svg: svg, fromRecord: fromRecord, snapshot: snapshot, fillReceipt: fillReceipt, invoiceRecord: invoiceRecord, invoicePayments: invoicePayments, countText: countText, myIso: myIso,
    loadFonts: loadFonts, loadJsPDF: loadJsPDF, loadImage: loadImage, DESCR: DESCR, amountInWords: amountInWords, fmtMoney: fmtMoney, fmtDate: fmtDate, fmtDateTime: fmtDateTime, PAGE_W: PAGE_W, PAGE_H: PAGE_H };
})();
if (typeof module !== 'undefined') module.exports = BillDoc;
