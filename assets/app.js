// StoryLooks website helpers (no frameworks, works on any phone).
const API = 'https://bppaqhrssszivsecrlse.supabase.co/functions/v1';
// Run next to the database (Oregon). Left alone, requests from the Midwest run in Ohio and every lookup crosses the
// country and back, which made pages 2-3 times slower (owner, 2026-12-23).
const fnUrl = (path) => `${API}/${path}${path.includes('?') ? '&' : '?'}forceFunctionRegion=us-west-2`;
const param = (k) => new URLSearchParams(location.search).get(k);

// Partner links (storylooks.com/?ref=sarah): remember the code for 30 days so the sign-up form can fill it in, and count
// the visit once per browser session (no personal data). A code typed on the form wins over a link.
const REF_DAYS = 30;
function partnerRef() {
  try {
    const saved = JSON.parse(localStorage.getItem('sl_ref') || 'null');
    return saved && Date.now() - saved.at < REF_DAYS * 864e5 ? saved : null;
  } catch { return null; }
}
(function catchRef() {
  const ref = (param('ref') || '').trim();
  if (!/^[A-Za-z0-9]{3,20}$/.test(ref)) return;
  const code = ref.toUpperCase();
  try { localStorage.setItem('sl_ref', JSON.stringify({ code, at: Date.now() })); } catch { /* private mode: the form box still works */ }
  try { if (sessionStorage.getItem('sl_ref_seen') === code) return; sessionStorage.setItem('sl_ref_seen', code); } catch { /* ignore */ }
  fetch(fnUrl('partner'), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'visit', code }) }).catch(() => {});
})();

// Shrink a photo on the person's own phone before uploading: longest side 1600 px, JPEG.
// Fast uploads, and well under the server's size limits. If the browser can't read the
// photo (e.g. an iPhone HEIC on some computers), the original is sent instead.
async function shrink(file, maxSide = 1600) {
  try {
    const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
    const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.85));
    if (blob) return new File([blob], (file.name || 'photo').replace(/\.\w+$/, '') + '.jpg', { type: 'image/jpeg' });
  } catch (_) { /* fall through to the original */ }
  return file;
}

// A photo picker box with little previews. Returns a function that gives the chosen files.
function photoPicker(boxId, { max = 1, label } = {}) {
  const box = document.getElementById(boxId);
  const input = box.querySelector('input[type=file]');
  const text = box.querySelector('.drop-text');
  const thumbs = document.getElementById(`${boxId}-thumbs`);
  let files = [];
  input.addEventListener('change', () => {
    files = [...input.files].slice(0, max);
    box.classList.toggle('has', files.length > 0);
    text.textContent = files.length ? `${files.length} photo${files.length > 1 ? 's' : ''} chosen — tap to change` : label;
    thumbs.innerHTML = '';
    for (const f of files) {
      const img = document.createElement('img');
      img.alt = '';
      img.src = URL.createObjectURL(f);
      thumbs.appendChild(img);
    }
  });
  return () => files;
}

function showMessage(el, text, good) {
  el.textContent = text;
  el.className = `msg ${good ? 'good' : 'bad'}`;
}

// Signed in on this device with an emailed code (signin.html): the key opens Try it on for 30 days; `t` is their page link.
function webSignIn() {
  try { const s = JSON.parse(localStorage.getItem('sl_web') || 'null'); return s && s.key && s.t ? s : null; } catch { return null; }
}
function forgetWebSignIn() { try { localStorage.removeItem('sl_web'); sessionStorage.clear(); } catch { /* ignore */ } }

async function postJSON(path, body) {
  // similar: this page shows the Similar tag itself (older app versions get it in the piece's label).
  const res = await fetch(fnUrl(path), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ similar: true, ...body }) });
  return keepPictures(await res.json().catch(() => ({ ok: false, message: 'Something went wrong. Please try again.' })));
}

