import {
  addRelative, blankTree, deletePerson, genderLabels, indexTree, MAX_NICKNAME_LENGTH, MAX_NICKNAMES,
  newPerson, readTree, relationshipPath,
  siblingsOf, unlinkFamilyChild, unlinkMarriage, validateTree,
} from './model.mjs';
import { branchMembers, CARD_HEIGHT, CARD_WIDTH, layoutTree } from './layout.mjs';
import { buildChart, fullName, generationName } from './chart.mjs';
import { download, exportGedcom } from './exports.mjs';
import { exampleTree } from './demo.mjs';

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

let tree = blankTree();
let savedTree = tree;
let revision = 0;
let loaded = false;
let example = false;
let selected = null;
let branch = null;
let depth = Infinity;
let path = [];
let layout = null;
let zoom = 1;
let action = null;
let busy = false;
let message = '';
let problem = '';
let drag = null;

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
  const pathText = path.map((step, i) =>
    (i ? ' → ' + labels[step.relation] + ' → ' : '') + fullName(getPerson(step.id))).join('');
  const conflict = layout?.conflicts.size ? 'Some links cross generation rows because the relationships imply different placements.' : '';
  notice.textContent = [problem || (example ? 'Fictional example. Edits here are temporary.' : ''), message, pathText, conflict]
    .filter(Boolean).join('  ·  ');
  if (example) {
    const exit = document.createElement('button');
    exit.type = 'button';
    exit.className = 'quiet-button';
    exit.textContent = 'Exit example';
    exit.addEventListener('click', stopExample);
    notice.append(' ', exit);
  }
  if (path.length) {
    const clear = document.createElement('button');
    clear.type = 'button';
    clear.className = 'quiet-button';
    clear.textContent = 'Clear trace';
    clear.addEventListener('click', () => { path = []; render(); });
    notice.append(' ', clear);
  }
  notice.hidden = !notice.textContent;
  notice.classList.toggle('error', Boolean(problem));
}

async function load() {
  try {
    const result = await fetch('/api/tree');
    const state = await result.json();
    if (!result.ok) throw new Error(state.error);
    tree = readTree(state.tree);
    savedTree = tree;
    revision = state.revision;
    selected = tree.homeId;
    loaded = true;
    storage('Saved on this device');
    render(tree.people.length ? 'home' : '');
  } catch (error) {
    storage('Could not load', true);
    announce(error.message, true);
    render();
  }
}

async function commit(next) {
  validateTree(next);
  if (example) {
    tree = next;
    return;
  }
  storage('Saving…');
  try {
    const result = await fetch('/api/tree', {
      method: 'PUT', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ revision, tree: next }),
    });
    const saved = await result.json();
    if (!result.ok) throw new Error(saved.error);
    revision = saved.revision;
    tree = next;
    savedTree = tree;
    storage('Saved on this device');
  } catch (error) {
    storage('Change unsaved', true);
    throw error;
  }
}

function applyZoom(next, preserve = true) {
  if (!layout) return;
  const svg = chart.querySelector('svg');
  const previous = svg.getBoundingClientRect();
  const bounds = plane.getBoundingClientRect();
  const pointX = (bounds.left + plane.clientWidth / 2 - previous.left) / zoom;
  const pointY = (bounds.top + plane.clientHeight / 2 - previous.top) / zoom;
  zoom = Math.max(0.08, Math.min(2.6, next));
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
  plane.scrollTop += box.top + (node.row.y + CARD_HEIGHT / 2) * zoom - bounds.top - plane.clientHeight / 2;
}

