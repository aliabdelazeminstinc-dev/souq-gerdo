# Souq Gerdo — rebuild changelog

Files: `index.html` + `styles.css` + `app.js` (ES module, no build step),
`admin.html` (redirects to `index.html#admin`, old link keeps working),
`manifest.json`, `sw.js`, `icon.svg`, `icon-192.png`, `icon-512.png`,
`og.png`, `firestore.rules`. Old version kept in `backup/`.

**Deploy order matters:** publish `firestore.rules` in the Firebase console
(Firestore Database > Rules > paste > Publish) BEFORE uploading the new site
files, because the new client sends `serverTimestamp()` for `ts` and a
seller-suggested category in `c`, which the previously published rules reject.

## P0 — Bugs & security
1. **XSS via image data — fixed.** `safeImg()` accepts only
   `data:image/(jpeg|png|webp);base64,...` or Firebase Storage https URLs;
   everything else is dropped. Images render via `<img src>` (escaped),
   never `background-image:url(...)`. No inline `style=""` remains anywhere.
2. **Firestore rules — written** in `firestore.rules`: public create only
   with `st == "wait"`, typed/length-checked fields, Egyptian phone regex,
   max 4 images, `ts == request.time`; public read only `st == "ok"`;
   update/delete admin-only (verified email). Includes `ng` and allows the
   seller-suggested category in `c` (admin can change it on approval).
   Needs the one-time console publish above.
3. **Search wiped by category tap — fixed.** Category taps re-render only
   the grid; search text, sort choice and chips scroll position survive.
4. **Admin login unreachable — fixed.** Footer "دخول المشرف" link + `#admin`
   route; `admin.html` redirects there.
5. **Load failure looked like "no ads" — fixed.** Real error state with a
   "جرّب تاني" retry button that re-subscribes.
6. **Client-forged `ts` — fixed.** New ads use `serverTimestamp()`; legacy
   numeric `ts` (and pending timestamps) still render and sort correctly.
7. **Dead code — removed** (`phone` action, empty `save()`); `by` is now a
   real optional seller-name field again.
8. **Arabic-Indic digits — fixed.** ٠١٠… and Persian digits are normalized
   before phone/price validation.
9. **Dangling area dash — fixed.** Separator and pin render only when an
   area exists.

## P1 — UX & performance
- **Images/Storage — deliberately not migrated.** Firebase Storage requires
  enabling billing/a card, which the owner explicitly refused. Images stay
  compressed base64 (max 900px, JPEG q0.62, ≤4, doc-size guard), validated
  strictly, `loading="lazy"`, and the grid paginates client-side
  (24 + "عرض المزيد"). Legacy base64 ads render as before.
- **Search — fixed:** alef/ة/ى normalization, tashkeel/tatweel stripping,
  Latin case-insensitive ("test" matches "Test"), digit conversion, 250ms
  debounce, clear button.
- **Result count — fixed:** لا يوجد / إعلان واحد / إعلانين / 3–10 إعلانات /
  11+ إعلان, plus "في <تصنيف>" and removable active-filter chip; no count
  shown while loading.
- **Ad sheet — fixed:** Escape closes, focus trap + focus return, body
  scroll locked, `#ad/<id>` hash routing (Android Back closes the ad;
  shareable WhatsApp links), full-width swipe gallery with dots and
  tap-to-zoom lightbox, sticky contact bar (اتصل بالبائع / واتساب with the
  number on its own line, WhatsApp green darkened to #128C4A for contrast),
  share button (Web Share API → clipboard fallback), report button
  (mailto to admin with the ad link), safety-tips box.
- **Add-ad form — fixed:** labels tied with for/id, accessible toggle
  (theme-aware track), inline per-field errors with scroll-to-first-error,
  required marks, seller-suggested category tiles, optional area + seller
  name, big dashed photo dropzone with 0/4 counter, compressing hint,
  cover selection ("خليها الغلاف"), character counters (70/400), live
  preview card, submit spinner, success screen with two actions, draft
  saved to localStorage.
- **States — fixed:** skeleton cards with shimmer, distinct empty states
  (no ads yet → "ضيف أول إعلان"; no results → reset button), error state.
- **Price — fixed:** thousands separators everywhere, integer-only input,
  sane max (10,000,000, also enforced in rules), 0 renders "ببلاش".
- **Toasts — fixed:** single replaced toast, `role="status"`, `aria-live`.
- **Seller edit/sold — partial:** sold state exists (`sold` flag, dimmed
  card + "اتباع" ribbon, admin can toggle it). A no-login seller edit token
  was **not** implemented: with public read of approved ads, any token/hash
  stored in the doc is readable, and Firestore rules cannot hash-compare,
  so a client token would be forgeable. Safe version needs a callable
  function (billing) or phone-OTP auth — left for the owner to decide.

## P2 — Visual design
- IBM Plex Sans Arabic (400/500/700) with preconnect + `display=swap`,
  system-font fallback; type scale 12/14/16/18/20/24/28, tabular prices.
- Full design tokens for light/dark from the spec; header stays deep navy
  in both modes; theme toggle persisted in localStorage.
- SVG logo (price-tag mark) in header, favicon, PWA icons and OG image;
  consistent inline SVG icon set replaces all emoji (zero emoji in UI).
- Compact sticky header (no wrapping CTA), sticky search bar, category
  icon tiles with tints + edge fade (wrap on desktop), responsive grid
  2/3/4 columns up to 1200px, mobile FAB "+ أضف إعلان".
- Cards: 4:3 `object-fit:cover` image, color-coded condition badges
  (shortened "محتاج صيانة"), photo-count icon chip, price-first hierarchy,
  2-line title clamp, "قابل للفصال" outline chip under price, hover lift /
  press scale, `prefers-reduced-motion` respected, valid
  `<article><a>` markup with `alt` text.
- Admin: search, tab counts, image zoom, optional rejection-reason field,
  clearer two-step delete confirmation, sold toggle.
- All colors/sizes/radii/shadows come from tokens; logical CSS properties
  throughout; min 44px tap targets.

## P3 — SEO, sharing & PWA
- Real meta description, Open Graph + Twitter card with branded 1200×630
  `og.png`, `theme-color`.
- `icon.svg` favicon, apple-touch-icon, `manifest.json`, and `sw.js`
  caching the app shell only (Firestore traffic never cached), so the site
  can be added to the home screen.

## Verification done locally
- `node --check app.js`; unit tests for `safeImg` (XSS payloads rejected,
  data:image/svg rejected), digit normalization, search normalization
  (أحمد=احمد, test=Test, ة=ه), Arabic count plurals, price formatting,
  HTML escaping — all pass.
- Static checks: zero inline `style=""`, zero emoji, zero
  `background-image` in `index.html`/`app.js`.
- Local HTTP server: all files serve 200.
- Not verified here (no headless browser in this environment): pixel-level
  screenshots at 375/1440, Lighthouse scores, live Firebase round-trip,
  and the rules publish itself. The mockup-approval step was skipped
  because the owner ordered full execution of the spec as sent.
