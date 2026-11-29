import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addRelative, blankTree, deletePerson, indexTree, newPerson, readTree, relationshipPath, siblingsOf, validateTree } from '../public/model.mjs';
import { branchMembers, CARD_HEIGHT, CARD_WIDTH, layoutTree } from '../public/layout.mjs';
import { buildChart } from '../public/chart.mjs';
import { exportGedcom } from '../public/exports.mjs';
import { exampleTree } from '../public/demo.mjs';

function sample(ids) {
  const tree = blankTree();
  tree.people = ids.map(id => newPerson({ name: id }, id));
  tree.homeId = ids[0];
  return tree;
}

test('marriage and sibling branches occupy the correct generation rows', () => {
  const tree = validateTree(exampleTree());
  const layout = layoutTree(tree);
  assert.equal(layout.conflicts.size, 0);
  for (const [id, expected] of [['alex', 0], ['jamie', 0], ['maya', 0], ['sarah', 1], ['iona', 1], ['george', 2], ['peter', 2], ['walter', 3]]) {
    assert.equal(layout.nodes.get(id).row.level, expected);
  }
  const alex = layout.nodes.get('alex');
  const route = layout.nodes.get('sarah').row.descendants.find(item => item.groups.includes(alex));
  assert.equal(route.parents.length, 2);
  assert.equal(route.adjacent, true);
  assert.equal(route.x, (route.left.x + CARD_WIDTH + route.right.x) / 2);
  const svg = buildChart(tree, layout, { standalone: true });
  assert.ok(svg.includes('M ' + route.x + ' ' + (route.left.row.y + 48) + ' V '));
  assert.ok(svg.includes('marriage-junction'));
});

test('adding the second parent reuses a marriage and only moves the specified child', () => {
  const tree = sample(['Me', 'Sibling', 'Mum', 'Dad', 'My-child']);
  addRelative(tree, 'Me', 'parent', 'Mum');
  addRelative(tree, 'Me', 'sibling', 'Sibling');
  addRelative(tree, 'Mum', 'spouse', 'Dad');
  addRelative(tree, 'Me', 'parent', 'Dad');
  addRelative(tree, 'Me', 'child', 'My-child');
  const { origin } = indexTree(tree);
  assert.deepEqual(origin.get('Me').parents, ['Mum', 'Dad']);
  assert.deepEqual(origin.get('Sibling').parents, ['Mum']);
  assert.deepEqual(siblingsOf(tree, 'Me'), ['Sibling']);
  assert.equal(layoutTree(tree).nodes.get('My-child').row.level, -1);
});

test('siblings with unknown parents and multiple marriage families are represented', () => {
  const tree = sample(['Me', 'Sibling', 'Spouse', 'Child', 'Other']);
  addRelative(tree, 'Me', 'sibling', 'Sibling');
  addRelative(tree, 'Me', 'spouse', 'Spouse');
  addRelative(tree, 'Me', 'spouse', 'Other');
  const marriage = tree.families.find(item => item.parents.includes('Spouse'));
  addRelative(tree, 'Me', 'child', 'Child', { familyId: marriage.id });
  const layout = layoutTree(tree);
  assert.equal(layout.nodes.get('Me').row.siblings.length, 1);
  const route = layout.nodes.get('Me').row.descendants[0];
  assert.deepEqual(new Set(route.parents.map(person => person.id)), new Set(['Me', 'Spouse']));
  assert.deepEqual(relationshipPath(tree, 'Sibling', 'Child'), [
    { id: 'Sibling', relation: undefined }, { id: 'Me', relation: 'sibling' }, { id: 'Child', relation: 'child' },
  ]);
});

test('unknown second parents can be represented without inferring a marriage', () => {
  const tree = sample(['Me', 'Child']);
  addRelative(tree, 'Me', 'child', 'Child');
  const layout = layoutTree(tree);
  const route = layout.nodes.get('Me').row.descendants[0];
  const svg = buildChart(tree, layout, { standalone: true });
  assert.equal(route.parents.length, 1);
  assert.ok(svg.includes('M ' + route.x + ' ' + (route.left.row.y + CARD_HEIGHT) + ' V '));
});

test('backup validation rejects cycles, missing references and duplicate parentage', () => {
  const tree = sample(['Me', 'Parent', 'Grandparent']);
  addRelative(tree, 'Me', 'parent', 'Parent');
  addRelative(tree, 'Parent', 'parent', 'Grandparent');
  assert.throws(() => addRelative(structuredClone(tree), 'Grandparent', 'parent', 'Me'), /own ancestor/);
  const bad = structuredClone(tree);
  bad.families.push({ id: 'duplicate', parents: ['Grandparent', 'Parent'], children: ['Me'] });
  assert.throws(() => validateTree(bad), /only one parental family/);
  bad.families[2].children = ['Missing'];
  assert.throws(() => validateTree(bad), /child is missing/i);
});

