// Souq Gerdo - village classifieds. Single-page app, no build step.
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import { getAuth, GoogleAuthProvider, signInWithPopup, signOut, onAuthStateChanged } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { getFirestore, collection, addDoc, updateDoc, deleteDoc, doc, onSnapshot, query, where, serverTimestamp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

const ADMIN_EMAIL = "aliabdelazeminstinc@gmail.com";
const firebaseConfig = {apiKey:"AIzaSyBwArVdN9miIo-PtIH5ZU8mLpzTJEgVRxY",authDomain:"gerd-souq.firebaseapp.com",projectId:"gerd-souq",storageBucket:"gerd-souq.firebasestorage.app",messagingSenderId:"337490676903",appId:"1:337490676903:web:8d53d675001b52013a9f82"};

const CATS = [
  { name: "أساس", icon: "i-sofa", tint: "tint-0" },
  { name: "أجهزة كهربائية", icon: "i-tv", tint: "tint-1" },
  { name: "موبايلات", icon: "i-mobile", tint: "tint-2" },
  { name: "عدد وأدوات", icon: "i-wrench", tint: "tint-3" },
  { name: "موتوسيكلات ومركبات", icon: "i-bike", tint: "tint-4" },
  { name: "مواشي وطيور", icon: "i-sheep", tint: "tint-5" },
  { name: "حاجات تانية", icon: "i-box", tint: "tint-6" }
];
const CONDS = ["جديد", "زي الجديد", "مستعمل", "مكسور / محتاج صيانة"];
const PAGE = 24;
const DRAFT_KEY = "gerdo_draft_v1";

const app = document.getElementById("app");
const layer = document.getElementById("layer");
const fab = document.getElementById("fab");

let ads = [], ready = false, loadError = false, isAdmin = false;
let view = "shop";               // shop | add | login | admin | success
let cat = "الكل", queryText = "", sortMode = "n", shown = PAGE;
let pics = [], formCat = "", formCond = "مستعمل", adminTab = "wait", adminQ = "";
let lastFocus = null, openAdId = null;

// ---------- helpers ----------
const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c =>
  ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const icon = (id, cls) => `<svg class="${cls || ""}" aria-hidden="true"><use href="#${id}"/></svg>`;
const catInfo = name => CATS.find(c => c.name === name) || { name: name || "حاجات تانية", icon: "i-box", tint: "tint-6" };

// Only allow inline base64 images of known types, or Firebase Storage https URLs.
function safeImg(src) {
  if (typeof src !== "string") return null;
  if (/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(src)) return src;
  if (/^https:\/\/(firebasestorage\.googleapis\.com|storage\.googleapis\.com)\//.test(src)) return src;
  return null;
}
const safePics = x => (Array.isArray(x.ph) ? x.ph.map(safeImg).filter(Boolean).slice(0, 4) : []);

// Arabic-Indic / Persian digits -> ASCII
const normDigits = s => String(s == null ? "" : s)
  .replace(/[٠-٩]/g, d => "٠١٢٣٤٥٦٧٨٩".indexOf(d))
  .replace(/[۰-۹]/g, d => "۰۱۲۳۴۵۶۷۸۹".indexOf(d));

// Search normalization: alef variants, ة/ه, ى/ي, tashkeel, tatweel, digits, Latin case
function normText(s) {
  return normDigits(s).toLowerCase()
    .replace(/[ً-ٰٟ]/g, "").replace(/ـ/g, "")
    .replace(/[أإآ]/g, "ا").replace(/ة/g, "ه").replace(/ى/g, "ي").replace(/ؤ/g, "و").replace(/ئ/g, "ي")
    .replace(/\s+/g, " ").trim();
}
const tsMs = x => {
  const t = x.ts;
  if (typeof t === "number") return t;
  if (t && typeof t.toMillis === "function") return t.toMillis();
  if (t && typeof t.seconds === "number") return t.seconds * 1000;
  return Date.now(); // pending serverTimestamp
};
function ago(ts) {
  const m = Math.floor((Date.now() - ts) / 6e4);
  if (m < 1) return "الآن";
  if (m === 1) return "من دقيقة"; if (m === 2) return "من دقيقتين";
  if (m < 11) return `من ${m} دقائق`; if (m < 60) return `من ${m} دقيقة`;
  const h = Math.floor(m / 60);
  if (h === 1) return "من ساعة"; if (h === 2) return "من ساعتين";
  if (h < 11) return `من ${h} ساعات`; if (h < 24) return `من ${h} ساعة`;
  const d = Math.floor(h / 24);
  if (d === 1) return "من يوم"; if (d === 2) return "من يومين";
  if (d < 11) return `من ${d} أيام`; return `من ${d} يوم`;
}
const fmtPrice = p => (+p === 0 ? "ببلاش" : `${Number(p).toLocaleString("en-US")} <small>ج.م</small>`);
function countLabel(n) {
  if (n === 0) return "لا يوجد إعلانات";
  if (n === 1) return "إعلان واحد";
  if (n === 2) return "إعلانين";
  if (n <= 10) return `${n} إعلانات`;
  return `${n} إعلان`;
}
const condBadge = s => {
  const cls = (s === "جديد" || s === "زي الجديد") ? "cond-new" : (s && s.includes("مكسور")) ? "cond-repair" : "";
  const label = s && s.includes("مكسور") ? "محتاج صيانة" : s;
  return `<span class="badge ${cls}">${esc(label)}</span>`;
};
let toastTimer = null;
function toast(msg) {
  const t = document.getElementById("toast");
  t.textContent = msg; t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, 3200);
}
const findAd = id => ads.find(x => x.id === id);
const waLink = x => `https://wa.me/2${x.t}?text=${encodeURIComponent(`السلام عليكم، أنا جاي من موقع سوق جردو، ومهتم بشراء «${x.n}» المعروض بسعر ${x.p} جنيه. لسه متاح؟`)}`;
const adUrl = id => `${location.origin}${location.pathname}#ad/${id}`;

// ---------- Firebase ----------
const fapp = initializeApp(firebaseConfig);
const auth = getAuth(fapp), db = getFirestore(fapp), col = collection(db, "ads");
let unsub = null;
function listen() {
  if (unsub) unsub();
  ready = false; loadError = false;
  const q = isAdmin ? col : query(col, where("st", "==", "ok"));
  unsub = onSnapshot(q, sn => {
    ads = sn.docs.map(d => ({ ...d.data(), id: d.id }));
    ready = true; loadError = false;
    if (view === "shop") renderGrid();
    else if (view === "admin") renderAdminList();
    if (openAdId && !findAd(openAdId)) closeSheet(false);
  }, () => {
    ready = true; loadError = true;
    if (view === "shop") renderGrid();
  });
}
const fb = {
  add: d => addDoc(col, { ...d, ts: serverTimestamp() }),
  upd: (id, d) => updateDoc(doc(db, "ads", id), d),
  del: id => deleteDoc(doc(db, "ads", id)),
  signin: () => signInWithPopup(auth, new GoogleAuthProvider()),
  signout: () => signOut(auth)
};
onAuthStateChanged(auth, u => {
  const ok = !!u && u.email === ADMIN_EMAIL && u.emailVerified;
  if (u && !ok) { signOut(auth); toast("الحساب ده مش حساب المشرف"); }
  const was = isAdmin; isAdmin = ok;
  if (ok && view === "login") { view = "admin"; render(); }
  else if (!ok && view === "admin") { view = "login"; render(); }
  if (was !== ok || !unsub) listen();
});

// ---------- routing ----------
function route() {
  const h = location.hash || "";
  const m = h.match(/^#ad\/(.+)$/);
  if (m) { if (view !== "shop") { view = "shop"; render(); } openSheet(decodeURIComponent(m[1]), false); return; }
  if (openAdId) closeSheet(false);
  if (h === "#add") view = "add";
  else if (h === "#admin") view = isAdmin ? "admin" : "login";
  else if (h === "" || h === "#") view = "shop";
  else return;
  render();
  window.scrollTo(0, 0);
}
window.addEventListener("hashchange", route);

// ---------- shop ----------
function render() {
  fab.style.display = view === "shop" ? "" : "none";
  if (view === "shop") renderShop();
  else if (view === "add") renderAdd();
  else if (view === "login") renderLogin();
  else if (view === "admin") renderAdmin();
  else if (view === "success") renderSuccess();
}
function renderShop() {
  app.innerHTML = `
  <div class="searchbar">
    <div class="searchbox">${icon("i-search")}
      <input id="q" type="search" placeholder="ابحث عن حاجة..." aria-label="ابحث في الإعلانات" value="${esc(queryText)}">
      <button class="clear-btn" id="qClear" type="button" aria-label="امسح البحث" ${queryText ? "" : "hidden"}>${icon("i-x")}</button>
    </div>
    <div class="sort-wrap">
      <button class="btn ghost" id="sortBtn" type="button" aria-haspopup="menu" aria-expanded="false">${icon("i-sort")}ترتيب</button>
      <div class="sort-menu" id="sortMenu" role="menu" hidden>
        ${[["n", "الأحدث"], ["a", "الأرخص"], ["d", "الأغلى"]].map(([v, l]) =>
          `<button type="button" role="menuitemradio" aria-checked="${sortMode === v}" data-sort="${v}">${l}${sortMode === v ? icon("i-check") : ""}</button>`).join("")}
      </div>
    </div>
  </div>
  <div class="cats-wrap"><div class="cats" id="cats" role="group" aria-label="التصنيفات">
    <button type="button" class="cat-tile" data-cat="الكل" aria-pressed="${cat === "الكل"}"><span class="tile-ic tint-all">${icon("i-grid")}</span>الكل</button>
    ${CATS.map(c => `<button type="button" class="cat-tile" data-cat="${esc(c.name)}" aria-pressed="${cat === c.name}"><span class="tile-ic ${c.tint}">${icon(c.icon)}</span>${esc(c.name)}</button>`).join("")}
  </div></div>
  <div class="results-bar" id="resultsBar"></div>
  <div class="grid" id="grid"></div>
  <div class="more-wrap" id="moreWrap"></div>`;
  const q = document.getElementById("q");
  let deb = null;
  q.addEventListener("input", () => {
    document.getElementById("qClear").hidden = !q.value;
    clearTimeout(deb);
    deb = setTimeout(() => { queryText = q.value; shown = PAGE; renderGrid(); }, 250);
  });
  document.getElementById("qClear").addEventListener("click", () => {
    q.value = ""; queryText = ""; shown = PAGE;
    document.getElementById("qClear").hidden = true; renderGrid(); q.focus();
  });
  const menu = document.getElementById("sortMenu"), sbtn = document.getElementById("sortBtn");
  sbtn.addEventListener("click", e => {
    e.stopPropagation();
    menu.hidden = !menu.hidden;
    sbtn.setAttribute("aria-expanded", String(!menu.hidden));
  });
  document.addEventListener("click", () => { menu.hidden = true; sbtn.setAttribute("aria-expanded", "false"); }, { once: true });
  menu.addEventListener("click", e => {
    const b = e.target.closest("[data-sort]"); if (!b) return;
    sortMode = b.dataset.sort; shown = PAGE; menu.hidden = true; renderShop();
  });
  document.getElementById("cats").addEventListener("click", e => {
    const b = e.target.closest("[data-cat]"); if (!b) return;
    cat = b.dataset.cat; shown = PAGE;
    document.querySelectorAll("#cats .cat-tile").forEach(t =>
      t.setAttribute("aria-pressed", String(t.dataset.cat === cat)));
    renderGrid(); // grid only: search text, sort and chips scroll survive
  });
  renderGrid();
}
function filteredAds() {
  const s = normText(queryText);
  const o = ads.filter(x => x.st === "ok" && (cat === "الكل" || x.c === cat) &&
    (!s || normText(`${x.n} ${x.d || ""} ${x.c || ""} ${x.a || ""}`).includes(s)));
  o.sort((a, b) => sortMode === "a" ? a.p - b.p : sortMode === "d" ? b.p - a.p : tsMs(b) - tsMs(a));
  return o;
}
function cardHtml(x) {
  const pics = safePics(x), c = catInfo(x.c);
  return `<article class="card${x.sold ? " sold" : ""}">
    <a href="#ad/${encodeURIComponent(x.id)}" aria-label="${esc(x.n)}">
      <div class="card-img">
        ${pics.length ? `<img src="${pics[0]}" alt="${esc(x.n)}" loading="lazy">` : icon(c.icon, "ph-ic")}
        ${condBadge(x.s)}
        ${pics.length > 1 ? `<span class="photo-count">${icon("i-camera")}${pics.length}</span>` : ""}
        ${x.sold ? `<span class="sold-ribbon">اتباع</span>` : ""}
      </div>
      <div class="card-body">
        <div class="price">${fmtPrice(x.p)}</div>
        ${x.ng ? `<span class="nego">قابل للفصال</span>` : ""}
        <h3 class="card-title">${esc(x.n)}</h3>
        <div class="meta">${x.a ? `${icon("i-pin")}${esc(x.a)}<span aria-hidden="true">·</span>` : ""}${icon("i-clock")}${ago(tsMs(x))}</div>
      </div>
    </a></article>`;
}
function renderGrid() {
  const g = document.getElementById("grid"); if (!g) return;
  const bar = document.getElementById("resultsBar"), more = document.getElementById("moreWrap");
  if (!ready) {
    bar.innerHTML = "";
    g.innerHTML = Array.from({ length: 6 }, () =>
      `<div class="skel" aria-hidden="true"><div class="sk-img shimmer"></div><div class="sk-line shimmer"></div><div class="sk-line shimmer"></div></div>`).join("");
    more.innerHTML = ""; return;
  }
  if (loadError) {
    bar.innerHTML = "";
    g.innerHTML = `<div class="state">${icon("i-alert")}<p>حصلت مشكلة في تحميل الإعلانات. اتأكد من النت وجرّب تاني.</p>
      <button class="btn accent" id="retryBtn" type="button">جرّب تاني</button></div>`;
    document.getElementById("retryBtn").addEventListener("click", () => { listen(); renderGrid(); });
    more.innerHTML = ""; return;
  }
  const o = filteredAds();
  const filtering = cat !== "الكل" || normText(queryText);
  bar.innerHTML = `<span class="count">${countLabel(o.length)}${cat !== "الكل" ? ` في ${esc(cat)}` : ""}</span>` +
    (filtering ? `<span class="active-filter">${cat !== "الكل" ? esc(cat) : "بحث: " + esc(queryText)}
      <button type="button" id="clearFilter" aria-label="امسح البحث والفلتر">${icon("i-x")}</button></span>` : "");
  const cf = document.getElementById("clearFilter");
  if (cf) cf.addEventListener("click", () => { cat = "الكل"; queryText = ""; shown = PAGE; renderShop(); });
  if (!o.length) {
    const anyAds = ads.some(x => x.st === "ok");
    g.innerHTML = anyAds
      ? `<div class="state">${icon("i-search")}<p>مفيش نتائج مطابقة لبحثك.</p>
         <button class="btn accent" id="resetBtn" type="button">امسح البحث والفلتر</button></div>`
      : `<div class="state">${icon("i-tag")}<p>لسه مفيش إعلانات في السوق. كن أول واحد يبيع!</p>
         <a class="btn accent" href="#add">ضيف أول إعلان</a></div>`;
    const rb = document.getElementById("resetBtn");
    if (rb) rb.addEventListener("click", () => { cat = "الكل"; queryText = ""; shown = PAGE; renderShop(); });
    more.innerHTML = ""; return;
  }
  g.innerHTML = o.slice(0, shown).map(cardHtml).join("");
  more.innerHTML = o.length > shown
    ? `<button class="btn ghost" id="moreBtn" type="button">عرض المزيد (${o.length - shown} باقي)</button>` : "";
  const mb = document.getElementById("moreBtn");
  if (mb) mb.addEventListener("click", () => { shown += PAGE; renderGrid(); });
}

// ---------- ad details sheet ----------
function openSheet(id, push = true) {
  const x = findAd(id);
  if (!x) { if (ready) toast("الإعلان ده مش موجود أو اتشال"); return; }
  if (openAdId === id) return;
  openAdId = id;
  lastFocus = document.activeElement;
  const pics = safePics(x), c = catInfo(x.c);
  const slides = pics.length
    ? pics.map((p, i) => `<button type="button" class="gal-slide" data-zoom="${i}" aria-label="تكبير الصورة ${i + 1}"><img src="${p}" alt="${esc(x.n)} - صورة ${i + 1}"></button>`).join("")
    : `<div class="gal-slide">${icon(c.icon, "ph-ic")}</div>`;
  layer.innerHTML = `
  <div class="ov" id="ov">
    <div class="sheet" role="dialog" aria-modal="true" aria-label="${esc(x.n)}">
      <div class="sheet-top">
        <button class="icon-btn" id="sheetClose" type="button" aria-label="رجوع">${icon("i-back")}</button>
        <button class="icon-btn" id="shareBtn" type="button" aria-label="شارك الإعلان">${icon("i-share")}</button>
      </div>
      <div class="detail-cols">
        <div class="gallery">
          <div class="gal-track" id="galTrack">${slides}</div>
          ${pics.length > 1 ? `<div class="dots" id="galDots">${pics.map((_, i) => `<span class="${i === 0 ? "on" : ""}"></span>`).join("")}</div>` : ""}
        </div>
        <div class="detail-info"><div class="detail-body">
          <div class="detail-price">${fmtPrice(x.p)}</div>
          ${x.ng ? `<span class="nego">قابل للفصال</span>` : ""}
          ${x.sold ? `<span class="nego">اتباع</span>` : ""}
          <h2 class="detail-title">${esc(x.n)}</h2>
          <div class="chip-row">
            <span class="info-chip">${icon(c.icon)}${esc(x.c || "حاجات تانية")}</span>
            <span class="info-chip">${esc(x.s)}</span>
          </div>
          ${x.d ? `<p>${esc(x.d)}</p>` : ""}
          <div class="info-card">
            ${x.a ? `<div class="kv"><b>المنطقة</b><span>${esc(x.a)}</span></div>` : ""}
            ${x.by ? `<div class="kv"><b>البائع</b><span>${esc(x.by)}</span></div>` : ""}
            <div class="kv"><b>اتنشر</b><span>${ago(tsMs(x))}</span></div>
            <div class="kv"><b>عدد الصور</b><span>${pics.length}</span></div>
          </div>
          <div class="safety-box">${icon("i-shield")}<span>اتقابلوا في مكان عام، ومتدفعش قبل ما تشوف الحاجة بعينك وتتأكد منها.</span></div>
          <button class="report-link" id="reportBtn" type="button">${icon("i-flag")}بلّغ عن الإعلان</button>
        </div></div>
      </div>
      <div class="contact-bar">
        <a class="call" href="tel:+2${esc(x.t)}"><span class="lbl">${icon("i-phone")}اتصل بالبائع</span><span class="num">${esc(x.t)}</span></a>
        <a class="wa" href="${waLink(x)}" target="_blank" rel="noopener"><span class="lbl">${icon("i-wa")}واتساب</span><span class="num">${esc(x.t)}</span></a>
      </div>
    </div>
  </div>`;
  document.body.classList.add("locked");
  const track = document.getElementById("galTrack"), dots = document.getElementById("galDots");
  if (track && dots) track.addEventListener("scroll", () => {
    const i = Math.round(Math.abs(track.scrollLeft) / track.clientWidth);
    dots.querySelectorAll("span").forEach((d, j) => d.classList.toggle("on", j === i));
  }, { passive: true });
  track && track.addEventListener("click", e => {
    const b = e.target.closest("[data-zoom]"); if (b) openLightbox(pics[+b.dataset.zoom], x.n);
  });
  document.getElementById("sheetClose").addEventListener("click", () => history.back());
  document.getElementById("ov").addEventListener("click", e => { if (e.target.id === "ov") history.back(); });
  document.getElementById("shareBtn").addEventListener("click", async () => {
    const url = adUrl(x.id), data = { title: x.n, text: `${x.n} - ${x.p} جنيه على سوق جردو`, url };
    try { if (navigator.share) await navigator.share(data); else throw 0; }
    catch (e) {
      try { await navigator.clipboard.writeText(url); toast("اتنسخ رابط الإعلان، ابعته لأي حد"); }
      catch (e2) { toast(url); }
    }
  });
  document.getElementById("reportBtn").addEventListener("click", () => {
    location.href = `mailto:${ADMIN_EMAIL}?subject=${encodeURIComponent("بلاغ عن إعلان في سوق جردو")}&body=${encodeURIComponent("رابط الإعلان: " + adUrl(x.id) + "\nسبب البلاغ: ")}`;
  });
  const closeBtn = document.getElementById("sheetClose");
  closeBtn.focus();
  layer.querySelector(".sheet").addEventListener("keydown", e => {
    if (e.key === "Escape") { e.preventDefault(); history.back(); }
    if (e.key === "Tab") { // simple focus trap
      const f = [...layer.querySelectorAll("button,a[href]")].filter(el => el.offsetParent !== null);
      if (!f.length) return;
      const first = f[0], last = f[f.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    }
  });
}
function closeSheet(restoreFocus = true) {
  openAdId = null;
  layer.innerHTML = "";
  document.body.classList.remove("locked");
  if (restoreFocus && lastFocus && document.contains(lastFocus)) lastFocus.focus();
}
function openLightbox(src, alt) {
  const lb = document.createElement("div");
  lb.className = "lightbox"; lb.setAttribute("role", "dialog"); lb.setAttribute("aria-label", "صورة مكبرة");
  lb.innerHTML = `<img src="${src}" alt="${esc(alt)}"><button class="icon-btn" type="button" aria-label="إغلاق">${icon("i-x")}</button>`;
  document.body.appendChild(lb);
  const close = () => { lb.remove(); document.removeEventListener("keydown", onKey); };
  const onKey = e => { if (e.key === "Escape") { e.stopPropagation(); close(); } };
  document.addEventListener("keydown", onKey, true);
  lb.addEventListener("click", close);
  lb.querySelector("button").focus();
}
document.addEventListener("keydown", e => {
  if (e.key === "Escape" && openAdId) history.back();
});

// ---------- add ad ----------
function loadDraft() { try { return JSON.parse(localStorage.getItem(DRAFT_KEY)) || {}; } catch (e) { return {}; } }
function saveDraft() {
  const v = id => (document.getElementById(id) || {}).value || "";
  try {
    localStorage.setItem(DRAFT_KEY, JSON.stringify({
      n: v("f_n"), d: v("f_d"), p: v("f_p"), t: v("f_t"), by: v("f_by"), a: v("f_a"),
      ng: !!(document.getElementById("f_ng") || {}).checked, c: formCat, s: formCond
    }));
  } catch (e) {}
}
function fieldErr(id, msg) {
  const input = document.getElementById(id), err = document.getElementById(id + "_err");
  if (err) { err.innerHTML = msg ? `${icon("i-alert")}${esc(msg)}` : ""; err.classList.toggle("show", !!msg); }
  if (input) input.setAttribute("aria-invalid", msg ? "true" : "false");
  return !msg;
}
function renderAdd() {
  const d = loadDraft();
  formCat = d.c || ""; formCond = d.s || "مستعمل"; pics = [];
  app.innerHTML = `
  <form class="panel" id="addForm" novalidate>
    <h2>أضف إعلانك</h2>
    <p class="hint">هيظهر في السوق بعد ما صاحب السوق يراجعه ويوافق عليه. الإعلان مجاني.</p>
    <div class="section-card"><h3>١. الصور</h3>
      <label class="dropzone" for="f_ph">${icon("i-camera")}<strong>ضيف لحد 4 صور</strong>
        <span id="photoCount">0/4 - أول صورة هي الغلاف</span>
        <input id="f_ph" type="file" accept="image/*" multiple></label>
      <div class="thumbs" id="thumbs"></div>
      <p class="hint" id="photoHint" hidden></p>
    </div>
    <div class="section-card"><h3>٢. تفاصيل الحاجة</h3>
      <label class="flabel" for="f_n">اسم الحاجة <span class="req">*</span><span class="counter" id="nCount"></span></label>
      <input id="f_n" type="text" maxlength="70" placeholder="مثال: بوتاجاز 5 شعلة" value="${esc(d.n || "")}">
      <div class="field-err" id="f_n_err"></div>
      <label class="flabel" for="f_d">وصف قصير<span class="counter" id="dCount"></span></label>
      <textarea id="f_d" maxlength="400" placeholder="الحالة، مدة الاستعمال، أي عيوب...">${esc(d.d || "")}</textarea>
      <label class="flabel">التصنيف <span class="req">*</span></label>
      <div class="cat-pick" id="catPick" role="group" aria-label="اختار التصنيف">
        ${CATS.map(c => `<button type="button" class="cat-tile" data-fcat="${esc(c.name)}" aria-pressed="${formCat === c.name}"><span class="tile-ic ${c.tint}">${icon(c.icon)}</span>${esc(c.name)}</button>`).join("")}
      </div>
      <div class="field-err" id="f_c_err"></div>
      <label class="flabel">حالة الحاجة</label>
      <div class="seg" id="condSeg" role="group" aria-label="حالة الحاجة">
        ${CONDS.map(c => `<button type="button" data-cond="${esc(c)}" aria-pressed="${formCond === c}">${c === "مكسور / محتاج صيانة" ? "محتاج صيانة" : esc(c)}</button>`).join("")}
      </div>
      <label class="flabel" for="f_p">السعر <span class="req">*</span></label>
      <div class="price-wrap"><input id="f_p" type="text" inputmode="numeric" placeholder="0 لو ببلاش" value="${esc(d.p || "")}"><span class="suffix">ج.م</span></div>
      <div class="field-err" id="f_p_err"></div>
      <div class="toggle-row">
        <label class="sw"><input type="checkbox" id="f_ng" ${d.ng ? "checked" : ""} aria-label="السعر قابل للتفاوض"><span class="track"></span></label>
        <strong>السعر قابل للتفاوض</strong>
      </div>
    </div>
    <div class="section-card"><h3>٣. رقمك</h3>
      <label class="flabel" for="f_t">رقم موبايلك <span class="req">*</span></label>
      <input id="f_t" type="tel" inputmode="tel" maxlength="14" placeholder="01xxxxxxxxx" value="${esc(d.t || "")}" dir="ltr">
      <div class="field-err" id="f_t_err"></div>
      <label class="flabel" for="f_by">اسمك (اختياري)</label>
      <input id="f_by" type="text" maxlength="30" value="${esc(d.by || "")}">
      <label class="flabel" for="f_a">منطقتك في البلد (اختياري)</label>
      <input id="f_a" type="text" maxlength="30" placeholder="مثال: أول البلد" value="${esc(d.a || "")}">
    </div>
    <div class="section-card"><h3>شكل إعلانك في السوق</h3><div class="preview-box" id="preview"></div></div>
    <button class="btn accent full" id="submitBtn" type="submit">إرسال الإعلان للمراجعة</button>
  </form>`;
  const updCounts = () => {
    document.getElementById("nCount").textContent = `${document.getElementById("f_n").value.length}/70`;
    document.getElementById("dCount").textContent = `${document.getElementById("f_d").value.length}/400`;
  };
  const preview = () => {
    const n = document.getElementById("f_n").value.trim() || "اسم الحاجة";
    const p = normDigits(document.getElementById("f_p").value).replace(/[^\d]/g, "");
    document.getElementById("preview").innerHTML = cardHtml({
      id: "preview", n, p: p === "" ? 0 : +p, s: formCond, c: formCat, a: document.getElementById("f_a").value.trim(),
      ng: document.getElementById("f_ng").checked, ph: pics, ts: Date.now(), st: "ok"
    }).replace('href="#ad/preview"', 'href="#" onclick="return false"');
  };
  const refresh = () => { updCounts(); preview(); saveDraft(); };
  app.querySelectorAll("input,textarea").forEach(el => el.addEventListener("input", refresh));
  document.getElementById("catPick").addEventListener("click", e => {
    const b = e.target.closest("[data-fcat]"); if (!b) return;
    formCat = b.dataset.fcat;
    document.querySelectorAll("#catPick .cat-tile").forEach(t => t.setAttribute("aria-pressed", String(t.dataset.fcat === formCat)));
    fieldErr("f_c", ""); refresh();
  });
  document.getElementById("condSeg").addEventListener("click", e => {
    const b = e.target.closest("[data-cond]"); if (!b) return;
    formCond = b.dataset.cond;
    document.querySelectorAll("#condSeg button").forEach(t => t.setAttribute("aria-pressed", String(t.dataset.cond === formCond)));
    refresh();
  });
  document.getElementById("f_ph").addEventListener("change", async e => {
    const files = [...e.target.files].slice(0, 4 - pics.length);
    e.target.value = "";
    const hint = document.getElementById("photoHint");
    hint.hidden = false; hint.textContent = "بنجهز الصور...";
    for (const f of files) { const p = await shrink(f); if (p && pics.length < 4) pics.push(p); }
    hint.hidden = true; renderThumbs(); preview();
  });
  document.getElementById("addForm").addEventListener("submit", submitAd);
  updCounts(); preview();
}
function renderThumbs() {
  const t = document.getElementById("thumbs"); if (!t) return;
  document.getElementById("photoCount").textContent = `${pics.length}/4 - أول صورة هي الغلاف`;
  t.innerHTML = pics.map((p, i) => `
    <div class="thumb${i === 0 ? " cover" : ""}">
      <img src="${p}" alt="صورة ${i + 1}">
      <button type="button" class="rm" data-rm="${i}" aria-label="حذف الصورة ${i + 1}">${icon("i-x")}</button>
      ${i === 0 ? `<span class="cover-tag">الغلاف</span>` : `<button type="button" class="cover-btn" data-cover="${i}">خليها الغلاف</button>`}
    </div>`).join("");
  t.querySelectorAll("[data-rm]").forEach(b => b.addEventListener("click", () => { pics.splice(+b.dataset.rm, 1); renderThumbs(); }));
  t.querySelectorAll("[data-cover]").forEach(b => b.addEventListener("click", () => {
    const [p] = pics.splice(+b.dataset.cover, 1); pics.unshift(p); renderThumbs();
  }));
}
function shrink(f) {
  return new Promise(res => {
    const fr = new FileReader();
    fr.onload = () => {
      const im = new Image();
      im.onload = () => {
        const k = Math.min(1, 900 / Math.max(im.width, im.height));
        const c = document.createElement("canvas");
        c.width = Math.round(im.width * k); c.height = Math.round(im.height * k);
        c.getContext("2d").drawImage(im, 0, 0, c.width, c.height);
        res(c.toDataURL("image/jpeg", .62));
      };
      im.onerror = () => res(null); im.src = fr.result;
    };
    fr.onerror = () => res(null); fr.readAsDataURL(f);
  });
}
async function submitAd(e) {
  e.preventDefault();
  const v = id => document.getElementById(id).value.trim();
  const n = v("f_n"), pRaw = normDigits(v("f_p")).replace(/[^\d]/g, ""), t = normDigits(v("f_t")).replace(/[\s-]/g, "");
  let firstBad = null;
  const check = (id, ok, msg) => { if (!fieldErr(id, ok ? "" : msg) && !firstBad) firstBad = id; };
  check("f_n", !!n, "اكتب اسم الحاجة");
  check("f_c", !!formCat, "اختار تصنيف الحاجة");
  check("f_p", pRaw !== "" && +pRaw <= 10000000, pRaw === "" ? "اكتب السعر (0 لو ببلاش)" : "السعر كبير قوي، اتأكد منه");
  check("f_t", /^01\d{9}$/.test(t), "رقم الموبايل لازم يبقى 11 رقم ويبدأ بـ 01");
  if (firstBad) {
    const el = document.getElementById(firstBad) || document.getElementById("catPick");
    el.scrollIntoView({ behavior: "smooth", block: "center" });
    if (el.focus) el.focus({ preventScroll: true });
    return;
  }
  const dc = {
    n, d: v("f_d"), p: +pRaw, s: formCond, by: v("f_by"), a: v("f_a"), t,
    c: formCat, st: "wait", ng: document.getElementById("f_ng").checked, ph: pics.slice()
  };
  if (JSON.stringify(dc).length > 900000) { toast("الصور كبيرة، قلل عددها أو جرّب صور أصغر"); return; }
  const btn = document.getElementById("submitBtn");
  btn.disabled = true; btn.innerHTML = `<span class="spinner" aria-hidden="true"></span>بنبعت إعلانك...`;
  try {
    await fb.add(dc);
    localStorage.removeItem(DRAFT_KEY); pics = [];
    view = "success"; history.replaceState(null, "", "#success"); render(); window.scrollTo(0, 0);
  } catch (err) {
    btn.disabled = false; btn.textContent = "إرسال الإعلان للمراجعة";
    toast("حصل خطأ في الإرسال. اتأكد من النت وجرّب تاني");
  }
}
function renderSuccess() {
  app.innerHTML = `<div class="panel success">
    <div class="ok-ic">${icon("i-check")}</div>
    <h2>إعلانك وصل!</h2>
    <p class="hint">صاحب السوق هيراجعه، ولو تمام هيتنشر على طول والناس هتشوفه.</p>
    <div class="acts">
      <a class="btn accent" href="#">ارجع للسوق</a>
      <a class="btn ghost" href="#add">ضيف إعلان تاني</a>
    </div></div>`;
}

// ---------- admin ----------
function renderLogin() {
  app.innerHTML = `<div class="panel">
    <h2>دخول المشرف</h2>
    <p class="hint">الدخول بحساب جوجل الخاص بصاحب السوق بس.</p>
    <div class="field-err" id="login_err"></div>
    <button class="btn accent full" id="loginBtn" type="button">دخول بحساب جوجل</button></div>`;
  document.getElementById("loginBtn").addEventListener("click", () =>
    fb.signin().catch(() => fieldErr("login", "مقدرش أدخل. جرّب تاني")));
}
function renderAdmin() {
  app.innerHTML = `
  <div class="admin-head"><h2>لوحة المشرف</h2>
    <button class="btn ghost" id="logoutBtn" type="button">خروج</button></div>
  <div class="searchbar"><div class="searchbox">${icon("i-search")}
    <input id="adminQ" type="search" placeholder="ابحث في الإعلانات..." aria-label="بحث في الإعلانات" value="${esc(adminQ)}"></div></div>
  <div class="tabs" id="adminTabs"></div>
  <div id="adminList"></div>`;
  document.getElementById("logoutBtn").addEventListener("click", () => fb.signout());
  let deb = null;
  document.getElementById("adminQ").addEventListener("input", e => {
    clearTimeout(deb); deb = setTimeout(() => { adminQ = e.target.value; renderAdminList(); }, 200);
  });
  renderAdminList();
}
function renderAdminList() {
  const list = document.getElementById("adminList"), tabs = document.getElementById("adminTabs");
  if (!list) return;
  const w = ads.filter(x => x.st === "wait"), o = ads.filter(x => x.st === "ok");
  tabs.innerHTML = `
    <button class="tab" type="button" data-tab="wait" aria-pressed="${adminTab === "wait"}">في الانتظار (${w.length})</button>
    <button class="tab" type="button" data-tab="ok" aria-pressed="${adminTab === "ok"}">المنشورة (${o.length})</button>`;
  tabs.querySelectorAll("[data-tab]").forEach(b => b.addEventListener("click", () => { adminTab = b.dataset.tab; renderAdminList(); }));
  const s = normText(adminQ);
  const L = (adminTab === "wait" ? w : o)
    .filter(x => !s || normText(`${x.n} ${x.d || ""} ${x.t}`).includes(s))
    .sort((a, b) => tsMs(b) - tsMs(a));
  list.innerHTML = L.length ? L.map(adminItem).join("")
    : `<div class="state">${icon("i-check")}<p>${adminTab === "wait" ? "مفيش إعلانات مستنية مراجعة." : "مفيش إعلانات منشورة."}</p></div>`;
  list.querySelectorAll("[data-act]").forEach(b => b.addEventListener("click", () => adminAction(b)));
  list.querySelectorAll("[data-zoom]").forEach(b => b.addEventListener("click", () => {
    const x = findAd(b.dataset.id); openLightbox(safePics(x)[+b.dataset.zoom], x.n);
  }));
}
function adminItem(x) {
  const pics = safePics(x);
  return `<article class="item">
    <span class="status-chip${x.st === "ok" ? " ok" : ""}">${x.st === "ok" ? (x.sold ? "اتباع" : "منشور") : "في الانتظار"}</span>
    <h3>${esc(x.n)}</h3>
    <div class="price">${fmtPrice(x.p)}${x.ng ? ` <span class="nego">قابل للفصال</span>` : ""}</div>
    ${pics.length ? `<div class="strip">${pics.map((p, i) =>
      `<button type="button" data-zoom="${i}" data-id="${x.id}" aria-label="تكبير الصورة ${i + 1}"><img src="${p}" alt="${esc(x.n)}" loading="lazy"></button>`).join("")}</div>` : ""}
    <div class="info-card">
      ${x.d ? `<div class="kv"><b>الوصف</b><span>${esc(x.d)}</span></div>` : ""}
      <div class="kv"><b>الحالة</b><span>${esc(x.s)}</span></div>
      ${x.by ? `<div class="kv"><b>البائع</b><span>${esc(x.by)}</span></div>` : ""}
      ${x.a ? `<div class="kv"><b>المنطقة</b><span>${esc(x.a)}</span></div>` : ""}
      <div class="kv"><b>رقم البائع</b><span dir="ltr">${esc(x.t)}</span></div>
      <div class="kv"><b>وصل</b><span>${ago(tsMs(x))}</span></div>
    </div>
    <label class="flabel" for="cat_${x.id}">التصنيف</label>
    <select id="cat_${x.id}" aria-label="تصنيف الإعلان">
      <option value="">اختار التصنيف...</option>
      ${CATS.map(c => `<option ${c.name === x.c ? "selected" : ""}>${esc(c.name)}</option>`).join("")}
    </select>
    ${x.st === "wait" ? `<div class="reject-row">
      <label class="flabel" for="rej_${x.id}">سبب الرفض (اختياري)</label>
      <input id="rej_${x.id}" type="text" maxlength="120" placeholder="مثال: الصور مش واضحة"></div>` : ""}
    <div class="acts">
      ${x.st === "wait"
        ? `<button class="btn success" type="button" data-act="approve" data-id="${x.id}">${icon("i-check")}موافقة ونشر</button>
           <button class="btn danger-o" type="button" data-act="del" data-id="${x.id}">رفض</button>`
        : `<button class="btn" type="button" data-act="recat" data-id="${x.id}">حفظ التصنيف</button>
           <button class="btn ghost" type="button" data-act="sold" data-id="${x.id}">${x.sold ? "رجّعه للبيع" : "علّمه اتباع"}</button>
           <button class="btn danger-o" type="button" data-act="del" data-id="${x.id}">حذف</button>`}
    </div></article>`;
}
async function adminAction(b) {
  const id = b.dataset.id, act = b.dataset.act;
  const sel = document.getElementById("cat_" + id);
  try {
    if (act === "approve") {
      if (!sel.value) { toast("اختار التصنيف الأول"); sel.focus(); return; }
      await fb.upd(id, { c: sel.value, st: "ok" }); toast(`اتنشر في تصنيف ${sel.value}`);
    } else if (act === "recat") {
      if (!sel.value) { toast("اختار التصنيف"); return; }
      await fb.upd(id, { c: sel.value }); toast("اتحفظ التصنيف");
    } else if (act === "sold") {
      const x = findAd(id); await fb.upd(id, { sold: !x.sold }); toast(x.sold ? "رجع للبيع" : "اتعلّم إنه اتباع");
    } else if (act === "del") {
      if (b.dataset.sure !== "1") {
        b.dataset.sure = "1"; const old = b.textContent;
        b.textContent = "متأكد؟ دوس تاني للتأكيد";
        setTimeout(() => { b.dataset.sure = ""; b.textContent = old; }, 3500);
        return;
      }
      await fb.del(id); toast("اتشال الإعلان");
    }
  } catch (e) { toast("مقدرش أنفذ. تأكد إنك داخل بحساب المشرف"); }
}

// ---------- theme ----------
const themeBtn = document.getElementById("themeBtn");
function syncThemeIcon() {
  const dark = document.documentElement.dataset.theme === "dark" ||
    (!document.documentElement.dataset.theme && matchMedia("(prefers-color-scheme: dark)").matches);
  themeBtn.innerHTML = icon(dark ? "i-sun" : "i-moon");
}
themeBtn.addEventListener("click", () => {
  const dark = document.documentElement.dataset.theme === "dark" ||
    (!document.documentElement.dataset.theme && matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.dataset.theme = dark ? "light" : "dark";
  try { localStorage.setItem("gerdo_theme", document.documentElement.dataset.theme); } catch (e) {}
  syncThemeIcon();
});
syncThemeIcon();
document.getElementById("brand").addEventListener("click", e => {
  if (location.hash) { e.preventDefault(); location.hash = ""; }
});

// ---------- boot ----------
if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
listen();
route();
