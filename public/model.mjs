export const SCHEMA_VERSION = 4;
export const MAX_SPOUSES = 6;
// Outside the family ID alphabet, so imported IDs cannot collide with this choice.
export const SINGLE_PARENT = ':single';
export const MAX_PEOPLE = 5000;
export const MAX_NICKNAMES = 3;
export const MAX_NICKNAME_LENGTH = 80;
export const genderLabels = Object.freeze({ male: 'Male', female: 'Female' });
const statuses = new Set(['unknown', 'living', 'deceased']);
const idPattern = /^[a-zA-Z0-9_-]{1,80}$/;

export function blankTree() {
  return { schemaVersion: SCHEMA_VERSION, homeId: null, people: [], families: [], siblingLinks: [] };
}

export function newPerson(fields, id = crypto.randomUUID()) {
  return { id, name: (fields.name || '').trim(), surname: fields.surname?.trim() || '',
    status: fields.status || 'unknown', born: fields.born?.trim() || '',
    died: fields.died?.trim() || '', notes: fields.notes?.trim() || '',
    ...(fields.seniority ? { seniority: Number(fields.seniority) } : {}),
    ...(fields.photo ? { photo: fields.photo } : {}),
    gender: fields.gender || '', nicknames: (fields.nicknames || []).map(value => value.trim()).filter(Boolean) };
}

export function indexTree(tree) {
  const people = new Map(tree.people.map(person => [person.id, person]));
  const origin = new Map();
  const unions = new Map(tree.people.map(person => [person.id, []]));
  for (const family of tree.families) {
    for (const parent of family.parents) unions.get(parent).push(family);
    for (const child of family.children) origin.set(child, family);
  }
  return { people, origin, unions };
}

function assert(condition, error) {
  if (!condition) throw new Error(error);
}

function checkId(id, label) {
  assert(typeof id === 'string' && idPattern.test(id), 'Invalid ' + label + ' ID.');
}

function cappedString(value, limit, label, multiline = false) {
  assert(typeof value === 'string' && value.length <= limit && !/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/.test(value),
    'Invalid ' + label + '. Maximum length is ' + limit + ' characters.');
  assert(multiline || !/[\r\n]/.test(value), 'Use a single line for ' + label + '.');
}

export function readTree(tree) {
  if (![1, 2, 3].includes(tree?.schemaVersion)) return validateTree(tree);
  const next = structuredClone(tree);
  next.schemaVersion = SCHEMA_VERSION;
  if (tree.schemaVersion === 1 && Array.isArray(next.people)) {
    next.people = next.people.map(person => ({ gender: '', nicknames: [], ...person }));
  }
  for (const person of next.people || []) {
    for (const field of ['born','died']) {
      // Older imports accepted years such as "845" as well as "0845".
      if (typeof person[field] === 'string') person[field] = person[field].replace(/^(\d{1,3})(?=-|$)/, year => year.padStart(4,'0'));
    }
  }
  return validateTree(next);
}

export function ancestorsOf(tree, id, index = indexTree(tree)) {
  const seen = new Set([id]);
  for (const person of seen) for (const parent of index.origin.get(person)?.parents || []) seen.add(parent);
  return seen;
}

// Four digits for CE years. A leading minus denotes a historical BCE year (no year zero).
export const recordedDate = /^(-[0-9]+|[0-9]{4})(?:-([0-9]{2})(?:-([0-9]{2}))?)?$/;

export function profileDate(year, month = '', day = '') {
  if (!year && !month && !day) return '';
  assert(/^[0-9]{4}$/.test(year) && +year >= 1000 && +year <= 2027, 'Enter a four-digit year from 1000 through 2027.');
  if (!month && !day) return year;
  assert(/^(0[1-9]|1[0-2])$/.test(month), 'Enter a two-digit month from 01 through 12.');
  if (!day) return year + '-' + month;
  const days = new Date(Date.UTC(+year, +month, 0)).getUTCDate();
  assert(/^[0-9]{2}$/.test(day) && +day >= 1 && +day <= days, 'Enter a valid two-digit calendar day.');
  return [year, month, day].join('-');
}

