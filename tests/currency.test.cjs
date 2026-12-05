const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const source = () => fs.readFileSync(path.join(__dirname, '..', 'currency.js'), 'utf8');
function setup({ mixed = false, geo = false } = {}) {
  const handlers = {}, requests = [], timeouts = new Map();
  const make = extra => ({ hidden: false, textContent: '', listeners: {},
    addEventListener(type, fn) { this.listeners[type] = fn; }, ...extra });
  const picker = make(), status = make(), retry = make();
  const radios = ['MXN', 'USD', 'COP', 'BOB'].map(value => make({ value, checked: value === 'MXN' }));
  const prices = [4500, 10000, 19000, 10000, 24000, 4000].map((cents, i) =>
    make({ dataset: { regularCents: String(cents), unit: i === 5 ? 'USD / mes' : 'USD' }, innerHTML: 'original-' + cents }));
  if (mixed) {
    prices.push(...[49000, 190000].map((cents, i) => make({
      dataset: { regularCents: String(cents), baseCurrency: 'MXN', unit: 'MXN', discount: i ? 'true' : 'false' },
      innerHTML: `$${i ? '1,900' : '490'} <span>MXN</span>`
    })));
  }
  const label = make();
  const nodes = { '[data-currency-picker]': picker, '[data-currency-status]': status, '[data-currency-retry]': retry };
  const document = {
    querySelector: s => nodes[s],
    querySelectorAll: s => s === '[data-regular-cents]' ? prices : s === '[name="plan-currency"]' ? radios : [label],
    addEventListener: (type, fn) => { handlers[type] = fn; }
  };
  const context = { document, Intl, Date, AbortController,
    location: { protocol: geo ? "https:" : "http:" },
    setTimeout(fn) { timeouts.set(1, fn); return 1; }, clearTimeout(id) { timeouts.delete(id); },
    fetch: (url, options) => new Promise((resolve, reject) => {
      requests.push({ url, options, resolve, reject });
      options.signal.addEventListener('abort', () => reject(Error('timeout')));
    })
  };
  vm.runInNewContext(source(), context);
  const flush = () => new Promise(resolve => setImmediate(resolve));
  return { picker, radios, prices, status, retry, label, requests,
    async country(text, ok = true) {
      requests.find(r => r.url === "/cdn-cgi/trace").resolve({ ok, text: async () => text }); await flush();
    },
    async resolve(data = { date: '2026-11-13', base: 'USD', quote: 'MXN', rate: 18.6092 }, ok = true, index = -1) {
      requests.at(index).resolve({ ok, json: async () => data }); await flush();
    },
    async fail(index = -1) { requests.at(index).reject(Error('offline')); await flush(); },
    async timeout() { timeouts.get(1)(); await flush(); },
    choose(value) { picker.listeners.change({ target: { value, name: 'plan-currency' } }); },
    promo(active) { handlers['nbmx:promotion-change']({ detail: { active } }); }
  };
}
test('MXN default converts six base prices to tens and preserves monthly unit', async () => {
  const app = setup();
  assert.match(app.status.textContent, /USD/);
  await app.resolve();
  for (const [index, amount] of ['840', '1,860', '3,540', '1,860', '4,470', '740'].entries()) {
    assert.ok(app.prices[index].innerHTML.includes('$' + amount));
    assert.match(app.prices[index].innerHTML, /MXN/);
  }
  assert.match(app.prices[5].innerHTML, /MXN \/ mes/);
  assert.equal(app.radios[0].checked, true);
  assert.equal(app.status.textContent, '');
  app.choose('USD');
  assert.equal(app.status.textContent, '');
  app.choose('MXN');
  assert.equal(app.label.textContent, 'MXN');
});
test('COP rounds base to thousands, preserves discount and monthly units', async () => {
  const app = setup(); await app.resolve(); app.choose('COP');
  assert.match(app.requests.at(-1).url, /usd\/cop$/i);
  await app.resolve({ date: '2026-11-13', base: 'USD', quote: 'COP', rate: 4123.45 });
  assert.match(app.prices[0].innerHTML, /\$186,000/);
  assert.match(app.prices[5].innerHTML, /COP \/ mes/);
  app.promo(true);
  assert.match(app.prices[0].innerHTML, /\$158,100/);
  app.choose('MXN'); assert.match(app.prices[0].innerHTML, /\$714/);
  app.choose('COP'); assert.match(app.prices[0].innerHTML, /\$158,100/);
  assert.equal(app.requests.length, 2);
  assert.equal(app.status.textContent, '');
});
test('failed COP request does not override a later MXN choice and retries COP', async () => {
  const app = setup(); await app.resolve(); app.choose('COP'); app.choose('MXN');
  await app.fail();
  assert.equal(app.label.textContent, 'MXN');
  app.choose('COP'); await app.fail();
  assert.equal(app.label.textContent, 'USD');
  app.retry.listeners.click();
  assert.match(app.requests.at(-1).url, /usd\/cop$/i);
  app.choose('USD');
  await app.resolve({ date: '2026-11-13', base: 'USD', quote: 'COP', rate: 4123.45 });
  assert.equal(app.label.textContent, 'USD');
});
test('currency changes immediately without compounding conversion and maintains exact discount', async () => {
  const app = setup(); await app.resolve(); app.promo(true);
  assert.match(app.prices[0].innerHTML, /<del[^>]*>\$840<\/del>/);
  assert.match(app.prices[0].innerHTML, /\$714/);
  app.choose('USD');
  assert.match(app.prices[0].innerHTML, /\$38.25/);
  assert.match(app.prices[5].innerHTML, /USD \/ mes/);
  app.choose('MXN'); app.choose('USD'); app.choose('MXN');
  assert.match(app.prices[0].innerHTML, /\$714/);
  app.promo(false);
  assert.match(app.prices[0].innerHTML, /\$840/);
  assert.doesNotMatch(app.prices[0].innerHTML, /<del/);
  assert.equal(app.requests.length, 1);
});
test('a late rate response does not override USD selected during loading', async () => {
  const app = setup(); app.choose('USD'); app.promo(true); await app.resolve();
  assert.equal(app.radios[1].checked, true);
  assert.match(app.prices[0].innerHTML, /\$38.25/);
  assert.match(app.prices[0].innerHTML, /USD/);
});
test('offline, invalid rates and timeout fall back to explicitly labelled USD; retry works', async () => {
  for (const mode of ['offline', 'invalid', 'http', 'timeout']) {
    const app = setup(); app.promo(true);
    if (mode === 'offline') await app.fail();
    if (mode === 'invalid') await app.resolve({ date: 'bad', base: 'USD', quote: 'MXN', rate: -1 });
    if (mode === 'http') await app.resolve({}, false);
    if (mode === 'timeout') await app.timeout();
    assert.match(app.status.textContent, /USD/);
    assert.equal(app.retry.hidden, false);
    assert.equal(app.radios[0].checked, true);
    assert.match(app.prices[0].innerHTML, /\$38.25/);
    app.retry.listeners.click();
    app.retry.listeners.click();
    assert.equal(app.requests.length, 2);
    await app.resolve();
    assert.equal(app.radios[0].checked, true);
    assert.match(app.prices[0].innerHTML, /\$714/);
  }
});

