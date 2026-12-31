import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import { test } from 'node:test';
import sharp from 'sharp';
import { fileURLToPath } from 'node:url';
import { cosmeticArtworkPolicy } from './cosmetic-artwork-policy.mjs';

test('ships the career cabinet, equipment and background through the cosmetic asset filter', async () => {
  const web = new URL('../', import.meta.url);
  const versions = JSON.parse(await readFile(new URL('src/app/cosmetic-artwork-versions.json', web), 'utf8'));
  const { urls } = await cosmeticArtworkPolicy(fileURLToPath(web));
  const folder = new URL('public/locker-room/career/', web);
  const names = await readdir(folder);
  for (const name of ['goalie-cabinet.webp', 'goalie-pads.webp', 'room-panorama.webp']) {
    assert.ok(names.includes(name), name);
  }
  for (const name of names.filter(name => name.endsWith('.webp'))) {
    const url = '/locker-room/career/' + name;
    assert.ok(urls.has(url), url);
    const bytes = await readFile(new URL(name, folder));
    assert.equal(versions[url], createHash('sha256').update(bytes).digest('hex').slice(0, 12), url);
  }
});

test('every goalie uniform and protection tier has distinct transparent artwork in the build', async () => {
  const web = new URL('../', import.meta.url);
  const versions = JSON.parse(await readFile(new URL('src/app/cosmetic-artwork-versions.json', web), 'utf8'));
  const { urls, catalog } = await cosmeticArtworkPolicy(fileURLToPath(web));
  const kits = ['club', ...catalog.filter(product => product.kind === 'uniform')
    .map(product => product.id.replace(/^uniform-/, ''))];
  assert.equal(kits.length, 22);
  const files = kits.flatMap(kit => ['mask', 'glove', 'pads', 'stick'].map(part => kit + '/' + part));
  for (const tier of ['club', 'bronze', 'silver', 'gold']) files.push('protection/' + tier);
  const digests = new Set();
  for (const file of files) {
    const url = '/locker-room/career/gear/' + file + '.webp';
    assert.ok(urls.has(url), url);
    const bytes = await readFile(new URL('public' + url, web));
    const hash = createHash('sha256').update(bytes).digest('hex').slice(0, 12);
    assert.equal(versions[url], hash, url);
    assert.ok(!digests.has(hash), url);
    digests.add(hash);
    const meta = await sharp(bytes).metadata();
    assert.ok(meta.hasAlpha, url);
    assert.ok(meta.height >= (file.endsWith('/stick') ? 540 : 200), url);
  }
});

test('goalie sticks have a narrow shaft, mid-height shoulders and a long blade', async () => {
  const web = new URL('../', import.meta.url);
  const { urls } = await cosmeticArtworkPolicy(fileURLToPath(web));
  const sticks = [...urls].filter(url => url.startsWith('/locker-room/career/gear/') && url.endsWith('/stick.webp'));
  assert.equal(sticks.length, 22);
  for (const url of sticks) {
    const { data, info: { width, height } } = await sharp(fileURLToPath(new URL('public' + url, web)))
      .extractChannel('alpha').raw().toBuffer({ resolveWithObject: true });
    function span(y) {
      const row = Math.floor(y * height) * width;
      return data.subarray(row, row + width).filter(a => a >= 128).length / height;
    }
    const shaft = span(0.35);
    const paddle = span(0.70);
    assert.ok(shaft >= 0.013 && shaft <= 0.024, url);
    assert.ok(paddle >= 0.047 && paddle <= 0.064, url);
    assert.ok(paddle > shaft * 2.5 && span(0.45) < shaft * 1.2 && span(0.56) > paddle * 0.9, url);
    assert.ok(width / height >= 0.205 && width / height <= 0.255 && span(0.94) > paddle, url);
  }
});