function exactYear(date) {
  const match = recordedDate.exec(date);
  if (!match) {
    // Keep approximate dates and prose from older backups. Check unambiguous year/month dates.
    const partial = /^(-?[0-9]+)(?:-([0-9]{2})(?:-([0-9]{2}))?)?$/.exec(date);
    assert(!partial, 'Enter a four-digit year from 1000 through 2027.');
    return null;
  }
  // Historical dates already present in backups remain readable. New form inputs
  // always pass through profileDate before being saved.
  if (Number(match[1]) >= 1000) profileDate(match[1], match[2], match[3]);
  else {
    const y = BigInt(match[1]);
    assert(y !== 0n, 'There is no year zero.');
    const cycle = Number(((y < 0n ? y + 1n : y) % 400n + 400n) % 400n);
    profileDate(String(1600 + cycle), match[2], match[3]);
  }
  return BigInt(match[1]);
}

function dateBound(date, latest) {
  if (!date) return latest ? '9999-12-31' : '0000-01-01';
  const [year, month = latest ? '12' : '01', day] = date.split('-');
  const last = new Date(Date.UTC(+year, +month, 0)).getUTCDate();
  return [year, month, day || (latest ? String(last) : '01')].join('-');
}

export function marriageStatus(family) {
  return family.end ? 'ended' : family.status || 'unknown';
}

export function marriageDuration(family, today = new Date().toISOString().slice(0,10)) {
  const { start, duration } = family;
  const ongoing = marriageStatus(family) === 'current' && start && dateBound(start,false) <= today;
  const end = family.end || (ongoing ? today : '');
  if (!start || !end) return duration || '';
  const asOf = ongoing ? ' as of ' + today : '';
  if (start.length === 10 && end.length === 10) {
    const days = (Date.parse(end) - Date.parse(start)) / 86400000;
    return days + (days === 1 ? ' day' : ' days') + asOf;
  }
  if (duration) return duration;
  const years = +end.slice(0,4) - +start.slice(0,4);
  if (start.length >= 7 && end.length >= 7) {
    const months = 12 * years + Number(end.slice(5,7)) - Number(start.slice(5,7));
    return (months ? 'about ' + months + (months === 1 ? ' month' : ' months') : 'within the same month') + asOf;
  }
  return (years ? 'about ' + years + (years === 1 ? ' year' : ' years') : 'within the same year') + asOf;
}

// The family array is stored in entry order. Walk the known chronology, taking
// the earliest entry when date ranges overlap. Explicit numbers anchor the
// sequence and reserve their slots even if the dates disagree.
export function marriageNumbers(families, id) {
  const result = new Map(), reserved = new Set(), pending = [];
  for (const f of families) {
    if (f.parents.length !== 2 || !f.parents.includes(id)) continue;
    const rank = f.orders?.[id];
    if (Number.isSafeInteger(rank)) reserved.add(rank);
    pending.push({ id:f.id, rank, min:dateBound(f.start,false), max:dateBound(f.start || f.end,true) });
  }
  let number = 1;
  while (pending.length) {
    const firstEnd = pending.reduce((min, item) => item.max < min ? item.max : min, '9999-12-31');
    const index = pending.findIndex(item => item.min <= firstEnd);
    const [entry] = pending.splice(index,1);
    if (Number.isSafeInteger(entry.rank)) {
      result.set(entry.id,entry.rank);
      number = Math.max(number,entry.rank + 1);
    } else {
      while (reserved.has(number)) number++;
      result.set(entry.id,number++);
    }
  }
  return result;
}

