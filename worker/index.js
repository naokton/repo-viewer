// Cloudflare Worker: serves site/ as static assets, plus the ZIP of a GitHub commit at
// zip/<owner>/<repo>/<sha>, so the app can download a whole repository in one request.
// GitHub's archive downloads refuse cross-site requests, so the page cannot fetch them itself.
// Requests for files in site/ are answered from the assets without running this code.
const ZIP = /\/zip\/([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)\/([0-9a-f]{40})$/;
// every reply to zip/ carries this header, so the app can tell this endpoint from a host without it
const MARK = { 'x-rv-zip': '1' };
const fail = status => new Response(null, { status, headers: { ...MARK, 'cache-control': 'no-store' } });

export default {
  async fetch(req, env, ctx) {
    const u = new URL(req.url),
      m = ZIP.exec(u.pathname);
    // the app's page at / (wrangler.jsonc turns off the assets' own index.html handling)
    if (u.pathname === '/') return env.ASSETS.fetch(new Request(new URL('/index.html', u), req));
    // zip/ alone: the app asks whether this host serves ZIPs before it sends a GitHub token here
    if (u.pathname === '/zip/')
      return new Response(null, { status: 204, headers: { ...MARK, 'cache-control': 'no-store' } });
    if (!m) return env.ASSETS.fetch(req);
    if (req.method !== 'GET') return fail(405);
    // browsers say where a request comes from; only the app's own pages may use this
    const site = req.headers.get('sec-fetch-site');
    if (site && site !== 'same-origin') return fail(403);
    const [, owner, repo, sha] = m,
      auth = req.headers.get('authorization');
    // a public commit's ZIP never changes, so it is kept at the edge; a private one (sent with the user's GitHub
    // token) is never kept. The Cache API needs a custom domain: on *.workers.dev nothing is kept
    const key = new Request(u.origin + u.pathname);
    if (!auth) {
      const hit = await caches.default.match(key);
      if (hit) return hit;
    }
    // public: codeload directly, which does not count against the API limit; private: the API, which redirects
    // to a short-lived codeload address
    const src = auth
      ? `https://api.github.com/repos/${owner}/${repo}/zipball/${sha}`
      : `https://codeload.github.com/${owner}/${repo}/zip/${sha}`;
    let r;
    try {
      r = await fetch(src, {
        headers: { 'user-agent': 'repo-viewer', ...(auth ? { authorization: auth } : {}) },
      });
    } catch (e) {
      return fail(502);
    }
    if (!r.ok) return fail(r.status === 404 || r.status === 401 || r.status === 403 ? r.status : 502);
    const headers = {
      ...MARK,
      'content-type': 'application/zip',
      'cache-control': auth ? 'private, no-store' : 'public, max-age=31536000, immutable',
    };
    const len = r.headers.get('content-length');
    if (len) headers['content-length'] = len;
    const out = new Response(r.body, { headers });
    if (!auth) ctx.waitUntil(caches.default.put(key, out.clone()));
    return out;
  },
};
