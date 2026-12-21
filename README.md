# Solid Crown — Corporate Website

Source of **https://solidcrown.online**: a bilingual (English / Arabic) static site built with
HTML5, CSS3 and vanilla JavaScript. It has no framework and no runtime dependencies.

## Develop

```bash
npm ci
npm run serve          # http://127.0.0.1:8000
```

- English pages (`*.html`) are the source. `ar/*.html` is generated from `i18n/ar.json` by
  `npm run i18n`. Do not edit `ar/` by hand.
- After any CSS/JS change, run `npm run stamp`. It refreshes the `?v=` cache hashes in every page.

## Publish

```bash
./scripts/push.sh "Describe the change"
```

The script refreshes the hashes and Arabic pages, runs the checks and browser QA, commits, pushes to
`main` and follows the GitHub Actions run until the live site is verified.

## CI/CD (`.github/workflows/ci-cd.yml`)

| Trigger                  | What runs                                                                                     |
| ------------------------ | --------------------------------------------------------------------------------------------- |
| Any branch, pull request | CI: stamps, Arabic pages, ESLint, Prettier, browser QA, release ZIP + manifest + SHA-256      |
| Push to `main`           | CI, then deployment of that exact ZIP over SFTP, live verification, GitHub Release (rollback) |

- Only allowlisted website files are uploaded, in this order: `assets/`, `css/`, `js/`, root files,
  `ar/`, the pages, then `build.json` last. Nothing on the server is deleted.
- The SSH host key is pinned. Credentials live only in the `solidcrown-landing-page-production`
  environment secrets.
- Only one deployment runs at a time. A run whose commit is no longer the tip of `main` skips its
  deployment.
- `https://solidcrown.online/build.json` shows the live release and commit.

**Rollback:** `git revert` the faulty commit and push. Every deployed release is also attached to a
GitHub Release (ZIP, manifest, SHA-256).
