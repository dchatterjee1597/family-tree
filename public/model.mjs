export const SCHEMA_VERSION = 2;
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
  return { id, name: fields.name.trim(), surname: fields.surname?.trim() || '',
    status: fields.status || 'unknown', born: fields.born?.trim() || '',
    died: fields.died?.trim() || '', notes: fields.notes?.trim() || '',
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
  if (tree?.schemaVersion !== 1 || !Array.isArray(tree.people)) return validateTree(tree);
  return validateTree({
    ...tree,
    schemaVersion: SCHEMA_VERSION,
    people: tree.people.map(person => ({ gender: '', nicknames: [], ...person })),
  });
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
    assert(person.name.trim(), 'Each person needs a name.');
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
  const pairs = new Set();
  for (const pair of tree.siblingLinks) {
    assert(Array.isArray(pair) && pair.length === 2 && pair.every(id => ids.has(id))
      && pair[0] !== pair[1], 'Invalid sibling link.');
    const key = [...pair].sort().join(':');
    assert(!pairs.has(key), 'This sibling link already exists.');
    pairs.add(key);
  }
  const { unions } = indexTree(tree);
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
  if (type === 'spouse') {
    assert(!familyWith(tree, [anchor, relative]), 'This marriage is already recorded.');
    useFamily(tree, [anchor, relative]);
  } else if (type === 'parent') {
    assert((anchorFamily?.parents.length || 0) < 2, 'This person already has two parents.');
    assert(!anchorFamily?.parents.includes(relative), 'This parent is already recorded.');
    const parents = [...(anchorFamily?.parents || []), relative];
    attachChild(tree, anchor, useFamily(tree, parents), anchorFamily);
  } else if (type === 'child') {
    const family = options.familyId
      ? unions.get(anchor).find(item => item.id === options.familyId && item.parents.length === 2)
      : useFamily(tree, [anchor]);
    assert(family, 'Choose a marriage for this child.');
    assert(!relativeFamily || relativeFamily.id === family.id, 'This person already has a parental family.');
    assert(relativeFamily?.id !== family.id, 'This child is already recorded in this family.');
    attachChild(tree, relative, family, relativeFamily);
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
  const survivingGroups = new Map();
  for (const family of tree.families) {
    const parents = family.parents.filter(parent => parent !== id);
    const children = family.children.filter(child => child !== id);
    if (!parents.length || (parents.length === 1 && !children.length)) continue;
    const key = [...parents].sort().join(':');
    const match = survivingGroups.get(key);
    if (match) match.children.push(...children);
    else survivingGroups.set(key, { id: family.id, parents, children });
  }
  tree.families = [...survivingGroups.values()];
  tree.people = tree.people.filter(person => person.id !== id);
  tree.siblingLinks = tree.siblingLinks.filter(pair => !pair.includes(id));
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