function render(view = '') {
  const havePeople = tree.people.length > 0;
  const person = getPerson(selected);
  const focusedCard = document.activeElement?.dataset.person;
  const previousCard = !view && selected && chart.querySelector('[data-person="' + selected + '"]')?.getBoundingClientRect();
  el('empty').hidden = havePeople || !loaded;
  el('scrollplane').hidden = !havePeople;
  el('zoom-controls').hidden = !havePeople;
  el('search-wrap').hidden = !havePeople;
  el('compare').hidden = !havePeople;
  el('compare').disabled = tree.people.length < 2;
  el('centre-home').disabled = !havePeople;
  el('focus-branch').disabled = !person;
  el('whole-tree').classList.toggle('active', !branch);
  el('focus-branch').classList.toggle('active', Boolean(branch));
  el('whole-tree').setAttribute('aria-pressed', String(!branch));
  el('focus-branch').setAttribute('aria-pressed', String(Boolean(branch)));
  for (const id of ['download-backup', 'export-gedcom', 'export-svg', 'print-chart']) el(id).disabled = !havePeople;
  el('restore-backup').disabled = !loaded || example;

  const visible = branch ? branchMembers(tree, branch, depth) : null;
  layout = havePeople ? layoutTree(tree, visible) : null;
  const count = visible ? visible.size : tree.people.length;
  el('tree-summary').textContent = layout
    ? (visible ? 'Showing ' : '') + plural(count, 'person', 'people') + ' across ' +
      plural(layout.rows.length, 'generation', 'generations') + (visible ? ' in this branch.' : '.')
    : 'Start with yourself and add relatives one at a time.';
  renderSidebar(person);
  if (layout) {
    const left = plane.scrollLeft;
    const top = plane.scrollTop;
    chart.innerHTML = buildChart(tree, layout, { selected, path });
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
  const index = indexTree(tree);
  const { id } = person;
  const family = index.origin.get(id);
  const parents = family?.parents || [];
  const spouses = index.unions.get(id).flatMap(group => group.parents.filter(relative => relative !== id));
  const children = index.unions.get(id).flatMap(group => group.children);
  const siblings = siblingsOf(tree, id, index);
  const relatives = [['Parents', parents], ['Siblings', siblings], ['Spouses', spouses], ['Children', children]];
  const groups = relatives.filter(([, ids]) => ids.length).map(([label, ids]) =>
    '<div class="relative-group"><em>' + label + '</em>' + ids.map(id =>
      '<button class="relative-link" type="button" data-jump="' + id + '">' + escape(fullName(index.people.get(id))) + '</button>').join('') + '</div>');
  const generation = layout?.nodes.get(id)?.row.level;
  sidebar.innerHTML =
    '<div class="person-header"><div class="person-header-inner"><h2>' + escape(fullName(person)) + '</h2><p>' +
    (generation === undefined ? '' : escape(generationName(generation))) + (tree.homeId === id ? ' · Starting person' : '') +
    '</p></div><button type="button" class="close" data-act="close" aria-label="Close person details">×</button></div>' +
    '<div class="person-badges"><span class="status-pill ' + person.status + '">' + statusLabels[person.status] + '</span>' +
    (person.gender ? '<span class="gender-pill ' + person.gender + '">' + genderLabels[person.gender] + '</span>' : '') + '</div>' +
    (person.born || person.died ? '<p class="subtle">' + [person.born && 'Born ' + person.born, person.died && 'Died ' + person.died]
      .filter(Boolean).map(escape).join(' · ') + '</p>' : '') +
    (person.nicknames.length ? '<section><h3 class="subhead">' + (person.nicknames.length === 1 ? 'Nickname' : 'Nicknames') +
      '</h3><ul class="nicknames">' + person.nicknames.map(nickname => '<li>' + escape(nickname) + '</li>').join('') + '</ul></section>' : '') +
    '<section><h3 class="subhead">Add a relative</h3><div class="relative-buttons">' +
    Object.keys(labels).map(type => '<button class="button secondary" type="button" data-act="' + type + '"' +
      (type === 'parent' && parents.length === 2 ? ' disabled title="Two parents already recorded"' : '') +
      '><span aria-hidden="true">＋</span>' + labels[type][0].toUpperCase() + labels[type].slice(1) + '</button>').join('') +
    '</div></section>' +
    '<section><h3 class="subhead">Immediate family</h3>' +
    (groups.join('') || '<p class="subtle">No relatives linked yet.</p>') + '</section>' +
    (person.notes ? '<section><h3 class="subhead">Notes</h3><p class="note">' + escape(person.notes) + '</p></section>' : '') +
    '<section class="person-actions"><button class="quiet-button" type="button" data-act="edit">Edit person</button>' +
    (groups.length ? '<button class="quiet-button" type="button" data-act="links">Manage links</button>' : '') +
    (tree.homeId !== id ? '<button class="quiet-button" type="button" data-act="home">Make starting person</button>' : '') +
    '<button class="quiet-button danger" type="button" data-act="delete">Delete person</button></section>';
}

function jump(id) {
  if (branch && !layout?.nodes.has(id)) branch = null;
  selected = id;
  render('selection');
}

function openDialog(title, submit, inner, callback) {
  action = callback;
  el('dialog-title').textContent = title;
  el('dialog-submit').textContent = submit;
  el('dialog-content').innerHTML = inner;
  el('dialog-error').hidden = true;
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
dialog.addEventListener('close', () => { action = null; });

function personFields(person = {}) {
  const field = (name, value, label, max, required = false, placeholder = '') =>
    '<label class="field">' + label + '<input name="' + name + '" value="' + escape(value || '') + '" maxlength="' + max +
    '"' + (required ? ' required' : '') + (placeholder ? ' placeholder="' + placeholder + '"' : '') + '></label>';
  const nicknameFields = Array.from({ length: MAX_NICKNAMES }, (_, index) =>
    field('nickname', person.nicknames?.[index], 'Nickname ' + (index + 1), MAX_NICKNAME_LENGTH)).join('');
  return '<div class="form-fields"><div class="form-row">' +
    field('name', person.name, 'Given name(s)', 120, true) + field('surname', person.surname, 'Family name', 100) +
    '</div><div class="form-row"><label class="field">Gender<select name="gender"><option value="">Unspecified</option>' +
    Object.entries(genderLabels).map(([value, label]) => '<option value="' + value + '"' +
      (value === person.gender ? ' selected' : '') + '>' + label + '</option>').join('') +
    '</select></label><label class="field">Life status<select name="status">' + Object.entries(statusLabels).map(([value, label]) =>
      '<option value="' + value + '"' + (value === person.status ? ' selected' : '') + '>' + escape(label.slice(2)) + '</option>').join('') +
    '</select></label></div><div class="form-row">' + field('born', person.born, 'Birth date', 100, false, 'e.g. 1967 or 1967-04-18') +
    field('died', person.died, 'Death date', 100, false, 'e.g. 2022') +
    '</div><div class="nickname-fields">' + nicknameFields +
    '</div><label class="field">Notes and sources<textarea name="notes" maxlength="4000" rows="3">' +
    escape(person.notes || '') + '</textarea></label></div>';
}

function personFromForm(fields, id) {
  return newPerson({ ...Object.fromEntries(fields), nicknames: fields.getAll('nickname') }, id);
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
    const updated = personFromForm(fields, person?.id);
    if (person) next.people = next.people.map(item => item.id === person.id ? updated : item);
    else {
      next.people.push(updated);
      next.homeId = updated.id;
    }
    await commit(next);
    selected = updated.id;
    announce('');
    render(person ? '' : 'home');
  });
}

