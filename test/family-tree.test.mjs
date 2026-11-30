import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addRelative, blankTree, deletePerson, indexTree, newPerson, profileDate, readTree, relationshipPath, snapChildToMarriage, siblingsOf, validateTree } from '../public/model.mjs';
import { focusLineage, CARD_HEIGHT, CARD_WIDTH, CHANNEL, layoutTree, maleLineView, relationshipTraceTree } from '../public/layout.mjs';
import { buildChart, traceReadout, withTraceCaption } from '../public/chart.mjs';
import { exportGedcom, viewBackup } from '../public/exports.mjs';
import { exampleTree } from '../public/demo.mjs';

function sample(ids) {
  const tree = blankTree();
  tree.people = ids.map(id => newPerson({ name: id }, id));
  tree.homeId = ids[0];
  return tree;
}

test('male line follows sons only, includes spouses and renders daughters by name only', () => {
  const tree = sample(['Ancestor','Partner','Son','Daughter','Unknown','SonPartner','Grandson','Granddaughter',
    'DaughterPartner','DaughterChild','PartnerParent','UnknownChild','OtherChild']);
  tree.people[0].gender = 'female';
  for (const person of tree.people) {
    if (['Son','Grandson','DaughterChild','UnknownChild','OtherChild'].includes(person.id)) person.gender = 'male';
    if (['Daughter','Granddaughter'].includes(person.id)) Object.assign(person, {
      gender: 'female', nicknames: ['private-alias'], born: '1901', notes: 'private-note',
    });
  }
  tree.families = [
    [['Ancestor','Partner'],['Son','Daughter','Unknown']], [['Son','SonPartner'],['Grandson','Granddaughter']],
    [['Daughter','DaughterPartner'],['DaughterChild']], [['PartnerParent'],['Partner']],
    [['Unknown'],['UnknownChild']], [['SonPartner'],['OtherChild']],
  ].map(([parents,children], i) => ({ id: 'f' + i, parents, children }));
  const before = structuredClone(tree);
  const view = maleLineView(tree,'Ancestor');
  assert.deepEqual([...view.line], ['Ancestor','Son','Grandson']);
  assert.deepEqual([...view.daughters], ['Daughter','Granddaughter']);
  assert.deepEqual(view.tree.people.map(p => p.id), ['Ancestor','Partner','Son','Daughter','SonPartner','Grandson','Granddaughter']);
  assert.deepEqual(view.tree.families.map(f => f.id), ['f0','f1']);
  assert.deepEqual(tree,before);
  for (const standalone of [true,false]) {
    const svg = buildChart(view.tree,layoutTree(view.tree),{ maleView: view, standalone });
    assert.match(svg,/class="line-daughter" role="img" aria-label="Daughter"/);
    assert.doesNotMatch(svg,/data-person="Daughter"|private-alias|private-note|1901|DaughterChild|OtherChild|PartnerParent/);
  }
});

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

test('recording a marriage moves all previously linked children under the couple', () => {
  const tree = sample(['Me', 'Sibling', 'Mum', 'Dad', 'My-child']);
  addRelative(tree, 'Me', 'parent', 'Mum');
  addRelative(tree, 'Me', 'sibling', 'Sibling');
  addRelative(tree, 'Mum', 'spouse', 'Dad');
  assert.throws(() => addRelative(tree, 'Me', 'parent', 'Dad'), /two parents/);
  addRelative(tree, 'Me', 'child', 'My-child');
  const { origin } = indexTree(tree);
  assert.deepEqual(origin.get('Me').parents, ['Mum', 'Dad']);
  assert.deepEqual(origin.get('Sibling').parents, ['Mum','Dad']);
  assert.deepEqual(siblingsOf(tree, 'Me'), ['Sibling']);
  assert.equal(layoutTree(tree).nodes.get('My-child').row.level, -1);
});