// Private pictures come with a new link on every visit, so the browser downloaded them again each time. Within a visit,
// keep using the first link we got for a picture (links work for a week; kept only until this tab is closed).
function keepPictures(data) {
  let kept;
  try { kept = JSON.parse(sessionStorage.getItem('sl_pics') || '{}'); } catch { return data; }
  let added = false;
  const now = Date.now();
  const walk = (x) => {
    if (!x || typeof x !== 'object') return;
    for (const k of Object.keys(x)) {
      const v = x[k];
      if (typeof v === 'string') {
        if ((k !== 'image' && k !== 'thumb') || !v.includes('/object/sign/')) continue;
        const id = v.split('?')[0], old = kept[id];
        if (old && now - old[1] < 864e5) x[k] = old[0]; else { kept[id] = [v, now]; added = true; }
      } else walk(v);
    }
  };
  walk(data);
  if (added) try { sessionStorage.setItem('sl_pics', JSON.stringify(kept)); } catch { /* full or private window */ }
  return data;
}

// Show what this page showed last time right away, then the fresh answer when it's in (only if something changed).
// Kept only until the tab is closed, and only for the same person.
async function postFast(name, who, path, body, draw, same = (r) => JSON.stringify(r)) {
  const key = `sl_page_${name}`;
  let old = null;
  try { const s = JSON.parse(sessionStorage.getItem(key) || 'null'); if (s && s.who === who) old = s.r; } catch { /* ignore */ }
  if (old) draw(old, true);
  const r = await postJSON(path, body);
  if (r.ok) try { sessionStorage.setItem(key, JSON.stringify({ who, r })); } catch { /* ignore */ }
  if (!r.ok || !old || same(old) !== same(r)) draw(r, false);
  return r;
}

async function postForm(path, form) {
  const res = await fetch(fnUrl(path), { method: 'POST', body: form });
  return res.json().catch(() => ({ ok: false, message: 'Something went wrong. Please try again.' }));
}

// ---------- one look, shared by the rating page and the "Your looks" page ----------

function el(tag, cls, text) {
  const x = document.createElement(tag);
  if (cls) x.className = cls;
  if (text) x.textContent = text;
  return x;
}

// A row of rating buttons. A tap fills the button in and saves right away; no page change.
function ratingRow(t, look, q, choices, current, round, onSaved) {
  const row = el('div', 'pills');
  const saved = el('span', 'saved', 'Saved');
  for (const c of choices) {
    const b = el('button', `pill${round ? ' round' : ''}${current === c ? ' on' : ''}`, c);
    b.type = 'button';
    b.addEventListener('click', async () => {
      row.querySelectorAll('.pill').forEach((x) => x.classList.toggle('on', x === b));
      saved.classList.remove('show');
      const r = await postJSON('account', { t, action: 'rate', look: look.id, q, a: c }).catch(() => ({ ok: false }));
      saved.textContent = r.ok ? 'Saved' : 'Not saved, tap again';
      saved.classList.add('show');
      if (onSaved) onSaved(r.ok, c);
    });
    row.appendChild(b);
  }
  row.appendChild(saved);
  return row;
}

// A heart that saves the item to Favorites (or takes it off) without leaving the page.
function heartButton(t, lookId, n, hearted, catalogId) {
  const b = el('button', `heart${hearted ? ' on' : ''}`);
  b.type = 'button';
  const paint = () => {
    const on = b.classList.contains('on');
    b.textContent = on ? '♥' : '♡';
    b.setAttribute('aria-label', on ? 'Remove from favorites' : 'Add to favorites');
  };
  paint();
  b.addEventListener('click', async () => {
    const on = !b.classList.contains('on');
    b.classList.toggle('on', on);
    paint();
    // An item that can't be found in its look anymore can still be removed by the item itself.
    const body = n >= 0 ? { look: lookId, p: n } : { catalog_id: catalogId };
    const r = await postJSON('account', { t, action: 'favorite', ...body, on }).catch(() => ({ ok: false }));
    if (!r.ok) { b.classList.toggle('on', !on); paint(); }
  });
  return b;
}