test('mixed bases preserve exact native MXN prices and exempt digital downloads from promotion', async () => {
  const app = setup({ mixed: true });
  assert.match(app.prices[6].innerHTML, /\$490 <span>MXN/);
  app.promo(true);
  assert.match(app.prices[6].innerHTML, /\$490 <span>MXN/);
  assert.doesNotMatch(app.prices[6].innerHTML, /promo-|<del/);
  assert.match(app.prices[7].innerHTML, /<del[^>]*>\$1,900<\/del>/);
  assert.match(app.prices[7].innerHTML, /\$1,615/);
  await app.resolve();
  assert.match(app.prices[6].innerHTML, /\$490 <span>MXN/);
  assert.match(app.prices[7].innerHTML, /\$1,615/);
  app.promo(false);
  assert.match(app.prices[7].innerHTML, /\$1,900 <span>MXN/);
});

test('MXN base converts through USD without compounding and COP requires both rates', async () => {
  const app = setup({ mixed: true });
  app.choose('COP');
  await app.resolve({ date: '2026-11-13', base: 'USD', quote: 'COP', rate: 4123.45 });
  assert.match(app.prices[0].innerHTML, /\$186,000/);
  assert.match(app.prices[6].innerHTML, /\$490 <span>MXN/);
  await app.resolve(undefined, true, 0);
  assert.match(app.prices[6].innerHTML, /\$109,000 <span>COP/);
  assert.match(app.prices[7].innerHTML, /\$421,000 <span>COP/);
  app.promo(true);
  assert.match(app.prices[6].innerHTML, /\$109,000 <span>COP/);
  assert.doesNotMatch(app.prices[6].innerHTML, /<del/);
  assert.match(app.prices[7].innerHTML, /\$357,850/);
  app.choose('USD');
  assert.match(app.prices[6].innerHTML, /\$25 <span>USD/);
  assert.match(app.prices[7].innerHTML, /\$85/);
  assert.match(app.prices[0].innerHTML, /\$38.25/);
  app.choose('MXN');
  assert.match(app.prices[6].innerHTML, /\$490 <span>MXN/);
  assert.match(app.prices[7].innerHTML, /\$1,615/);
  assert.equal(app.requests.length, 2);
});