test('siblings with unknown parents can be linked and a second marriage is rejected', () => {
  const tree = sample(['Me', 'Sibling', 'Spouse', 'Child', 'Other']);
  addRelative(tree, 'Me', 'sibling', 'Sibling');
  addRelative(tree, 'Me', 'spouse', 'Spouse');
  assert.throws(() => addRelative(tree, 'Me', 'spouse', 'Other'), /only one spouse/);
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

test('Focus highlights lineage and siblings and mutes spouse-only cards and marriage links', () => {
  const tree = exampleTree();
  const focus = focusLineage(tree, 'henry');
  assert.deepEqual(focus.line,new Set(['henry','alex','jamie','arthur','edith','walter','rose']));
  assert.deepEqual(focus.highlighted,new Set([...focus.line,'iona']));
  assert.deepEqual(focus.visible,new Set([...focus.highlighted,'sarah','riley','owen']));
  assert.deepEqual(focus.tree.siblingLinks,[]);
  const layout = layoutTree(tree,focus.visible,focus.tree);
  const route = layout.nodes.get('henry').row.descendants.find(r => r.family.parents.includes('henry'));
  for (const theme of ['light','dark']) {
    const svg = buildChart(focus.tree,layout,{focusView:focus,highlightDirectRelations:true,standalone:true,theme});
    const overlay = svg.match(/<path class="trace-route" d="([^"]+)"/)[1];
    const sibling = layout.nodes.get('iona');
    assert.ok(overlay.includes('M ' + sibling.entryX + ' ' + layout.nodes.get('arthur').row.childY +
      ' V ' + sibling.y));
    const siblingMarriage = sibling.row.marriages.find(r => r.parents.includes(sibling));
    assert.ok(!overlay.includes('M ' + (siblingMarriage.left.x + CARD_WIDTH) + ' ' + (sibling.y + 48) + ' H ' + siblingMarriage.x));
    for (const parent of route.parents) {
      const arm = 'M ' + (parent === route.left ? parent.x + CARD_WIDTH : parent.x) + ' ' + (parent.y+48) + ' H ' + route.x;
      assert.equal(overlay.includes(arm),parent.id === 'henry');
    }
    for (const id of focus.visible) {
      const classes = svg.match(new RegExp('<g class="([^"]+)" data-person="' + id + '"'))[1];
      assert.equal(classes.includes('path-person'),focus.highlighted.has(id));
      assert.equal(classes.includes('unrelated'),!focus.highlighted.has(id));
    }
    assert.equal((svg.match(/<rect class="trace-endpoint"/g) || []).length,1);
  }
  const reversed = focusLineage(tree, 'sarah');
  assert.ok(reversed.visible.has('henry') && !reversed.line.has('henry'));
  for (const id of ['arthur','edith','iona','owen','maya']) assert.ok(!reversed.visible.has(id));
  assert.ok(reversed.highlighted.has('daniel'));
  assert.ok(reversed.visible.has('nina') && !reversed.highlighted.has('nina'));
});

test('Focus display switches preserve card positions on screen and in exports', () => {
  const tree = exampleTree();
  const focusView = focusLineage(tree, 'henry');
  const layout = layoutTree(tree, focusView.visible, focusView.tree, focusView.highlighted);
  const positions = svg => Array.from(svg.matchAll(/data-person="([^"]+)"[^>]+transform="([^"]+)"/g), match => [match[1], match[2]]);
  for (const standalone of [false, true]) {
    const options = { focusView, standalone };
    const plain = buildChart(focusView.tree, layout, options);
    assert.doesNotMatch(plain, /class="trace-route|class="trace-endpoint| unrelated"|Gold outlines|class="tree-chart living-only/);
    for (const highlightDirectRelations of [false, true]) {
      const muted = buildChart(focusView.tree, layout, { ...options, highlightDirectRelations, livingOnly: true });
      assert.match(muted, /class="tree-chart[^"]* living-only"/);
      assert.equal(muted.includes('<path class="trace-route"'), highlightDirectRelations);
      assert.deepEqual(positions(muted), positions(plain));
    }
  }
});

test('Focus places each highlighted sibling left of their spouse regardless of entry order', () => {
  const tree = sample(['Parent', 'PartnerA','A','B','PartnerB','PartnerC','C']);
  tree.families = [
    {id:'siblings', parents:['Parent'], children:['B','C','A']},
    {id:'one', parents:['PartnerA','A'], children:[]},
    {id:'two', parents:['B','PartnerB'], children:[]},
    {id:'three', parents:['PartnerC','C'], children:[]},
  ];
  const siblings = ['A','B','C'];
  siblings.forEach((id,i) => { tree.people.find(person => person.id === id).seniority = i+1; });
  const focus = focusLineage(tree,'B');
  const layout = layoutTree(tree,focus.visible,focus.tree,focus.highlighted);
  assert.deepEqual(layout.nodes.get('B').row.ids,['A','PartnerA','B','PartnerB','C','PartnerC']);
  for (const id of siblings) {
    const route = layout.nodes.get(id).row.marriages.find(r => r.family.parents.includes(id));
    assert.equal(route.left.id,id);
    assert.equal(route.right.id,'Partner'+id);
    assert.ok(route.adjacent);
    assert.ok(route.left.x < route.x && route.x < route.right.x);
  }
});

test('Focus stops at explicit siblings and half-siblings and their spouses', () => {
  const tree = sample(['Root','Parent','OtherParent','Half','Spouse','Explicit','Cousin','Child','InLaw']);
  tree.families = [
    {id:'one', parents:['Parent'], children:['Root']},
    {id:'two', parents:['Parent','OtherParent'], children:['Half']},
    {id:'three', parents:['Half','Spouse'], children:['Child']},
    {id:'four', parents:['InLaw'], children:['Spouse']},
  ];
  tree.siblingLinks = [['Root','Explicit'],['Explicit','Cousin']];
  const focus = focusLineage(validateTree(tree),'Root');
  assert.deepEqual(focus.highlighted,new Set(['Root','Parent','Half','Explicit']));
  assert.deepEqual(focus.visible,new Set([...focus.highlighted,'OtherParent','Spouse']));
  assert.deepEqual(focus.tree.siblingLinks,[['Root','Explicit']]);
  assert.ok(focus.highlightParentChild('Parent','Half'));
  assert.ok(!focus.highlightParentChild('OtherParent','Half'));
  const layout = layoutTree(tree,focus.visible,focus.tree);
  const svg = buildChart(focus.tree,layout,{focusView:focus,highlightDirectRelations:true});
  const siblingEdge = svg.match(/class="edge sibling-edge" d="([^"]+)"/)[1];
  assert.ok(svg.match(/<path class="trace-route" d="([^"]+)"/)[1].includes(siblingEdge));
});

