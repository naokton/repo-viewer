# Repo Viewer

A fast, offline-capable reader for GitHub repositories and Markdown, made for iPad and phones.
It is one static page (`site/index.html`) with its JavaScript modules and styles in `site/app/` and vendored libraries in
`site/lib/` — no server, no build step. Everything in `site/` is published; everything outside it is development tooling.

## Features

- Open a repository straight from GitHub (files load on demand and are cached on the device), or import a ZIP
- File tree, breadcrumbs, back/forward with scroll position
- Syntax highlighting (GitHub colorblind palette, JetBrains Mono), wrap, font size
- Markdown preview with Mermaid diagrams, relative links and images
- Outline column, go to definition, find references, file name and full-text search
- Markdown translation with your own Anthropic API key (choose language, model and effort; results are cached per setting)
- Light / dark / auto theme, installable as a Home Screen app, works offline

## Deploy on GitHub Pages

1. Fork or push this repository to GitHub.
2. Settings → Pages → Build and deployment → Source: *GitHub Actions*.
3. Push to `main` (or run the *Pages* workflow by hand). It publishes the contents of `site/`.
4. Open `https://<user>.github.io/<repo>/`. On iPad/iPhone use Safari → Share → *Add to Home Screen*.

Any static host works too: serve the contents of `site/` as they are (keep `.nojekyll` when deploying from a branch).

## Deploy on Cloudflare (optional)

`wrangler.jsonc` and `worker/index.js` serve `site/` from Cloudflare Workers, plus one endpoint,
`zip/<owner>/<repo>/<sha>`, that relays the ZIP of a GitHub commit (GitHub's archive downloads refuse requests from
other sites, so the page cannot fetch them itself). Search then downloads a large repository in one request.
Public ZIPs are kept at Cloudflare's edge (on a custom domain; `*.workers.dev` has no cache); for a private
repository the app sends your GitHub token to this Worker, which passes it to `api.github.com` and keeps nothing.

1. Create an API token from the *Edit Cloudflare Workers* template.
2. In this repository, add an environment `cloudflare` with the secrets `CLOUDFLARE_API_TOKEN` and
   `CLOUDFLARE_ACCOUNT_ID`.
3. Run the *Cloudflare* workflow by hand.

Elsewhere, such as on GitHub Pages, the endpoint is missing and the app downloads files one by one as before.
A new address is a new origin: the library, keys and cached files saved on the old one do not move with it.

## Keys (optional)

Open **Settings** in the Library.

- **Anthropic API key** — needed only for translation. Calls go directly from your browser to `api.anthropic.com`
  and are billed to that key. Create a dedicated key with a spending limit.
- **GitHub token** — fine-grained, read-only *Contents*. Needed for private repositories and raises the API limit
  from 60 to 5,000 requests per hour. Sent only to `api.github.com`, and, when the app is hosted on Cloudflare,
  to its own Worker, which passes it on to `api.github.com` to download a private repository as one ZIP.

Keys stay in this browser (localStorage, or sessionStorage if “Remember on this device” is off).
The page loads no third-party scripts, and a Content-Security-Policy limits network access to
GitHub and Anthropic.

## Notes

- Every file and folder has its own link to bookmark or share. Links to GitHub repositories also open on
  other devices.
- Full-text search and go-to-definition download every text file of a GitHub repository the first time
  (shown as progress); later searches use the on-device cache. Hosted on Cloudflare (below), a repository with
  many files comes down as one ZIP of its commit instead of a request per file.
- Storage is per browser and per Home Screen app. Library → *Storage diagnostics* shows whether data survives
  restarts and whether persistent storage was granted.

## Third-party libraries

fflate 0.8.2 (MIT), marked 15.0.12 (MIT), DOMPurify 3.5.0 (MPL-2.0 OR Apache-2.0),
highlight.js 11.11.1 (BSD-3-Clause), Mermaid 11.17.2 (MIT). Fonts from Google Fonts
(JetBrains Mono, Roboto, Roboto Mono — OFL / Apache-2.0).

## Development

The site needs no build step; `package.json` only pins the development tools.

```sh
npm ci                                        # Playwright and Prettier, from the lockfile
npx playwright install --only-shell chromium  # once
npm test                                      # browser smoke test; GitHub and Anthropic are simulated
npm run format                                # Prettier for site/app/, site/sw.js, tests/ and worker/
npx wrangler@4.169.1 dev                      # the Cloudflare Worker locally, with the zip/ endpoint
```

The smoke test, `npm run format:check` and a [zizmor](https://docs.zizmor.sh/) audit of the workflows run on every pull
request. Dependabot proposes updates to the pinned actions and tools weekly.
