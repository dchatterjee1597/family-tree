import { blankTree, newPerson, readTree, validateTree } from './model.mjs';

const months = 'JAN FEB MAR APR MAY JUN JUL AUG SEP OCT NOV DEC'.split(' ');
const all = (node, tag) => node.children.filter(child => child.tag === tag);
const first = (node, tag) => node?.children.find(child => child.tag === tag);
const value = (node, tag) => first(node, tag)?.value || '';

function records(text) {
  const root = { children: [] }, stack = [root], ids = new Map();
  for (const [index, line] of text.replace(/^\uFEFF/, '').split(/\r\n|\n|\r/).entries()) {
    if (!line.trim()) continue;
    const match = /^(\d+) +(?:(@[^@\s]+@) +)?([\w-]+)(?: (.*))?$/.exec(line);
    if (!match || Number(match[1]) >= stack.length) throw new Error('Invalid GEDCOM structure on line ' + (index + 1) + '.');
    const level = Number(match[1]);
    const node = { tag: match[3], value: match[4] || '', children: [] };
    if (match[2]) {
      if (ids.has(match[2])) throw new Error('Duplicate GEDCOM record ' + match[2]);
      ids.set(match[2], node);
    }
    stack[level].children.push(node);
    stack.length = level + 1;
    stack.push(node);
  }
  return { root, ids };
}

function eventDate(event) {
  const date = first(event, 'DATE');
  if (!date) return '';
  const text = date.value || value(date, 'PHRASE');
  const match = /^(?:(?:(\d{1,2}) )?([A-Z]{3}) )?(\d+)(?: (BCE|B\.C\.))?$/.exec(text);
  if (!match) return text;
  const year = (match[4] ? '-' : '') + match[3].padStart(4, '0');
  if (!match[2]) return year;
  const month = months.indexOf(match[2]) + 1;
  return month ? year + '-' + String(month).padStart(2,'0') + (match[1] ? '-' + match[1].padStart(2,'0') : '') : text;
}

