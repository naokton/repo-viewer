// Browser smoke test: routing, reloads, Back, ZIP and GitHub imports, translation.
// Run from the repository root:  node tests/smoke.js
// Needs Playwright with Chromium (npm i -g playwright && npx playwright install --only-shell chromium).
// GitHub and Anthropic are simulated, so no network access or keys are needed.
const http = require('http'),
  fs = require('fs'),
  path = require('path'),
  assert = require('assert');
const { chromium } = require('playwright');
const { zipSync, strToU8 } = require('../site/lib/fflate.js');

// the published site; the server below serves it at /
const ROOT = path.resolve(__dirname, '..', 'site');
const TYPES = {
  '.html': 'text/html',
  '.css': 'text/css',
  '.js': 'text/javascript',
  '.json': 'application/json',
  '.webmanifest': 'application/manifest+json',
  '.png': 'image/png',
};
const server = http.createServer((req, res) => {
  const p = path.join(ROOT, decodeURIComponent(new URL(req.url, 'http://x').pathname));
  if (!p.startsWith(ROOT)) {
    res.writeHead(403);
    return res.end();
  }
  fs.readFile(fs.existsSync(p) && fs.statSync(p).isDirectory() ? path.join(p, 'index.html') : p, (err, data) => {
    if (err) {
      res.writeHead(404);
      return res.end();
    }
    res.writeHead(200, { 'content-type': TYPES[path.extname(p)] || 'text/html' });
    res.end(data);
  });
});

const zip = files => Buffer.from(zipSync(Object.fromEntries(Object.entries(files).map(([k, v]) => [k, strToU8(v)]))));
const DEMO = zip({
  'demo/README.md':
    '# Demo\n\nSee [the code](src/my%20dir/a%20b.js) and [the guide](//docs.example.com/guide).\n\n## constructor\n',
  'demo/src/my dir/a b.js': 'function foo(){}\n',
  'demo/z.txt': 'x\n',
  // the second diagram tries to bring its own CSS, navigate the app tab and move the app to another address
  'demo/docs/diagram.md':
    '# Diagram\n\n```mermaid\nflowchart LR\n  A --> B\n```\n\n' +
    '```mermaid\n%%{init: {"themeCSS": "} body { display: none } x {"}}%%\nflowchart LR\n  C --> D\n' +
    '  click C "https://evil.example/navC"\n  click D href "#lib" _self\n```\n',
  'demo/lib/x.ex': 'defmodule X do\n  def hi, do: :ok\nend\n',
  // Markdown that tries to restyle or cover the app, post a form, trigger app actions, shadow app elements,
  // navigate the app, or load from another host
  'demo/docs/hostile.md': [
    '# Hostile',
    'Text.',
    '<style>body{display:none}</style>',
    '<form action="https://evil.example/"><input name="k"></form>',
    '<button data-act="remove" data-id="demo">Delete demo</button>',
    '<input id="skey" value="attacker">',
    '<a href="https://evil.example/" style="position:fixed;inset:0;z-index:99999">cover</a>',
    '<div popover id="fake">Fake settings</div><button popovertarget="fake">Open</button>',
    '<div class="ovl"><a href="https://evil.example/ovl">Session expired</a></div>',
    '<aside class="toast">fake tree</aside>',
    '<dialog open>fake dialog</dialog>',
    '<span class="seg"><button data-v="x">seg</button></span>',
    '<svg width="10" height="10" overflow="visible"><rect x="-5000" y="-5000" width="10000" height="10000"/></svg>',
    '<map name="m"><area href="#lib" shape="default"></map>',
    '<label for="skey">label</label>',
    '<img srcset="https://evil.example/s.png 2x" src="https://evil.example/i.png" alt="i">',
    '<picture><source srcset="https://evil.example/p.png"><img src="https://evil.example/p2.png" alt="p"></picture>',
    '<video poster="https://evil.example/v.png"></video>',
    '[bare](http:evil.example/bare) [mail](mailto:a@b.c) [js](javascript:alert(1)) [up](../README.md)',
    '- [x] task',
    '<a name="reset"></a>Reset',
    '<h2 id="custom-id">Custom</h2>',
  ].join('\n\n'),
});
const OTHER = zip({ 'other/notes.md': '# Notes\n\nHello world.\n' });