test('missing MXN rate retains native prices, monthly units and last choice; USD fetches the needed rate', async () => {
  const app = setup({ mixed: true });
  app.promo(true);
  await app.fail();
  assert.equal(app.radios[0].checked, true);
  assert.match(app.status.textContent, /moneda de origen/);
  assert.match(app.prices[5].innerHTML, /\$34.*USD \/ mes/);
  assert.match(app.prices[6].innerHTML, /\$490 <span>MXN/);
  assert.match(app.prices[7].innerHTML, /\$1,615/);
  app.choose('USD');
  assert.equal(app.requests.length, 2);
  assert.match(app.requests[1].url, /usd\/mxn$/);
  app.retry.listeners.click();
  assert.equal(app.requests.length, 2);
  app.choose('COP');
  await app.resolve({ date: '2026-11-13', base: 'USD', quote: 'COP', rate: 4123.45 });
  await app.fail(1);
  assert.equal(app.radios[2].checked, true);
  assert.match(app.prices[5].innerHTML, /COP \/ mes/);
  assert.match(app.prices[6].innerHTML, /\$490 <span>MXN/);
  assert.equal(app.retry.hidden, false);
  app.retry.listeners.click();
  assert.match(app.requests.at(-1).url, /usd\/mxn$/);
  app.choose('USD');
  await app.resolve();
  assert.equal(app.radios[1].checked, true);
  assert.match(app.prices[6].innerHTML, /\$25 <span>USD/);
  assert.equal(app.status.textContent, '');
});
test('a new page always resets MXN without local or session storage', async () => {
  const first = setup(); await first.resolve(); first.choose('USD');
  const second = setup(); await second.resolve();
  assert.equal(second.radios[0].checked, true);
  assert.doesNotMatch(source(), /localStorage|sessionStorage/);
});


test('BOB rounds to five bolivianos and converts both bases with discounts', async () => {
  const app = setup({ mixed: true }); await app.resolve(); app.choose('BOB');
  await app.resolve({ date: '2026-12-04', base: 'USD', quote: 'BOB', rate: 6.91 });
  assert.match(app.prices[0].innerHTML, /310.*BOB/);
  assert.match(app.prices[6].innerHTML, /180.*BOB/);
  assert.match(app.prices[5].innerHTML, /BOB \/ mes/);
  app.promo(true);
  assert.match(app.prices[0].innerHTML, /263.50/);
  assert.doesNotMatch(app.prices[6].innerHTML, /promo-sale/);
});

test('country detection selects each supported currency and defaults unknown to MXN', async () => {
  for (const [country, currency] of Object.entries({ MX:'MXN', US:'USD', CO:'COP', BO:'BOB', ES:'MXN' })) {
    const app = setup({ geo: true }); await app.country('fl=test\nloc=' + country + '\n');
    assert.equal(app.radios.find(r => r.checked).value, currency);
  }
});

test('late detection never replaces a manual selection, including MXN', async () => {
  for (const value of ['USD', 'MXN', 'COP', 'BOB']) {
    const app = setup({ geo: true }); app.choose(value); await app.country('loc=BO\n');
    assert.equal(app.radios.find(r => r.checked).value, value);
  }
});

test('invalid or failed country detection keeps MXN; a fresh visit detects again', async () => {
  for (const [text, ok] of [['<html>loc=BO</html>', true], ['loc=BO', false], ['loc=XX', true]]) {
    const app = setup({ geo: true }); await app.country(text, ok);
    assert.equal(app.radios[0].checked, true);
  }
  const first = setup({ geo: true }); first.choose('USD'); await first.country('loc=BO');
  const second = setup({ geo: true }); await second.country('loc=BO');
  assert.equal(second.radios[3].checked, true);
});
