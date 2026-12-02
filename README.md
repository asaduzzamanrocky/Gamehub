# Joypit gaming lounge — Barishal

Static website for Joypit, a gaming lounge in Barishal. Plain HTML, CSS and JavaScript with three.js and GSAP bundled in `assets/vendor`; no build step, no server, no database.

## Before going live
- Put the lounge's WhatsApp number in `WHATSAPP_NUMBER` at the top of `assets/ui.js`.
- Check prices, opening hours, the tournament date (`CUP_DATE`) and the street address.

## Hosting
- **Vercel / Netlify / Cloudflare Pages:** deploy the folder as a static site. Security headers are set in `vercel.json` (Vercel) and `_headers` (Netlify / Cloudflare).
- **cPanel / Apache:** upload everything including `.htaccess`, which adds the security headers, forces HTTPS and blocks hidden and backup files.

## Credits
three.js (MIT), GSAP, Orbitron and Inter fonts (OFL), Soldier character from Adobe Mixamo, Robot Expressive by Quaternius (CC0). Everything else is original.