test('all 21 kits have four compact, versioned keeper poses', async () => {
 const web = new URL('../',import.meta.url);
 const {urls, catalog}=await cosmeticArtworkPolicy(fileURLToPath(web));
 const versions=JSON.parse(await readFile(new URL('src/app/cosmetic-artwork-versions.json',web),'utf8'));
 const unique=new Set();
 for(const kit of catalog.filter(x=>x.kind==='uniform')){
   for(const action of ['stick','glove','impact','fall']){
     const url=kit.sprites['goalie-ready'].replace('goalie-ready.webp','goalie-'+action+'.webp');
     assert.ok(urls.has(url),url);
     const bytes=await readFile(new URL('public'+url,web));
     const meta=await sharp(bytes).metadata();
     const fullSize = ['stick', 'glove'].includes(action);
     assert.ok(meta.hasAlpha && meta.width === meta.height, url);
     assert.ok(fullSize ? meta.width === 832 : meta.width >= 288 && meta.width <= 384, url);
     assert.ok(bytes.length < (fullSize ? 190000 : 48000), url);
     const hash=createHash('sha256').update(bytes).digest('hex').slice(0,12);
     assert.equal(versions[url],hash,url);
     unique.add(hash);
   }
 }
 assert.equal(unique.size,84);
});

// Require a broad pad edge so a protruding stick tip cannot set the ice line.
async function padBaseline(bytes) {
  const { data, info: { width, height } } = await sharp(bytes)
    .extractChannel('alpha').raw().toBuffer({ resolveWithObject: true });
  for (let y = height - 1; y >= 0; y--) {
    let opaque = 0;
    for (let x = Math.floor(width * 0.8); x < width; x++) {
      if (data[y * width + x] >= 100) opaque++;
      if (opaque >= 10) return y / height;
    }
  }
  assert.fail('Missing outer pad');
}

test('side saves keep the pads on the original ice line', async () => {
  const web = new URL('../', import.meta.url);
  const { catalog } = await cosmeticArtworkPolicy(fileURLToPath(web));
  for (const kit of catalog.filter(x => x.kind === 'uniform')) {
    const baseline = async action => {
      const url = kit.sprites['goalie-ready'].replace('goalie-ready.webp', 'goalie-' + action + '.webp');
      return padBaseline(await readFile(new URL('public' + url, web)));
    };
    const reference = await baseline('save');
    for (const action of ['stick', 'glove']) {
      const shift = Math.abs(await baseline(action) - reference);
      assert.ok(shift <= 0.01, kit.id + ' ' + action + ' pad shift: ' + shift);
    }
  }
});


test('every standard and themed save has two transparent versioned side frames', async () => {
  const web = new URL('../', import.meta.url);
  const pairs = JSON.parse(await readFile(new URL('src/game/goalkeeperSides.json', web), 'utf8'));
  const root = new URL('public/', web);
  const originals = (await readdir(root, { recursive: true }))
    .filter(path => !path.startsWith('shop/') && /(?:-|\/)save\.webp$/.test(path))
    .map(path => '/' + path).sort();
  assert.deepEqual(Object.keys(pairs).sort(), originals);
  for (const [base, pair] of Object.entries(pairs)) {
    assert.notEqual(pair.stick, pair.glove);
    for (const pose of ['stick', 'glove']) {
      const [path, hash] = pair[pose].split('?v=');
      assert.ok(path.endsWith('-' + pose + '.webp'), base);
      const data = await readFile(new URL('public' + path, web));
      assert.equal(createHash('sha256').update(data).digest('hex').slice(0,12), hash);
      const meta = await sharp(data).metadata();
      assert.ok(meta.hasAlpha && meta.width === 448 && meta.height === 448 && data.length < 90000, path);
    }
  }
});

test('each glove pocket lies on the visible catching glove', async () => {
  const web = new URL('../', import.meta.url);
  const points = JSON.parse(await readFile(new URL('src/game/glovePockets.json', web), 'utf8'));
  const sides = JSON.parse(await readFile(new URL('src/game/goalkeeperSides.json', web), 'utf8'));
  const versions = JSON.parse(await readFile(new URL('src/app/cosmetic-artwork-versions.json', web), 'utf8'));
  const gloves = [...Object.values(sides).map(pair => pair.glove.split('?')[0]),
    ...Object.keys(versions).filter(path => path.endsWith('/goalie-glove.webp') && path.startsWith('/shop/cosmetics/uniforms/'))];
  assert.deepEqual(Object.keys(points).sort(), gloves.sort());
  for (const [path, [x, y]] of Object.entries(points)) {
    const data = await sharp(await readFile(new URL('public' + path, web)))
      .resize(400).extractChannel('alpha').raw().toBuffer();
    assert.ok(x > 0.75 && x < 1 && y > 0 && y < 0.45, path);
    assert.ok(data[Math.round(y * 400) * 400 + Math.round(x * 400)] >= 128, path);
  }
});