// "Share this look": the picture with a small band, "STORYLOOKS · made with AI · storylooks.com" (it keeps
// sharing honest), through the phone's share menu. Computers without one save the picture instead.
async function shareLook(t, look, btn) {
  btn.disabled = true;
  try {
    const img = await new Promise((ok, bad) => {
      const i = new Image();
      i.crossOrigin = 'anonymous';
      i.onload = () => ok(i);
      i.onerror = bad;
      i.src = look.image;
    });
    const w = img.naturalWidth, h = img.naturalHeight, band = Math.round(w * 0.09);
    const c = document.createElement('canvas');
    c.width = w; c.height = h + band;
    const g = c.getContext('2d');
    g.drawImage(img, 0, 0);
    g.fillStyle = '#2a2420';
    g.fillRect(0, h, w, band);
    g.textBaseline = 'middle';
    const big = `${Math.round(band * 0.34)}px Georgia, serif`, small = `${Math.round(band * 0.24)}px -apple-system, Helvetica, Arial, sans-serif`;
    const word = 'STORYLOOKS', rest = '   made with AI · storylooks.com';
    g.font = big; const ww = g.measureText(word).width + band * 0.06 * (word.length - 1);
    g.font = small; const rw = g.measureText(rest).width;
    let x = (w - ww - rw) / 2;
    g.font = big; g.fillStyle = '#ffffff';
    for (const ch of word) { g.fillText(ch, x, h + band / 2); x += g.measureText(ch).width + band * 0.06; }
    g.font = small; g.fillStyle = '#e7dfd4';
    g.fillText(rest, x, h + band / 2);
    const blob = await new Promise((ok) => c.toBlob(ok, 'image/png'));
    const file = new File([blob], 'storylooks.png', { type: 'image/png' });
    let shared = false;
    if (navigator.canShare?.({ files: [file] })) {
      try {
        await navigator.share({ files: [file], text: 'Me in StoryLooks. See yourself in it: storylooks.com' });
        shared = true;
      } catch (e) {
        if (e?.name !== 'AbortError') throw e; // they closed the share menu
      }
    } else {
      const a = el('a');
      a.href = URL.createObjectURL(blob);
      a.download = 'storylooks.png';
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 5000);
      shared = true;
    }
    if (shared) postJSON('account', { t, action: 'shared', look: look.id }).catch(() => {});
  } catch {
    alert("Couldn't share that look. Please try again.");
  }
  btn.disabled = false;
}

