import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addRelative, blankTree, deletePerson, newPerson, profileDate, siblingsOf, validateTree } from '../public/model.mjs';
import { importGedcom, readFamilyFile } from '../public/gedcom.mjs';
import { exportGedcom, pngFits } from '../public/exports.mjs';
import { layoutTree } from '../public/layout.mjs';
import { exportLayout } from '../public/chart.mjs';

function fixture(...ids) {
  return { ...blankTree(), homeId: ids[0], people: ids.map(id => newPerson({ name:id },id)) };
}

test('siblings survive removal of both parents and cannot acquire another direct role', () => {
  const t = fixture('Older','Parent','Partner','Younger','Youngest');
  addRelative(t,'Parent','child','Older');
  addRelative(t,'Older','sibling','Younger');
  addRelative(t,'Parent','spouse','Partner');
  addRelative(t,'Younger','sibling','Youngest');
  for (const parent of ['Parent','Partner']) {
    deletePerson(t,parent);
    for (const id of ['Older','Younger','Youngest']) assert.equal(siblingsOf(t,id).length,2);
  }
  assert.equal(layoutTree(t).rows[0].siblings.length,3);
  for (const type of ['parent','spouse','child']) assert.throws(() => addRelative(t,'Older',type,'Younger'), /direct relationship/);
  const bad = structuredClone(t);
  bad.families.push({ id:'f',parents:['Older'],children:['Younger'] });
  assert.throws(() => validateTree(bad), /sibling/i);
});

test('bounded year entry and historical backup chronology', () => {
  for (const year of ['-12000','0001','0999','123','10000']) assert.throws(() => profileDate(year));
  assert.equal(profileDate('1000'),'1000');
  assert.equal(profileDate('2027','12'),'2027-12');
  assert.equal(profileDate('2027','12','31'),'2027-12-31');
  for (const [m,d] of [['','01'],['1',''],['13',''],['02','1'],['02','29'],['04','31']]) {
    assert.throws(() => profileDate('2027',m,d));
  }
  assert.throws(() => profileDate('2028',''),/2027/);
  const t = fixture('A');
  Object.assign(t.people[0],{ born:'-0002',died:'-0003',status:'deceased' });
  assert.throws(() => validateTree(t),/earlier/);
  t.people[0].died = '2027';
  validateTree(t);
  Object.assign(t.people[0], {born:'2020-09-01', died:'2020-02-02'});
  assert.throws(() => validateTree(t), /Death date/);
  t.people[0].died = '12028-12-31';
  assert.throws(() => validateTree(t), /2027/);
});

test('GEDCOM round trip preserves sibling order, aliases, multiline notes and BCE dates', () => {
  const tree = fixture('Parent','Younger','Older','UnlinkedSibling');
  addRelative(tree,'Parent','child','Younger');
  addRelative(tree,'Parent','child','Older');
  addRelative(tree,'Parent','sibling','UnlinkedSibling');
  Object.assign(tree.people[2],{born:'-0044-03-15',seniority:1,nicknames:['First','Second'],notes:'@Source\nNext'});
  tree.people[1].seniority = 2;
  const ged = exportGedcom(tree);
  assert.match(ged,/1 CHIL @I3@\r\n1 CHIL @I2@/);
  const restored = importGedcom(ged);
  const elder = restored.people.find(p => p.name === 'Older');
  assert.deepEqual([elder.seniority,elder.nicknames,elder.notes,elder.born],[1,['First','Second'],'@Source\nNext','-0044-03-15']);
  assert.equal(restored.siblingLinks.length,1);
});

test('opens old disk envelopes and common GEDCOM 5.5.1 records', async () => {
  const tree = fixture('A');
  const { tree:opened } = await readFamilyFile(new Blob([JSON.stringify({revision:3,tree})]));
  assert.deepEqual(opened,tree);
  const ged = '0 HEAD\n1 GEDC\n2 VERS 5.5.1\n1 CHAR UTF-8\n0 @A@ INDI\n1 NAME Ella /Demo/\n1 SEX F\n1 NOTE @N@\n0 @N@ NOTE One\n1 CONT Two\n0 TRLR';
  const { tree:imported } = await readFamilyFile(new Blob([ged]));
  assert.deepEqual([imported.people[0].gender,imported.people[0].notes],['female','One\nTwo']);
  assert.throws(() => importGedcom(ged.replace('UTF-8','ANSEL')),/UTF-8/);
});

test('print extents discard screen padding and PNG enforces both limits', () => {
  const layout = layoutTree(fixture('A'));
  const dims = exportLayout(layout);
  assert.equal(dims.height,layout.nodes.get('A').y + 80 + 30);
  assert(pngFits(dims,4));
  assert(!pngFits({width:32768,height:10},1));
  assert(!pngFits({width:8100,height:8000},1));
});