test('filtered charts pack folded sibling households evenly on both sides of the expanded marriage', () => {
  const tree = blankTree();
  function person(id, seniority) {
    tree.people.push(newPerson({ name:id, seniority },id));
    return id;
  }
  function family(parents, children) {
    tree.families.push({id:'f' + tree.families.length, parents, children});
  }
  function side(prefix, count, focusIndex) {
    const households = Array.from({length:count}, (_,i) => [person(prefix+i,i+1)]);
    family([person(prefix+'Parent'),person(prefix+'OtherParent')],households.map(h => h[0]));
    for (const [i,unit] of households.entries()) {
      if (i === focusIndex || i === 1) continue;
      unit.push(person(prefix+i+'Partner'));
      family(unit,[person(prefix+i+'Child')]);
    }
    return households;
  }
  const a = side('A',5,0), b = side('B',7,4);
  const couple = [a[0][0],b[4][0]];
  family(couple,[person('Child')]);
  family(['Child',person('Partner')],[person('Grandchild')]);
  tree.homeId = 'Grandchild';
  validateTree(tree);
  a[0].push(couple[1]);
  b[4].push(couple[0]);
  for (const [root,households] of [[couple[0],a],[couple[1],b]]) {
    const visible = new Set([...households.flat(),root[0]+'Parent',root[0]+'OtherParent','Child','Partner','Grandchild']);
    const layout = layoutTree(tree,visible);
    const spans = households.map(unit => {
      const xs = unit.map(id => layout.nodes.get(id).x);
      return { left:Math.min(...xs), right:Math.max(...xs)+CARD_WIDTH };
    });
    const gaps = spans.slice(1).map((span,i) => span.left-spans[i].right);
    assert.ok(gaps.every(gap => gap > 0));
    assert.ok(Math.max(...gaps)-Math.min(...gaps) < 0.001, 'Uneven household gaps: ' + gaps.join(', '));
    const marriage = layout.nodes.get(root).row.descendants.find(r => r.family.parents.includes(root));
    assert.equal(marriage.x, layout.nodes.get('Child').entryX);
  }
});

