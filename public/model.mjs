export const SCHEMA_VERSION = 3;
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
  if (![1, 2].includes(tree?.schemaVersion)) return validateTree(tree);
  const next = structuredClone(tree);
  next.schemaVersion = SCHEMA_VERSION;
  if (tree.schemaVersion === 1 && Array.isArray(next.people)) {
    next.people = next.people.map(person => ({ gender: '', nicknames: [], ...person }));
  }
  const counts = new Map();
  for (const f of next.families || []) {
    if (f.parents?.length === 2) for (const id of f.parents) counts.set(id, (counts.get(id) || 0) + 1);
  }
  for (const f of next.families || []) {
    if (f.parents?.length === 2 && f.parents.some(id => counts.get(id) > 1)) f.legacyMarriage = true;
  }
  validateTree(next);
  for (const pair of next.families.filter(f => f.parents.length === 2)) {
    // Old single-parent records can describe a child who is also the recorded spouse.
    // Preserve an exceptional historical link if moving it would create an ancestry cycle.
    for (const single of next.families.filter(f => f.parents.length === 1 && counts.get(f.parents[0]) === 1 && pair.parents.includes(f.parents[0]))) {
      for (const child of [...single.children]) {
        const other = pair.parents.find(id => id !== single.parents[0]);
        if (child === other || ancestorsOf(next, other).has(child)) continue;
        attachChild(next, child, pair, single);
      }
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
export const recordedDate = /^(-[0-9]+|[0-9]{4})(?:-([0-9]{2})-([0-9]{2}))?$/;

export function profileDate(year, mmdd) {
  if (!year && !mmdd) return '';
  assert(/^(-[0-9]+|[0-9]{4})$/.test(year), 'Enter a four-digit year or a negative year for BCE.');
  const value = BigInt(year);
  assert(value !== 0n && value <= 2027n, 'Enter a year through 2027. Use -1 for 1 BCE; there is no year zero.');
  if (!mmdd) return year;
  assert(/^[0-9]{4}$/.test(mmdd), 'Enter month and day as four digits (MMDD).');
  const month = Number(mmdd.slice(0,2)), day = Number(mmdd.slice(2));
  const gregorian = value < 0n ? value + 1n : value;
  const leap = gregorian % 4n === 0n && (gregorian % 100n !== 0n || gregorian % 400n === 0n);
  const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  assert(month >= 1 && month <= 12 && day >= 1 && day <= days[month-1], 'Enter a valid calendar date.');
  return year + '-' + mmdd.slice(0,2) + '-' + mmdd.slice(2);
}

function exactYear(date) {
  const match = recordedDate.exec(date);
  if (!match) {
    // Keep approximate dates and prose from older backups. Check unambiguous year/month dates.
    const partial = /^(-?[0-9]+)(?:-([0-9]{2})(?:-([0-9]{2}))?)?$/.exec(date);
    if (!partial) return null;
    const year = BigInt(partial[1]);
    assert(year !== 0n && year <= 2027n, 'Dates must be through 2027 and cannot use year zero.');
    if (partial[2]) assert(Number(partial[2]) >= 1 && Number(partial[2]) <= 12, 'Enter a valid month.');
    if (partial[3]) profileDate(partial[1].padStart(4,'0'),partial[2]+partial[3]);
    return year;
  }
  profileDate(match[1], match[2] ? match[2] + match[3] : '');
  return BigInt(match[1]);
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
    const birth = exactYear(person.born), death = exactYear(person.died);
    assert(birth === null || death === null || birth <= death, 'Death year cannot be earlier than birth year.');
    if (birth !== null && birth === death) {
      const born = recordedDate.exec(person.born), died = recordedDate.exec(person.died);
      if (born?.[3] && died?.[3]) assert(born[2]+born[3] <= died[2]+died[3], 'Death date cannot be earlier than birth date.');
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
    assert(!parentGroups.has(group), 'This family group already exists.');
    parentGroups.add(group);
    for (const parent of family.parents) assert(ids.has(parent), 'A parent or spouse is missing.');
    for (const child of family.children) {
      assert(ids.has(child), 'A child is missing.');
      assert(!family.parents.includes(child), 'A person cannot be their own parent.');
      assert(!origin.has(child), 'A person can belong to only one parental family.');
      origin.add(child);
    }
  }
  const marriages = new Map();
  for (const family of tree.families.filter(f => f.parents.length === 2)) {
    for (const id of family.parents) {
      const prior = marriages.get(id);
      assert(!prior || (prior.legacyMarriage === true && family.legacyMarriage === true), 'A person can have only one spouse.');
      marriages.set(id, family);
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
  const { origin, unions, people } = indexTree(tree);
  assert(people.has(anchor), 'Select a person first.');
  assert(people.has(relative) && anchor !== relative, 'Choose a different person.');
  const anchorFamily = origin.get(anchor);
  const relativeFamily = origin.get(relative);
  if (type === 'parent') assert((anchorFamily?.parents.length || 0) < 2, 'This person already has two parents.');
  assert(!directRelativeIds(tree, anchor, { origin, unions, people }).has(relative), 'These people already have a direct relationship.');
  const marriages = id => unions.get(id).filter(f => f.parents.length === 2);
  function marriage(a, b) {
    const existing = familyWith(tree, [a, b]);
    if (existing) return existing;
    assert(!marriages(a).length && !marriages(b).length, 'A person can have only one spouse. Check the recorded marriage.');
    const pair = useFamily(tree, [a, b]);
    for (const single of tree.families.filter(f => f.parents.length === 1 && pair.parents.includes(f.parents[0]))) {
      for (const child of [...single.children]) attachChild(tree, child, pair, single);
    }
    return pair;
  }
  function parentalFamily(id) {
    const pairs = marriages(id);
    assert(pairs.length <= 1 || options.familyId, 'Choose one of the existing historical marriages.');
    if (!options.familyId) return pairs[0] || useFamily(tree, [id]);
    const pair = pairs.find(f => f.id === options.familyId);
    assert(pair, 'Choose a recorded marriage.');
    return pair;
  }
  if (type === 'spouse') {
    assert(!familyWith(tree, [anchor, relative]), 'This marriage is already recorded.');
    marriage(anchor, relative);
  } else if (type === 'parent') {
    assert(!anchorFamily?.parents.includes(relative), 'This parent is already recorded.');
    const target = anchorFamily ? marriage(anchorFamily.parents[0], relative) : parentalFamily(relative);
    if (!target.children.includes(anchor)) attachChild(tree, anchor, target, anchorFamily);
  } else if (type === 'child') {
    const family = parentalFamily(anchor);
    assert(!relativeFamily, 'This child already has a recorded parental family.');
    attachChild(tree, relative, family);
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
  return validateTree(tree);
}

export function snapChildToMarriage(tree, child, familyId) {
  const origin = indexTree(tree).origin.get(child);
  const pair = tree.families.find(f => f.id === familyId);
  assert(origin?.parents.length === 1 && pair?.parents.length === 2 && pair.parents.includes(origin.parents[0]),
    'Choose a marriage that includes the recorded parent.');
  const other = pair.parents.find(id => id !== origin.parents[0]);
  assert(!ancestorsOf(tree, other).has(child), 'This link would make someone their own ancestor.');
  attachChild(tree, child, pair, origin);
  return validateTree(tree);
}

export function unlinkFamilyChild(tree, familyId, childId) {
  const family = tree.families.find(item => item.id === familyId);
  assert(family?.children.includes(childId), 'That parental link no longer exists.');
  family.children = family.children.filter(id => id !== childId);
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
    const key = [...parents].sort().join(':');
    const match = survivingGroups.get(key);
    if (match) match.children.push(...children);
    else survivingGroups.set(key, { ...family, parents, children });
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