// The full look: title, photo, story, items (heart + Shop), and the two quick ratings if asked for.
// "Shop this look": one row with the pieces' store photos; tapping it opens the pieces (hearts and Shop) right below
// and tapping again folds them (owner, 2026-12-19: the full list made each look long; same as the app).
function smallPhoto(url, width) {
  if (!/cdn\.shopify\.com/.test(url)) return url;
  try { const u = new URL(url); u.searchParams.set('width', String(width)); return u.toString(); } catch { return url; }
}
// "Similar" pieces: close to what's pictured, not the exact item (owner, 2026-12-27; same wording as the app and emails).
const shopTitle = (products) => products.length && products.every((p) => p.similar) ? 'Pieces like these' : 'Shop this look';
function shopNote(products) {
  const n = products.filter((p) => p.similar).length;
  if (!n) return 'Shown on you by AI. Check the store for exact color and sizing.';
  return n === products.length ? "Shown on you by AI. These pieces are close to what's pictured, not the exact items. Check the store before you buy."
    : "Shown on you by AI. Pieces marked Similar are close to what's pictured, not the exact item. Check the store for exact color and sizing.";
}
function brandLine(p) {
  const line = el('div', 'item-brand', p.brand || '');
  if (p.similar) line.append(el('span', 'similar-tag', ' · Similar'));
  return line;
}
// A close-up of a similar piece from their own picture (there's no store photo): zooms into the picture where the piece is
// (server: similar.ts cropOf). `tall` = height / width of the box.
function pieceCrop(cls, crop, tall = 1) {
  const box = el('span', cls), scale = Math.max(1, tall * 0.8) / crop.w; // picture width, in box widths
  const at = (v, size, room) => Math.min(1, Math.max(0, (v * size - room / 2) / (size - room))) * 100;
  box.style.backgroundImage = `url(${JSON.stringify(crop.image)})`;
  box.style.backgroundSize = `${scale * 100}% auto`;
  box.style.backgroundPosition = `${at(crop.x, scale, 1)}% ${at(crop.y, scale * 1.25, tall)}%`;
  return box;
}
let shopBlocks = 0;
function shopBlock(t, look) {
  const n = look.products.length;
  const box = el('div', 'shop-block');
  const strip = el('button', 'shop-strip');
  strip.type = 'button';
  const listId = `shop-list-${++shopBlocks}`;
  strip.setAttribute('aria-expanded', 'false');
  strip.setAttribute('aria-controls', listId);
  const top = el('span', 'shop-strip-top');
  top.append(el('span', 'shop-head', shopTitle(look.products)), el('span', 'shop-count', `${n} ${n === 1 ? 'piece' : 'pieces'}`),
    el('span', 'shop-chev', '›'));
  // Pieces without a picture are left out of the photo row (a picture that fails to load removes itself); with none
  // at all, the row names the pieces instead (owner, 2026-12-19: no empty tiles).
  const withPhoto = look.products.filter((p) => p.image || p.crop);
  let thumbs;
  if (withPhoto.length) {
    thumbs = el('span', 'shop-thumbs');
    for (const p of withPhoto) {
      if (p.crop) { thumbs.appendChild(pieceCrop('shop-thumb', p.crop)); continue; }
      const th = el('span', 'shop-thumb');
      const img = el('img'); img.src = smallPhoto(p.image, 200); img.alt = ''; img.loading = 'lazy';
      img.addEventListener('error', () => th.remove());
      th.appendChild(img);
      thumbs.appendChild(th);
    }
  } else {
    thumbs = el('span', 'shop-names', look.products.map((p) => p.label || p.name).filter(Boolean).join(' · '));
  }
  strip.append(top, thumbs);
  // A similar piece we have no close-up of is named under the photos.
  const similar = look.products.filter((p) => p.similar && !p.crop);
  if (withPhoto.length && similar.length) strip.append(el('span', 'shop-names', `Similar: ${similar.map((p) => p.label || p.name).join(' · ')}`));
  const list = el('div', 'shop-list hidden');
  list.id = listId;
  list.appendChild(el('div', 'shop-note', shopNote(look.products)));
  for (const p of look.products) {
    const row = el('div', 'item');
    if (p.crop) row.appendChild(pieceCrop('item-photo', p.crop));
    else if (p.image) {
      const img = el('img', 'item-photo'); img.src = smallPhoto(p.image, 200); img.alt = ''; img.loading = 'lazy';
      img.addEventListener('error', () => img.remove());
      row.appendChild(img);
    }
    const text = el('div', 'item-text');
    text.append(brandLine(p), el('div', 'item-name', p.label || p.name));
    if (p.label) text.appendChild(el('div', 'item-price', p.name));
    text.appendChild(el('div', 'item-price', p.price));
    const actions = el('div', 'item-actions');
    // A piece they brought themselves (Try it on) can't be hearted; one from a screenshot has no store link.
    if (p.heartable !== false) actions.append(heartButton(t, look.id, p.n, p.hearted));
    if (p.shop) {
      const shop = el('a', 'btn small', 'Shop');
      shop.href = p.shop;
      shop.target = '_blank';
      shop.rel = 'noopener';
      actions.append(shop);
    }
    row.append(text, actions);
    list.appendChild(row);
  }
  strip.addEventListener('click', () => {
    const open = list.classList.toggle('hidden') === false;
    strip.setAttribute('aria-expanded', String(open));
    strip.classList.toggle('open', open);
  });
  box.append(strip, list);
  return box;
}

