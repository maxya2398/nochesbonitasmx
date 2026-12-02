const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
test('seasonal decorations only activate during December in Mexico City', () => {
  for (const [date, active] of [['2026-12-02T12:00:00Z', true], ['2027-01-01T06:00:00Z', false]]) {
    let enabled = false;
    const root = { classList: { add() { enabled = true; } } };
    const document = { documentElement: root, querySelector: () => null };
    vm.runInNewContext(fs.readFileSync('holiday.js', 'utf8'), { document, Intl, Date: class extends Date { constructor() { super(date); } } });
    assert.equal(enabled, active);
  }
});
test('snow cannot intercept touches and respects reduced motion', () => {
  const css = fs.readFileSync('holiday.css', 'utf8');
  assert.match(css, /pointer-events: none/);
  assert.match(css, /prefers-reduced-motion: reduce/);
  assert.doesNotMatch(fs.readFileSync('holiday.js', 'utf8'), /Pausar animaciones/);
});
test('portrait hat is larger and anchored to the upper right with mobile bounds', () => {
  const css = fs.readFileSync('holiday.css', 'utf8');
  const rule = css.match(/\.holiday-season \.portrait::after\s*\{([^}]+)\}/)[1];
  assert.match(rule, /right: 10%/);
  assert.match(rule, /left: auto/);
  assert.match(rule, /width: 63%/);
  assert.match(rule, /rotate\(24deg\)/);
  assert.match(css, /max-width: 760px[^]*portrait::after[^}]*right: 12%/);
});
