/* ---------------- phone numbers: a pasted number loses its spaces and dashes (shared by the phone app and the computer app) ----------------
   "+60 12-345 6789" pasted into any phone, mobile or WhatsApp field becomes "+60123456789". Typing is left alone.
   A field counts as a phone field when it is type="tel" or inputmode="tel", or its name, id, data-f or data-key says
   phone, mobile, whatsapp or wa. No other file is needed. */
(function () {
  var NAME = /(phone|mobile|whatsapp|handphone|^wa$|^tel$|^hp$)/i;
  function isPhone(el) {
    if (!el || el.tagName !== 'INPUT') return false;
    if (el.type === 'tel' || (el.getAttribute('inputmode') || '') === 'tel') return true;
    return ['name', 'id', 'data-f', 'data-key'].some(function (a) { var v = el.getAttribute(a); return v && NAME.test(v); });
  }
  function clean(t) { return String(t || '').replace(/[\s  -​ \-‐-―−]+/g, ''); }
  document.addEventListener('paste', function (e) {
    var el = e.target; if (!isPhone(el) || el.readOnly || el.disabled) return;
    var cd = e.clipboardData || window.clipboardData, t = cd && cd.getData ? cd.getData('text') : null;
    if (t == null) return;
    var c = clean(t); if (c === t) return;
    e.preventDefault();
    var s = el.selectionStart, en = el.selectionEnd, v = el.value;
    if (typeof s !== 'number') { el.value = v + c; }
    else { el.value = v.slice(0, s) + c + v.slice(en); try { el.setSelectionRange(s + c.length, s + c.length); } catch (x) {} }
    el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true }));
  }, true);
  window.FieldFix = { cleanPhone: clean, isPhone: isPhone };
})();