export function validateTree(tree) {
  assert(tree?.schemaVersion === SCHEMA_VERSION && Array.isArray(tree.people)
    && Array.isArray(tree.families) && Array.isArray(tree.siblingLinks), 'This is not a supported family tree backup.');
  assert(tree.people.length <= MAX_PEOPLE && tree.families.length <= 10000
    && tree.siblingLinks.length <= 15000, 'This backup exceeds the tree size limit.');
  const ids = new Set();
  for (const person of tree.people) {
    checkId(person?.id, 'person');
    assert(!ids.has(person.id), 'The tree contains duplicate person IDs.');
    ids.add(person.id);
    cappedString(person.name, 120, 'name');
    assert(person.name.trim() || person.nicknames?.some?.(n => typeof n === 'string' && n.trim()), 'Enter a given name or a nickname.');
    assert(person.seniority === undefined || (Number.isSafeInteger(person.seniority) && person.seniority > 0), 'Sibling order must be a positive whole number.');
    cappedString(person.surname, 100, 'surname');
    assert(typeof person.gender === 'string' && (person.gender === '' || Object.hasOwn(genderLabels, person.gender)), 'Invalid gender.');
    assert(Array.isArray(person.nicknames) && person.nicknames.length <= MAX_NICKNAMES,
      'A person can have up to ' + MAX_NICKNAMES + ' nicknames.');
    for (const nickname of person.nicknames) {
      cappedString(nickname, MAX_NICKNAME_LENGTH, 'nickname');
      assert(nickname.trim(), 'A nickname cannot be blank.');
    }
    assert(statuses.has(person.status), 'Invalid life status.');
    cappedString(person.born, 100, 'birth date');
    cappedString(person.died, 100, 'death date');
    cappedString(person.notes, 4000, 'notes', true);
    if (person.photo !== undefined) {
      assert(typeof person.photo === 'string' && person.photo.length <= 32768 &&
        /^data:image\/png;base64,iVBORw0KGgo[A-Za-z0-9+/]+=*$/.test(person.photo), 'Invalid PNG portrait.');
      const header = atob(person.photo.slice(22, 54));
      assert(header.slice(12,16) === 'IHDR' && header.slice(16,24) === '\x00\x00\x00@\x00\x00\x00@', 'A portrait must be 64 × 64 pixels.');
    }
    assert(person.singleParentOnly === undefined || person.singleParentOnly === true, 'Invalid single-parent choice.');
    const birth = exactYear(person.born), death = exactYear(person.died);
    assert(birth === null || death === null || birth <= death, 'Death year cannot be earlier than birth year.');
    if (birth !== null && birth === death) {
      const born = recordedDate.exec(person.born), died = recordedDate.exec(person.died);
      if (born?.[2] && died?.[2]) assert(born[2]+(born[3] || '01') <= died[2]+(died[3] || '31'), 'Death date cannot be earlier than birth date.');
    }
    assert(person.status !== 'living' || !person.died.trim(), 'A living person cannot have a death date.');
  }
  assert(tree.people.length ? ids.has(tree.homeId) : tree.homeId === null, 'The starting person is missing.');
  const familyIds = new Set();
  const origin = new Set();
  const parentGroups = new Set();
  for (const family of tree.families) {
    checkId(family?.id, 'family');
    assert(!familyIds.has(family.id), 'The tree contains duplicate family IDs.');
    familyIds.add(family.id);
    assert(Array.isArray(family.parents) && [1, 2].includes(family.parents.length)
      && Array.isArray(family.children) && (family.parents.length === 2 || family.children.length > 0),
    'A family must be a married pair or a single known parent with children.');
    assert(new Set(family.parents).size === family.parents.length, 'A person cannot marry themself.');
    const group = [...family.parents].sort().join(':');
    assert(family.parents.length === 2 || !parentGroups.has(group), 'This single-parent group already exists.');
    parentGroups.add(group);
    for (const parent of family.parents) assert(ids.has(parent), 'A parent or spouse is missing.');
    for (const child of family.children) {
      assert(ids.has(child), 'A child is missing.');
      assert(!family.parents.includes(child), 'A person cannot be their own parent.');
      assert(!origin.has(child), 'A person can belong to only one parental family.');
      origin.add(child);
    }
  }
  const marriages = new Map(), ranks = new Map();
  for (const family of tree.families.filter(f => f.parents.length === 2)) {
    assert(family.status === undefined || ['current','ended','unknown'].includes(family.status), 'Invalid marriage status.');
    for (const value of [family.start, family.end]) {
      if (value === undefined || value === '') continue;
      const parts = typeof value === 'string' && recordedDate.exec(value);
      assert(parts && profileDate(parts[1],parts[2],parts[3]) === value, 'Invalid marriage date.');
    }
    assert(!family.end || family.status !== 'current', 'A marriage with an end date is ended.');
    assert(dateBound(family.start,false) <= dateBound(family.end,true), 'Marriage end cannot precede its start.');
    if (family.duration !== undefined) cappedString(family.duration,80,'marriage duration');
    if (family.orders !== undefined) {
      assert(family.orders && typeof family.orders === 'object' && !Array.isArray(family.orders), 'Invalid marriage order.');
      for (const [id,n] of Object.entries(family.orders)) {
        assert(family.parents.includes(id) && Number.isSafeInteger(n) && n > 0, 'Marriage order must be a positive whole number for a spouse.');
        if (!ranks.has(id)) ranks.set(id,new Set());
        assert(!ranks.get(id).has(n), 'This marriage number is already used for that person.');
        ranks.get(id).add(n);
      }
    }
    for (const id of family.parents) {
      if (!marriages.has(id)) marriages.set(id,new Set());
      marriages.get(id).add(family.parents.find(other => other !== id));
      assert(marriages.get(id).size <= MAX_SPOUSES, 'A person can have at most six distinct spouses.');
    }
  }
  const pairs = new Set();
  for (const pair of tree.siblingLinks) {
    assert(Array.isArray(pair) && pair.length === 2 && pair.every(id => ids.has(id))
      && pair[0] !== pair[1], 'Invalid sibling link.');
    const key = [...pair].sort().join(':');
    assert(!pairs.has(key), 'This sibling link already exists.');
    pairs.add(key);
  }
  const { unions, origin: parentalFamily } = indexTree(tree);
  const sharesParent = (a,b) => parentalFamily.get(a)?.parents.some(p => parentalFamily.get(b)?.parents.includes(p));
  const isSibling = (a,b) => pairs.has([a,b].sort().join(':')) || sharesParent(a,b);
  for (const family of tree.families) {
    const [a,b] = family.parents;
    if (b) assert(!isSibling(a,b) && !parentalFamily.get(a)?.parents.includes(b) && !parentalFamily.get(b)?.parents.includes(a),
      'Spouses cannot also be siblings or parent and child.');
    for (const child of family.children) for (const parent of family.parents)
      assert(!isSibling(child,parent), 'A sibling cannot also be a parent or child.');
  }
  const incoming = new Map(tree.people.map(person => [person.id, 0]));
  for (const family of tree.families) {
    for (const child of family.children) incoming.set(child, incoming.get(child) + family.parents.length);
  }
  const queue = [...incoming.keys()].filter(id => incoming.get(id) === 0);
  for (let index = 0; index < queue.length; index++) {
    for (const family of unions.get(queue[index])) {
      for (const child of family.children) {
        incoming.set(child, incoming.get(child) - 1);
        if (incoming.get(child) === 0) queue.push(child);
      }
    }
  }
  assert(queue.length === ids.size, 'That relationship would make someone their own ancestor.');
  const siblingEdges = new Map();
  for (const [a,b] of tree.siblingLinks) {
    for (const [id,other] of [[a,b],[b,a]]) {
      if (!siblingEdges.has(id)) siblingEdges.set(id,[]);
      siblingEdges.get(id).push(other);
    }
  }
  for (const family of tree.families) {
    const [a,b] = family.parents;
    if (!b) continue;
    const left = ancestorsOf(tree,a,{origin:parentalFamily});
    const right = ancestorsOf(tree,b,{origin:parentalFamily});
    for (const id of left) assert(!right.has(id) && !siblingEdges.get(id)?.some(sib => right.has(sib)),
      'Blood relatives cannot be recorded as spouses.');
    for (const [adult,child] of [[a,b],[b,a]]) {
      assert(!parentalFamily.get(child)?.parents.some(parent => marriages.get(adult)?.has(parent)),
        'A current or former step-parent cannot marry their stepchild.');
    }
  }
  return tree;
}