export function importGedcom(text) {
  const { root, ids } = records(text);
  const head = first(root, 'HEAD');
  const version = value(first(head, 'GEDC'), 'VERS');
  if (!/^(5\.5(?:\.1)?|7\.0(?:\.\d+)?)$/.test(version) || root.children.at(-1)?.tag !== 'TRLR')
    throw new Error('Expected a complete GEDCOM 5.5, 5.5.1 or 7.0 file.');
  const charset = value(head, 'CHAR');
  if (charset && !/^(UTF-8|UNICODE|ASCII)$/i.test(charset)) throw new Error('Convert this GEDCOM to UTF-8 before opening it.');
  const decode = s => version.startsWith('5') ? s.replaceAll('@@','@') : s.replace(/^@@/,'@');
  function noteText(note) {
    const linked = /^@[^@]+@$/.test(note.value) ? ids.get(note.value) : null;
    const source = linked && ['NOTE','SNOTE'].includes(linked.tag) ? linked : note;
    let result = decode(source.value);
    for (const part of source.children) {
      if (part.tag === 'CONT') result += '\n' + decode(part.value);
      if (part.tag === 'CONC') result += decode(part.value);
    }
    return result;
  }
  const tree = blankTree(), people = new Map();
  const associations = [], pairs = new Set();
  function personId(ref) {
    const person = people.get(ref);
    if (!person) throw new Error('Missing GEDCOM individual ' + ref);
    return person.id;
  }
  function sibling(a,b) {
    const key = [a,b].sort().join(':');
    if (!pairs.has(key)) {
      if (pairs.size >= 15000) throw new Error('Too many explicit sibling links.');
      pairs.add(key);
      tree.siblingLinks.push([a,b]);
    }
  }
  for (const [ref, record] of ids) {
    if (record.tag !== 'INDI') continue;
    const primary = first(record, 'NAME');
    const [given, family, suffix] = decode(primary?.value || '').split('/');
    const notes = record.children.filter(c => ['NOTE','SNOTE'].includes(c.tag)).map(noteText);
    const ownExport = value(head,'SOUR') === 'FAMILY_TREE';
    const homeMarker = ownExport && notes.includes('Starting person in the Family Tree app');
    const livingMarker = ownExport && notes.includes('Recorded status: Living');
    if (homeMarker) notes.splice(notes.lastIndexOf('Starting person in the Family Tree app'),1);
    if (livingMarker) notes.splice(notes.lastIndexOf('Recorded status: Living'),1);
    const death = first(record,'DEAT');
    const facts = all(record,'FACT');
    const gender = facts.find(f => value(f,'TYPE') === 'Gender')?.value.toLowerCase()
      || ({M:'male', F:'female'})[value(record,'SEX')];
    const nicknames = primary ? all(primary,'NICK').map(n => decode(n.value)) : [];
    const name = decode(value(primary,'GIVN')) || given.trim();
    const surname = decode(value(primary,'SURN')) || family || '';
    const person = newPerson({
      name: [name,suffix?.trim()].filter(Boolean).join(' ') || (!nicknames.length ? surname || 'Unnamed person' : ''),
      surname: !name && !nicknames.length && !suffix ? '' : surname,
      nicknames, gender: ['male','female'].includes(gender) ? gender : '',
      born: eventDate(first(record,'BIRT')), died: eventDate(death),
      status: death && death.value !== 'N' ? 'deceased' : livingMarker ? 'living' : 'unknown',
      notes: notes.join('\n'),
    }, 'i' + (people.size + 1));
    if (homeMarker) tree.homeId = person.id;
    if (all(record,'FAMC').some(f => value(f,'PEDI') && value(f,'PEDI').toUpperCase() !== 'BIRTH'))
      throw new Error('This file includes non-birth parentage that this visualiser cannot represent.');
    people.set(ref, person);
    tree.people.push(person);
    for (const a of all(record,'ASSO')) {
      const role = first(a,'ROLE');
      if (/^sibling$/i.test(value(role,'PHRASE') || role?.value || value(a,'RELA'))) associations.push([person.id,a.value]);
    }
  }
  if (!tree.people.length) throw new Error('This GEDCOM has no individual records.');
  tree.homeId ||= tree.people[0].id;
  const groups = new Map();
  for (const f of all(root,'FAM')) {
    const parents = f.children.filter(c => ['HUSB','WIFE'].includes(c.tag)).map(c => personId(c.value));
    const children = all(f,'CHIL').filter(c => c.value !== '@VOID@').map(c => personId(c.value));
    if (!parents.length) {
      children.forEach((a,i) => children.slice(i+1).forEach(b => sibling(a,b)));
      continue;
    }
    if (parents.length === 1 && !children.length) continue;
    const key = [...parents].sort().join(':');
    if (parents.length === 1 && groups.has(key)) {
      const group = groups.get(key);
      group.children = [...new Set([...group.children,...children])];
      continue;
    }
    const group = { id:'f' + (tree.families.length+1), parents, children };
    if (parents.length === 1) groups.set(key,group);
    tree.families.push(group);
    if (parents.length === 2) {
      const start = eventDate(first(f,'MARR')), divorce = first(f,'DIV');
      const end = eventDate(divorce);
      if (divorce && divorce.value !== 'N') group.status = 'ended';
      for (const [key,date] of [['start',start],['end',end]]) {
        if (/^[1-2][0-9]{3}(?:-[0-9]{2}){0,2}$/.test(date) && +date.slice(0,4) <= 2027) group[key] = date;
      }
    }
  }
  const byId = new Map(tree.people.map(p => [p.id,p]));
  for (const group of tree.families) {
    group.children.forEach((id,i) => { byId.get(id).seniority = i + 1; });
  }
  for (const [id,ref] of associations) sibling(id,personId(ref));
  return validateTree(tree);
}

export async function readFamilyFile(file) {
  // A full JSON backup can contain up to 5,000 embedded portraits.
  if (file.size > 256 * 1024 * 1024) throw new Error('Choose a file smaller than 256 MiB.');
  if (file.size > 80 * 1024 * 1024 && !(await file.slice(0,128).text()).trimStart().startsWith('{'))
    throw new Error('Choose a GEDCOM file smaller than 80 MiB.');
  const bytes = new Uint8Array(await file.arrayBuffer());
  const encoding = bytes[0] === 255 && bytes[1] === 254 ? 'utf-16le'
    : bytes[0] === 254 && bytes[1] === 255 ? 'utf-16be' : 'utf-8';
  const text = new TextDecoder(encoding,{fatal:true}).decode(bytes).trimStart();
  if (!text.startsWith('{')) return { tree: importGedcom(text), gedcom: true };
  const data = JSON.parse(text);
  return { tree: readTree(data.tree && Number.isInteger(data.revision) ? data.tree : data), gedcom: false };
}
