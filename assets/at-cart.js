/* AT-cart: Reviv cart drawer. Loaded with defer; markup + data live in snippets/AT-cart.liquid. */
(function () {
  'use strict';
  var root = document.getElementById('at-cart');
  var dataEl = document.getElementById('at-cart-data');
  if (!root || !dataEl || window.__atCartReady) return;
  window.__atCartReady = true;

  var D;
  try { D = JSON.parse(dataEl.textContent); } catch (e) { return; }
  var P = D.products || {};
  var body = document.getElementById('at-cart-body');
  var panel = root.querySelector('.at-cart__panel');
  var cart = null, busy = false, isOpen = false, lastFocus = null, codeOpen = false, codeMsg = '';

  /* ---------- product groups ---------- */
  /* India (getreviv.in): guards + RD2 + the EGK membership. No bundles, so no swaps or upgrades. */
  var H = { rd2: 'rd2-revivday-daytime-mouthguard', mem: '1-year-subscription-only' };
  var R3 = ['r3-revivthree-without-support'];
  var R2 = ['reviv-two'];
  var R4 = ['r4-revivfour'];
  var R1 = ['reviv-one-without-support', 're1'];
  var RS1 = ['rs1-reviv-sports-mouthguard'];
  var CONTAINS = {};

  function withSupport(it) { return /with support/i.test(it.variant_title || ''); }
  function kind(it) {
    var h = it.handle;
    if (R3.indexOf(h) > -1) return withSupport(it) ? 'r3s' : 'r3';
    if (R2.indexOf(h) > -1) return withSupport(it) ? 'r2s' : 'r2';
    if (R4.indexOf(h) > -1) return 'r4';
    if (R1.indexOf(h) > -1) return 'r1';
    for (var k in H) if (H[k] === h) return k;
    return h;
  }

  /* Recommendations: per product handle. Shop metafield reviv.cart_recs overrides these. */
  var REC_DEFAULT = {};
  R3.concat(R2, R4, R1, RS1).forEach(function (h) { REC_DEFAULT[h] = [H.rd2, H.mem]; });
  REC_DEFAULT[H.rd2] = [H.mem];
  REC_DEFAULT[H.mem] = [R3[0], R2[0]];
  var REC_FALLBACK = [H.rd2, H.mem];
  var RECS = D.recs && typeof D.recs === 'object' ? D.recs : REC_DEFAULT;

  /* ---------- money ---------- */
  function money(cents) {
    var f = D.moneyFormat || '${{amount}}';
    var n = (cents || 0) / 100;
    function fmt(dec, th, ds) {
      var s = n.toFixed(dec).split('.');
      s[0] = s[0].replace(/\B(?=(\d{3})+(?!\d))/g, th);
      return s.join(ds);
    }
    return f.replace(/\{\{\s*(\w+)\s*\}\}/, function (_, k) {
      if (k === 'amount_no_decimals') return fmt(0, ',', '.');
      if (k === 'amount_with_comma_separator') return fmt(2, '.', ',');
      if (k === 'amount_no_decimals_with_comma_separator') return fmt(0, '.', ',');
      return fmt(2, ',', '.');
    });
  }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function cleanTitle(t) { return String(t || '').replace(/\s*\(Bundle Deal\)\s*/i, '').replace(/\s*\(Revi\w+\)/, ''); }
  function img(u, w) { if (!u) return ''; return u.replace(/(\?|&)width=\d+/, '') + (u.indexOf('?') > -1 ? '&' : '?') + 'width=' + (w || 160); }

  /* ---------- size matching for bundle swaps ---------- */
  function sizeKey(t) {
    t = t || '';
    var s = (t.match(/\b(XL|Large|Medium|Small)\b/i) || [])[1];
    var c = (t.match(/\b(Yellow|Clear|White)\b/i) || [])[1];
    return s && c ? (s + '/' + c).toLowerCase() : '';
  }
  function bundleVariant(handle, key, double) {
    var p = P[handle];
    if (!p || !p.available) return null;
    var vs = p.variants || [];
    if (vs.length === 1) return vs[0].a ? vs[0] : null;
    for (var i = 0; i < vs.length; i++) {
      var v = vs[i]; if (!v.a) continue;
      if (double) {
        var parts = v.t.split(' / ');
        if (parts.length === 2 && sizeKey(parts[0]) === key && sizeKey(parts[1]) === key) return v;
      } else if (sizeKey(v.t) === key) return v;
    }
    return null;
  }
  function defaultVariant(handle) {
    var p = P[handle]; if (!p || !p.available) return null;
    var vs = p.variants || [];
    if (handle === H.repod) { for (var i = 0; i < vs.length; i++) if (/only/i.test(vs[i].t) && vs[i].a) return vs[i]; }
    for (var j = 0; j < vs.length; j++) if (vs[j].a) return vs[j];
    return null;
  }

  /* ---------- offers: bundle swap (no extra cost) or upgrade (add one item) ---------- */
  var SWAPS = [];
  var UPGRADES = [];

  /* units in the cart, one entry per unit, so the same line can feed two "r3" slots */
  function units() {
    var u = [];
    (cart.items || []).forEach(function (it) {
      for (var q = 0; q < it.quantity; q++) u.push({ k: kind(it), it: it });
    });
    return u;
  }
  function take(us, kinds, key) {
    var used = [], pool = us.slice();
    for (var i = 0; i < kinds.length; i++) {
      var idx = -1;
      for (var j = 0; j < pool.length; j++) {
        if (pool[j].k !== kinds[i]) continue;
        var sk = sizeKey(pool[j].it.variant_title);
        if (key && sk && sk !== key) continue;
        idx = j; break;
      }
      if (idx < 0) return null;
      used.push(pool[idx]); pool.splice(idx, 1);
    }
    return used;
  }
  function addonFull(k) {
    if (k === 'r3') return null;
    var v = defaultVariant(H[k]); return v ? { v: v, price: v.p } : null;
  }
  function findOffer() {
    if (D.b2b || !cart || !cart.items.length) return null;
    var us = units();
    var sizes = [];
    us.forEach(function (u) { var k = sizeKey(u.it.variant_title); if (k && sizes.indexOf(k) < 0) sizes.push(k); });
    /* sized bundles need the guard's size; single-variant bundles match with no size */
    function keysFor(rule) { var p = P[rule.to]; return p && p.variants.length > 1 ? sizes : ['']; }
    var i, rule, ks, j, used, sum, bv;
    for (i = 0; i < SWAPS.length; i++) {
      rule = SWAPS[i]; ks = keysFor(rule);
      for (j = 0; j < ks.length; j++) {
        used = take(us, rule.from, ks[j]); if (!used) continue;
        bv = bundleVariant(rule.to, ks[j], rule.double); if (!bv) continue;
        sum = used.reduce(function (s, u) { return s + u.it.final_price; }, 0);
        if (sum - bv.p > 0) return { type: 'swap', rule: rule, used: used, bv: bv, save: sum - bv.p, extra: 0 };
      }
    }
    for (i = 0; i < UPGRADES.length; i++) {
      rule = UPGRADES[i]; ks = keysFor(rule);
      for (j = 0; j < ks.length; j++) {
        used = take(us, rule.from, ks[j]); if (!used) continue;
        bv = bundleVariant(rule.to, ks[j], rule.double); if (!bv) continue;
        sum = used.reduce(function (s, u) { return s + u.it.final_price; }, 0);
        var addFull = rule.add === 'r3' ? used[0].it.final_price : (addonFull(rule.add) || {}).price;
        if (!addFull) continue;
        var extra = bv.p - sum, save = sum + addFull - bv.p;
        if (extra > 0 && save > 0) return { type: 'upgrade', rule: rule, used: used, bv: bv, save: save, extra: extra, full: addFull };
      }
    }
    return null;
  }

  /* ---------- recommendations ---------- */
  function haveKinds() {
    var have = {};
    (cart.items || []).forEach(function (it) {
      var k = kind(it); have[k] = 1; have[it.handle] = 1;
      if (withSupport(it)) { have.mem = 1; have[H.mem] = 1; }
      if (k === 'repod' && /tab/i.test(it.variant_title || '')) { have.tabs = 1; have[H.tabs] = 1; }
      (CONTAINS[it.handle] || []).forEach(function (c) { have[c] = 1; if (H[c]) have[H[c]] = 1; });
    });
    return have;
  }
  function getRecs(offer) {
    var have = haveKinds(), out = [], seen = {};
    if (offer && offer.rule.add && H[offer.rule.add]) seen[H[offer.rule.add]] = 1;
    var lists = (cart.items || []).map(function (it) {
      var l = RECS[it.handle] || REC_DEFAULT[it.handle];
      /* any bundle with an R3 inside gets the R3 suggestions (RD2 first) */
      if (!l && (CONTAINS[it.handle] || []).indexOf('r3') > -1) l = RECS[R3[0]] || REC_DEFAULT[R3[0]];
      return l || [];
    });
    /* round-robin so every product in the cart gets its own suggestion first */
    for (var r = 0; r < 6 && out.length < 3; r++) {
      lists.forEach(function (l) {
        var h = l[r]; if (!h || out.length >= 3 || seen[h] || have[h]) return;
        var v = defaultVariant(h); if (!v) return;
        seen[h] = 1; out.push({ h: h, p: P[h], v: v });
      });
    }
    /* generic list only fills slots the cart's own lists left empty */
    REC_FALLBACK.forEach(function (h) {
      if (out.length >= 3 || seen[h] || have[h]) return;
      var v = defaultVariant(h); if (!v) return;
      seen[h] = 1; out.push({ h: h, p: P[h], v: v });
    });
    return out;
  }

  /* ---------- routine progress (night guard, day guard, cleaner) ---------- */
  function routine() {
    var have = haveKinds();
    var night = have.r3 || have.r3s || have.r2 || have.r2s || have.r4 || have.r1;
    if (!night) return null;
    return [
      { t: 'Night guard', on: true },
      { t: 'Day guard', on: !!have.rd2 },
      { t: 'Cleaner', on: !!have.repod }
    ];
  }

  /* ---------- api ---------- */
  function api(url, payload) {
    var opts = { method: payload ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json', 'Accept': 'application/json', 'X-AT-Cart': '1' } };
    if (payload) opts.body = JSON.stringify(payload);
    return fetch(url, opts).then(function (r) {
      return r.json().then(function (j) { if (!r.ok) throw j; return j; });
    });
  }
  function load() { return api('/cart.js').then(function (c) { cart = c; bubble(); return c; }); }
  function act(fn) {
    if (busy) return Promise.resolve();
    busy = true; root.classList.add('is-busy');
    return Promise.resolve().then(fn).then(load).catch(function (e) {
      toast((e && (e.description || e.message)) || 'Something went wrong. Please try again.');
      return load();
    }).then(function () { busy = false; root.classList.remove('is-busy'); render(); });
  }
  function setQty(key, q) { return api('/cart/change.js', { id: key, quantity: q }); }
  function addVariant(id, tag) { return api('/cart/add.js', { items: [{ id: id, quantity: 1, properties: { _at_cart: tag } }] }); }

  function applyOffer(o) {
    return act(function () {
      return addVariant(o.bv.id, (o.type === 'swap' ? 'swap:' : 'upgrade:') + o.rule.to).then(function () {
        /* remove the units the bundle replaces, one line at a time */
        var dec = {};
        o.used.forEach(function (u) { dec[u.it.key] = (dec[u.it.key] || 0) + 1; });
        var keys = Object.keys(dec);
        return keys.reduce(function (p, k) {
          return p.then(function () {
            var it = cart.items.filter(function (x) { return x.key === k; })[0];
            return setQty(k, Math.max(0, (it ? it.quantity : 1) - dec[k]));
          });
        }, Promise.resolve());
      }).then(function () { toast(o.type === 'swap' ? 'Bundle price applied' : 'Upgraded to ' + cleanTitle(P[o.rule.to].title)); });
    });
  }
  function applyCode(code) {
    codeMsg = '';
    return act(function () {
      var existing = (cart.discount_codes || []).map(function (d) { return d.code; });
      var list = existing.concat([code]).filter(function (v, i, a) { return v && a.indexOf(v) === i; });
      return api('/cart/update.js', { discount: list.join(',') }).then(function (c) {
        var d = (c.discount_codes || []).filter(function (x) { return x.code.toUpperCase() === code.toUpperCase(); })[0];
        if (!d || !d.applicable) {
          var hasBundle = c.items.some(function (it) { return CONTAINS[it.handle] || /bundle/i.test(it.handle); });
          codeMsg = hasBundle ? 'Code ' + code + " can't be used on bundles. Your bundle is already discounted." : 'Code ' + code + " can't be applied to this cart.";
        }
      });
    });
  }
  function removeCode(code) {
    return act(function () {
      var list = (cart.discount_codes || []).map(function (d) { return d.code; }).filter(function (c) { return c !== code; });
      return api('/cart/update.js', { discount: list.join(',') });
    });
  }

  /* ---------- view ---------- */
  function compareOf(it) {
    var p = P[it.handle];
    if (p) { for (var i = 0; i < p.variants.length; i++) if (p.variants[i].id === it.variant_id && p.variants[i].c > it.final_price) return p.variants[i].c; }
    if (it.original_price > it.final_price) return it.original_price;
    return 0;
  }
  function savings() {
    var s = 0;
    (cart.items || []).forEach(function (it) { var c = compareOf(it); if (c) s += (c - it.final_price) * it.quantity; });
    (cart.cart_level_discount_applications || []).forEach(function (d) { s += d.total_allocated_amount || 0; });
    return s;
  }
  var ICON = {
    close: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>',
    check: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>',
    lock: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 018 0v3"/></svg>',
    shield: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3l7 3v5c0 4.5-3 8.3-7 10-4-1.7-7-5.5-7-10V6z"/></svg>',
    truck: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 7h11v9H3zM14 10h4l3 3v3h-7"/><circle cx="7" cy="17.5" r="1.6"/><circle cx="17.5" cy="17.5" r="1.6"/></svg>',
    star: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4l2.4 5 5.4.6-4 3.7 1.1 5.4L12 16l-4.9 2.7 1.1-5.4-4-3.7 5.4-.6z"/></svg>',
    plus: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>',
    minus: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14"/></svg>'
  };

  function render() {
    if (!cart) { body.innerHTML = '<div class="at-cart__loading"><span></span><span></span><span></span></div>'; return; }
    var n = cart.item_count;
    var h = '<header class="at-cart__head"><h2>Your cart' + (n ? ' <span>' + n + '</span>' : '') + '</h2><button type="button" class="at-cart__x" data-at-close aria-label="Close cart">' + ICON.close + '</button></header>';
    if (!n) { body.innerHTML = h + emptyView(); return; }

    /* v3: no routine bar and nothing pinned (Akshay: footer too crowded). Items, then the bundle offer, then recs,
       all inside the scrolling list so Secure checkout sits alone. Recomputed from the cart on every change. */
    var offer = findOffer(), recs = D.b2b ? [] : getRecs(offer);
    h += '<div class="at-cart__scroll">';
    h += '<ul class="at-cart__items">' + cart.items.map(itemView).join('') + '</ul>' + codeView() + (offer ? offerView(offer) : '');
    if (recs.length) {
      h += '<section class="at-cart__recs"><h3>Pairs well with your order</h3>' + recs.map(recView).join('') + '</section>';
    }
    var hv = haveKinds(), wr = hv.r2 || hv.r2s || hv.r3 || hv.r3s || hv.r4;
    h += '<ul class="at-cart__perks"><li>' + ICON.truck + 'Free delivery across India</li>' + (wr ? '<li>' + ICON.shield + '1-year replacement warranty on R2, R3 and R4</li>' : '') + '</ul>';
    if (cart.currency === 'USD' && !D.b2b) {
      var pts = Math.floor(cart.total_price / 100);
      h += '<div class="at-cart__points">' + ICON.star + '<p>You\'ll earn <strong>' + pts + ' points</strong> on this order. 100 points = ' + money(2000) + ' off accessories.</p></div>';
    }
    h += '</div>';
    var save = savings();
    h += '<footer class="at-cart__foot">'
      + '<div class="at-cart__row"><span>Subtotal</span><strong>' + money(cart.total_price) + '</strong></div>'
      + (save > 0 ? '<div class="at-cart__row at-cart__save"><span>You\'re saving</span><span>' + money(save) + '</span></div>' : '')
      + '<form action="/cart" method="post" class="at-cart__cform"><button type="submit" name="checkout" class="at-cart__checkout">' + ICON.lock + '<span>Secure checkout</span></button></form>'
      + '<p class="at-cart__fine">' + 'Shipping and taxes calculated at checkout.</p></footer>';
    body.innerHTML = h;
  }
  function offerView(o) {
    var t = cleanTitle(P[o.rule.to].title);
    if (o.type === 'swap') {
      return '<section class="at-cart__offer is-swap"><div><em>Bundle price available</em><p>Switch to ' + esc(o.rule.label) + ' and save <strong>' + money(o.save) + '</strong>. Same items, lower price.</p></div>'
        + '<button type="button" class="at-cart__cta" data-at-offer>Switch</button></section>';
    }
    var p = P[o.rule.to];
    return '<section class="at-cart__offer"><img src="' + esc(img(p.img, 160)) + '" alt="" width="64" height="64" loading="lazy"><div><em>' + esc(o.rule.head) + '</em>'
      + '<p>' + esc(o.rule.why) + ' Only <strong>+' + money(o.extra) + '</strong> <s>' + money(o.full) + '</s></p><small>Becomes ' + esc(t) + ', you save ' + money(o.save) + '</small></div>'
      + '<button type="button" class="at-cart__cta" data-at-offer>Add</button></section>';
  }
  function itemView(it) {
    var c = compareOf(it);
    var vt = it.variant_title && !/default title/i.test(it.variant_title) ? it.variant_title.replace(/\s*\/\s*\d+$/, '') : '';
    var comps = '';
    if (CONTAINS[it.handle] && P[it.handle]) comps = '<span class="at-cart__tag">Bundle</span>';
    return '<li class="at-cart__item" data-key="' + esc(it.key) + '">'
      + '<a href="' + esc(it.url) + '" class="at-cart__img"><img src="' + esc(img(it.image, 160)) + '" alt="" width="72" height="72" loading="lazy"></a>'
      + '<div class="at-cart__info"><div class="at-cart__name"><a href="' + esc(it.url) + '">' + esc(cleanTitle(it.product_title)) + '</a>' + comps + '</div>'
      + (vt ? '<div class="at-cart__var">' + esc(vt) + '</div>' : '')
      + '<div class="at-cart__ctl"><div class="at-cart__qty"><button type="button" data-at-qty="-1" aria-label="Decrease">' + ICON.minus + '</button><span>' + it.quantity + '</span><button type="button" data-at-qty="1" aria-label="Increase">' + ICON.plus + '</button></div>'
      + '<button type="button" class="at-cart__rm" data-at-rm>Remove</button></div></div>'
      + '<div class="at-cart__price">' + (c ? '<s>' + money(c * it.quantity) + '</s>' : '') + '<strong>' + money(it.final_line_price) + '</strong></div></li>';
  }
  function recView(r) {
    var off = r.v.c > r.v.p ? Math.round((1 - r.v.p / r.v.c) * 100) : 0;
    return '<div class="at-cart__rec"><img src="' + esc(img(r.p.img, 140)) + '" alt="" width="56" height="56" loading="lazy">'
      + '<div><a href="' + esc(r.p.url) + '">' + esc(cleanTitle(r.p.title)) + '</a><p>' + (off ? '<s>' + money(r.v.c) + '</s> ' : '') + '<strong>' + money(r.v.p) + '</strong>' + (off ? ' <span>' + off + '% off</span>' : '') + '</p></div>'
      + '<button type="button" class="at-cart__add" data-at-add="' + r.v.id + '" aria-label="Add ' + esc(cleanTitle(r.p.title)) + '">' + ICON.plus + '<span>Add</span></button></div>';
  }
  function codeView() {
    var codes = (cart.discount_codes || []);
    var applied = codes.map(function (d) {
      return '<span class="at-cart__chip' + (d.applicable ? '' : ' is-bad') + '">' + esc(d.code) + '<button type="button" data-at-uncode="' + esc(d.code) + '" aria-label="Remove code">' + ICON.close + '</button></span>';
    }).join('');
    var hasBundle = cart.items.some(function (it) { return CONTAINS[it.handle] || /bundle/i.test(it.handle); });
    return '<details class="at-cart__code"' + (codeOpen || codeMsg ? ' open' : '') + '><summary>Have a promo code?</summary>'
      + (hasBundle ? '<p class="at-cart__note">Bundle pricing is already applied. Codes can\'t be combined with bundles.</p>' : '')
      + '<form data-at-code><input name="code" autocomplete="off" placeholder="Enter code" aria-label="Promo code"><button type="submit">Apply</button></form>'
      + (codeMsg ? '<p class="at-cart__err">' + esc(codeMsg) + '</p>' : '') + (applied ? '<div class="at-cart__chips">' + applied + '</div>' : '') + '</details>';
  }
  function emptyView() {
    var picks = [R3[0], R2[0], H.rd2].map(function (h) { return P[h]; }).filter(function (p) { return p && p.available; });
    return '<div class="at-cart__empty"><p class="at-cart__empty-t">Your cart is empty</p><p>Start with a guard.</p>'
      + picks.map(function (p) {
        var v = p.variants[0];
        return '<a class="at-cart__pick" href="' + esc(p.url) + '"><img src="' + esc(img(p.img, 140)) + '" alt="" width="56" height="56" loading="lazy"><span>' + esc(cleanTitle(p.title)) + '</span><span class="at-cart__pp">' + (v.c > v.p ? '<s>' + money(v.c) + '</s>' : '') + money(v.p) + '</span></a>';
      }).join('')
      + '<a class="at-cart__checkout" href="/collections/all"><span>Shop now</span></a></div>';
  }

  /* ---------- bubble, toast ---------- */
  function bubble() {
    var b = document.getElementById('cart-icon-bubble'); if (!b || !cart) return;
    var el = b.querySelector('.cart-count-bubble');
    if (!cart.item_count) { if (el) el.remove(); return; }
    if (!el) { el = document.createElement('div'); el.className = 'cart-count-bubble'; b.appendChild(el); }
    el.innerHTML = '<span aria-hidden="true">' + cart.item_count + '</span><span class="visually-hidden">' + cart.item_count + ' items</span>';
  }
  var tt;
  function toast(msg) {
    var t = root.querySelector('.at-cart__toast');
    if (!t) { t = document.createElement('div'); t.className = 'at-cart__toast'; t.setAttribute('role', 'status'); panel.appendChild(t); }
    t.textContent = msg; t.classList.add('is-on'); clearTimeout(tt); tt = setTimeout(function () { t.classList.remove('is-on'); }, 2200);
  }

  /* ---------- open / close ---------- */
  function open() {
    if (isOpen) { load().then(render); return; }
    isOpen = true; lastFocus = document.activeElement;
    root.hidden = false; root.setAttribute('aria-hidden', 'false');
    document.documentElement.classList.add('at-cart-lock');
    document.body.classList.add('xbc-body-overlay'); /* old pages check this to know a side cart opened */
    var n = document.querySelector('cart-notification .cart-notification, #cart-notification'); if (n) n.classList.remove('active');
    render();
    requestAnimationFrame(function () { requestAnimationFrame(function () { root.classList.add('is-open'); panel.focus({ preventScroll: true }); }); });
    load().then(render);
  }
  function close() {
    if (!isOpen) return;
    isOpen = false; root.classList.remove('is-open'); root.setAttribute('aria-hidden', 'true');
    document.documentElement.classList.remove('at-cart-lock');
    document.body.classList.remove('xbc-body-overlay');
    setTimeout(function () { if (!isOpen) root.hidden = true; }, 320);
    if (lastFocus && lastFocus.focus) lastFocus.focus();
  }
  window.ATCart = { open: open, close: close, refresh: function () { return load().then(render); } };

  /* ---------- events ---------- */
  root.addEventListener('click', function (e) {
    var t = e.target;
    if (t.closest('[data-at-close]')) { close(); return; }
    var b;
    if ((b = t.closest('[data-at-qty]'))) {
      var li = b.closest('[data-key]'), it = cart.items.filter(function (x) { return x.key === li.dataset.key; })[0];
      if (it) act(function () { return setQty(it.key, Math.max(0, it.quantity + parseInt(b.dataset.atQty, 10))); });
      return;
    }
    if ((b = t.closest('[data-at-rm]'))) {
      var li2 = b.closest('[data-key]'); li2.classList.add('is-leaving');
      act(function () { return setQty(li2.dataset.key, 0); });
      return;
    }
    if ((b = t.closest('[data-at-add]'))) {
      b.classList.add('is-loading');
      act(function () { return addVariant(parseInt(b.dataset.atAdd, 10), 'rec').then(function () { toast('Added to your cart'); }); });
      return;
    }
    if (t.closest('[data-at-offer]')) { var o = findOffer(); if (o) applyOffer(o); return; }
    if ((b = t.closest('[data-at-uncode]'))) { codeMsg = ''; removeCode(b.dataset.atUncode); return; }
    if (t.closest('.at-cart__code summary')) { codeOpen = !codeOpen; }
  });
  root.addEventListener('submit', function (e) {
    var f = e.target.closest('[data-at-code]'); if (!f) return;
    e.preventDefault();
    var code = (f.code.value || '').trim(); if (code) { codeOpen = true; applyCode(code); }
  });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && isOpen) close(); });
  document.addEventListener('at:cart-open', open);
  document.addEventListener('at:cart-changed', function (e) {
    if (e.detail && e.detail.type === 'add') open();
    else if (isOpen && !busy) load().then(render);
    else load();
  });
  window.addEventListener('pageshow', function (e) { if (e.persisted) { close(); load(); } });

  /* anything that happened before this file loaded */
  var q = window.__atCartQ || [];
  if (q.indexOf('add') > -1 || q.indexOf('open') > -1) open();
  window.__atCartQ = { push: function () {} };
})();