function lookCard(t, look, { label, ratings = true } = {}) {
  const card = el('div', 'rate-look');
  if (look.bonus) label = look.bonus; // the extra welcome look from a partner's code
  if (look.choice) label = `${label ? label + ' · ' : ''}Choice ${look.choice} of ${look.choices || 3}`; // Premium: 3 choices per day
  if (label) card.appendChild(el('div', 'kicker', label));
  const head = el('div', 'look-head');
  head.appendChild(el('h3', '', look.title));
  if (look.image) {
    const share = el('button', 'share-btn', 'Share');
    share.type = 'button';
    share.setAttribute('aria-label', 'Share this look');
    share.addEventListener('click', () => shareLook(t, look, share));
    head.appendChild(share);
  }
  card.appendChild(head);
  if (look.image) {
    // The small "StoryLooks · AI" tag sits on the corner of every photo, so a screenshot still says where it came
    // from and that it was made with AI (older photos already have it in the picture itself, ending in -s.jpg).
    const photo = el('div', 'photo');
    // The small copy (~50 KB) shows at once, in the right shape, while the full picture loads over it.
    if (look.thumb) photo.style.backgroundImage = `url("${look.thumb}")`;
    const img = el('img'); img.width = 928; img.height = 1152; img.loading = 'lazy'; img.alt = look.title; img.src = look.image; photo.appendChild(img);
    if (!/-s\.jpg/.test(look.image)) photo.appendChild(el('span', 'ai-tag', 'StoryLooks · AI'));
    card.appendChild(photo);
  }
  if (look.story) card.appendChild(el('p', 'story', look.story));
  if (look.products?.length) card.appendChild(shopBlock(t, look));
  if (ratings) {
    const tip = el('p', 'fine hidden');
    tip.innerHTML = `Sorry that one missed. A few more photos of you usually help a lot. <a href="manage.html?t=${encodeURIComponent(t)}#photos">Add photos</a>`;
    card.appendChild(el('div', 'rate-q', "Does this look like you? (1 = not at all, 5 = that's me)"));
    card.appendChild(ratingRow(t, look, 'looks_like_me', ['1', '2', '3', '4', '5'], look.looks_like_me, true,
      (ok, c) => tip.classList.toggle('hidden', !(ok && Number(c) <= 2))));
    card.appendChild(tip);
    card.appendChild(el('div', 'rate-q', 'Would you wear it?'));
    const miss = missBox(t, look);
    card.appendChild(ratingRow(t, look, 'would_wear', ['Yes', 'Maybe', 'No'], look.would_wear, false,
      (ok, c) => miss.classList.toggle('hidden', !(ok && c !== 'Yes'))));
    if (look.would_wear && look.would_wear !== 'Yes') miss.classList.remove('hidden');
    card.appendChild(miss);
  }
  card.appendChild(reportLink(t, look, card));
  return card;
}

// After "Would you wear it?" No or Maybe: which pieces didn't work, and why (all optional).
const MISS_REASONS = ['Not my style', 'Color', 'Too dressy', 'Too casual', 'Fit', 'Price'];
function missBox(t, look) {
  const box = el('div', 'miss hidden');
  if (look.missed) { box.appendChild(el('p', 'fine', "Got it. We'll steer away from that.")); return box; }
  const items = new Set(), reasons = new Set();
  const pills = (list, set) => {
    const row = el('div', 'pills');
    list.forEach(([label, value]) => {
      const b = el('button', 'pill', label);
      b.type = 'button';
      b.addEventListener('click', () => { set.has(value) ? set.delete(value) : set.add(value); b.classList.toggle('on', set.has(value)); });
      row.appendChild(b);
    });
    return row;
  };
  const send = el('button', 'btn small', 'Send');
  send.type = 'button';
  send.addEventListener('click', async () => {
    if (!items.size && !reasons.size) return;
    send.disabled = true;
    const r = await postJSON('account', { t, action: 'item_feedback', look: look.id, items: [...items], reasons: [...reasons] }).catch(() => ({ ok: false }));
    send.disabled = false;
    if (r.ok) box.replaceChildren(el('p', 'fine', r.message));
  });
  box.append(el('div', 'rate-q', "What didn't work? (optional)"),
    pills((look.products || []).map((p) => [p.label || p.name, p.n]), items), pills(MISS_REASONS.map((r) => [r, r]), reasons), send);
  return box;
}