function familyWith(tree, parents) {
  return tree.families.find(family => family.parents.length === parents.length
    && parents.every(id => family.parents.includes(id)));
}

function useFamily(tree, parents) {
  const family = familyWith(tree, parents);
  if (family) return family;
  const created = { id: crypto.randomUUID(), parents, children: [] };
  tree.families.push(created);
  return created;
}

function attachChild(tree, child, family, oldFamily) {
  if (oldFamily?.id === family.id) return;
  if (oldFamily) oldFamily.children = oldFamily.children.filter(id => id !== child);
  family.children.push(child);
  tree.families = tree.families.filter(item => item.parents.length === 2 || item.children.length > 0);
}

export function addRelative(tree, anchor, type, relative, options = {}) {
  const next = { ...tree, people:tree.people.map(p => ({...p})), families:structuredClone(tree.families), siblingLinks:[...tree.siblingLinks] };
  addRelativeToDraft(next, anchor, type, relative, options);
  return Object.assign(tree, validateTree(next));
}

function addRelativeToDraft(tree, anchor, type, relative, options) {
  const { origin, unions, people } = indexTree(tree);
  assert(people.has(anchor), 'Select a person first.');
  assert(people.has(relative) && anchor !== relative, 'Choose a different person.');
  const anchorFamily = origin.get(anchor);
  const relativeFamily = origin.get(relative);
  if (type === 'parent') assert((anchorFamily?.parents.length || 0) < 2, 'This person already has two parents.');
  const alreadyMarried = type === 'spouse' && familyWith(tree,[anchor,relative]);
  assert(alreadyMarried || !directRelativeIds(tree, anchor, { origin, unions, people }).has(relative), 'These people already have a direct relationship.');
  const marriages = id => unions.get(id).filter(f => f.parents.length === 2);
  function marriage(a, b) {
    const previous = marriages(a).filter(f => f.parents.includes(b));
    if (type !== 'spouse' && previous.length) {
      if (previous.length === 1) return previous[0];
      const chosen = previous.find(f => f.id === options.familyId);
      assert(chosen, 'Choose which marriage these parents share for this child.');
      return chosen;
    }
    const pair = { ...options.marriage, id:crypto.randomUUID(), parents:[a,b], children:[] };
    tree.families.push(pair);
    for (const single of tree.families.filter(f => f.parents.length === 1 && pair.parents.includes(f.parents[0]))) {
      if (marriages(single.parents[0]).length) continue;
      for (const child of [...single.children]) {
        if (!people.get(child).singleParentOnly) attachChild(tree, child, pair, single);
      }
    }
    return pair;
  }
  function parentalFamily(id) {
    const pairs = marriages(id);
    if (options.familyId === SINGLE_PARENT) return useFamily(tree,[id]);
    assert(pairs.length <= 1 || options.familyId, 'Choose one of the existing historical marriages.');
    if (!options.familyId) return pairs[0] || useFamily(tree, [id]);
    const pair = pairs.find(f => f.id === options.familyId);
    assert(pair, 'Choose a recorded marriage.');
    return pair;
  }
  if (type === 'spouse') {
    marriage(anchor, relative);
  } else if (type === 'parent') {
    assert(!anchorFamily?.parents.includes(relative), 'This parent is already recorded.');
    const target = anchorFamily ? marriage(anchorFamily.parents[0], relative) : parentalFamily(relative);
    if (!target.children.includes(anchor)) attachChild(tree, anchor, target, anchorFamily);
    if (options.familyId === SINGLE_PARENT && target.parents.length === 1) people.get(anchor).singleParentOnly = true;
    else delete people.get(anchor).singleParentOnly;
  } else if (type === 'child') {
    const family = parentalFamily(anchor);
    assert(!relativeFamily, 'This child already has a recorded parental family.');
    attachChild(tree, relative, family);
    if (options.familyId === SINGLE_PARENT) people.get(relative).singleParentOnly = true;
    else delete people.get(relative).singleParentOnly;
  } else if (type === 'sibling') {
    const common = anchorFamily?.parents.filter(id => relativeFamily?.parents.includes(id)) || [];
    if (anchorFamily && relativeFamily) {
      assert(common.length, 'These relatives have different recorded parents. Check both family links first.');
      throw new Error('This sibling relationship is already represented by shared parentage.');
    }
    if (anchorFamily || relativeFamily) {
      const family = anchorFamily || relativeFamily;
      attachChild(tree, anchorFamily ? relative : anchor, family);
    } else {
      assert(!tree.siblingLinks.some(pair => pair.includes(anchor) && pair.includes(relative)), 'This sibling link is already recorded.');
      tree.siblingLinks.push([anchor, relative]);
    }
  } else {
    throw new Error('Unknown relationship.');
  }
  const updated = indexTree(tree);
  tree.siblingLinks = tree.siblingLinks.filter(([left, right]) => {
    const rightParents = updated.origin.get(right)?.parents || [];
    return !updated.origin.get(left)?.parents.some(parent => rightParents.includes(parent));
  });
}

