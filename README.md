# Solid Crown — Corporate Website

Source of **https://solidcrown.online**: a bilingual (English / Arabic) static site built with
HTML5, CSS3 and vanilla JavaScript. It has no framework and no runtime dependencies.

## Develop

```bash
npm ci
npm run serve          # http://127.0.0.1:8000
```

- **Arabic is the default language.** Edit the English source pages in `src/pages/*.html`. `npm run i18n`
  (`tools/build-i18n.mjs`, dictionary `i18n/ar.json`) generates the Arabic pages at the site root
  (`/*.html`) and the English pages under `/en/`. Do not edit the generated root or `en/` pages by hand.
- Legacy `/ar/…` URLs and retired pages are permanent 301 redirects defined in `.htaccess`
  (the local server applies the same rules). `sitemap.xml` is generated with hreflang alternates.
- After any CSS/JS change, run `npm run stamp`. It refreshes the `?v=` cache hashes in every page.

## Publish

```bash
./scripts/push.sh "Describe the change"
```

The script refreshes the hashes and Arabic pages, runs the checks and browser QA, commits, pushes to
`main` and follows the GitHub Actions run until the live site is verified. Changes to the deployment
machinery (`.github/`, `tools/deploy/`, `scripts/`) need `--pipeline` and also run the deployment safety tests.

## CI/CD v2

| Trigger                  | What runs                                                                                                     |
| ------------------------ | ------------------------------------------------------------------------------------------------------------- |
| Any branch, pull request | CI only: **Validate** (static checks, deployment tests and browser QA in parallel) and **Build**. No secrets. |
| Push to `main`           | **Deploy** that exact release, live verification, GitHub Release kept for rollback, failure notification.     |
| Manual (`ops.yml`)       | rollback · recover · backup · break-stale-lock, through the same engine, lock and concurrency group.          |

**What a deployment does** (`tools/deploy/`, no remote shell, SFTP only):

1. Verifies the staged release against its manifest (allowlisted paths, no traversal, no symlinks).
2. Takes the exclusive production lock on the server (also serialized by GitHub concurrency).
3. Reads the files it manages from production and **compares them with the previous successful manifest**.
   Any unexpected change (`.htaccess` first) stops the deployment before anything is modified.
4. **Backs up** every file it will replace or delete into a private directory on the server, outside the web
   root (`../.solidcrown-deploy/`, mode 700), and reads the backup back to verify it. Backups are never
   published in Git, Actions artifacts or Releases. If the backup cannot be made, nothing is deployed.
5. Writes a journal, uploads only changed files (assets first, `build.json` last), checks every uploaded file
   by checksum, then verifies the live site byte for byte and the critical routes.
6. Removes obsolete files **only if the previous manifest lists them**, they are unchanged on the server and
   they are not protected. Unknown files, hosting files and directories are never deleted. Without a valid previous
   manifest, cleanup is disabled.
7. Any failure after production was touched restores the exact previous state from the backup (re-creating
   deleted files, removing files this deployment created), re-verifies production and reports the result.
   If even that fails the run ends as **CRITICAL** and further deployments are blocked until `recover` succeeds.

Exit codes: `0` ok · `10` configuration · `20` invalid manifest/path · `30` drift (nothing changed) ·
`40` backup failed (nothing changed) · `50` failed and restored · `60` verification failed and restored ·
`70` CRITICAL · `80` locked. `verify-live`: `1` integrity · `3` connectivity · `4` time budget.

**Operate**

```bash
./scripts/status.sh              # local branch, runs, what production serves
./scripts/deploy-plan.sh         # what the next deployment would add, change and delete (read-only)
./scripts/verify.sh [tag]        # production vs a release, byte for byte
./scripts/releases.sh [list|show|download|previous]
./scripts/rollback.sh [tag]      # restore an earlier release (same lock, backup and verification)
./scripts/rollback.sh recover    # finish/undo an interrupted deployment from the server journal
./scripts/backup.sh              # private backup of all managed production files
```

**Tests:** `npm run test:deploy` (simulated SFTP with fault injection, real OpenSSH on localhost, HTTP
verification), `npm run lint:workflows` (pinned actions, permissions, secret scope, injection).

**Security:** the SSH host key is pinned and re-verified on every run; secrets exist only in the
`solidcrown-landing-page-production` environment and only the `main` deploy and manual operations jobs can read
them; third-party actions are pinned to commit SHAs; `.github/CODEOWNERS` covers the deployment machinery.
`https://solidcrown.online/build.json` shows the live release and commit.
