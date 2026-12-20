const {test}=require('node:test'); const assert=require('node:assert/strict'); const {compare, parseMeasurementDate, specs}=require('../core.js');
const {readFileSync} = require('node:fs');
const {join} = require('node:path');
const {runInNewContext} = require('node:vm');
const today=new Date('2026-10-29T12:00:00Z');
test('boundary, direction, unknown and provenance',()=>{const r=compare({width_cm:{value:90,date:'2026-01-01',source:'photo'},step_cm:{value:2,date:'2026-01-01',source:'measure'},turn_cm:null},{width_cm:90,step_cm:1,turn_cm:150},today);assert.match(r[0].lines.join(' '),/within/);assert.match(r[1].lines.join(' '),/outside/);assert.match(r[2].lines.join(' '),/Unknown measurement/)});
test('stale and future dates remain visible',()=>{const r=compare({width_cm:{value:90,date:'2020-01-01'},step_cm:{value:1,date:'2099-01-01'}},{width_cm:80,step_cm:2},today);assert.match(r[0].lines.join(' '),/over a year old/);assert.match(r[1].lines.join(' '),/Future date/)});
test('missing and invalid values never become a positive result',()=>{const r=compare({width_cm:{value:-1,date:'bad'},step_cm:{value:1,date:''}},{width_cm:80,step_cm:-1},today);assert.match(r[0].lines.join(' '),/Invalid measurement/);assert.match(r[1].lines.join(' '),/Invalid criterion/);assert.doesNotMatch(r[0].lines.join(' '),/within/);assert.match(r[2].lines.join(' '),/No personal criterion/)});
test('missing provenance is explicit',()=>{const r=compare({width_cm:{value:90,date:'',source:''}},{width_cm:80},today);assert.match(r[0].lines.join(' '),/Date unknown/);assert.match(r[0].lines.join(' '),/Source unknown/)});
test('zero, null and missing remain distinct from invalid numeric input',()=>{const r=compare({width_cm:{value:0},step_cm:{value:null},turn_cm:{}},{width_cm:0,step_cm:0,turn_cm:null},today);assert.match(r[0].lines.join(' '),/within/);assert.match(r[1].lines.join(' '),/Unknown measurement/);assert.match(r[2].lines.join(' '),/Unknown measurement/);assert.match(r[2].lines.join(' '),/No personal criterion/)});
test('nonfinite and invalid types are rejected even without criteria',()=>{for(const v of [NaN,Infinity,-Infinity,true,'90',-1]){const r=compare({width_cm:{value:v}},{},today)[0].lines.join(' ');assert.match(r,/Invalid measurement/);assert.doesNotMatch(r,/within/)}for(const v of [NaN,Infinity,-Infinity,true,'90',-1])assert.match(compare({}, {width_cm:v},today)[0].lines.join(' '),/Invalid criterion/);for(const v of [false,0,'x',[]])assert.match(compare({width_cm:v},{},today)[0].lines.join(' '),/Invalid measurement object/)});
test('strict route dates and old provenance remain visible without a criterion', () => {
  for (const value of [0, '20260101', '2026-02-30', '0000-01-01']) assert.equal(parseMeasurementDate(value), null);
  assert.equal(parseMeasurementDate('2024-02-29').toISOString().slice(0, 10), '2024-02-29');
  const lines = compare({width_cm: {value: 90, date: '2020-01-15', source: 'Fictional tape'}}, {}, today)[0].lines.join(' ');
  assert.match(lines, /90 cm.*over a year old.*Fictional tape/);
  assert.doesNotMatch(lines, /within/);
});

function visitCard() {
  const downloads = [];
  let focused;
  class Element {
    _value = '';
    get value() { return this._value; }
    set value(value) { this._value = String(value); }
    files = [];
    validity = {};
    focus() { focused = this.id; }
    click() { downloads.push(this.href); }
    listeners = {};
    children = [];
    append(child) { this.children.push(child); }
    replaceChildren() { this.children = []; }
    addEventListener(type, listener) { this.listeners[type] = listener; }
  }
  const inputs = new Map();
  const input = id => {
    if (!inputs.has(id)) inputs.set(id, Object.assign(new Element(), {id}));
    return inputs.get(id);
  };
  runInNewContext(readFileSync(join(__dirname, '..', 'app.js'), 'utf8'), {
    specs, compare, parseMeasurementDate, Blob, setTimeout() {},
    URL: {createObjectURL: blob => blob},
    document: {querySelector: selector => input(selector.slice(1)), getElementById: input, createElement: () => new Element()},
  });
  const file = input('file');
  const route = input('route');
  const beginImport = text => {
    file.files = [{text: () => text}];
    return file.listeners.change({target: file});
  };

  return {input, route, beginImport, downloads, focused: () => focused};
}