const evilRequests = [];
const apiPaths = []; // GitHub API paths requested, still encoded
// acme/big has enough files that a content search asks for the ZIP of the whole commit
const BIG = Array.from({ length: 50 }, (_, i) => `f${String(i).padStart(2, '0')}.txt`);
const fileBody = url => (url.endsWith('app.js') ? 'const a = 1;' : /\/big\//i.test(url) ? 'a needle here\n' : '# Hi');
const BIG_ZIP = zip(Object.fromEntries(BIG.map(n => ['Acme-Big-abc1234/' + n, 'a needle here\n'])));
async function mockApis(page) {
  await page.route('https://api.github.com/**', r => {
    const u = new URL(r.request().url()),
      json = o => r.fulfill({ json: o }),
      big = u.pathname.toLowerCase().startsWith('/repos/acme/big/') || u.pathname.toLowerCase() === '/repos/acme/big';
    apiPaths.push(u.pathname);
    if (/\/git\/trees\//.test(u.pathname) && big)
      return json({ tree: BIG.map(path => ({ type: 'blob', path, size: 14 })), truncated: false });
    if (/\/git\/trees\//.test(u.pathname))
      return json({
        tree: [
          { type: 'blob', path: 'README.md', size: 5 },
          { type: 'blob', path: 'src/app.js', size: 12 },
        ],
        truncated: false,
      });
    if (/\/commits\//.test(u.pathname)) return json({ sha: 'abc1234def' });
    if (/\/contents\//.test(u.pathname)) return r.fulfill({ body: fileBody(u.pathname) });
    return json({ full_name: big ? 'Acme/Big' : 'Acme/Tools', default_branch: 'main', private: false });
  });
  await page.route('https://raw.githubusercontent.com/**', r => r.fulfill({ body: fileBody(r.request().url()) }));
  await page.route('https://api.anthropic.com/**', r =>
    r.fulfill({
      headers: { 'content-type': 'text/event-stream' },
      body:
        ['# メモ\n\nこんにちは。']
          .map(
            t =>
              `event: content_block_delta\ndata: ${JSON.stringify({ type: 'content_block_delta', delta: { type: 'text_delta', text: t } })}\n\n`,
          )
          .join('') +
        `event: message_delta\ndata: ${JSON.stringify({ type: 'message_delta', delta: { stop_reason: 'end_turn' } })}\n\n`,
    }),
  );
}

// every script and stylesheet the page loads, and every app module, must be in the service worker's offline list
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8'),
  SW = read('sw.js');
for (const src of [
  ...[...read('index.html').matchAll(/<(?:script[^>]* src|link rel="stylesheet" href)="([^"]+)"/g)].map(m => m[1]),
  ...fs.readdirSync(path.join(ROOT, 'app')).map(f => 'app/' + f),
])
  if (!/^https?:/.test(src)) assert(SW.includes(`'${src}'`), `${src} is missing from SHELL in sw.js`);

(async () => {
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const BASE = `http://127.0.0.1:${server.address().port}/`;
  const browser = await chromium.launch(),
    page = await browser.newPage(),
    errors = [];
  page.setDefaultTimeout(5000);
  page.on('console', m => {
    if (m.type() === 'error') errors.push(`console: ${m.text()} (after step ${passed})`);
  });
  page.on('pageerror', e => errors.push(`${e.message} (after step ${passed})`));
  // requests to the host hostile Markdown names: "<type> <url> <referer or ->"
  page.on('request', q => {
    if (new URL(q.url()).hostname === 'evil.example')
      evilRequests.push(`${q.resourceType()} ${q.url()} ${q.headers().referer || '-'}`);
  });
  await page.route('https://evil.example/**', r =>
    r.fulfill({
      contentType: 'image/png',
      body: Buffer.from(
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
        'base64',
      ),
    }),
  );
  await mockApis(page);
  let passed = 0;
  const hash = () => decodeURIComponent(new URL(page.url()).hash);
  const text = sel => page.textContent(sel).then(t => t.replace(/\s+/g, ' '));
  // run one named check and count it; a failure names the step, plus detail() when given
  async function step(name, check, detail) {
    try {
      await check();
      passed++;
    } catch (e) {
      assert.fail(`${name}: ${detail ? await detail() : e.message.split('\n')[0]}`);
    }
  }
  // wait until the address and the page text match
  const expect = (name, want, contains) =>
    step(
      name,
      () =>
        page.waitForFunction(
          ([w, c]) =>
            decodeURIComponent(location.hash) === w &&
            (!c ||
              // the page's text, including Markdown drawn in shadow roots
              [...document.querySelectorAll('main *')]
                .reduce(
                  (t, e) => (e.shadowRoot ? t + ' ' + e.shadowRoot.textContent : t),
                  document.querySelector('main').textContent,
                )
                .includes(c)),
          [want, contains],
        ),
      async () => `address ${hash()} (wanted ${want}), page "${(await text('main')).slice(0, 80)}"`,
    );
  const shows = (name, sel) => step(name, () => page.waitForSelector(sel));
  const go = async h => {
    await page.goto(BASE + h);
  };
  const importZip = async (buf, name) => {
    await page.setInputFiles('#zf', { name, mimeType: 'application/zip', buffer: buf });
  };

  try {
    await go('');
    await expect('first visit shows Welcome', '', 'Welcome to Repo Viewer');
    await importZip(DEMO, 'demo.zip');
    await expect('ZIP import opens its top folder', '#zip/demo/', '6 files');
    await step("a folder's README is drawn in a styled shadow root", async () =>
      assert.deepStrictEqual(
        await page
          .waitForFunction(() => {
            const host = document.querySelector('#rd article.md'),
              h = host?.shadowRoot?.querySelector('h1');
            return h && [host.childNodes.length, h.textContent, getComputedStyle(h).fontSize];
          })
          .then(h => h.jsonValue()),
        [0, 'Demo', '26px'],
      ),
    );
    await page.click('#main .list a[href$="/src/"]');
    await expect('folder link', '#zip/demo/src/', 'my dir');
    await page.click('#main .list a[href$="/my%20dir/"]');
    await expect('nested folder with a space', '#zip/demo/src/my dir/', 'a b.js');
    await page.reload();
    await expect('reload keeps the folder', '#zip/demo/src/my dir/', 'a b.js');
    await page.click('#main .list a[href$="a%20b.js"]');
    await expect('file link', '#zip/demo/src/my dir/a b.js', 'function');
    await page.reload();
    await expect('reload keeps the file', '#zip/demo/src/my dir/a b.js', 'function');
    await page.goBack();
    await expect('Back returns to the folder', '#zip/demo/src/my dir/', 'a b.js');
    await go('#zip/demo/README.md');
    await shows('the in-app Back button knows the file shown before', '#nb:not([disabled])');
    await step('a protocol-relative link stays external, and a heading named constructor gets its anchor', async () =>
      assert.deepStrictEqual(
        await page.evaluate(() => {
          const root = document.querySelector('#body .md').shadowRoot;
          return [
            root.querySelector('a[href="https://docs.example.com/guide"]')?.target,
            root.querySelector('h2')?.dataset.anchor,
          ];
        }),
        ['_blank', 'constructor'],
      ),
    );
    await page.click('.md a[href$="a%20b.js"]');
    await expect('relative Markdown link', '#zip/demo/src/my dir/a b.js', 'function');

    await go('#lib');
    await page.click('#addbtn');
    await importZip(OTHER, 'other.zip');
    await expect('second ZIP import', '#zip/other/', '1 file');
    await go('#zip/demo/src/my dir/a b.js');
    await expect('address switches repository', '#zip/demo/src/my dir/a b.js', 'function');
    await page.goBack();
    await expect('Back switches repository again', '#zip/other/', '1 file');
    await go('');
    await expect('bare address shows the Library', '', '2 repositories');
    await page.click('#main a[href="#zip/demo/"]');
    await expect('Library link opens the repository', '#zip/demo/', '6 files');
    // buttons handled by the shared data-act listener
    const sheet = (name, want) =>
      step(
        name,
        async () => {
          await page.waitForFunction(
            w =>
              !document.querySelector('#addsheet').hidden &&
              document.querySelector('#addsheet').textContent.includes(w),
            want,
          );
          await page.click('#ax');
        },
        () => `sheet with "${want}" did not open`,
      );
    await page.click('#gedit');
    await sheet('Update… in a repository', 'Update demo');
    await go('#lib');
    await page.click('#setbtn');
    await sheet('Settings button', 'Anthropic API key');
    await page.click('#main button[data-act="update"][data-id="other"]');
    await sheet('Library Update button', 'Update other');
    await page.click('#diag summary');
    await page.click('#dpersist');
    await step('Request persistent storage reports the result', () =>
      page.waitForFunction(() => /persist\(\) →/.test(document.querySelector('#toast').textContent)),
    );
    await go('#zip/demo/');
    await expect('back in the repository', '#zip/demo/', '6 files');

    await page.click('#sb');
    await page.fill('#q', 'a b');
    await shows('file-name search', '#res li a[href$="a%20b.js"]');
    await page.click('#finder .tabs button[data-m="text"]');
    await page.fill('#q', 'foo');
    await shows('a content hit links to its line', '#res li a[href$="a%20b.js:1"]');
    await page.click('#res li a[href$=":1"]');
    await expect('content search result opens the file at its line', '#zip/demo/src/my dir/a b.js:1', 'function');
    await page.reload();
    await shows('the line in the address is highlighted after a reload', '#body .lines .n.hl');
    await go('#zip/demo/README.md:3');
    await expect('a Markdown file with a line opens in Source view', '#zip/demo/README.md:3', 'See [the code]');
    await shows('… with that line highlighted', '#body .lines .n.hl');

    await go('#zip/demo/docs/diagram.md');
    await step('Mermaid loads on demand', () => page.waitForSelector('.md .mmd svg', { timeout: 15000 }));
    await step('diagrams stay in the shadow root and cannot bring their own CSS', async () => {
      await page.waitForFunction(
        () => document.querySelector('#body .md').shadowRoot.querySelectorAll('.mmd svg').length === 2,
        null,
        {
          timeout: 15000,
        },
      );
      assert.deepStrictEqual(
        await page.evaluate(() => ({
          visible: getComputedStyle(document.body).display !== 'none',
          lightSvgStyles: document.querySelectorAll('svg style').length,
        })),
        { visible: true, lightSvgStyles: 0 },
      );
    });
    await step("a diagram's links open web pages in a new tab and cannot move the app", async () => {
      assert.deepStrictEqual(
        await page.evaluate(() =>
          [...document.querySelector('#body .md').shadowRoot.querySelectorAll('.mmd a')].map(a => [
            a.getAttribute('href'),
            a.getAttribute('target'),
            a.getAttributeNS('http://www.w3.org/1999/xlink', 'href'),
          ]),
        ),
        [
          ['https://evil.example/navC', '_blank', null],
          [null, null, null],
        ],
      );
      await page.click('.md .mmd a >> nth=1');
      assert.strictEqual(hash(), '#zip/demo/docs/diagram.md');
    });
    evilRequests.length = 0;
    await go('#zip/demo/docs/hostile.md');
    await page.waitForSelector('.md h1');
    await page.waitForTimeout(300);
    await step('hostile Markdown is neutralised', async () => {
      const r = await page.evaluate(() => {
        const host = document.querySelector('#body .md'),
          root = host.shadowRoot,
          all = [...root.querySelectorAll('*')],
          box = host.getBoundingClientRect(),
          TAGS = new Set(
            'h1 h2 h3 h4 h5 h6 p br hr blockquote pre code em strong b i u del s ins sub sup kbd samp var mark abbr cite q small span div ul ol li dl dt dd table thead tbody tfoot tr th td caption figure figcaption a img details summary input'.split(
              ' ',
            ),
          ),
          ATTRS = new Set(
            'href src alt title align valign width height colspan rowspan start type checked disabled open lang dir class data-anchor data-id data-to target rel loading referrerpolicy'.split(
              ' ',
            ),
          );
        const outside = [];
        for (let x = 5; x < innerWidth; x += innerWidth / 12)
          for (let y = 5; y < innerHeight; y += innerHeight / 12) {
            const inBox = x >= box.left && x <= box.right && y >= box.top && y <= box.bottom;
            if (!inBox && document.elementFromPoint(x, y) === host) outside.push([x, y]);
          }
        return {
          lightChildren: host.childNodes.length,
          tags: [...new Set(all.map(e => e.localName).filter(t => !TAGS.has(t)))],
          attrs: [...new Set(all.flatMap(e => [...e.attributes].map(a => a.name)).filter(n => !ATTRS.has(n)))],
          classes: all
            .map(e => e.getAttribute('class'))
            .filter(c => c && !/^(language-[\w+#.-]+|al|al-\w+|fm|rimg)$/.test(c)),
          links: [...root.querySelectorAll('a[href]')].map(a => [a.getAttribute('href'), a.target, a.rel]),
          inputs: [...root.querySelectorAll('input')].map(i => i.type + (i.disabled ? ' disabled' : '')),
          anchors: [root.querySelector('a[data-anchor]')?.dataset.anchor, root.querySelector('h2')?.dataset.id],
          positioned: all.filter(e => getComputedStyle(e).position !== 'static').length,
          topLayer: root.querySelectorAll(':modal, :popover-open').length,
          outside,
          visible: getComputedStyle(document.body).display !== 'none',
        };
      });
      assert.deepStrictEqual(r, {
        lightChildren: 0,
        tags: [],
        attrs: [],
        classes: [],
        links: [
          ['https://evil.example/', '_blank', 'noopener noreferrer'],
          ['https://evil.example/ovl', '_blank', 'noopener noreferrer'],
          ['http://evil.example/bare', '_blank', 'noopener noreferrer'],
          ['mailto:a@b.c', '', 'noreferrer'],
          ['#zip/demo/README.md', '', ''],
        ],
        inputs: ['checkbox disabled'],
        anchors: ['reset', 'custom-id'],
        positioned: 0,
        topLayer: 0,
        outside: [],
        visible: true,
      });
    });
    await step('hostile Markdown loads only its plain https images, without a referrer', () =>
      assert.deepStrictEqual(evilRequests.sort(), [
        'image https://evil.example/i.png -',
        'image https://evil.example/p2.png -',
      ]),
    );
    await page.mouse.click(200, 200);
    await step('a click on hostile Markdown leaves the app where it was', async () =>
      assert.strictEqual(hash(), '#zip/demo/docs/hostile.md'),
    );
    await go('#lib');
    await expect('a README button cannot run app actions', '#lib', 'demo');
    await go('#zip/demo/lib/x.ex');
    await shows('an extra language loads on demand', '#main .hljs-keyword');
    await go('#lib');
    await step('a checkout shows the dev build', async () =>
      assert.strictEqual(await text('.build'), 'Repo Viewer · dev'),
    );
    // a deployed build: build.js as the Pages workflow writes it, and build.json naming another build
    const stamp = sha => ({ sha: sha.repeat(40), date: '2026-01-02T03:04:05Z', repo: 'acme/viewer' });
    let deployed = stamp('b');
    await page.route('**/app/build.js', r =>
      r.fulfill({ contentType: 'text/javascript', body: `export const BUILD = ${JSON.stringify(stamp('a'))};` }),
    );
    await page.route('**/build.json', r => r.fulfill({ json: deployed }));
    await page.reload();
    await step('the Library names the commit it runs and links to it', async () => {
      await page.waitForSelector('.build a');
      assert.match(await text('.build'), /^Repo Viewer · aaaaaaa · Jan 2, 2026/);
      assert.strictEqual(
        await page.getAttribute('.build a', 'href'),
        'https://github.com/acme/viewer/commit/' + 'a'.repeat(40),
      );
    });
    await step('another deployed build is offered', async () => {
      await page.waitForSelector('.build [data-act=reload]');
      assert.match(await text('.build'), /Build bbbbbbb is available Reload$/);
    });
    deployed = stamp('a');
    const asked = page.waitForResponse('**/build.json');
    await page.click('.build [data-act=reload]');
    await step('after Reload, the same build is not offered again', async () => {
      await asked;
      await page.evaluate(() => new Promise(r => setTimeout(r))); // the answer is read
      assert.strictEqual(await page.$('.build [data-act=reload]'), null);
    });
    await page.unroute('**/app/build.js');
    await page.unroute('**/build.json');
    await page.reload(); // back to the checkout's build, which asks for no build.json

    await go('#gh/demo/src');
    await expect('wrong prefix and missing slash are corrected', '#zip/demo/src/', 'my dir');
    await go('#zip/demo/missing.txt');
    await expect('unknown path goes to the top folder', '#zip/demo/', '6 files');
    await go('#zip/nope/x');
    await expect('unknown ZIP repository shows the Library', '#zip/nope/x', 'not a repository in your library');

    await go('#gh/acme/tools/src/app.js');
    await expect('unknown GitHub repository shows the offer', '#gh/acme/tools/src/app.js', 'Open from GitHub');
    await page.click('#ghgo');
    await expect('the offer opens the linked file', '#gh/acme/tools/src/app.js', 'const');
    await go('#gh/ACME/Tools/src');
    await expect('GitHub address case is corrected', '#gh/acme/tools/src/', 'app.js');
    await go('#gh/acme/tools@dev/README.md');
    await expect('unknown branch shows the offer', '#gh/acme/tools@dev/README.md', '@ dev');
    await go('#lib');
    await page.click('#main button[data-act="update"][data-id="acme/tools"]');
    await step('Update in the Library checks GitHub again', () =>
      page.waitForFunction(() => document.querySelector('#toast').textContent === 'Already up to date'),
    );
    await go('#gh/acme/tools/');
    await page.click('#gedit');
    await step('a GitHub entry cannot be updated into another repository', async () => {
      await page.waitForSelector('#addsheet #own');
      assert(await page.$eval('#own', e => e.readOnly), 'the Repository field is editable');
      await page.evaluate(() => {
        document.querySelector('#own').value = 'acme/other';
        document.querySelector('#ghopen').click();
      });
      await page.waitForFunction(() => document.querySelector('#impst').textContent.includes('This entry is'));
    });
    await page.click('#ax');
    await go('#lib');
    await page.click('#addbtn');
    await page.fill('#own', 'github.com/Acme/Tools');
    await step('a URL without https:// names its repository', async () =>
      assert.strictEqual(await page.getAttribute('#dl', 'href'), 'https://github.com/Acme/Tools/archive/HEAD.zip'),
    );
    await page.click('#ax');

    await page.evaluate(() => localStorage.setItem('gv-sec-anthropic', 'sk-ant-test'));
    await go('#lib');
    await page.click('#setbtn');
    await step('a saved key is a property, not a value attribute', async () =>
      assert.deepStrictEqual(
        await page.evaluate(() => {
          const k = document.querySelector('#skey');
          return [k.getAttribute('value'), k.value];
        }),
        [null, 'sk-ant-test'],
      ),
    );
    await page.click('#ax');
    await go('#zip/other/notes.md');
    await expect('Markdown file', '#zip/other/notes.md', 'Hello world');
    await page.click('.seg button[data-v="translate"]');
    await page.click('#trgo');
    await expect('translation streams in', '#zip/other/notes.md', 'こんにちは');

    await go('#lib');
    await page.click('#main button[data-act="remove"][data-id="other"]');
    await page.click('#main button[data-act="remove"][data-id="other"]');
    await expect('Delete pressed twice removes the repository', '#lib', '2 repositories');
    assert(!(await page.$('#main button[data-id="other"]')), 'other is still listed');

    await go('#gh/acme/tools@feature%2Fx/src/app.js');
    await expect('a branch with "/" is offered whole', '#gh/acme/tools@feature/x/src/app.js', '@ feature/x');
    await page.click('#ghgo');
    await step('… opens that branch at the linked file, keeping its address', async () => {
      await page.waitForFunction(
        () =>
          location.hash === '#gh/acme/tools@feature%2Fx/src/app.js' &&
          document.querySelector('main').textContent.includes('const'),
      );
      assert(
        apiPaths.some(p => p.endsWith('/commits/feature%2Fx')),
        'branch feature/x was not asked for',
      );
    });
    await go('#gh/acme/tools@feature%2Fx/README.md');
    await expect('an address in a branch with "/"', '#gh/acme/tools@feature/x/README.md', 'Hi');
    await go('#gh/acme/tools@a@b/README.md');
    await expect('a branch with "@" is offered whole', '#gh/acme/tools@a@b/README.md', '@ a@b');

    const contents = () => apiPaths.filter(p => p.includes('/contents/'));
    // forget the downloaded GitHub files, so the views below download them again
    await page.evaluate(() => import('./app/core.js').then(m => m.IDB.op('files', 'readwrite', s => s.clear())));
    await page.evaluate(() => localStorage.setItem('gv-sec-github', 'github_pat_test'));
    const mark = errors.length;
    const before = contents().length;
    await go('#gh/acme/tools/README.md');
    await expect('a public file is downloaded…', '#gh/acme/tools/README.md', 'Hi');
    await step('… from raw.githubusercontent.com even with a token, sparing the API limit', async () =>
      assert.strictEqual(contents().length, before),
    );
    const limited = r =>
      r.fulfill({
        status: 429,
        headers: { 'access-control-allow-origin': '*' },
        body: '',
      });
    await page.route('https://raw.githubusercontent.com/**', limited);
    await go('#gh/acme/tools/src/app.js');
    await expect('when raw refuses, a token lets the API stand in', '#gh/acme/tools/src/app.js', 'const');
    await step('… through the contents API', async () =>
      assert(contents().some(p => p.endsWith('/contents/src/app.js'))),
    );
    await page.evaluate(() => localStorage.removeItem('gv-sec-github'));
    await page.unroute('https://raw.githubusercontent.com/**', limited);
    // the browser logs each refused download
    errors.splice(mark, Infinity, ...errors.slice(mark).filter(m => !/status of 429/.test(m)));

    // content search in a repository with many files not downloaded yet
    const bigRaw = [],
      zipReqs = [];
    const countReqs = q => {
      if (/raw\.githubusercontent\.com\/Acme\/Big\//.test(q.url())) bigRaw.push(q.url());
      if (/\/zip\//.test(q.url())) zipReqs.push(new URL(q.url()).pathname);
    };
    page.on('request', countReqs);
    const grep = async () => {
      await page.click('#sb');
      await page.click('#finder .tabs button[data-m="text"]');
      await page.fill('#q', 'needle');
      await page.waitForFunction(() => document.querySelector('#fstat').textContent === '50 found');
      await page.keyboard.press('Escape');
    };
    await go('#gh/acme/big/');
    await page.click('#ghgo');
    await expect('a repository with many files opens', '#gh/acme/big/', 'f49.txt');
    await step('a host without the ZIP endpoint (GitHub Pages) downloads the files one by one', async () => {
      await grep();
      assert.deepStrictEqual(zipReqs, ['/zip/'], 'the host was not asked once, or a ZIP was asked for');
      assert.strictEqual(bigRaw.length, 50);
    });
    await page.evaluate(() => import('./app/core.js').then(m => m.IDB.op('files', 'readwrite', s => s.clear())));
    const served = r =>
      new URL(r.request().url()).pathname === '/zip/'
        ? r.fulfill({ status: 204, headers: { 'x-rv-zip': '1' } })
        : r.fulfill({ headers: { 'content-type': 'application/zip', 'x-rv-zip': '1' }, body: BIG_ZIP });
    await page.route('**/zip/**', served);
    await page.reload();
    await step('a host with the ZIP endpoint (Cloudflare) downloads the commit in one request', async () => {
      await grep();
      assert.deepStrictEqual(zipReqs.slice(1), ['/zip/', '/zip/Acme/Big/abc1234def']);
      assert.strictEqual(bigRaw.length, 50, 'files were downloaded one by one as well');
    });
    await page.reload();
    await step('… and keeps its files, so the next search downloads nothing', async () => {
      await grep();
      assert.strictEqual(zipReqs.length, 3);
      assert.strictEqual(bigRaw.length, 50);
    });
    await page.unroute('**/zip/**', served);
    page.off('request', countReqs);
    // the test server, like GitHub Pages, answers zip/ with 404
    errors.splice(mark, Infinity, ...errors.slice(mark).filter(m => !/status of 404/.test(m)));

    assert.deepStrictEqual(errors, [], 'page errors');
    console.log(`ok: ${passed} steps passed`);
  } catch (e) {
    console.error(`FAILED after ${passed} steps: ${e.message}`);
    process.exitCode = 1;
  } finally {
    await browser.close();
    server.close();
  }
})();
