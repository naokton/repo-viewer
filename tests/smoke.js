// Browser smoke test: routing, reloads, Back, ZIP and GitHub imports, translation.
// Run from the repository root:  node tests/smoke.js
// Needs Playwright with Chromium (npm i -g playwright && npx playwright install chromium).
// GitHub and Anthropic are simulated, so no network access or keys are needed.
const http = require('http'),
  fs = require('fs'),
  path = require('path'),
  assert = require('assert');
const { chromium } = require('playwright');
const { zipSync, strToU8 } = require('../lib/fflate.js');

const ROOT = path.resolve(__dirname, '..');
const TYPES = {
  '.html': 'text/html',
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
  'demo/docs/diagram.md': '# Diagram\n\n```mermaid\nflowchart LR\n  A --> B\n```\n',
  'demo/lib/x.ex': 'defmodule X do\n  def hi, do: :ok\nend\n',
  // Markdown that tries to restyle the app, post a form, trigger app actions and shadow app elements
  'demo/docs/hostile.md':
    '# Hostile\n\nText.\n\n<style>body{display:none}</style>\n<form action="https://evil.example/"><input name="k"></form>\n' +
    '<button data-act="remove" data-id="demo">Delete demo</button>\n<input id="skey" value="attacker">\n' +
    '<a href="https://evil.example/" style="position:fixed;inset:0;z-index:99999">cover</a>\n' +
    '<div popover id="fake">Fake settings</div><button popovertarget="fake">Open</button>\n',
});
const OTHER = zip({ 'other/notes.md': '# Notes\n\nHello world.\n' });

const apiPaths = []; // GitHub API paths requested, still encoded
const fileBody = url => (url.endsWith('app.js') ? 'const a = 1;' : '# Hi');
async function mockApis(page) {
  await page.route('https://api.github.com/**', r => {
    const u = new URL(r.request().url()),
      json = o => r.fulfill({ json: o });
    apiPaths.push(u.pathname);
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
    return json({ full_name: 'Acme/Tools', default_branch: 'main', private: false });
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
            decodeURIComponent(location.hash) === w && (!c || document.querySelector('main').textContent.includes(c)),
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
        await page.evaluate(() => [
          document.querySelector('.md a[href="//docs.example.com/guide"]')?.target,
          document.querySelector('.md h2')?.dataset.anchor,
        ]),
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
    await go('#zip/demo/docs/hostile.md');
    await page.waitForSelector('.md h1');
    await step('hostile Markdown is neutralised', async () =>
      assert.deepStrictEqual(
        await page.evaluate(() => {
          const md = document.querySelector('.md');
          return {
            style: !!md.querySelector('style'),
            form: !!md.querySelector('form'),
            dataAct: !!md.querySelector('[data-act]'),
            rawId: !!md.querySelector('#skey'),
            prefixedId: !!md.querySelector('#user-content-skey'),
            visible: getComputedStyle(document.body).display !== 'none',
            styleAttr: !!md.querySelector('[style]'),
            popover: !!md.querySelector('[popover], [popovertarget]'),
          };
        }),
        {
          style: false,
          form: false,
          dataAct: false,
          rawId: false,
          prefixedId: true,
          visible: true,
          styleAttr: false,
          popover: false,
        },
      ),
    );
    await page.click('.md button');
    await go('#lib');
    await expect('a README button cannot run app actions', '#lib', 'demo');
    await go('#zip/demo/lib/x.ex');
    await shows('an extra language loads on demand', '#main .hljs-keyword');
    await go('#lib');
    await step('the Library shows the build ID', () =>
      page.waitForFunction(() => /#[0-9a-f]{6}/.test(document.querySelector('.build')?.textContent || '')),
    );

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