test('visit card summarizes the example and separates blank criteria', async () => {
  const {input, beginImport} = visitCard();
  const summary = () => input('output').children[1].textContent;
  assert.match(summary(), /0 within, 0 outside, 0 unknown, 3 no criterion/);
  assert.match(summary(), /Missing measurements: 3/);
  const example = name => readFileSync(join(__dirname, '..', 'examples', name + '.json'), 'utf8');
  await beginImport(example('route'));
  assert.match(summary(), /3 no criterion.*Missing measurements: 1/);
  input('sample').listeners.click();
  for (const [key, value] of Object.entries(JSON.parse(example('criteria')))) {
    assert.equal(input(key + '-criterion').value, String(value));
  }
  assert.equal(input('quick-summary').textContent, summary());
  input('step_cm-criterion').value = '2';
  input('sample').listeners.click();
  assert.equal(input('step_cm-criterion').value, '2');
  assert.match(input('quick-summary').textContent, /2 within, 0 outside/);
  const labels = () => input('output').children.slice(2).map(item => item.children[0].textContent);
  assert.deepEqual(labels(), ['Turning space', 'Clear width', 'Step height']);
  input('step_cm-criterion').value = '1';
  input('sample').listeners.click();
  assert.match(summary(), /1 within, 1 outside, 1 unknown, 0 no criterion.*No access or safety guarantee/);
  assert.deepEqual(labels(), ['Step height', 'Turning space', 'Clear width']);
  const turning = input('output').children[3].children.map(line => line.textContent).join(' ');
  assert.match(turning, /Unknown measurement.*Is the smallest space available to turn at least 150 cm\?/);
  const step = compare({}, {step_cm: 0})[1];
  assert.match(step.lines.join(' '), /at most 0 cm\?/);
});

test('a pending route import cannot replace a later edit or newer import', async () => {
  const {input, route, beginImport} = visitCard();
  let finishRead;
  const old = beginImport(new Promise(resolve => { finishRead = resolve; }));
  route.value = 'Fictional manual route';
  input('form').listeners.input({target: route});
  finishRead('{"route":"Earlier file"}');
  await old;
  assert.equal(route.value, 'Fictional manual route');

  const superseded = beginImport(new Promise(resolve => { finishRead = resolve; }));
  await beginImport('{"route":"Latest fictional file"}');
  finishRead('{"route":"Earlier file"}');
  await superseded;
  assert.equal(route.value, 'Latest fictional file');
});


test('export blocks invalid route inputs and round-trips valid measurements and blanks without criteria', async () => {
  const {input, route, beginImport, downloads, focused} = visitCard();
  const exportRoute = input('export').listeners.click;
  const width = input('width_cm-value');
  const status = input('import-status');
  route.value = 'Library entry';
  width.value = '-1';
  exportRoute();
  assert.equal(downloads.length, 0);
  assert.match(status.textContent, /Could not export route.*Clear width.*non-negative/);
  assert.equal(focused(), 'width_cm-value');

  width.value = '';
  width.validity.badInput = true;
  exportRoute();
  assert.equal(downloads.length, 0);
  assert.match(status.textContent, /Clear width/);
  width.validity.badInput = false;

  const date = input('width_cm-date');
  date.value = '10000-01-01';
  exportRoute();
  assert.equal(downloads.length, 0);
  assert.match(status.textContent, /invalid measurement date/);
  assert.equal(focused(), 'width_cm-date');

  date.value = '2026-01-01';
  width.value = '90.5';
  input('width_cm-source').value = 'Fictional tape';
  input('step_cm-value').value = '0';
  input('turn_cm-source').value = 'Awaiting measurement';
  input('width_cm-criterion').value = '-1';
  exportRoute();
  assert.equal(downloads.length, 1);
  assert.equal(status.textContent, '');
  const json = await downloads[0].text();
  assert.deepEqual(JSON.parse(json), {
    route: 'Library entry',
    width_cm: {value: 90.5, date: '2026-01-01', source: 'Fictional tape'},
    step_cm: {value: 0, date: '', source: ''},
    turn_cm: {value: null, date: '', source: 'Awaiting measurement'},
  });
  const fresh = visitCard();
  await fresh.beginImport(json);
  assert.equal(fresh.input('import-status').textContent, 'Route imported.');
  assert.equal(fresh.input('width_cm-value').value, '90.5');
  assert.equal(fresh.input('step_cm-value').value, '0');
  assert.equal(fresh.input('turn_cm-value').value, '');
  assert.equal(fresh.input('width_cm-criterion').value, '');
});
