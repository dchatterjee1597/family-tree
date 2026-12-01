import test from 'node:test';
import assert from 'node:assert/strict';
import { addRelative, blankTree, deletePerson, indexTree, marriageDuration, marriageNumbers,
  newPerson, placeChild, readTree, validateTree, SINGLE_PARENT } from '../public/model.mjs';
import { layoutTree } from '../public/layout.mjs';
import { exportGedcom } from '../public/exports.mjs';
import { importGedcom } from '../public/gedcom.mjs';

function fixture(...ids) {
  return {...blankTree(),homeId:ids[0],people:ids.map(id => newPerson({name:id},id))};
}

test('six distinct spouses across all records, independent of marriage count, status or children', () => {
  const t = fixture('A','B','C','D','E','F','G','H','Child');
  for (const spouse of ['B','C','D','E','F','G']) addRelative(t,'A','spouse',spouse);
  addRelative(t,'A','child','Child',{familyId:t.families[0].id});
  t.families[0].status = 'ended';
  addRelative(t,'B','spouse','A');
  assert.equal(t.families.length,7);
  const original = structuredClone(t);
  for (const [a,b] of [['A','H'],['H','A']]) {
    assert.throws(() => addRelative(t,a,'spouse',b),/six/);
    assert.deepEqual(t,original);
  }
  const invalid = structuredClone(t);
  invalid.families.push({id:'extra',parents:['H','A'],children:[]});
  assert.throws(() => readTree(invalid),/six/);
});

test('marriage numbers reserve explicit slots separately and use partial dates then entry order', () => {
  const t = fixture('A','B','C','D','E');
  for (const [spouse,marriage] of [
    ['B',{start:'2010',status:'current',orders:{B:3}}],
    ['C',{end:'1995'}],
    ['D',{start:'2010-06',status:'current'}],
    ['E',{start:'1980',orders:{A:2}}],
  ]) addRelative(t,'A','spouse',spouse,{marriage});
  const saved = readTree(JSON.parse(JSON.stringify(t)));
  assert.equal(saved.families.filter(f => f.status === 'current').length,2);
  const ranks = marriageNumbers(saved.families,'A');
  assert.deepEqual(saved.families.map(f => ranks.get(f.id)),[3,1,4,2]);
  assert.equal(marriageNumbers(saved.families,'B').get(saved.families[0].id),3);
  assert.equal(marriageDuration({start:'2000-02-28',end:'2000-03-01'}),'2 days');
  assert.equal(marriageDuration({duration:'Seven summers'}),'Seven summers');
  assert.equal(marriageDuration({start:'2010-06',end:'2010-09'}),'about 3 months');
  assert.equal(marriageDuration({start:'2020-02-28',status:'current'},'2020-03-01'),'2 days as of 2020-03-01');
  saved.families[0].orders.A=2;
  assert.throws(() => validateTree(saved),/already used/);
});

test('former step-parents and blood relatives are blocked; unrelated step-siblings may marry', () => {
  const t=fixture('Mira','Dev','Daughter','Son','Half','Grandchild','Cousin');
  addRelative(t,'Mira','child','Daughter',{familyId:SINGLE_PARENT});
  addRelative(t,'Dev','child','Son',{familyId:SINGLE_PARENT});
  addRelative(t,'Mira','spouse','Dev',{marriage:{status:'ended'}});
  addRelative(t,'Mira','child','Half');
  assert.throws(() => addRelative(t,'Dev','spouse','Daughter'),/step-parent/);
  assert.throws(() => addRelative(t,'Half','spouse','Daughter'),/direct relationship|siblings/);
  addRelative(t,'Daughter','child','Grandchild',{familyId:SINGLE_PARENT});
  addRelative(t,'Half','child','Cousin',{familyId:SINGLE_PARENT});
  assert.throws(() => addRelative(t,'Grandchild','spouse','Cousin'),/Blood relatives/);
  assert.throws(() => addRelative(t,'Mira','spouse','Grandchild'),/Blood relatives/);
  addRelative(t,'Daughter','spouse','Son');
  const before = structuredClone(t);
  assert.throws(() => placeChild(t,'Daughter','Mira',t.families.find(f => f.parents.includes('Dev') && f.parents.includes('Mira')).id));
  assert.deepEqual(t,before);
});

test('remarriages retain distinct routes, children and identities through unrelated edits and file export', () => {
  const t=fixture('A','B','First','Second','Unrelated','Grandchild');
  addRelative(t,'A','spouse','B',{marriage:{start:'1990-04'}});
  addRelative(t,'A','child','First');
  addRelative(t,'A','spouse','B',{marriage:{start:'2000'}});
  addRelative(t,'B','child','Second',{familyId:t.families[1].id});
  addRelative(t,'Second','child','Grandchild');
  deletePerson(t,'Unrelated');
  const routes = layoutTree(t).nodes.get('A').row.marriages;
  assert.equal(routes.length,2);
  assert.notEqual(routes[0].lane,routes[1].lane);
  assert.deepEqual(routes.map(r => r.groups.map(n => n.id)),[['First'],['Second']]);
  const restored = importGedcom(exportGedcom(t));
  assert.deepEqual(restored.families.filter(f => f.parents.length === 2).map(f => f.start),['1990-04','2000']);
  placeChild(t,'First','A',SINGLE_PARENT);
  assert.deepEqual(indexTree(readTree(structuredClone(t))).origin.get('First').parents,['A']);
});