test('trace projects the path and optionally one hop from intermediate people only', () => {
  const tree = exampleTree();
  tree.people.push(newPerson({name:'Terry'},'terry'),newPerson({name:'Lou'},'lou'));
  addRelative(tree,'henry','sibling','terry');
  addRelative(tree,'terry','spouse','lou');
  const path = relationshipPath(tree,'alex','ben');
  assert.deepEqual(path.map(s => s.id), ['alex','henry','iona','ben']);
  const exact = relationshipTraceTree(tree,path);
  assert.deepEqual(new Set(exact.people.map(p => p.id)), new Set(path.map(s => s.id)));
  assert.ok(exact.siblingLinks.some(pair => pair.includes('henry') && pair.includes('iona')));
  const relatives = relationshipTraceTree(tree,path,true);
  assert.deepEqual(new Set(relatives.people.map(p => p.id)),new Set(['alex','henry','iona','ben','sarah','owen','terry']));
  const direct = relationshipPath(tree,'alex','jamie');
  assert.equal(relationshipTraceTree(tree,direct,true).people.length,2);
  const layout = layoutTree(tree,new Set(exact.people.map(p => p.id)),exact);
  const readout = traceReadout(exact,path);
  assert.equal(readout,'Alex Morgan → parent → Henry Morgan → sibling → Iona Morgan → child → Ben Clark');
  const captioned = withTraceCaption(layout, readout.repeat(8));
  assert.ok(captioned.caption.lines.length > 1);
  assert.ok(captioned.height > layout.height);
  const svg = buildChart(exact,captioned,{path,standalone:true});
  assert.match(svg,/Relationship trace/);
  assert.match(svg,/sibling-edge/);
  assert.doesNotMatch(svg,/data-person="arthur"/);
});

test('current view JSON restores only projected people and relationships', () => {
  const tree = exampleTree();
  assert.deepEqual(viewBackup(tree), tree);
  const focus = focusLineage(tree, 'ben');
  const path = relationshipPath(tree, 'iona', 'henry');
  const trace = relationshipTraceTree(tree, path);
  for (const [view, anchor] of [[focus.tree, 'ben'], [trace, 'iona']]) {
    const restored = readTree(JSON.parse(JSON.stringify(viewBackup(view, anchor))));
    assert.deepEqual(restored, { ...view, homeId: anchor });
  }
  assert.equal(trace.people.length, 2);
  assert.equal(trace.siblingLinks.length, 1);
  const male = maleLineView(tree, 'arthur');
  const daughter = tree.people.find(p => p.id === 'iona');
  Object.assign(daughter, { name: '', nicknames: ['Displayed', 'Private alias'], notes: 'Private note' });
  const subset = viewBackup(male.tree, null, male.daughters);
  assert.deepEqual(subset.people.find(p => p.id === 'iona'), newPerson({ name: 'Displayed', surname: daughter.surname, gender: 'female' }, 'iona'));
  assert.doesNotMatch(JSON.stringify(subset), /Private alias|Private note/);
  assert.equal(daughter.notes, 'Private note');
});

test('view JSON merges single-parent groups left by hidden spouses without changing the diagram', () => {
  const view = sample(['Parent', 'Older', 'Younger']);
  view.families = [
    { id: 'one', parents: ['Parent'], children: ['Older'] },
    { id: 'two', parents: ['Parent'], children: ['Younger'] },
  ];
  const restored = readTree(viewBackup(view));
  assert.deepEqual(restored.families, [{ id: 'one', parents: ['Parent'], children: ['Older','Younger'] }]);
  assert.deepEqual(view.families[0].children, ['Older']);
});