export function placeChild(tree, child, parent, familyId) {
  const next = { ...tree, families:structuredClone(tree.families), people:[...tree.people] };
  const origin = indexTree(next).origin.get(child);
  assert(origin?.parents.includes(parent), 'Choose a recorded parent.');
  const family = familyId === SINGLE_PARENT ? useFamily(next,[parent]) : next.families.find(f => f.id === familyId);
  assert(family?.parents.includes(parent), 'Choose a marriage that includes the recorded parent.');
  attachChild(next,child,family,origin);
  const i = next.people.findIndex(p => p.id === child);
  next.people[i] = {...next.people[i]};
  if (familyId === SINGLE_PARENT) next.people[i].singleParentOnly = true;
  else delete next.people[i].singleParentOnly;
  return Object.assign(tree,validateTree(next));
}

export function snapChildToMarriage(tree, child, familyId) {
  const origin = indexTree(tree).origin.get(child);
  assert(origin?.parents.length === 1 && tree.families.some(f => f.id === familyId && f.parents.length === 2),
    'Choose a marriage that includes the recorded parent.');
  return placeChild(tree,child,origin.parents[0],familyId);
}

export function unlinkFamilyChild(tree, familyId, childId, parentId) {
  const family = tree.families.find(item => item.id === familyId);
  assert(family?.children.includes(childId), 'That parental link no longer exists.');
  assert(family.parents.includes(parentId), 'Choose a recorded parent.');
  const remaining = family.parents.find(id => id !== parentId);
  if (remaining) return placeChild(tree, childId, remaining, SINGLE_PARENT);
  family.children = family.children.filter(id => id !== childId);
  delete tree.people.find(p => p.id === childId).singleParentOnly;
  tree.families = tree.families.filter(item => item.parents.length === 2 || item.children.length > 0);
  return validateTree(tree);
}