test('deleting a spouse retains the surviving parent links and merges single-parent groups', () => {
  const tree = sample(['Me', 'Spouse', 'Child', 'Other']);
  addRelative(tree, 'Me', 'spouse', 'Spouse');
  addRelative(tree, 'Me', 'child', 'Child', { familyId: tree.families[0].id });
  addRelative(tree, 'Me', 'child', 'Other');
  deletePerson(tree, 'Spouse');
  assert.equal(tree.families.length, 1);
  assert.deepEqual(tree.families[0].children, ['Child', 'Other']);
});

test('focused branches respect depth and leave generation assignments intact', () => {
  const tree = exampleTree();
  const subset = branchMembers(tree, 'alex', 1);
  assert.deepEqual(new Set(subset), new Set(['alex', 'henry', 'sarah', 'jamie', 'riley']));
  assert.equal(layoutTree(tree, subset).nodes.get('henry').row.level, 1);
});

test('original backups open with blank profile fields and intact connections', () => {
  const current = exampleTree();
  const legacy = { ...current, schemaVersion: 1, people: current.people.map(({ gender, nicknames, ...person }) => person) };
  const upgraded = readTree(JSON.parse(JSON.stringify(legacy)));
  assert.equal(upgraded.schemaVersion, current.schemaVersion);
  assert.deepEqual(upgraded.families, legacy.families);
  assert.deepEqual(upgraded.siblingLinks, legacy.siblingLinks);
  assert.equal(upgraded.homeId, legacy.homeId);
  assert.deepEqual(upgraded.people, legacy.people.map(person => ({ ...person, gender: '', nicknames: [] })));
});

test('profile fields accept two gender values and up to three non-blank nicknames', () => {
  const tree = sample(['Me']);
  tree.people[0] = newPerson({ name: 'Me', gender: 'female', nicknames: ['  First  ', '', 'Second', 'Third'] }, 'Me');
  assert.deepEqual(validateTree(tree).people[0].nicknames, ['First', 'Second', 'Third']);
  tree.people[0].nicknames.push('Fourth');
  assert.throws(() => validateTree(tree), /up to 3 nicknames/);
  tree.people[0].nicknames.pop();
  tree.people[0].gender = ['male'];
  assert.throws(() => validateTree(tree), /Invalid gender/);
});

test('GEDCOM and standalone SVG export escape user text and retain relationships', () => {
  const tree = sample(['Me', 'Spouse', 'Child', 'Sibling']);
  Object.assign(tree.people[0], { name: 'অ্যালেক্স <>&', surname: 'Morgan', born: '1967-04-18', notes: '@source\nNext line' });
  Object.assign(tree.people[1], { status: 'deceased', died: 'early spring', gender: 'female', nicknames: ['Known & loved', '@Family', 'Third'] });
  addRelative(tree, 'Me', 'spouse', 'Spouse');
  addRelative(tree, 'Me', 'child', 'Child', { familyId: tree.families[0].id });
  addRelative(tree, 'Me', 'sibling', 'Sibling');
  const gedcom = exportGedcom(tree);
  assert.match(gedcom, /1 NAME অ্যালেক্স <>& \/Morgan\//);
  assert.match(gedcom, /2 DATE 18 APR 1967/);
  assert.match(gedcom, /1 NOTE @@source\r\n2 CONT Next line/);
  assert.match(gedcom, /1 DEAT Y\r\n2 DATE\r\n3 PHRASE early spring/);
  assert.match(gedcom, /1 ASSO @I4@\r\n2 ROLE OTHER\r\n3 PHRASE Sibling/);
  assert.match(gedcom, /1 MARR Y\r\n1 CHIL @I3@/);
  assert.match(gedcom, /2 NICK Known & loved\r\n2 NICK @@Family\r\n2 NICK Third\r\n1 FACT Female\r\n2 TYPE Gender/);
  const svg = buildChart(tree, layoutTree(tree), { standalone: true, selected: 'Spouse' });
  assert.ok(svg.includes('&lt;&gt;&amp;'));
  assert.match(svg, /class="person deceased gender-female" data-person="Spouse"/);
  assert.match(svg, /Known &amp; loved<\/text>/);
});