test('trace highlights only the used marriage arm and child drops, with rings on both endpoints', () => {
  const tree = exampleTree();
  const layout = layoutTree(tree);
  const route = layout.nodes.get('henry').row.descendants.find(r => r.parents.some(p => p.id === 'henry'));
  const childDrop = id => 'H ' + layout.nodes.get(id).entryX + ' V ' + layout.nodes.get(id).y;
  for (const theme of ['dark','light']) {
    const path = relationshipPath(tree,'arthur','alex');
    const svg = buildChart(tree,layout,{path,standalone:true,theme});
    const overlay = svg.match(/<path class="trace-route" d="([^"]+)"/)[1];
    assert.ok(overlay.includes(childDrop('alex')));
    assert.ok(!overlay.includes(childDrop('jamie')));
    const otherParent = layout.nodes.get('sarah');
    const spouseEdge = otherParent === route.left ? otherParent.x + CARD_WIDTH : otherParent.x;
    assert.ok(!overlay.includes('M ' + spouseEdge + ' ' + (otherParent.y+48) + ' H ' + route.x));
    assert.equal((svg.match(/<rect class="trace-endpoint"/g) || []).length,2);
    for (const id of ['arthur','alex']) {
      const card = svg.split('data-person="' + id + '"')[1].split('</g>')[0];
      assert.ok(card.includes('class="trace-endpoint"'));
    }
  }
});

test('v2 single-parent families on either side snap to the marriage on load', () => {
  const tree = sample(['A','B','C','D']);
  tree.schemaVersion = 2;
  tree.families = [{id:'pair',parents:['A','B'],children:[]},{id:'one',parents:['A'],children:['C']},{id:'two',parents:['B'],children:['D']}];
  const upgraded = readTree(tree);
  assert.deepEqual(upgraded.families,[{id:'pair',parents:['A','B'],children:['C','D']}]);
  assert.equal(tree.families.length,3);
  tree.people.push(newPerson({name:'E'},'E'));
  tree.families.push({id:'old',parents:['A','E'],children:[]});
  const historic = readTree(tree);
  assert.deepEqual(indexTree(historic).origin.get('C').parents,['A']);
  assert.deepEqual(indexTree(historic).origin.get('D').parents,['A','B']);
  assert.deepEqual(readTree(structuredClone(historic)),historic);
  snapChildToMarriage(historic,'C','old');
  assert.deepEqual(indexTree(historic).origin.get('C').parents,['A','E']);
  deletePerson(historic, 'D');
  assert.equal(historic.families.filter(f => f.parents.length === 2).length, 2);
});

test('person cards show a date line only when a birth or death date is recorded', () => {
  const tree = sample(['Unknown','Birth','Death','Both']);
  tree.people[1].born = '1980';
  tree.people[2].died = '2010';
  Object.assign(tree.people[3],{born:'1920',died:'2000'});
  for (const standalone of [false,true]) {
    const svg = buildChart(tree,layoutTree(tree),{standalone});
    assert.equal((svg.match(/<text class="person-date"/g) || []).length,3);
    assert.doesNotMatch(svg,/Dates unknown/i);
    for (const date of ['b. 1980','d. 2010','1920 – 2000']) assert.ok(svg.includes(date));
  }
});

test('large sibling groups stay on one level with their parents centred over the children', () => {
  const ids = Array.from({length:15},(_,i) => 'child'+i);
  const tree = sample(['A','B',...ids]);
  addRelative(tree,'A','spouse','B');
  for (const [i,id] of ids.entries()) {
    addRelative(tree,'B','child',id);
    tree.people.find(p => p.id === id).seniority = 15-i;
  }
  const layout = layoutTree(tree);
  const bands = layout.rows.filter(r => r.level === -1);
  assert.equal(bands.length,1);
  assert.deepEqual(bands.flatMap(r => r.ids),ids.reverse());
  const route = layout.rows[0].descendants[0];
  const entries = route.groups.map(child => child.entryX);
  assert.equal(route.x,(Math.min(...entries) + Math.max(...entries))/2);
});