export function unlinkMarriage(tree, familyId) {
  const family = tree.families.find(item => item.id === familyId && item.parents.length === 2);
  assert(family, 'That marriage no longer exists.');
  assert(!family.children.length, 'Remove the children’s links to this marriage before removing the marriage.');
  tree.families = tree.families.filter(item => item.id !== familyId);
  return validateTree(tree);
}

export function deletePerson(tree, id) {
  assert(tree.people.some(person => person.id === id), 'That person no longer exists.');
  assert(tree.homeId !== id || tree.people.length === 1, 'Choose another starting person before deleting this one.');
  const childrenOfDeleted = [...new Set(indexTree(tree).unions.get(id).flatMap(f => f.children))];
  const survivingGroups = new Map();
  for (const family of tree.families) {
    const parents = family.parents.filter(parent => parent !== id);
    const children = family.children.filter(child => child !== id);
    if (!parents.length || (parents.length === 1 && !children.length)) continue;
    const key = parents.length === 2 ? 'marriage:' + family.id : parents[0];
    const match = survivingGroups.get(key);
    if (match) match.children.push(...children);
    else survivingGroups.set(key, parents.length === 2 ? { ...family, parents, children } : { id:family.id, parents, children });
  }
  tree.families = [...survivingGroups.values()];
  tree.people = tree.people.filter(person => person.id !== id);
  tree.siblingLinks = tree.siblingLinks.filter(pair => !pair.includes(id));
  const remaining = indexTree(tree);
  const pairs = new Set(tree.siblingLinks.map(pair => [...pair].sort().join(':')));
  for (const [i,a] of childrenOfDeleted.entries()) {
    const parents = remaining.origin.get(a)?.parents || [];
    for (let j = i + 1; j < childrenOfDeleted.length; j++) {
      const b = childrenOfDeleted[j];
      if (parents.some(parent => remaining.origin.get(b)?.parents.includes(parent))) continue;
      const key = [a,b].sort().join(':');
      if (!pairs.has(key)) {
        assert(pairs.size < 15000, 'Removing this parent would exceed the limit of 15,000 explicit sibling links.');
        tree.siblingLinks.push([a,b]);
        pairs.add(key);
      }
    }
  }
  if (!tree.people.length) tree.homeId = null;
  return validateTree(tree);
}

