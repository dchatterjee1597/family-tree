import { genderLabels, indexTree } from './model.mjs';

const months = 'JAN FEB MAR APR MAY JUN JUL AUG SEP OCT NOV DEC'.split(' ');
const escapeAt = line => line.replace(/^@/, '@@');

function gedDate(input) {
  const match = /^(?:(c(?:irca)?\.?|about|before|after)\s+)?(\d{4})(?:-(\d{2})(?:-(\d{2}))?)?$/i.exec(input);
  if (!match || Number(match[2]) < 1) return null;
  const [, modifier, year, month, day] = match;
  if (month && !months[Number(month) - 1]) return null;
  if (day) {
    const date = new Date(year + '-' + month + '-' + day + 'T00:00:00Z');
    if (!Number.isFinite(+date) || date.getUTCDate() !== Number(day)) return null;
  }
  const prefix = modifier ? ({ before: 'BEF ', after: 'AFT ' }[modifier.toLowerCase()] || 'ABT ') : '';
  return prefix + [day && String(Number(day)), month && months[Number(month) - 1], String(Number(year))].filter(Boolean).join(' ');
}

export function exportGedcom(tree) {
  const { origin, unions } = indexTree(tree);
  const people = new Map(tree.people.map((person, index) => [person.id, '@I' + (index + 1) + '@']));
  const families = new Map(tree.families.map((family, index) => [family.id, '@F' + (index + 1) + '@']));
  const lines = ['0 HEAD', '1 GEDC', '2 VERS 7.0', '1 SOUR FAMILY_TREE', '2 NAME Family Tree'];
  function addText(level, tag, input) {
    const [first, ...rest] = input.split(/\r\n?|\n/);
    lines.push(level + ' ' + tag + (first ? ' ' + escapeAt(first) : ''));
    for (const line of rest) lines.push((level + 1) + ' CONT' + (line ? ' ' + escapeAt(line) : ''));
  }
  function addEvent(tag, date, present) {
    if (!date && !present) return;
    lines.push('1 ' + tag + ' Y');
    if (!date) return;
    const parsed = gedDate(date);
    if (parsed) lines.push('2 DATE ' + parsed);
    else {
      lines.push('2 DATE');
      addText(3, 'PHRASE', date);
    }
  }

  for (const person of tree.people) {
    lines.push('0 ' + people.get(person.id) + ' INDI');
    const given = person.name.replaceAll('/', ' ');
    const surname = person.surname.replaceAll('/', ' ');
    addText(1, 'NAME', given + (surname ? ' /' + surname + '/' : ''));
    for (const nickname of person.nicknames) addText(2, 'NICK', nickname);
    if (person.gender) lines.push('1 FACT ' + genderLabels[person.gender], '2 TYPE Gender');
    addEvent('BIRT', person.born, false);
    addEvent('DEAT', person.died, person.status === 'deceased');
    if (person.notes) addText(1, 'NOTE', person.notes);
    if (person.status === 'living') lines.push('1 NOTE Recorded status: Living');
    if (person.id === tree.homeId) lines.push('1 NOTE Starting person in the Family Tree app');
    if (origin.has(person.id)) lines.push('1 FAMC ' + families.get(origin.get(person.id).id));
    for (const family of unions.get(person.id)) lines.push('1 FAMS ' + families.get(family.id));
    for (const pair of tree.siblingLinks) {
      if (!pair.includes(person.id)) continue;
      lines.push('1 ASSO ' + people.get(pair.find(id => id !== person.id)), '2 ROLE OTHER', '3 PHRASE Sibling');
    }
  }
  for (const family of tree.families) {
    lines.push('0 ' + families.get(family.id) + ' FAM', '1 HUSB ' + people.get(family.parents[0]));
    if (family.parents.length === 2) {
      lines.push('1 WIFE ' + people.get(family.parents[1]), '1 MARR Y');
    }
    for (const child of family.children) lines.push('1 CHIL ' + people.get(child));
  }
  return [...lines, '0 TRLR', ''].join('\r\n');
}

export function download(filename, type, data) {
  const url = URL.createObjectURL(new Blob([data], { type }));
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