function openRelative(type, anchor) {
  const index = indexTree(tree);
  const marriages = index.unions.get(anchor.id).filter(family => family.parents.length === 2);
  const existing = peopleOptions([anchor.id]);
  const second = index.origin.get(anchor.id)?.parents.length === 1;
  let prefix = '';
  if (type === 'child' && marriages.length) {
    prefix = plainSelect('family', 'Show this child under', marriages.map(family =>
      '<option value="' + family.id + '">Marriage with ' + escape(fullName(getPerson(family.parents.find(id => id !== anchor.id)))) +
      '</option>').join('') + '<option value="single">Only ' + escape(fullName(anchor)) + ' as known parent</option>');
  }
  if (type === 'parent' && second) {
    prefix = '<p class="dialog-help">Adding a second parent places this person under a marriage between both parents. '
      + 'This change applies to ' + escape(fullName(anchor)) + '.</p>';
  }
  if (type === 'spouse') {
    prefix = '<p class="dialog-help">This creates a marriage. You can then add children to that marriage.</p>';
  }
  const link = existing ? '<label class="link-option"><input id="link-existing" type="checkbox"> Link a person already in the tree</label>' +
    '<div id="existing-fields" hidden>' + plainSelect('existing', 'Choose a person', existing) + '</div>' : '';
  openDialog('Add ' + type + ' for ' + fullName(anchor), 'Save ' + type, prefix + link +
    '<fieldset id="new-fields" class="new-fields">' + personFields() + '</fieldset>', async fields => {
    const next = structuredClone(tree);
    const linking = el('link-existing')?.checked;
    const relative = linking ? getPerson(fields.get('existing')) : personFromForm(fields);
    if (!relative) throw new Error('Choose a person to link.');
    if (!linking) next.people.push(relative);
    const choice = fields.get('family');
    addRelative(next, anchor.id, type, relative.id, { familyId: choice && choice !== 'single' ? choice : null });
    await commit(next);
    selected = anchor.id;
    path = [];
    announce(fullName(relative) + ' linked as ' + type + '.');
    render();
  });
  if (existing) {
    const checkbox = el('link-existing');
    const selector = el('existing-fields').querySelector('select');
    selector.disabled = true;
    checkbox.addEventListener('change', () => {
      el('existing-fields').hidden = !checkbox.checked;
      selector.disabled = !checkbox.checked;
      el('new-fields').hidden = checkbox.checked;
      el('new-fields').disabled = checkbox.checked;
      if (checkbox.checked) selector.focus();
    });
  }
  el('new-fields').querySelector('input')?.focus();
}