export function siblingsOf(tree, id, index = indexTree(tree)) {
  const siblingIds = new Set(tree.siblingLinks.filter(pair => pair.includes(id))
    .map(pair => pair.find(relative => relative !== id)));
  for (const parent of index.origin.get(id)?.parents || []) {
    for (const family of index.unions.get(parent)) {
      for (const child of family.children) if (child !== id) siblingIds.add(child);
    }
  }
  return [...siblingIds];
}

export function directRelativeIds(tree, id, index = indexTree(tree)) {
  return new Set([id, ...(index.origin.get(id)?.parents || []), ...siblingsOf(tree,id,index),
    ...index.unions.get(id).flatMap(f => [...f.children, ...f.parents])]);
}

export function relationshipPath(tree, from, to) {
  const index = indexTree(tree);
  if (!index.people.has(from) || !index.people.has(to)) return [];
  const parents = new Map([[from, null]]);
  const queue = [from];
  for (let i = 0; i < queue.length && !parents.has(to); i++) {
    const id = queue[i];
    const next = [
      ...(index.origin.get(id)?.parents || []).map(person => [person, 'parent']),
      ...siblingsOf(tree, id, index).map(person => [person, 'sibling']),
      ...index.unions.get(id).flatMap(family => [
        ...family.parents.filter(person => person !== id).map(person => [person, 'spouse']),
        ...family.children.map(person => [person, 'child']),
      ]),
    ];
    for (const [relative, type] of next) {
      if (parents.has(relative)) continue;
      parents.set(relative, { from: id, type });
      queue.push(relative);
    }
  }
  if (!parents.has(to)) return [];
  const path = [];
  for (let id = to; id; id = parents.get(id)?.from) path.push({ id, relation: parents.get(id)?.type });
  return path.reverse();
}