// "Report a problem" with a look. Something inappropriate removes the look right away.
function reportLink(t, look, card) {
  const wrap = el('div', 'report');
  const open = el('button', 'linklike', 'Report a problem');
  open.type = 'button';
  const form = el('div', 'hidden');
  const reasons = ["Doesn't look like me", 'Wrong or missing item', 'Something inappropriate', 'Something else'];
  const select = el('select');
  select.innerHTML = '<option value="">What\'s wrong?</option>' + reasons.map((r) => `<option>${r}</option>`).join('');
  const note = el('textarea');
  note.placeholder = 'Anything to add? (optional)';
  note.maxLength = 500;
  const send = el('button', 'btn small', 'Send report');
  send.type = 'button';
  open.addEventListener('click', () => form.classList.toggle('hidden'));
  send.addEventListener('click', async () => {
    if (!select.value) return;
    send.disabled = true;
    const r = await postJSON('account', { t, action: 'report', look: look.id, reason: select.value, note: note.value }).catch(() => ({ ok: false }));
    send.disabled = false;
    if (!r.ok) return;
    if (r.hidden) card.replaceChildren(el('p', 'muted', 'This look was removed. Thanks for telling us.'));
    else wrap.replaceChildren(el('p', 'fine', r.message));
  });
  form.append(select, note, send);
  wrap.append(open, form);
  return wrap;
}

// A look that isn't ready yet: still being made, or (app drops) arriving later in the week.
// The menu on every member page, under the header (owner, 2026-12-23: small text links were easy to miss).
function siteNav(t, active) {
  const q = `?t=${encodeURIComponent(t || '')}`;
  const nav = el('nav', 'site-nav');
  nav.setAttribute('aria-label', 'StoryLooks');
  for (const [id, name, href] of [['week', 'This week', `week.html${q}`], ['tryon', 'Try it on', 'tryon.html'],
    ['favorites', 'Favorites', `looks.html${q}#favorites`], ['past', 'Past looks', `looks.html${q}#past`], ['settings', 'Settings', `manage.html${q}`]]) {
    const a = el('a', id === active ? 'on' : '', name);
    a.href = href;
    if (id === active) a.setAttribute('aria-current', 'page');
    nav.appendChild(a);
  }
  document.querySelector('.site-nav')?.remove();
  document.querySelector('header.top').after(nav);
}

function waitingCard(look, label) {
  const card = el('div', 'rate-look waiting');
  if (label) card.appendChild(el('div', 'kicker', label));
  if (look.upcoming) {
    const day = new Date(look.release_at).toLocaleDateString('en-US', { weekday: 'long' });
    card.append(el('h3', '', `Arrives ${day}`), el('p', 'muted', 'A new look drops on its day.'));
  } else {
    card.append(el('h3', '', look.title || 'Your next look'), el('div', 'spinner'),
      el('p', 'muted', 'Making your look… it usually takes about a minute.'));
  }
  return card;
}

