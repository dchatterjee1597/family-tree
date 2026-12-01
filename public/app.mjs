import {
  addRelative, blankTree, deletePerson, genderLabels, indexTree, MAX_NICKNAME_LENGTH, MAX_NICKNAMES,
  newPerson, profileDate, recordedDate, directRelativeIds, relationshipPath, marriageStatus, marriageNumbers, marriageDuration, MAX_SPOUSES,
  siblingsOf, placeChild, unlinkFamilyChild, unlinkMarriage, validateTree, readTree, SINGLE_PARENT,
} from './model.mjs';
import { focusLineage, CARD_HEIGHT, CARD_WIDTH, layoutTree, maleLineView, relationshipTraceTree } from './layout.mjs';
import { buildChart, exportLayout, fullName, generationName, traceReadout, withTraceCaption } from './chart.mjs';
import { download, exportGedcom, exportChartImage, pngFits, viewBackup } from './exports.mjs';
import { readFamilyFile } from './gedcom.mjs';
import { exampleTree } from './demo.mjs';
import { openDeviceStore } from './device-store.mjs';

const el = id => document.getElementById(id);
const escape = value => String(value).replace(/[&<>"']/g, char =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
const plural = (count, one, many) => count + ' ' + (count === 1 ? one : many);
const statusLabels = { living: '● Living', deceased: '† Deceased', unknown: '○ Unknown status' };
const labels = { parent: 'parent', sibling: 'sibling', spouse: 'spouse', child: 'child' };
const plane = el('scrollplane');
const chart = el('chart');
const dialog = el('dialog');
const form = el('dialog-form');

const backupInfo = el('backup-info');
const backupNote = el('backup-note');
let hideNoteTimer;
function showBackupNote() {
  clearTimeout(hideNoteTimer);
  backupNote.hidden = false;
}
function scheduleHideNote() {
  clearTimeout(hideNoteTimer);
  hideNoteTimer = setTimeout(() => {
    if (!backupInfo.matches(':hover, :focus-within')) backupNote.hidden = true;
  }, 1100);
}
backupInfo.addEventListener('pointerenter', showBackupNote);
backupInfo.addEventListener('pointerleave', scheduleHideNote);
backupInfo.addEventListener('focusin', showBackupNote);
backupInfo.addEventListener('focusout', scheduleHideNote);
document.addEventListener('keydown', event => {
  if (event.key === 'Escape') backupNote.hidden = true;
});

let tree = blankTree();
const remember = el('remember');
let device = { remember: true, revision: 0, tree: null };
let store;
let writes = Promise.resolve();
let editNumber = 0;
let saveError = '';
let dirty = false;
let example = false;
let selected = null;
let branch = null;
let maleRoot = null;
let maleView = null;
let focusView = null;
function clearViews() {
  maleRoot = null;
  branch = null;
}
let path = [];
let traceRelatives = false;
let traceTree = null;
let layout = null;
let zoom = 1;
let action = null;
let busy = false;
let message = '';
let problem = '';
let drag = null;

function preferenceSwitch(id) {
  const input = el(id);
  const key = 'family-tree.' + id;
  try { input.checked = localStorage.getItem(key) === 'true'; } catch { /* Storage may be disabled. */ }
  input.addEventListener('change', () => {
    try { localStorage.setItem(key, String(input.checked)); } catch { /* Keep the setting for this session. */ }
    render();
  });
  return input;
}

const livingOnly = preferenceSwitch('living-only');
const highlightDirectRelations = preferenceSwitch('highlight-direct-relations');

function chartOptions() {
  return { fullTree: tree, path, maleView, focusView, livingOnly: livingOnly.checked, highlightDirectRelations: highlightDirectRelations.checked };
}

function currentChartTree() {
  return traceTree || maleView?.tree || focusView?.tree || tree;
}

function getPerson(id) {
  return tree.people.find(person => person.id === id);
}

function storage(text, warning = false) {
  const status = el('storage-state');
  status.querySelector('span').textContent = text;
  status.classList.toggle('warning', warning);
}

function announce(text, isError = false) {
  message = isError ? '' : text;
  problem = isError ? text : '';
  renderNotice();
}

function renderNotice() {
  const notice = el('notice');
  const pathText = path.length ? traceReadout(tree, path) : '';
  const conflict = layout?.conflicts.size ? 'Some links cross generation rows because the relationships imply different placements.' : '';
  notice.textContent = [problem || (example ? 'Fictional example. Edits here are temporary.' : ''), message, pathText, conflict]
    .filter(Boolean).join('  ·  ');
  if (example) {
    const exit = document.createElement('button');
    exit.type = 'button';
    exit.className = 'quiet-button';
    exit.textContent = 'Exit example';
    exit.addEventListener('click', () => {
      if (!dirty || confirm('Discard edits to the example? Export a copy first to keep them.')) stopExample();
    });
    notice.append(' ', exit);
  }
  if (path.length) {
    const clear = document.createElement('button');
    clear.type = 'button';
    clear.className = 'quiet-button';
    clear.textContent = 'Clear trace';
    clear.addEventListener('click', () => { path = []; render('fit'); });
    notice.append(' ', clear);
  }
  notice.hidden = !notice.textContent;
  notice.classList.toggle('error', Boolean(problem));
}

function warnBeforeClose(event) {
  event.preventDefault();
  event.returnValue = true;
}

function markDirty(value) {
  dirty = value;
  if (value) window.addEventListener('beforeunload', warnBeforeClose);
  else window.removeEventListener('beforeunload', warnBeforeClose);
}

function refreshDeviceControls() {
  remember.checked = device.remember;
  remember.disabled = example || !store;
  el('continue-tree').hidden = !device.tree;
  el('welcome-title').textContent = device.tree ? 'Welcome back' : 'Every tree starts with one person';
  el('empty').querySelector('p').textContent = device.tree ? 'Your saved tree is ready to open in this browser.' : 'Add yourself first. Then add parents, siblings, spouses and children from any person’s card.';
  el('create-home').textContent = device.tree ? 'Start a new tree' : 'Add myself';
  el('recovery-backup').hidden = !saveError || example || !tree.people.length;
  if (example) storage('Fictional example · edits are temporary');
  else if (saveError) storage(saveError, true);
  else if (!device.remember) storage('Device saving is off · download a backup before leaving', true);
  else if (device.tree) storage('Your family tree is saved on this device');
  else storage('Your tree will be saved on this device');
}

function queueSave() {
  if (example || !device.remember || !store) return;
  const number = ++editNumber;
  const snapshot = tree.people.length ? tree : null;
  storage('Saving your family tree…');
  writes = writes.then(async () => {
    try {
      device = await store.write(device.revision, { remember: true, tree: snapshot });
      saveError = '';
      if (number === editNumber && !example) markDirty(false);
    } catch (error) {
      saveError = error.message.includes('Another tab') ? error.message : 'Device save failed. Download a full backup before leaving.';
    }
    if (number === editNumber) refreshDeviceControls();
  });
}

function commit(next) {
  tree = validateTree(next);
  markDirty(true);
  queueSave();
  if (!store) refreshDeviceControls();
}

function applyZoom(next, preserve = true) {
  if (!layout) return;
  const svg = chart.querySelector('svg');
  const previous = svg.getBoundingClientRect();
  const bounds = plane.getBoundingClientRect();
  const pointX = (bounds.left + plane.clientWidth / 2 - previous.left) / zoom;
  const pointY = (bounds.top + plane.clientHeight / 2 - previous.top) / zoom;
  zoom = Math.max(0.001, Math.min(3.5, next));
  svg.style.width = layout.width * zoom + 'px';
  svg.style.height = layout.height * zoom + 'px';
  el('zoom-value').textContent = Math.round(zoom * 100) + '%';
  if (!preserve) return;
  const current = svg.getBoundingClientRect();
  plane.scrollLeft += current.left + pointX * zoom - bounds.left - plane.clientWidth / 2;
  plane.scrollTop += current.top + pointY * zoom - bounds.top - plane.clientHeight / 2;
}

function fit() {
  if (!layout) return;
  applyZoom(Math.min(1, (plane.clientWidth - 36) / layout.width, (plane.clientHeight - 64) / layout.height), false);
  plane.scrollTo(0, 0);
}

function centre(id, minZoom = 0.7) {
  const node = layout?.nodes.get(id);
  if (!node) return;
  if (zoom < minZoom) applyZoom(minZoom, false);
  const bounds = plane.getBoundingClientRect();
  const box = chart.querySelector('svg').getBoundingClientRect();
  plane.scrollLeft += box.left + (node.x + CARD_WIDTH / 2) * zoom - bounds.left - plane.clientWidth / 2;
  plane.scrollTop += box.top + (node.y + CARD_HEIGHT / 2) * zoom - bounds.top - plane.clientHeight / 2;
}

function render(view = '') {
  maleView = maleRoot ? maleLineView(tree, maleRoot) : null;
  focusView = branch ? focusLineage(tree,branch) : null;
  if (focusView && selected && !focusView.visible.has(selected)) selected = branch;
  traceTree = path.length ? relationshipTraceTree(tree, path, traceRelatives) : null;
  const chartTree = currentChartTree();
  const havePeople = tree.people.length > 0;
  const person = getPerson(selected);
  const focusedCard = document.activeElement?.dataset.person;
  const previousCard = !view && selected && chart.querySelector('[data-person="' + selected + '"]')?.getBoundingClientRect();
  el('empty').hidden = havePeople;
  el('scrollplane').hidden = !havePeople;
  el('zoom-controls').hidden = !havePeople;
  el('search-wrap').hidden = !havePeople;
  el('compare').classList.toggle('active', Boolean(traceTree));
  el('compare').setAttribute('aria-pressed', String(Boolean(traceTree)));
  el('compare').disabled = tree.people.length < 2;
  el('centre-home').disabled = !havePeople;
  el('centre-home').querySelector('span').textContent = traceTree ? 'Find first person' : maleView ? 'Find selected ancestor' : focusView ? 'Find focus person' : 'Find starting person';
  el('male-line').disabled = !person && !maleView;
  el('male-line').classList.toggle('active', Boolean(maleView));
  el('male-line').setAttribute('aria-pressed', String(Boolean(maleView)));
  el('male-line-key').hidden = !maleView;
  el('focus-options').hidden = !focusView;
  el('focus-key').hidden = !focusView || !highlightDirectRelations.checked;
  el('focus-branch').disabled = !person;
  el('whole-tree').classList.toggle('active', !branch && !maleView && !traceTree);
  el('focus-branch').classList.toggle('active', Boolean(branch));
  el('whole-tree').setAttribute('aria-pressed', String(!branch && !maleView && !traceTree));
  el('focus-branch').setAttribute('aria-pressed', String(Boolean(branch)));
  for (const id of ['download-backup', 'export-gedcom', 'export-view-json', 'export-svg', 'print-chart']) el(id).disabled = !havePeople;

  const visible = traceTree ? new Set(traceTree.people.map(p => p.id)) :
    focusView?.visible;
  layout = havePeople ? layoutTree(maleView?.tree || tree, visible, chartTree, focusView?.highlighted) : null;
  const count = visible ? visible.size : chartTree.people.length;
  el('tree-summary').textContent = layout
    ? (visible ? 'Showing ' : '') + plural(count, 'person', 'people') + ' across ' +
      plural(new Set(layout.rows.map(r => r.level)).size, 'generation', 'generations') + (visible ? ' in this branch.' : '.')
    : 'Start with yourself and add relatives one at a time.';
  renderSidebar(person);
  if (maleView) el('tree-summary').textContent = 'Male line of ' + fullName(getPerson(maleRoot)) + ' · ' + plural(count, 'person', 'people');
  if (focusView) el('tree-summary').textContent = 'Focus on ' + fullName(getPerson(branch)) + ' · ' + plural(count, 'person', 'people');
  if (traceTree) el('tree-summary').textContent = 'Relationship trace · ' + plural(count, 'person', 'people');
  if (layout) {
    const left = plane.scrollLeft;
    const top = plane.scrollTop;
    chart.innerHTML = buildChart(chartTree, layout, { ...chartOptions(), selected });
    applyZoom(zoom, false);
    if (view === 'fit') fit();
    else if (view === 'home') centre(tree.homeId);
    else if (view === 'selection') centre(selected);
    else {
      plane.scrollTo(left, top);
      const currentCard = previousCard && chart.querySelector('[data-person="' + selected + '"]')?.getBoundingClientRect();
      if (currentCard) plane.scrollBy(currentCard.left - previousCard.left, currentCard.top - previousCard.top);
    }
    if (focusedCard) chart.querySelector('[data-person="' + (selected || focusedCard) + '"]')?.focus({ preventScroll: true });
  } else {
    chart.replaceChildren();
  }
  renderNotice();
}

function renderSidebar(person) {
  const sidebar = el('sidebar');
  sidebar.hidden = !person;
  el('board').classList.toggle('with-sidebar', Boolean(person));
  if (!person) {
    sidebar.replaceChildren();
    return;
  }
  const sidebarTree = traceTree || maleView?.tree || tree;
  const index = indexTree(sidebarTree);
  const { id } = person;
  const family = index.origin.get(id);
  const parents = family?.parents || [];
  const spouses = [...new Set(index.unions.get(id).flatMap(group => group.parents.filter(relative => relative !== id)))];
  const children = index.unions.get(id).flatMap(group => group.children);
  const siblings = siblingsOf(sidebarTree, id, index);
  const stepSiblings = new Set();
  for (const parent of parents) for (const marriage of index.unions.get(parent)) {
    for (const partner of marriage.parents.filter(p => !parents.includes(p))) {
      for (const group of index.unions.get(partner)) for (const child of group.children) {
        if (child !== id && !siblings.includes(child)) stepSiblings.add(child);
      }
    }
  }
  const relatives = [
    ['Parents', focusView ? parents.filter(parent => focusView.highlightParentChild(parent,id)) : parents],
    ['Siblings', focusView ? siblings.filter(sibling => id === branch || sibling === branch) : siblings],
    ['Step-siblings', [...stepSiblings].filter(child => !focusView || focusView.visible.has(child))],
    ['Spouses', focusView ? spouses.filter(spouse => focusView.line.has(id) || focusView.line.has(spouse) ||
      focusView.siblings.has(id) || focusView.siblings.has(spouse)) : spouses],
    ['Children', focusView ? children.filter(child => focusView.highlightParentChild(id,child)) : children],
  ];
  const groups = relatives.filter(([, ids]) => ids.length).map(([label, ids]) =>
    '<div class="relative-group"><em>' + label + '</em>' + ids.map(id => maleView?.daughters.has(id)
      ? '<span class="subtle">' + escape(fullName(index.people.get(id))) + '</span>' :
      '<button class="relative-link" type="button" data-jump="' + id + '">' + escape(fullName(index.people.get(id))) + '</button>').join('') + '</div>');
  const generation = layout?.nodes.get(id)?.row.level;
  sidebar.innerHTML =
    '<div class="person-header">' + (person.photo ? '<img width="64" height="64" alt="" src="' + escape(person.photo) + '">' : '') +
    '<div class="person-header-inner"><h2>' + escape(fullName(person)) + '</h2><p>' +
    (generation === undefined ? '' : escape(generationName(generation))) + (tree.homeId === id ? ' · Starting person' : '') +
    '</p></div><button type="button" class="close" data-act="close" aria-label="Close person details">×</button></div>' +
    '<div class="person-badges"><span class="status-pill ' + person.status + '">' + statusLabels[person.status] + '</span>' +
    (person.gender ? '<span class="gender-pill ' + person.gender + '">' + genderLabels[person.gender] + '</span>' : '') + '</div>' +
    (person.born || person.died ? '<p class="subtle">' + [person.born && 'Born ' + person.born, person.died && 'Died ' + person.died]
      .filter(Boolean).map(escape).join(' · ') + '</p>' : '') +
    (person.nicknames.length ? '<section><h3 class="subhead">' + (person.nicknames.length === 1 ? 'Nickname' : 'Nicknames') +
      '</h3><ul class="nicknames">' + person.nicknames.map(nickname => '<li>' + escape(nickname) + '</li>').join('') + '</ul></section>' : '') +
    (person.seniority ? '<p class="subtle">Sibling order · ' + person.seniority + '</p>' : '') +
    (maleView || traceTree ? '' : '<section><h3 class="subhead">Add a relative</h3><div class="relative-buttons">' +
    Object.keys(labels).map(type => '<button class="button secondary" type="button" data-act="' + type + '"' +
      (type === 'parent' && parents.length === 2 ? ' disabled title="Two parents already recorded"' : '') +
      '><span aria-hidden="true">＋</span>' + labels[type][0].toUpperCase() + labels[type].slice(1) + '</button>').join('') +
    '</div></section>') +
    '<section><h3 class="subhead">Immediate family</h3>' +
    (groups.join('') || '<p class="subtle">No relatives linked yet.</p>') + '</section>' +
    (!maleView && !traceTree && spouses.length ? '<section><h3 class="subhead">Marriage records</h3>' +
      marriageOptions(id).map(({family,label}) => '<button class="relative-link" type="button" data-marriage="' +
        family.id + '">' + escape(label) + '</button>').join('') + '</section>' : '') +
    (person.notes ? '<section><h3 class="subhead">Notes</h3><p class="note">' + escape(person.notes) + '</p></section>' : '') +
    (maleView || traceTree ? '' : '<section class="person-actions"><button class="quiet-button" type="button" data-act="edit">Edit person</button>' +
    (parents.length ? '<button class="quiet-button" type="button" data-act="placement">Edit parent link</button>' : '') +
    (groups.length ? '<button class="quiet-button" type="button" data-act="links">Manage links</button>' : '') +
    (tree.homeId !== id ? '<button class="quiet-button" type="button" data-act="home">Make starting person</button>' : '') +
    '<button class="quiet-button danger" type="button" data-act="delete">Delete person</button></section>');
}

function jump(id) {
  if (maleView && (!layout.nodes.has(id) || maleView.daughters.has(id))) return;
  if (!layout?.nodes.has(id)) branch = null;
  selected = id;
  render('selection');
}

function openDialog(title, submit, inner, callback) {
  action = callback;
  el('dialog-title').textContent = title;
  el('dialog-submit').textContent = submit;
  el('dialog-content').innerHTML = inner;
  form.querySelectorAll('[data-date]').forEach(syncDateInputs);
  el('dialog-error').hidden = true;
  form.autocomplete = 'off';
  dialog.showModal();
  el('dialog-content').querySelector('input, select, textarea')?.focus();
}

function dialogError(text) {
  el('dialog-error').textContent = text;
  el('dialog-error').hidden = false;
}

form.addEventListener('submit', async event => {
  event.preventDefault();
  if (busy || !action) return;
  busy = true;
  el('dialog-submit').disabled = true;
  el('dialog-close').disabled = true;
  el('dialog-cancel').disabled = true;
  el('dialog-error').hidden = true;
  try {
    await action(new FormData(form));
    dialog.close();
  } catch (error) {
    dialogError(error.message);
  } finally {
    busy = false;
    el('dialog-submit').disabled = false;
    el('dialog-close').disabled = false;
    el('dialog-cancel').disabled = false;
  }
});
for (const id of ['dialog-close', 'dialog-cancel']) el(id).addEventListener('click', () => dialog.close());
dialog.addEventListener('cancel', event => { if (busy) event.preventDefault(); });
dialog.addEventListener('close', () => { if (!dialog.open) action = null; });

function editableDate(raw) {
  const match = recordedDate.exec(raw);
  return match && +match[1] >= 1000 && +match[1] <= 2027 ? match : null;
}

function dateFields(key, label, raw = '', disabled = false) {
  const match = editableDate(raw);
  const input = (part, value) => {
    const length = part === 'YYYY' ? 4 : 2;
    return '<input aria-label="' + label + ' ' + part + '" name="' + key + part +
      '" inputmode="numeric" pattern="[0-9]{' + length + '}" maxlength="' + length +
      '" placeholder="' + part + '" value="' + (value || '') + '">';
  };
  return '<fieldset class="field date-fields" data-date="' + key + '"' + (disabled ? ' disabled' : '') +
    '><legend>' + label + '</legend><div class="date-pair">' + input('YYYY',match?.[1]) +
    input('MM',match?.[2]) + input('DD',match?.[3]) + '</div>' +
    (raw && !match ? '<label><input type="checkbox" name="clear' + key + '"> Clear previous date · ' + escape(raw) + '</label>' : '') + '</fieldset>';
}

function syncDateInputs(group) {
  const [year, month, day] = group.querySelectorAll('.date-pair input');
  month.disabled = !/^[0-9]{4}$/.test(year.value) || +year.value < 1000 || +year.value > 2027;
  day.disabled = month.disabled || !/^(0[1-9]|1[0-2])$/.test(month.value);
  if (group.dataset.date === 'end') {
    const status = form.elements.maritalStatus;
    status.disabled = !month.disabled;
    if (status.disabled) status.value = 'ended';
  }
}

form.addEventListener('input', event => {
  const group = event.target.closest('[data-date]');
  if (group) syncDateInputs(group);
});

function formDate(fields,key,previous = '') {
  const entered = profileDate(fields.get(key+'YYYY') || '',fields.get(key+'MM') || '',fields.get(key+'DD') || '');
  return !entered && previous && !editableDate(previous) && !fields.has('clear'+key) ? previous : entered;
}

function personFields(person = {}) {
  const field = (name, value, label, max, required = false, placeholder = '') =>
    '<label class="field">' + label + '<input name="' + name + '" value="' + escape(value || '') + '" maxlength="' + max +
    '"' + (required ? ' required' : '') + (placeholder ? ' placeholder="' + placeholder + '"' : '') + '></label>';
  const nicknameFields = (person.nicknames?.length ? person.nicknames : ['']).map(value =>
    field('nickname', value, 'Nickname', MAX_NICKNAME_LENGTH)).join('');
  return '<div class="form-fields"><div class="form-row">' +
    field('name', person.name, 'Given name(s)', 120) + field('surname', person.surname, 'Family name', 100) +
    '</div><div class="form-row"><label class="field">Gender<select name="gender"><option value="">Unspecified</option>' +
    Object.entries(genderLabels).map(([value, label]) => '<option value="' + value + '"' +
      (value === person.gender ? ' selected' : '') + '>' + label + '</option>').join('') +
    '</select></label><label class="field">Life status<select name="status">' + Object.entries(statusLabels).map(([value, label]) =>
      '<option value="' + value + '"' + (value === person.status ? ' selected' : '') + '>' + escape(label.slice(2)) + '</option>').join('') +
    '</select></label></div><div class="form-row">' + dateFields('born', 'Birth',person.born) + dateFields('died', 'Death',person.died,person.status !== 'deceased') +
    '</div><label class="field">Portrait<input type="file" name="portrait" accept="image/jpeg,image/png,image/webp"></label>' +
    (person.photo ? '<label><input type="checkbox" name="removePhoto"> Remove current portrait</label>' : '') +
    '<div class="nickname-fields">' + nicknameFields +
    '</div><button class="quiet-button" type="button" id="more-nickname"' + (person.nicknames?.length === 3 ? ' hidden' : '') +
    '>＋ Add another nickname</button><label class="field">Sibling order (1 = eldest)<input type="number" min="1" step="1" name="seniority" value="' +
    (person.seniority || '') + '"></label><label class="field">Notes and sources<textarea name="notes" maxlength="4000" rows="3">' +
    escape(person.notes || '') + '</textarea></label></div>';
}

form.addEventListener('click', event => {
  if (event.target.id !== 'more-nickname') return;
  const group = form.querySelector('.nickname-fields');
  if (group.children.length >= MAX_NICKNAMES) return;
  const field = group.firstElementChild.cloneNode(true);
  field.querySelector('input').value = '';
  group.append(field);
  field.querySelector('input').focus();
  event.target.hidden = group.children.length >= MAX_NICKNAMES;
});
form.addEventListener('change', event => {
  if (event.target.name === 'status') form.querySelector('[data-date="died"]').disabled = event.target.value !== 'deceased';
});

async function personFromForm(fields, id) {
  const original = id && getPerson(id);
  for (const key of ['born','died']) {
    if (key === 'died' && fields.get('status') !== 'deceased') {
      const old = id && getPerson(id);
      fields.set('died', old?.status === 'unknown' && fields.get('status') === 'unknown' ? old.died : '');
      continue;
    }
    fields.set(key, formDate(fields,key,original?.[key]));
  }
  let photo = fields.has('removePhoto') ? '' : original?.photo;
  const file = fields.get('portrait');
  if (file?.size) {
    if (!['image/jpeg','image/png','image/webp'].includes(file.type)) throw new Error('Choose a JPEG, PNG or WebP portrait.');
    const bitmap = await createImageBitmap(file);
    try {
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = 64;
      const ctx = canvas.getContext('2d');
      const scale = 64 / Math.max(bitmap.width,bitmap.height);
      const w = bitmap.width * scale, h = bitmap.height * scale;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(bitmap,(64-w)/2,(64-h)/2,w,h);
      photo = canvas.toDataURL('image/png');
    } finally { bitmap.close(); }
  }
  const person = newPerson({ ...Object.fromEntries(fields), photo, nicknames: fields.getAll('nickname') }, id);
  if (original?.singleParentOnly) person.singleParentOnly = true;
  return person;
}

function peopleOptions(exclude = []) {
  return tree.people.filter(person => !exclude.includes(person.id))
    .sort((a, b) => fullName(a).localeCompare(fullName(b)))
    .map(person => '<option value="' + person.id + '">' + escape(fullName(person) +
      (person.born ? ' · ' + person.born : '')) + '</option>').join('');
}

function plainSelect(name, label, options) {
  return '<label class="field">' + label + '<select required name="' + name + '">' + options + '</select></label>';
}

function openPerson(person) {
  openDialog(person ? 'Edit person' : 'Add yourself', 'Save person', personFields(person), async fields => {
    const next = structuredClone(tree);
    const updated = await personFromForm(fields, person?.id);
    if (person) next.people = next.people.map(item => item.id === person.id ? updated : item);
    else {
      next.people.push(updated);
      next.homeId = updated.id;
    }
    commit(next);
    selected = updated.id;
    announce('');
    render(person ? '' : 'home');
  });
}

function marriageOptions(id) {
  const families = tree.families.filter(f => f.parents.length === 2 && f.parents.includes(id));
  const numbers = marriageNumbers(families,id);
  return families.map(family => {
    const spouse = getPerson(family.parents.find(p => p !== id));
    const label = '#' + numbers.get(family.id) + ' · ' + fullName(spouse) + ' · ' + marriageStatus(family) +
      (family.start || family.end ? ' (' + [family.start || '?',family.end || '…'].join('–') + ')' : '');
    return {family,label};
  }).sort((a,b) => numbers.get(a.family.id) - numbers.get(b.family.id));
}

function marriageFields(family = {}, names = ['This person','Spouse']) {
  const status = marriageStatus(family);
  const order = i => '<label class="field">Marriage number for ' + escape(names[i]) +
    '<input name="order' + i + '" type="number" min="1" step="1" placeholder="Automatic" value="' +
    (family.orders?.[family.parents?.[i]] || '') + '"></label>';
  return '<div class="form-fields">' + plainSelect('maritalStatus','Marriage status',
    ['unknown','current','ended'].map(s => '<option value="' + s + '"' + (s === status ? ' selected' : '') + '>' +
      s[0].toUpperCase()+s.slice(1)+'</option>').join('')) + '<div class="form-row">' +
    dateFields('start','Marriage start',family.start) + dateFields('end','Marriage end',family.end) +
    '</div><label class="field">Reported duration<input name="duration" maxlength="80" value="' +
    escape(family.duration || '') + '"></label><div class="form-row">' + order(0) + order(1) + '</div></div>';
}

function marriageValues(fields, parents) {
  const end = formDate(fields,'end');
  const orders = Object.fromEntries(parents.flatMap((id,i) => fields.get('order'+i) ? [[id,Number(fields.get('order'+i))]] : []));
  return { status:end ? 'ended' : fields.get('maritalStatus'), start:formDate(fields,'start'),
    end, duration:fields.get('duration').trim(), orders };
}

function openMarriage(id) {
  if (maleView || traceTree) return;
  const family = tree.families.find(f => f.id === id && f.parents.length === 2);
  if (!family) return;
  const names = family.parents.map(p => fullName(getPerson(p)));
  const numbers = family.parents.map((id,i) => names[i] + ' #' + marriageNumbers(tree.families,id).get(family.id));
  const duration = marriageDuration(family);
  function saveMarriage(fields) {
    const next = structuredClone(tree);
    Object.assign(next.families.find(f => f.id === id), marriageValues(fields,family.parents));
    commit(next);
    render();
  }
  openDialog('Marriage · ' + names.join(' & '),'Save marriage',
    '<p>' + escape(numbers.join(' · ')) + (duration ? ' · Duration ' + escape(duration) : '') + '</p>' +
    marriageFields(family,names) +
    '<button type="button" class="button secondary" id="connector-child">Save and add child to this marriage</button>', saveMarriage);
  el('connector-child').onclick = () => {
    if (!form.reportValidity()) return;
    try {
      saveMarriage(new FormData(form));
      dialog.close();
      openRelative('child',getPerson(family.parents[0]),id);
    } catch (error) { dialogError(error.message); }
  };
}

function openRelative(type, anchor, connectorId) {
  const index = indexTree(tree);
  const marriages = index.unions.get(anchor.id).filter(family => family.parents.length === 2);
  const excluded = directRelativeIds(tree, anchor.id, index);
  if (type === 'spouse') for (const f of marriages) excluded.delete(f.parents.find(id => id !== anchor.id));
  const spouseIds = new Set(marriages.map(f => f.parents.find(id => id !== anchor.id)));
  const atLimit = type === 'spouse' && spouseIds.size >= MAX_SPOUSES;
  if (atLimit) for (const p of tree.people) if (!spouseIds.has(p.id)) excluded.add(p.id);
  const existing = peopleOptions([...excluded]);
  const second = index.origin.get(anchor.id)?.parents.length === 1;
  let prefix = '';
  if (type === 'child') {
    if (connectorId) prefix = '<p>Child of ' + escape(marriageOptions(anchor.id).find(item => item.family.id === connectorId).label) + '</p>';
    else if (marriages.length > 1) prefix = plainSelect('family','Show this child under','<option value="">Choose a parent or marriage</option>' +
      marriageOptions(anchor.id).map(({family,label}) => '<option value="' + family.id + '">' + escape(label) + '</option>').join('') +
      '<option value="' + SINGLE_PARENT + '">' + escape(fullName(anchor)) + ' only</option>');
    else prefix = '<label class="link-option"><input type="checkbox" name="single"> Keep linked to ' + escape(fullName(anchor)) + ' only</label>';
  }
  if (type === 'parent' && second) {
    prefix = '<p class="dialog-help">Adding a second parent connects this child to the parents’ marriage.</p>';
  }
  if (type === 'spouse') {
    prefix = (atLimit ? '<p>Six spouses are recorded. Choose an existing spouse to record a remarriage.</p>' : '') +
      '<details><summary>Marriage details</summary>' + marriageFields({},[fullName(anchor),'the other spouse']) + '</details>';
  }
  const link = existing ? '<label class="link-option"><input id="link-existing" type="checkbox"> Link a person already in the tree</label>' +
    '<div id="existing-fields" hidden>' + plainSelect('existing', 'Choose a person', existing) + '</div>' : '';
  openDialog('Add ' + type + ' for ' + fullName(anchor), 'Save ' + type, prefix + link + (type === 'parent' ? '<div id="parent-placement"></div>' : '') +
    '<fieldset id="new-fields" class="new-fields">' + personFields() + '</fieldset>', async fields => {
    const next = structuredClone(tree);
    const linking = el('link-existing')?.checked;
    const relative = linking ? getPerson(fields.get('existing')) : await personFromForm(fields);
    if (!relative) throw new Error('Choose a person to link.');
    if (!linking) next.people.push(relative);
    const choice = connectorId || (fields.has('single') ? SINGLE_PARENT : fields.get('family'));
    const marriage = type === 'spouse' ? marriageValues(fields,[anchor.id,relative.id]) : undefined;
    addRelative(next, anchor.id, type, relative.id, { familyId:choice, marriage });
    commit(next);
    selected = relative.id;
    path = [];
    announce(fullName(relative) + ' linked as ' + type + '.');
    render('selection');
  });
  function parentPlacement() {
    if (type !== 'parent') return;
    const parent = el('link-existing')?.checked && el('existing-fields').querySelector('select').value;
    const other = index.origin.get(anchor.id)?.parents[0];
    const options = parent ? marriageOptions(parent).filter(item => !other || item.family.parents.includes(other)) : [];
    const placement = el('parent-placement');
    if (options.length > 1) placement.innerHTML = plainSelect('family','Show this child under','<option value="">Choose placement</option>' +
      options.map(({family,label}) => '<option value="' + family.id + '">' + escape(label) + '</option>').join('') +
      (other ? '' : '<option value="' + SINGLE_PARENT + '">This parent only</option>'));
    else placement.innerHTML = other ? '' : '<label><input type="checkbox" name="single"> Keep linked to this parent only</label>';
  }
  parentPlacement();
  if (existing) {
    const checkbox = el('link-existing');
    const selector = el('existing-fields').querySelector('select');
    selector.disabled = true;
    checkbox.addEventListener('change', () => {
      el('existing-fields').hidden = !checkbox.checked;
      selector.disabled = !checkbox.checked;
      el('new-fields').hidden = checkbox.checked;
      el('new-fields').disabled = checkbox.checked;
      parentPlacement();
      if (checkbox.checked) selector.focus();
    });
    selector.addEventListener('change',parentPlacement);
    if (atLimit) {
      checkbox.checked = true;
      checkbox.dispatchEvent(new Event('change'));
      checkbox.disabled = true;
    }
  }
  el('new-fields').querySelector('input')?.focus();
}

function openManagement(person) {
  const index = indexTree(tree);
  const marriages = new Map(marriageOptions(person.id).map(({family,label}) => [family.id,label]));
  const items = [];
  const family = index.origin.get(person.id);
  for (const parent of family?.parents || []) items.push({
    label: 'Parent · ' + fullName(getPerson(parent)),
    apply: next => unlinkFamilyChild(next, family.id, person.id, parent),
  });
  for (const group of index.unions.get(person.id)) {
    for (const id of group.children) items.push({
      label: 'Child · ' + fullName(getPerson(id)), apply: next => unlinkFamilyChild(next, group.id, id, person.id),
    });
    const spouse = group.parents.find(id => id !== person.id);
    if (spouse && !group.children.length) items.push({
      label: 'Marriage · ' + marriages.get(group.id),
      apply: next => unlinkMarriage(next, group.id),
    });
  }
  for (const pair of tree.siblingLinks) {
    if (pair.includes(person.id)) items.push({
      label: 'Sibling · ' + fullName(getPerson(pair.find(id => id !== person.id))),
      apply: next => { next.siblingLinks = next.siblingLinks.filter(other => other.join(':') !== pair.join(':')); },
    });
  }
  if (!items.length) {
    openDialog('Manage links', 'Done', '<p class="dialog-help">A marriage with linked children can be removed once those child links are removed.</p>', () => {});
    return;
  }
  openDialog('Remove a relationship link', 'Remove link', '<p class="dialog-help">The people will stay in the tree.</p>' +
    plainSelect('link', 'Relationship', items.map((item, i) => '<option value="' + i + '">' + escape(item.label) + '</option>').join('')),
  async fields => {
    const next = structuredClone(tree);
    items[Number(fields.get('link'))].apply(next);
    commit(next);
    path = [];
    announce('Relationship link removed.');
    render();
  });
}

el('sidebar').addEventListener('click', event => {
  const button = event.target.closest('button');
  if (!button) return;
  if (button.dataset.marriage) return openMarriage(button.dataset.marriage);
  if (button.dataset.jump) return jump(button.dataset.jump);
  const mode = button.dataset.act;
  const person = getPerson(selected);
  if (mode === 'close') {
    selected = null;
    render();
  } else if (mode in labels) {
    openRelative(mode, person);
  } else if (mode === 'edit') {
    openPerson(person);
  } else if (mode === 'placement') {
    const origin = indexTree(tree).origin.get(person.id);
    const choices = new Map();
    for (const parent of origin.parents) {
      choices.set('single:'+parent,{parent,familyId:SINGLE_PARENT,label:fullName(getPerson(parent)) + ' only'});
      for (const {family,label} of marriageOptions(parent)) {
        if (!choices.has(family.id)) choices.set(family.id,{parent,familyId:family.id,label:fullName(getPerson(parent))+' · '+label});
      }
    }
    const current = origin.parents.length === 1 ? 'single:'+origin.parents[0] : origin.id;
    const options = [...choices].map(([key,c]) => '<option value="'+key+'"'+(key === current ? ' selected' : '')+'>'+escape(c.label)+'</option>');
    openDialog('Edit parent link', 'Save parent link', plainSelect('placement','Show this child under',options.join('')), fields => {
      const next = structuredClone(tree);
      const choice = choices.get(fields.get('placement'));
      placeChild(next, person.id,choice.parent,choice.familyId);
      commit(next);
      announce('Parent link updated.');
      render('selection');
    });
  } else if (mode === 'links') {
    openManagement(person);
  } else if (mode === 'home') {
    openDialog('Change the starting person', 'Set starting person', '<p class="dialog-help">Generation rows will be numbered relative to ' +
      escape(fullName(person)) + '.</p>', async () => {
      commit({ ...tree, homeId: person.id });
      branch = null;
      announce('Starting person updated.');
      render('home');
    });
  } else if (mode === 'delete') {
    openDialog('Delete ' + fullName(person) + '?', 'Delete person', '<p class="dialog-help">This removes their record and relationship links. ' +
      'Other people will stay in the tree.</p>', async () => {
      const next = structuredClone(tree);
      deletePerson(next, person.id);
      commit(next);
      selected = tree.homeId;
      path = [];
      branch = null;
      announce('Person deleted.');
      render('home');
    });
  }
});

function stopExample() {
  clearViews();
  example = false;
  tree = blankTree();
  selected = tree.homeId;
  path = [];
  branch = null;
  zoom = 1;
  markDirty(false);
  refreshDeviceControls();
  announce('');
  render(tree.homeId ? 'home' : '');
}

el('show-example').addEventListener('click', () => {
  clearViews();
  example = true;
  tree = exampleTree();
  selected = tree.homeId;
  refreshDeviceControls();
  announce('');
  render('fit');
});
el('continue-tree').onclick = () => {
  try {
    tree = readTree(structuredClone(device.tree));
    selected = tree.homeId;
    render('home');
  } catch { announce('Could not open the device save. You can download it before replacing it.', true); }
};
el('create-home').addEventListener('click', () => {
  if (!device.tree || confirm('Starting a new tree will replace the saved tree once you add yourself. Continue?')) openPerson();
});
remember.onchange = async () => {
  const enable = remember.checked;
  remember.checked = device.remember;
  await writes;
  async function changePreference() {
    const workspace = document.querySelector('.workspace');
    const kept = enable && tree.people.length ? tree : null;
    const resume = !enable && !tree.people.length && device.tree ? readTree(structuredClone(device.tree)) : null;
    workspace.inert = true;
    const ribbon = document.querySelector('.topbar');
    ribbon.inert = true;
    try {
      device = await store.write(device.revision, { remember: enable, tree: kept });
      if (resume) { tree = resume; selected = tree.homeId; render('home'); }
      saveError = '';
      markDirty(!enable && tree.people.length > 0);
      refreshDeviceControls();
    } finally {
      workspace.inert = false;
      ribbon.inert = false;
    }
  }
  if (!enable && device.tree) {
    openDialog('Remove the saved tree from this device?', 'Remove device save',
      '<p>You can keep editing in this tab. Download a full backup first if you want to open the tree again later.</p><button type="button" class="button secondary" id="backup-device">Download full backup</button>', changePreference);
    el('backup-device').onclick = () => download('family-tree.json', 'application/json', JSON.stringify(tree.people.length ? tree : device.tree, null, 2));
  } else {
    try { await changePreference(); } catch (error) { announce(error.message, true); }
  }
};
el('centre-home').addEventListener('click', () => jump(path[0]?.id || maleRoot || branch || tree.homeId));
el('whole-tree').onclick = () => { maleRoot = branch = null; path = []; announce(''); render('fit'); };
el('male-line').onclick = () => {
  if (!maleView || maleView.line.has(selected)) maleRoot = selected;
  selected = maleRoot; branch = null; path = [];
  hideSearch(); announce(''); render('fit');
};
el('focus-branch').onclick = () => {
  maleRoot = null;
  branch = selected; path = []; announce(''); render('fit');
};
el('compare').addEventListener('click', () => {
  const placeholder = '<option value="" disabled selected>--select--</option>';
  const options = placeholder + peopleOptions();
  openDialog('Trace a relationship', 'Show connection', '<div class="form-fields">' +
    plainSelect('from', 'First person', options) + plainSelect('to', 'Second person', options) +
    plainSelect('scope', 'Show in diagram', '<option value="path">Intermediate Nodes Only</option>' +
      '<option value="relatives">Show Siblings and Spouses too</option>') + '</div>', fields => {
    if (fields.get('from') === fields.get('to')) throw new Error('Choose two different people.');
    const found = relationshipPath(tree, fields.get('from'), fields.get('to'));
    if (!found.length) throw new Error('These two people are not connected in the recorded tree.');
    maleRoot = null;
    traceRelatives = fields.get('scope') === 'relatives';
    path = found;
    branch = null;
    selected = fields.get('from');
    hideSearch();
    announce('');
    render('fit');
  });
  const { from, to, scope } = form.elements;
  if (path.length) scope.value = traceRelatives ? 'relatives' : 'path';
  from.addEventListener('change', () => {
    const previous = to.value;
    to.innerHTML = placeholder + peopleOptions([from.value]);
    to.value = previous === from.value ? '' : previous;
  });
});

const search = el('search');
const results = el('search-results');
function hideSearch() {
  results.hidden = true;
  search.setAttribute('aria-expanded', 'false');
}
function showSearch() {
  const query = search.value.trim().toLocaleLowerCase();
  if (!query) return hideSearch();
  const searchable = traceTree?.people || focusView?.tree.people || (maleView ? maleView.tree.people.filter(p => !maleView.daughters.has(p.id)) : tree.people);
  const matches = searchable.map(person => ({ person, nickname: person.nicknames.find(value => value.toLocaleLowerCase().includes(query)) }))
    .filter(({ person, nickname }) => nickname || fullName(person).toLocaleLowerCase().includes(query)).slice(0, 10);
  results.innerHTML = matches.map(({ person, nickname }) => '<button type="button" data-find="' + person.id + '">' +
    escape(fullName(person)) + (nickname || person.born ? ' <small>' + escape(nickname || person.born) + '</small>' : '') + '</button>').join('') ||
    '<p>No matching people</p>';
  results.hidden = false;
  search.setAttribute('aria-expanded', 'true');
}
search.addEventListener('input', showSearch);
search.addEventListener('focus', showSearch);
search.addEventListener('keydown', event => {
  if (event.key === 'Escape') hideSearch();
  if (event.key === 'ArrowDown' && !results.hidden) {
    event.preventDefault();
    results.querySelector('button')?.focus();
  }
  if (event.key === 'Enter' && !results.hidden) results.querySelector('button')?.click();
});
results.addEventListener('keydown', event => {
  const button = event.target.closest('[data-find]');
  if (!button) return;
  if (event.key === 'ArrowDown') {
    event.preventDefault();
    button.nextElementSibling?.focus();
  } else if (event.key === 'ArrowUp') {
    event.preventDefault();
    (button.previousElementSibling || search).focus();
  } else if (event.key === 'Escape') {
    event.preventDefault();
    search.focus();
    hideSearch();
  }
});
results.addEventListener('click', event => {
  const button = event.target.closest('[data-find]');
  if (!button) return;
  search.value = '';
  hideSearch();
  jump(button.dataset.find);
  chart.querySelector('[data-person="' + button.dataset.find + '"]')?.focus({ preventScroll: true });
});
document.addEventListener('pointerdown', event => {
  if (!el('search-wrap').contains(event.target)) hideSearch();
  if (!el('file-menu').contains(event.target)) el('file-menu').open = false;
});

chart.addEventListener('click', event => {
  const connector = event.target.closest('[data-marriage]');
  if (connector) return openMarriage(connector.dataset.marriage);
  const node = event.target.closest('[data-person]');
  if (node) {
    selected = node.dataset.person;
    render();
  }
});
chart.addEventListener('keydown', event => {
  const connector = event.target.closest('[data-marriage]');
  if (connector && (event.key === 'Enter' || event.key === ' ')) {
    event.preventDefault();
    return openMarriage(connector.dataset.marriage);
  }
  const node = event.target.closest('[data-person]');
  if (node && (event.key === 'Enter' || event.key === ' ')) {
    event.preventDefault();
    selected = node.dataset.person;
    render();
  }
});
plane.addEventListener('pointerdown', event => {
  if (event.pointerType !== 'mouse' || event.button !== 0 || event.target.closest('[data-person],[data-marriage]')) return;
  drag = { id: event.pointerId, x: event.clientX, y: event.clientY, left: plane.scrollLeft, top: plane.scrollTop };
  plane.setPointerCapture(event.pointerId);
  plane.classList.add('grabbing');
});
plane.addEventListener('pointermove', event => {
  if (!drag || event.pointerId !== drag.id) return;
  plane.scrollLeft = drag.left - (event.clientX - drag.x);
  plane.scrollTop = drag.top - (event.clientY - drag.y);
});
for (const name of ['pointerup', 'pointercancel', 'lostpointercapture']) plane.addEventListener(name, () => {
  drag = null;
  plane.classList.remove('grabbing');
});
plane.addEventListener('wheel', event => {
  if (!event.ctrlKey) return;
  event.preventDefault();
  applyZoom(zoom * Math.exp(-event.deltaY / 350));
}, { passive: false });
el('zoom-in').addEventListener('click', () => applyZoom(zoom * 1.2));
el('zoom-out').addEventListener('click', () => applyZoom(zoom / 1.2));
el('zoom-fit').addEventListener('click', fit);

function fileAction(id, callback) {
  el(id).addEventListener('click', () => {
    el('file-menu').open = false;
    callback();
  });
}
function downloadFullBackup() {
  download('family-tree.json', 'application/json', JSON.stringify(tree, null, 2) + '\n');
  markDirty(false);
}
fileAction('download-backup', downloadFullBackup);
el('recovery-backup').onclick = downloadFullBackup;
fileAction('export-view-json', () => {
  try {
    const backup = viewBackup(currentChartTree(), path[0]?.id || branch, maleView?.daughters);
    download('family-tree-current-view.json', 'application/json', JSON.stringify(backup, null, 2) + '\n');
    if (!branch && !maleView && !traceTree) markDirty(false);
  } catch (error) { announce(error.message, true); }
});
fileAction('export-gedcom', () => openDialog('Export GEDCOM 7.0', 'Export GEDCOM', '<p>GEDCOM includes names, nicknames, notes and ordered children. Other tools may interpret sibling links, living status and names differently. Exact sibling ranks and app-specific fields are preserved by the full JSON export.</p>', () => {
  download('family-tree.ged', 'text/plain;charset=utf-8', exportGedcom(tree));
  markDirty(false);
}));
function exportCurrentChart(theme, scale = 1) {
  const chartTree = currentChartTree();
  const dimensions = withTraceCaption(exportLayout(layout), path.length ? traceReadout(chartTree, path) : '');
  const svg = buildChart(chartTree, dimensions, { ...chartOptions(), standalone: true, theme, scale });
  return { svg, dimensions };
}
fileAction('export-svg', () => {
  const dimensions = withTraceCaption(exportLayout(layout), path.length ? traceReadout(tree, path) : '');
  const scales = [4,2,1].filter(scale => pngFits(dimensions,scale));
  const formats = scales.map(scale => '<option value="' + scale + '">PNG · ' +
    Math.ceil(dimensions.width*scale) + ' × ' + Math.ceil(dimensions.height*scale) + ' px</option>').join('') +
    (scales.length ? '' : '<option disabled>PNG exceeds the size limit</option>') + '<option value="svg">Scalable SVG</option>';
  openDialog('Export current chart', 'Download', plainSelect('format','Image format',formats) +
    plainSelect('theme','Background','<option value="light">Light · White</option><option value="dark">Dark · Charcoal</option>'), async fields => {
    const format = fields.get('format');
    const { svg } = exportCurrentChart(fields.get('theme'), format === 'svg' ? 4 : 1);
    await exportChartImage(svg, dimensions, format === 'svg' ? 'svg' : 'png', Number(format));
  });
});
fileAction('print-chart', () => window.print());
window.addEventListener('beforeprint', () => {
  if (layout) el('print-area').innerHTML = exportCurrentChart('light').svg;
});
window.addEventListener('afterprint', () => el('print-area').replaceChildren());
const backup = el('backup-file');
fileAction('restore-backup', () => backup.click());
el('open-file').onclick = () => backup.click();
backup.addEventListener('change', async () => {
  const file = backup.files[0];
  backup.value = '';
  if (!file) return;
  try {
    const { tree: next, gedcom } = await readFamilyFile(file);
    const description = 'Open ' + plural(next.people.length, 'person', 'people') + ' from ' + file.name + '?';
    openDialog('Open tree', 'Open tree', '<p>' + escape(description) + '</p>' +
      (gedcom ? '<p>Imports genealogy profiles and family links. Two-parent families appear as married pairs. Additional GEDCOM events, media, alternate names and source records are outside this model. Keep your original file.</p>' : '') +
      (tree.people.length || device.tree ? '<p>This replaces the current tree and, when device saving is on, its saved copy. Download any tree you want to keep first.</p>' : ''), () => {
      example = false;
      refreshDeviceControls();
      commit(next);
      clearViews();
      selected = tree.homeId;
      branch = null;
      path = [];
      announce('Tree opened in this tab.');
      render('home');
    });
  } catch (error) {
    announce('Could not open this file. ' + error.message, true);
  }
});

try {
  store = await openDeviceStore();
  device = await store.read();
} catch {
  store = null;
  saveError = 'Device storage unavailable. Download a full backup before leaving.';
}
refreshDeviceControls();
render();
