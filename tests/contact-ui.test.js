const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const vm = require('node:vm');
const main = readFileSync(require.resolve('../js/main.js'), 'utf8');
const contactSection = main.slice(main.indexOf('  (function () {', main.indexOf('CONTACT FORM —')), main.indexOf('  /* ====================================================================\n     BOOK A CALL'));

async function submit({ status = 200, data = { ok: true }, mitigated = null, ready = true, company = "", edit = false, retry = false } = {}) {
  const attempts = [];
  let sequence = 0;
  let requests = 0, reset = false, submit;
  const classes = { add() {}, remove() {} };
  const label = { textContent: 'Send message' };
  const button = { disabled: false, querySelector: () => label };
  const statusEl = { textContent: '', classList: classes };
  const form = { elements: Object.fromEntries(Object.entries({ name: 'QA', email: 'qa@example.com', message: 'Keep my draft', company }).map(([k, value]) => [k, { value }])),
    classList: classes, querySelector: () => button, checkValidity: () => true,
    addEventListener: (_, handler) => { submit = handler; }, reset: () => { reset = true; }
  };
  vm.runInNewContext(contactSection, {
    doc: { getElementById: (id) => id === 'contactForm' ? form : statusEl },
    window: { wiemanBotProtectionReady: ready, crypto: { randomUUID: () => String(++sequence) } },
    fetch: async (_, init) => {
      attempts.push(JSON.parse(init.body).requestId);
      if (edit) form.elements.message.value = 'New draft';
      requests++;
      return { ok: status >= 200 && status < 300, status, headers: { get: () => mitigated }, json: async () => data }; }
  });
  submit({ preventDefault() {} });
  await new Promise(setImmediate);
  if (retry) {
    submit({ preventDefault() {} });
    await new Promise(setImmediate);
    form.elements.message.value = "Edited";
    submit({ preventDefault() {} });
    await new Promise(setImmediate);
  }
  return { attempts, fields: form.elements, message: statusEl.textContent, requests, reset, disabled: button.disabled, label: label.textContent };
}
test('Vercel WAF 403 shows wait guidance and preserves the draft', async () => {
  const r = await submit({ status: 403, mitigated: 'deny', data: { error: { code: '403' } } });
  assert.match(r.message, /wait ten minutes/); assert.equal(r.reset, false); assert.equal(r.disabled, false);
});
test('429 also shows wait guidance', async () => { assert.match((await submit({ status: 429, data: {} })).message, /wait ten minutes/); });
test('BotID rejection shows verification guidance', async () => { const r = await submit({ status: 403, data: { code: 'verification_failed' } }); assert.match(r.message, /Browser verification failed/); assert.equal(r.reset, false); });
test('unavailable protection offers direct email', async () => { const r = await submit({ status: 503, data: {} }); assert.match(r.message, /temporarily unavailable/); assert.match(r.message, /caleb@wiemansystems.com/); assert.equal(r.reset, false); });
test('missing browser protection never submits', async () => { const r = await submit({ ready: false }); assert.equal(r.requests, 0); assert.match(r.message, /verification didn't load/); });
test('successful response clears form and restores submit button', async () => { const r = await submit(); assert.equal(r.reset, true); assert.equal(r.disabled, false); assert.equal(r.label, 'Send message'); assert.match(r.message, /Message sent/); });

test('autofill only clears the hidden input for a user-directed retry', async () => {
  const r = await submit({ company: 'Sample', status: 422, data: { code: 'autofill', ok: false } });
  assert.equal(r.reset, false); assert.equal(r.requests, 1); assert.equal(r.fields.company.value, '');
  assert.equal(r.fields.message.value, 'Keep my draft'); assert.match(r.message, /send again/);
});

test('same draft reuses the delivery key on retry and edits get a new one', async () => {
  const r = await submit({ status: 502, retry: true, data: {} });
  assert.deepEqual(r.attempts, ['1', '1', '2']);
  assert.equal(r.reset, false);
});
test('a confirmation never clears edits made in flight', async () => {
  const r = await submit({ edit: true });
  assert.equal(r.fields.message.value, 'New draft');
  assert.equal(r.reset, false);
  assert.match(r.message, /latest edits/);
});