// "Did you mean gmail.com?" under an email box (owner, 2026-12-09): a mistyped email never gets our email, so that
// sign-up or sign-in is lost. Checked when they leave the box; one tap fixes it.
const EMAIL_DOMAINS = ['gmail.com', 'yahoo.com', 'hotmail.com', 'outlook.com', 'icloud.com', 'aol.com', 'live.com', 'msn.com', 'me.com', 'comcast.net', 'att.net', 'mchsi.com', 'sbcglobal.net', 'protonmail.com'];
function editDistance(a, b) {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++)
    d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1),
      i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1] ? d[i - 2][j - 2] + 1 : Infinity);
  return d[a.length][b.length];
}
function suggestEmail(email) {
  const m = String(email).trim().toLowerCase().match(/^([^@\s]+)@([^@\s]+)$/);
  if (!m) return null;
  const domain = m[2].replace(/\.(con|cmo|ocm|vom|comm|co)$/, '.com').replace(/\.(ne|nt|nett)$/, '.net');
  if (EMAIL_DOMAINS.includes(domain)) return domain === m[2] ? null : `${m[1]}@${domain}`;
  let best = null, bestD = 3;
  for (const d of EMAIL_DOMAINS) { const x = editDistance(domain, d); if (x < bestD) { best = d; bestD = x; } }
  return best && bestD <= 2 ? `${m[1]}@${best}` : null;
}
function emailTypoHint(box, onFix) {
  const hint = document.createElement('p'); hint.className = 'hint'; hint.style.marginTop = '6px';
  box.after(hint);
  const check = () => {
    const fix = suggestEmail(box.value);
    hint.innerHTML = '';
    if (!fix) return;
    hint.append('Did you mean ');
    const b = document.createElement('a'); b.href = '#'; b.textContent = fix + '?';
    b.addEventListener('click', (ev) => { ev.preventDefault(); box.value = fix; hint.innerHTML = ''; onFix?.(); });
    hint.append(b);
  };
  box.addEventListener('blur', check);
  box.addEventListener('input', () => { if (hint.textContent) check(); });
  return check;
}

// Sign-up buttons that fit the device (owner, 2026-12-23): phones see their own app store first and a small "by email
// instead" link; computers see both stores and a code to scan. Without scripts, everything shows.
const STORES = { ios: 'https://apps.apple.com/us/app/storylooks-see-yourself-in-it/id6832738284', android: 'https://play.google.com/store/apps/details?id=com.tysinc.storylooks' };
function device() {
  const ua = navigator.userAgent;
  if (/Android/i.test(ua)) return 'android';
  if (/iPhone|iPad|iPod/i.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)) return 'ios'; // iPads say Macintosh
  return 'computer';
}
(function fitButtons() {
  const blocks = document.querySelectorAll('.get-app');
  if (!blocks.length) return;
  const on = device(), ref = partnerRef();
  document.documentElement.classList.add(`on-${on}`);
  // The header button does the same as the main one; with a creator's code it goes to the buttons, where the code shows.
  const top = document.querySelector('.top-actions a.btn');
  if (top && document.getElementById('get')) top.href = STORES[on] && !ref ? STORES[on] : '#get';
  if (!ref) return;
  // The app stores don't pass a creator's code along, so show it here to copy. Checked first: only real codes show.
  fetch(fnUrl('partner'), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'check', code: ref.code }) })
    .then((r) => r.json()).then((r) => {
      if (!r.ok) return;
      for (const b of blocks) {
        if (b.hasAttribute('data-app-only')) continue; // they just signed up with it
        const note = document.createElement('div');
        note.className = 'get-code';
        const line = document.createElement('p'), code = document.createElement('strong'), copy = document.createElement('button');
        code.textContent = r.code;
        line.append('Your code is ', code, '. Enter it when you sign up in the app.');
        copy.type = 'button'; copy.className = 'btn ghost small'; copy.textContent = 'Copy code';
        copy.addEventListener('click', async () => {
          try { await navigator.clipboard.writeText(r.code); copy.textContent = 'Copied'; setTimeout(() => { copy.textContent = 'Copy code'; }, 2500); }
          catch { copy.textContent = 'Press and hold the code to copy it'; }
        });
        note.append(line, copy);
        b.prepend(note);
        const web = b.querySelector('.get-web a');
        if (web) { web.className = 'btn ghost'; web.textContent = 'Or sign up here, code filled in'; }
      }
    }).catch(() => {});
})();
