# ViewCheck website

ViewCheck's bilingual product website is a static, dependency-free Node.js build. The entry points are Simplified Chinese and English; navigation, content, examples and FAQs work without JavaScript. A small local script enhances the page with native-scroll chapters, a progress rail and interactive demo controls. Desktop scroll chapters are enabled only when the viewport is sufficiently wide/tall and reduced motion is off; mobile and reduced-motion users can select the illustrative chapters manually. The illustrated workbench is explicitly a concept preview, not an actual app screenshot.

## Local preview

Requires Node.js 20 or higher.

```bash
npm run build
npm run preview
```

Open <http://127.0.0.1:4173/> (Chinese) or <http://127.0.0.1:4173/en/>. Run `npm test` to check generation for both hosting bases.

Optional real browser regression: with Node.js 22+ and Google Chrome installed, run `npm run test:browser`. Set `CHROME_BIN` to another installed Chromium executable if necessary. The script starts temporary loopback-only preview and DevTools endpoints, uses a disposable browser profile, and checks Chinese/English at 390px and 1280px on each hosting base, including link paths, no-script content, responsive overflow, scroll chapter progression and reversal, keyboard demo controls, reduced motion, mouse/keyboard disclosure, and HTTP 404. It prints a temporary path containing screenshots for manual review.

## Deployment

- **Cloudflare Pages:** Project root `website`, framework preset None, build command `npm run build`, build output `dist`. If using direct upload, build from `website` and upload the **contents** of `website/dist`.
- **GitHub Pages (project site):** Run `npm --prefix website run build:github` from the repository root and upload `website/dist` as the Pages artifact. The output uses the `/ViewCheck/` base (not `/`).
- To preview GitHub Pages locally, run `npm run build:github` then `npm run preview -- --base /ViewCheck/` and open <http://127.0.0.1:4173/ViewCheck/>.

## Content and links

Edit `src/content.mjs` to update both locale pages; styles and favicon are stored in `src/`. Do not link installers until the actual published release assets and compatibility are verified. The values in `verifiedRelease` in `build.mjs` must match the verified public release page and actual Apple Silicon DMG/ZIP and Windows x64 Setup/portable assets. A missing or invalid value fails generation rather than silently linking to an unverified package. Update both locales and regression expectations whenever the confirmed release version changes.