function openManagement(person) {
  const index = indexTree(tree);
  const items = [];
  const family = index.origin.get(person.id);
  if (family) items.push({
    label: 'Parents · ' + family.parents.map(id => fullName(getPerson(id))).join(' and '),
    apply: next => unlinkFamilyChild(next, family.id, person.id),
  });
  for (const group of index.unions.get(person.id)) {
    for (const id of group.children) items.push({
      label: 'Child · ' + fullName(getPerson(id)), apply: next => unlinkFamilyChild(next, group.id, id),
    });
    const spouse = group.parents.find(id => id !== person.id);
    if (spouse && !group.children.length) items.push({
      label: 'Marriage · ' + fullName(getPerson(spouse)), apply: next => unlinkMarriage(next, group.id),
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
    await commit(next);
    path = [];
    announce('Relationship link removed.');
    render();
  });
}

el('sidebar').addEventListener('click', event => {
  const button = event.target.closest('button');
  if (!button) return;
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
  } else if (mode === 'links') {
    openManagement(person);
  } else if (mode === 'home') {
    openDialog('Change the starting person', 'Set starting person', '<p class="dialog-help">Generation rows will be numbered relative to ' +
      escape(fullName(person)) + '.</p>', async () => {
      await commit({ ...tree, homeId: person.id });
      branch = null;
      announce('Starting person updated.');
      render('home');
    });
  } else if (mode === 'delete') {
    openDialog('Delete ' + fullName(person) + '?', 'Delete person', '<p class="dialog-help">This removes their record and relationship links. ' +
      'Other people will stay in the tree.</p>', async () => {
      const next = structuredClone(tree);
      deletePerson(next, person.id);
      await commit(next);
      selected = tree.homeId;
      path = [];
      branch = null;
      announce('Person deleted.');
      render('home');
    });
  }
});

function stopExample() {
  example = false;
  tree = savedTree;
  selected = tree.homeId;
  path = [];
  branch = null;
  zoom = 1;
  storage('Saved on this device');
  announce('');
  render(tree.homeId ? 'home' : '');
}

