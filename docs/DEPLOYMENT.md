# 官网与仓库发布

## GitHub About

- Description: Local-first visual QA for AI-assisted web development. Capture multiple viewport screenshots, detect layout and console issues, compare baselines, and export actionable reports for Codex.
- Topics: `electron`, `react`, `typescript`, `developer-tools`, `visual-regression`, `responsive-design`, `web-testing`, `codex`, `ai-coding`, `local-first`
- Website: use the confirmed public Cloudflare Pages URL; do not enter an unverified domain.
- GitHub Pages expected project route: `https://fluenthaze.github.io/ViewCheck/` (verify after deployment).

## Cloudflare Pages

Use a **Pages** project (not a Workers application). Prefer Git integration with only the `FluentHaze/ViewCheck` repository selected, production branch `main`.

- Project name preference: `viewcheck` (check availability)
- Root directory: `website`
- Framework preset: None
- Build command: `npm run build`
- Build output directory: `dist`

If Direct Upload is needed instead, run `npm --prefix website run build` and upload only the generated contents of `website/dist`. A direct upload does not automatically redeploy after a GitHub push.

## GitHub Pages

In repository Settings → Pages, choose **GitHub Actions** as the publishing source. The repository's `.github/workflows/pages.yml` builds with the `/ViewCheck/` base and publishes the site after changes to website/main or via a manual workflow run. Wait for the production deployment to succeed and verify the root and English pages.

## Release gate

Before adding actual binaries as download links, validate the exact package on its target architecture. Confirm artifact version, SHA-256 and public download URL. Do not advertise Intel/Windows support before native validation. Use only synthetic screenshots for tests and documentation; never commit user capture data.