test('cousin groups occupy separate horizontal spans, with routing clearance in full and filtered charts', () => {
  const parents = ['Elder','Younger','Last'];
  const tree = sample(['Root','Partner',...parents]);
  addRelative(tree,'Root','spouse','Partner');
  for (const [i,id] of parents.entries()) {
    Object.assign(tree.people.find(p => p.id === id), { gender:'male', seniority:i+1 });
    addRelative(tree,'Root','child',id);
    const spouse = id + 'Partner';
    tree.people.push(newPerson({name:spouse},spouse));
    addRelative(tree,id,'spouse',spouse);
    for (let n = 0; n < 9-i; n++) {
      const child = id + n;
      tree.people.push(newPerson({name:child, gender:'male', seniority:n+1},child));
      addRelative(tree,id,'child',child);
    }
  }
  const focused = focusLineage(tree,'Elder');
  for (const [visibleTree,show] of [[tree,null], [focused.tree,focused.visible],
    [maleLineView(tree,'Root').tree,null], [tree,new Set(tree.people.filter(p => p.id !== 'LastPartner').map(p => p.id))]]) {
    const layout = layoutTree(visibleTree,show);
    const row = layout.nodes.get('Elder').row;
    const routes = [...row.descendants].sort((a,b) => a.x-b.x);
    let previousEnd = -Infinity;
    for (const route of routes) {
      const xs = route.groups.map(child => child.entryX);
      assert.equal(new Set(route.groups.map(child => child.y)).size,1);
      assert.ok(Math.min(...xs) - CARD_WIDTH/2 > previousEnd + CHANNEL);
      previousEnd = Math.max(...xs) + CARD_WIDTH/2;
      assert.ok(route.x >= Math.min(...xs) && route.x <= Math.max(...xs));
      for (const child of route.groups) {
        for (const other of routes.filter(r => r !== route)) assert.ok(Math.abs(child.entryX - other.x) >= CHANNEL);
      }
    }
    if (routes.length > 1) assert.ok(new Set(routes.map(r => r.groups[0].y)).size > 1);
    assert.equal(layout.rows.length,3);
  }
});

test('overlapping child connectors occupy separate lanes when two sibling groups intermarry', () => {
  const tree = sample(['P','Q','A1','A2','B1','B2']);
  tree.families = [
    {id:'a', parents:['P'], children:['A1','A2']},
    {id:'b', parents:['Q'], children:['B1','B2']},
    {id:'one', parents:['A1','B1'], children:[]},
    {id:'two', parents:['A2','B2'], children:[]},
  ];
  const layout = layoutTree(validateTree(tree));
  const [first,second] = layout.nodes.get('P').row.descendants;
  const span = r => [Math.min(r.x,...r.groups.map(n => n.entryX)), Math.max(r.x,...r.groups.map(n => n.entryX))];
  const [a,b] = span(first), [c,d] = span(second);
  assert.ok(a < d && c < b);
  assert.ok(Math.abs(first.childLane - second.childLane) * CHANNEL >= 28);
  for (const route of [first,second]) for (const child of route.groups) {
    assert.ok(child.entryX > child.x && child.entryX < child.x + CARD_WIDTH);
  }
});

test('nickname-only profiles and split date fields validate', () => {
  const tree = sample(['A']);
  tree.people[0] = newPerson({nicknames:['Lex']},'A');
  validateTree(tree);
  assert.match(buildChart(tree,layoutTree(tree)),/Lex/);
  tree.people[0].nicknames = [];
  assert.throws(() => validateTree(tree),/given name or a nickname/);
  assert.equal(profileDate('1967',''),'1967');
  assert.equal(profileDate('2000','0229'),'2000-02-29');
  for (const [year,day] of [['1900','0229'],['','0102'],['123',''],['2000','1232']]) {
    assert.throws(() => profileDate(year,day));
  }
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
