// node --test scripts/site-check.mjs with OLD_DIST (previous release, game or article at /), LOCAL_DIST
// (npm run build), and dist/ (VERCEL=1 npm run build). Set SHOTS for evidence.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { join, extname } from 'node:path';
import { chromium } from 'playwright';

const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css',
  '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.svg': 'image/svg+xml', '.mp4': 'video/mp4' };

test('installed game, site upgrade, Play and offline return', async t => {
  // Switch files behind a single origin, without touching the browser's storage.
  let root = process.env.LOCAL_DIST;
  assert.ok(root && process.env.OLD_DIST);
  const server = createServer((req, res) => {
    let path = new URL(req.url, 'http://localhost').pathname;
    if (path.endsWith('/')) path += 'index.html';
    try {
      const body = readFileSync(join(root, path));
      res.writeHead(200, { 'Content-Type': types[extname(path)], 'Cache-Control': 'no-cache' });
      res.end(body);
    } catch {
      res.writeHead(404).end();
    }
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());
  const origin = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch({ args: ['--mute-audio'] });
  t.after(() => browser.close());
  for (const [dir, start] of [[root, './'], ['dist', './play/']]) {
    const manifest = JSON.parse(readFileSync(join(dir, 'manifest.webmanifest')));
    assert.deepEqual([manifest.id, manifest.scope, manifest.start_url], ['./', './', start]);
    console.log('Manifest identity, scope and start', manifest.id, manifest.scope, start);
  }
  const local = await browser.newPage();
  await local.goto(origin);
  await local.waitForSelector('.start-btn');
  await local.evaluate(() => navigator.serviceWorker.ready.then(() => true));
  await local.context().setOffline(true);
  await local.reload();
  await local.waitForSelector('.start-btn');
  await local.close();
  console.log('Local build opens START at root online and offline');

  for (const width of [1440, 390, 820]) {
    const phone = width === 390;
    const page = await browser.newPage({ viewport: { width, height: phone ? 844 : 960 },
      hasTouch: phone, isMobile: phone, reducedMotion: 'reduce' });
    const context = page.context();
    page.setDefaultTimeout(10000);
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    page.on('response', r => { if (!r.ok()) errors.push(r.url()); });
    const shot = async name => {
      if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, width + '-' + name + '.png') });
    };
    root = process.env.OLD_DIST;
    await page.goto(origin);
    await page.waitForSelector('.start-btn, article');
    await page.waitForFunction(() => !!navigator.serviceWorker.controller);
    const old = await page.evaluate(() => caches.keys());
    assert.equal(old.length, 1);
    root = 'dist';
    await page.reload();
    await page.waitForSelector('article');
    for (let attempt = 0; attempt < 50; attempt++) {
      const updated = await page.evaluate(async old => {
        const keys = await caches.keys();
        return keys.length === 1 && keys[0] !== old;
      }, old[0]);
      if (updated) break;
      await page.waitForTimeout(100);
    }
    const summary = await page.evaluate(async () => {
      const [key] = await caches.keys();
      const cache = await caches.open(key);
      await Promise.all([...document.images].map(i => i.decode()));
      const video = document.querySelector('video');
      if (!video.paused || !video.muted) throw Error('unexpected playback');
      await video.play();
      return [key, document.images.length, document.documentElement.scrollWidth,
        (await cache.keys()).map(r => new URL(r.url).pathname)];
    });
    console.log(width, old[0], '→', summary);
    assert.notEqual(summary[0], old[0]);
    assert.equal(summary[2], width);
    assert.ok(summary[3].includes('/') && summary[3].includes('/play/'));
    assert.ok(!summary[3].some(s => s.startsWith('/story/')));
    await page.waitForFunction(() => document.querySelector('video').currentTime > 0.3);
    await page.locator('video').evaluate(v => v.pause());
    if (process.env.SHOTS) {
      await page.locator('.pair').screenshot({ path: join(process.env.SHOTS, width + '-panel.png') });
    }
    await page.locator('.play').nth(phone ? 1 : 0)[phone ? 'tap' : 'click']();
    await page.waitForSelector('.start-btn');
    assert.equal(page.url(), origin + '/play/');
    assert.equal(await page.locator('link[rel=manifest]').evaluate(e => e.href), origin + '/manifest.webmanifest');
    await shot('start');
    await page.reload();
    await page.waitForSelector('.start-btn');
    const mission = async () => {
      if (phone) {
        await page.tap('.start-btn');
        await page.tap('.tc-fire');
        await page.tap('.tc-key-G');
      } else {
        await page.keyboard.press('Enter');
        await page.keyboard.press('Space');
        await page.keyboard.press('g');
      }
      await page.waitForSelector('.attract-console', { state: 'hidden' });
      await page.waitForSelector('.galactic-chart');
    };
    await mission();
    await shot('chart');
    await page.goBack();
    await page.waitForSelector('article');
    await context.setOffline(true);
    await page.goto(origin + '/play/?seed=1979');
    await page.waitForSelector('.start-btn');
    await mission();
    await shot('offline');
    await page.goto(origin);
    await page.waitForSelector('article');
    assert.deepEqual(errors, []);
    console.log(width, 'Play → reload → START, FIRE, chart → back to article → offline mission → offline article shell');
    await context.close();
  }
});

test('full screen: a desktop reader keeps the article, a touch home-screen app opens the game', async t => {
  const server = createServer((req, res) => {
    const { pathname } = new URL(req.url, 'http://localhost');
    try {
      const body = readFileSync(join('dist', pathname.endsWith('/') ? pathname + 'index.html' : pathname));
      res.writeHead(200, { 'Content-Type': types[extname(pathname)] ?? 'text/html' }).end(body);
    } catch {
      res.writeHead(404).end();
    }
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());
  const origin = 'http://127.0.0.1:' + server.address().port;
  // Full Chromium: the headless shell never reports display-mode: fullscreen.
  const browser = await chromium.launch({ channel: 'chromium', args: ['--mute-audio'] });
  t.after(() => browser.close());
  for (const [touch, path] of [[false, '/'], [true, '/play/']]) {
    const context = await browser.newContext({ viewport: null });
    const page = await context.newPage();
    const cdp = await context.newCDPSession(page);
    if (touch) {
      // Stand in for a phone's pointer: only the answer to (pointer: coarse) changes.
      await page.addInitScript(() => {
        const real = window.matchMedia.bind(window);
        window.matchMedia = q => real(q.replaceAll('(pointer: coarse)', '(min-width: 0px)'));
      });
    }
    const { windowId } = await cdp.send('Browser.getWindowForTarget');
    await cdp.send('Browser.setWindowBounds', { windowId, bounds: { windowState: 'fullscreen' } });
    await page.waitForFunction(() => matchMedia('(display-mode: fullscreen)').matches);
    await page.goto(origin);
    await page.waitForSelector(touch ? '.start-btn' : 'article');
    await page.waitForTimeout(500);
    assert.equal(new URL(page.url()).pathname, path);
    console.log('Full screen,', touch ? 'touch' : 'desktop', '→', path);
    await context.close();
  }
});
