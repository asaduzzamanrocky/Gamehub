# Batcave Gaming Lounge — Barishal

Static website for Batcave Gaming Lounge (dark black + gold fight-arena design), a gaming lounge in Barishal. Plain HTML, CSS and JavaScript with three.js and GSAP bundled in `assets/vendor`; no build step, no server, no database.

## Before going live
- Put the lounge's WhatsApp number in `WHATSAPP_NUMBER` at the top of `assets/ui.js`.
- Check prices, opening hours and the street address.

## Hosting
- **Vercel / Netlify / Cloudflare Pages:** deploy the folder as a static site. Security headers are set in `vercel.json` (Vercel) and `_headers` (Netlify / Cloudflare).
- **cPanel / Apache:** upload everything including `.htaccess`, which adds the security headers, forces HTTPS and blocks hidden and backup files.

## Credits
three.js (MIT), GSAP, Orbitron and Inter fonts (OFL), Soldier character from Adobe Mixamo, Robot Expressive by Quaternius (CC0). Everything else is original.

## Speed build (after editing assets/world.js)
The page loads one minified file, `assets/world.<hash>.js`, built from `assets/world.js` + three.js.
After changing `world.js` (or `style.css` / `ui.js`, to refresh their cache versions) run:

    npm i -g esbuild && NODE_PATH=$(npm root -g) node tools/build.mjs

The 3D scene picks a quality level for each device (low for 2–4 GB phones and old iPhones) and lowers
it further if the frame rate drops. Add `?quality=low|medium|high` to the URL to test a level.
