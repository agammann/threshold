const fields=document.querySelector('#fields'), output=document.querySelector('#output');
for(const s of specs){const row=document.createElement('div');row.className='row';row.innerHTML=`<div><h3>${s.name}</h3><p>${s.description}</p></div><label>Measured (cm)<input id="${s.key}-value" type="number" min="0" step="any" inputmode="decimal"></label><label>Your ${s.criterion.toLowerCase()} (cm)<input id="${s.key}-criterion" type="number" min="0" step="any" inputmode="decimal"></label><label>Measurement date<input id="${s.key}-date" type="date"></label><label class="source">Source / photo description<textarea id="${s.key}-source" rows="2" maxlength="500" placeholder="Who measured it, and where is the photo?"></textarea></label>`;fields.append(row)}

// Textareas normalize CR and CRLF to LF. Keep the original until that field is edited.
const originalText = new WeakMap();
function setText(id, text) {
  const field = document.getElementById(id);
  field.value = text;
  if (field.value === text) originalText.delete(field);
  else originalText.set(field, text);
}
function get(id) {
  const field = document.getElementById(id);
  return originalText.get(field) ?? field.value;
}

function readNumber(id) {
  const input = document.getElementById(id);
  if (input.validity?.badInput) return NaN;
  return input.value === '' ? null : Number(input.value);
}
function read() {
  const card = {route:get('route')}, criteria = {};
  for (const {key} of specs) {
    const value = readNumber(key + '-value');
    const date = get(key + '-date'), source = get(key + '-source');
    card[key] = value === null && !date && !source ? null : {value, date, source};
    criteria[key] = readNumber(key + '-criterion');
  }
  return {card, criteria};
}
function render(){const {card,criteria}=read();output.replaceChildren();const heading=document.createElement('p');heading.textContent=`Route: ${card.route.trim()||'Not specified — ask which route was measured'}. Confirm the whole route and other needs with the venue.`;output.append(heading);
  const items = compare(card, criteria);
  const priority = ['outside', 'unknown', 'within', 'no criterion'];
  items.sort((a, b) => priority.indexOf(a.status) - priority.indexOf(b.status));
  const summary = document.createElement('p');
  const counts = ['within', 'outside', 'unknown', 'no criterion'].map(status =>
    `${items.filter(item => item.status === status).length} ${status}`);
  const missing = items.filter(item => item.missing).length;
  summary.textContent = `Personal criteria: ${counts.join(', ')}. Missing measurements: ${missing}. Planning only. No access or safety guarantee.`;
  document.querySelector('#quick-summary').textContent = summary.textContent;
  output.append(summary);
  for(const item of items){const div=document.createElement('div');div.className='result';const h=document.createElement('strong');h.textContent=item.name;div.append(h);for(const line of item.lines){const p=document.createElement('p');p.textContent=line;div.append(p)}output.append(div)}}
// Keep the example available when opening index.html offline.
document.querySelector('#sample').addEventListener('click', () => {
  const criteria = {width_cm:85, step_cm:1, turn_cm:150};
  for (const {key} of specs) {
    const input = document.getElementById(key + '-criterion');
    if (input.value === '' && !input.validity?.badInput) input.value = criteria[key];
  }
  render();
});
const fileInput = document.querySelector('#file');
const importStatus = document.querySelector('#import-status');
let routeRevision = 0;
document.querySelector('#form').addEventListener('input', event => {
  if (event.target === fileInput) return;
  if (!event.target.id.endsWith('-criterion')) {
    originalText.delete(event.target);
    routeRevision++;
    importStatus.textContent = '';
  }
  render();
});
document.querySelector('#print').addEventListener('click',()=>window.print());
function measurementIssue({name}, measurement) {
  if (measurement == null) return;
  if (typeof measurement !== 'object' || Array.isArray(measurement)) {
    return {part: 'value', message: `${name} needs a measurement object.`};
  }
  if (measurement.value != null && (typeof measurement.value !== 'number' || !Number.isFinite(measurement.value) || measurement.value < 0)) {
    return {part: 'value', message: `${name} needs a non-negative measurement. Enter 0 or more, or leave it blank if unknown.`};
  }
  if (measurement.date != null && measurement.date !== '' && parseMeasurementDate(measurement.date) === null) {
    return {part: 'date', message: `${name} has an invalid measurement date. Enter a valid date or leave it blank.`};
  }
  if (measurement.source != null && typeof measurement.source !== 'string') {
    return {part: 'source', message: `${name} needs a text source.`};
  }
}

document.querySelector('#export').addEventListener('click', () => {
  const {card} = read();
  for (const spec of specs) {
    const {key} = spec;
    const measurement = card[key] ?? {};
    const dateInput = document.getElementById(key + '-date');
    const issue = measurementIssue(spec, {
      ...measurement,
      date: dateInput.validity?.badInput ? 'invalid' : measurement.date,
    });
    if (issue) {
      importStatus.textContent = `Could not export route. ${issue.message}`;
      document.getElementById(`${key}-${issue.part}`).focus();
      return;
    }
  }
  importStatus.textContent = '';
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([JSON.stringify(card, null, 2)], {type: 'application/json'}));
  a.download = 'threshold-route.json';
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
});
function parseRoute(bytes) {
  let text, card;
  try {
    text = new TextDecoder('utf-8', {fatal: true}).decode(bytes);
  } catch {
    throw Error('Save the route file as UTF-8 and try again.');
  }
  try {
    card = JSON.parse(text);
  } catch {
    throw Error('The file is not valid JSON.');
  }
  if (!card || typeof card !== 'object' || Array.isArray(card)) throw Error('Expected a route object.');
  if (!Object.hasOwn(card, 'route') && !specs.some(({key}) => Object.hasOwn(card, key))) {
    throw Error('Expected a Threshold route with a route name or measurement field.');
  }
  if (card.route != null && typeof card.route !== 'string') throw Error('The route name must be text.');
  for (const spec of specs) {
    const issue = measurementIssue(spec, card[spec.key]);
    if (issue) throw Error(issue.message);
  }
  return card;
}

fileInput.addEventListener('change', async () => {
  const selected = fileInput.files[0];
  const requested = ++routeRevision;
  importStatus.textContent = '';
  if (!selected) return;
  const isCurrent = () => requested === routeRevision && fileInput.files[0] === selected;
  try {
    const bytes = await selected.arrayBuffer().catch(() => {
      throw Error('Could not read the selected file.');
    });
    if (!isCurrent()) return;
    const card = parseRoute(bytes);
    setText('route', card.route ?? '');
    for (const {key} of specs) {
      const measurement = card[key] ?? {};
      document.getElementById(key + '-value').value = measurement.value ?? '';
      document.getElementById(key + '-date').value = measurement.date ?? '';
      setText(key + '-source', measurement.source ?? '');
    }
    render();
    importStatus.textContent = 'Route imported.';
  } catch (error) {
    if (isCurrent()) importStatus.textContent = `Could not import route. ${error.message}`;
  } finally {
    if (fileInput.files[0] === selected) fileInput.value = '';
  }
});
render();