el('show-example').addEventListener('click', () => {
  example = true;
  tree = exampleTree();
  selected = tree.homeId;
  storage('Fictional example');
  announce('');
  render('fit');
});
el('create-home').addEventListener('click', () => openPerson());
el('centre-home').addEventListener('click', () => jump(tree.homeId));
el('whole-tree').addEventListener('click', () => { branch = null; announce(''); render('fit'); });
el('focus-branch').addEventListener('click', () => {
  openDialog('Focus a branch', 'Show branch', '<p class="dialog-help">Show close relatives of ' +
    escape(fullName(getPerson(selected))) + ' and hide the rest of the tree from this view.</p>' +
    plainSelect('depth', 'Ancestor and descendant depth', ['All generations', '1 generation', '2 generations', '3 generations']
      .map((label, i) => '<option value="' + i + '">' + label + '</option>').join('')), fields => {
    branch = selected;
    depth = Number(fields.get('depth')) || Infinity;
    path = [];
    announce('');
    render('fit');
  });
});

el('compare').addEventListener('click', () => {
  const from = selected || tree.homeId;
  const options = peopleOptions();
  openDialog('Trace a relationship', 'Show connection', '<div class="form-fields">' +
    plainSelect('from', 'First person', options) + plainSelect('to', 'Second person', peopleOptions([from])) + '</div>', fields => {
    if (fields.get('from') === fields.get('to')) throw new Error('Choose two different people.');
    const found = relationshipPath(tree, fields.get('from'), fields.get('to'));
    if (!found.length) throw new Error('These two people are not connected in the recorded tree.');
    path = found;
    branch = null;
    selected = fields.get('from');
    announce('');
    render('fit');
  });
  const first = form.elements.from;
  first.value = from;
  first.addEventListener('change', () => { form.elements.to.innerHTML = peopleOptions([first.value]); });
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
  const matches = tree.people.map(person => ({ person, nickname: person.nicknames.find(value => value.toLocaleLowerCase().includes(query)) }))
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
  const node = event.target.closest('[data-person]');
  if (node) {
    selected = node.dataset.person;
    render();
  }
});
chart.addEventListener('keydown', event => {
  const node = event.target.closest('[data-person]');
  if (node && (event.key === 'Enter' || event.key === ' ')) {
    event.preventDefault();
    selected = node.dataset.person;
    render();
  }
});
plane.addEventListener('pointerdown', event => {
  if (event.pointerType !== 'mouse' || event.button !== 0 || event.target.closest('[data-person]')) return;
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
fileAction('download-backup', () => download('family-tree.json', 'application/json', JSON.stringify(tree, null, 2) + '\n'));
fileAction('export-gedcom', () => download('family-tree.ged', 'text/plain;charset=utf-8', exportGedcom(tree)));
fileAction('export-svg', () => download('family-tree.svg', 'image/svg+xml', buildChart(tree, layout, { standalone: true, path })));
fileAction('print-chart', () => {
  el('print-area').innerHTML = buildChart(tree, layout, { standalone: true, path });
  window.print();
});
const backup = el('backup-file');
fileAction('restore-backup', () => backup.click());
backup.addEventListener('change', async () => {
  const file = backup.files[0];
  backup.value = '';
  if (!file) return;
  try {
    if (file.size > 80 * 1024 * 1024) throw new Error('This backup is too large.');
    const next = readTree(JSON.parse((await file.text()).replace(/^\uFEFF/, '')));
    const description = 'Restore ' + plural(next.people.length, 'person', 'people') + ' from ' + file.name + '?';
    openDialog('Restore backup', 'Restore tree', '<p class="dialog-help">' + escape(description) +
      (tree.people.length ? ' This replaces the current tree.' : '') + '</p>', async () => {
      await commit(next);
      selected = tree.homeId;
      branch = null;
      path = [];
      announce('Backup restored.');
      render('home');
    });
  } catch (error) {
    announce('Could not restore this backup. ' + error.message, true);
  }
});

render();
load();
