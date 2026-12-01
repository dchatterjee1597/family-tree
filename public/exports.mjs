import { recordedDate, genderLabels, indexTree, newPerson, validateTree } from './model.mjs';

export function viewBackup(view, anchor, nameOnly) {
  const people = view.people.map(person => nameOnly?.has(person.id)
    ? newPerson({ name: person.name || person.nicknames[0], surname: person.surname, gender: person.gender }, person.id)
    : person);
  const homeId = people.some(person => person.id === view.homeId) ? view.homeId : anchor;
  // Hiding spouses can leave several projected families with the same sole parent.
  const singleParents = new Map();
  const families = [];
  for (const family of view.families) {
    if (family.parents.length === 2) {
      families.push(family);
      continue;
    }
    const [parent] = family.parents;
    const existing = singleParents.get(parent);
    if (existing) existing.children.push(...family.children);
    else {
      const single = { id:family.id, parents:[parent], children:[...family.children] };
      singleParents.set(parent, single);
      families.push(single);
    }
  }
  return validateTree({ schemaVersion: view.schemaVersion, homeId, people, families, siblingLinks: view.siblingLinks });
}

const months = 'JAN FEB MAR APR MAY JUN JUL AUG SEP OCT NOV DEC'.split(' ');
const escapeAt = line => line.replace(/^@/, '@@');

function gedDate(input) {
  const exact = recordedDate.exec(input);
  if (exact && exact[1].startsWith('-')) {
    const year = String(-BigInt(exact[1])) + ' BCE';
    return [exact[3] && Number(exact[3]), exact[2] && months[Number(exact[2])-1],year].filter(Boolean).join(' ');
  }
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
  const { origin, unions, people: profiles } = indexTree(tree);
  const people = new Map(tree.people.map((person, index) => [person.id, '@I' + (index + 1) + '@']));
  const families = new Map(tree.families.map((family, index) => [family.id, '@F' + (index + 1) + '@']));
  const lines = ['0 HEAD', '1 GEDC', '2 VERS 7.0', '1 SOUR FAMILY_TREE', '2 VERS 1.3', '2 NAME Family Tree Visualiser v1.3'];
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
    const given = (person.name || person.nicknames[0]).replaceAll('/', ' ');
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
      lines.push('1 WIFE ' + people.get(family.parents[1]));
      addEvent('MARR',family.start,true);
    }
    const ranked = [...family.children].sort((a,b) => {
      const first = profiles.get(a), second = profiles.get(b);
      if (first.seniority || second.seniority) return (first.seniority ?? Infinity) - (second.seniority ?? Infinity);
      const aDate = recordedDate.exec(first.born), bDate = recordedDate.exec(second.born);
      if (!aDate || !bDate) return Number(!!bDate) - Number(!!aDate);
      const ay = BigInt(aDate[1]), by = BigInt(bDate[1]);
      if (ay !== by) return ay < by ? -1 : 1;
      return first.born.localeCompare(second.born);
    });
    for (const child of ranked) lines.push('1 CHIL ' + people.get(child));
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

// Encode horizontal bands so a large tree never needs a full-size browser canvas.
const crcTable = Uint32Array.from({ length: 256 }, (_, value) => {
  for (let bit = 0; bit < 8; bit++) value = (value >>> 1) ^ ((value & 1) ? 0xedb88320 : 0);
  return value >>> 0;
});
function pngChunk(type, bytes) {
  const header = new Uint8Array(8);
  new DataView(header.buffer).setUint32(0, bytes.length);
  header.set(new TextEncoder().encode(type), 4);
  let crc = 0xffffffff;
  for (const part of [header.subarray(4), bytes]) for (const byte of part) crc = crcTable[(crc ^ byte) & 255] ^ (crc >>> 8);
  const tail = new Uint8Array(4);
  new DataView(tail.buffer).setUint32(0, ~crc);
  return new Blob([header, bytes, tail]);
}

export function pngFits(layout, scale) {
  const w = Math.ceil(layout.width * scale), h = Math.ceil(layout.height * scale);
  return w <= 32767 && h <= 32767 && w * h <= 64000000;
}

export async function exportChartImage(svg, layout, format, scale = 4) {
  if (format === 'svg') return download('family-tree.svg', 'image/svg+xml', svg);
  if (!pngFits(layout,scale)) throw new Error('PNG exceeds the pixel limit. Choose SVG or Print / Save as PDF.');
  const width = Math.ceil(layout.width * scale), height = Math.ceil(layout.height * scale);
  const stride = 1 + width * 4;
  const band = Math.max(1, Math.min(1024, Math.floor(16 * 1024 * 1024 / stride)));
  const header = new Uint8Array(13);
  const fields = new DataView(header.buffer);
  fields.setUint32(0, width); fields.setUint32(4, height);
  header.set([8, 6], 8);
  const chunks = [Uint8Array.of(137,80,78,71,13,10,26,10), pngChunk('IHDR',header)];
  const compression = new CompressionStream('deflate');
  const compressed = compression.readable.pipeTo(new WritableStream({
    write(data) { chunks.push(pngChunk('IDAT', data)); },
  }));
  const writer = compression.writable.getWriter();
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  try {
    for (let y = 0; y < height; y += band) {
      const h = Math.min(height - y, band);
      const rows = new Uint8Array(stride * h);
      for (let x = 0; x < width; x += 4096) {
        const w = Math.min(4096, width - x);
        const tile = '<svg xmlns="http://www.w3.org/2000/svg" width="' + w + '" height="' + h + '" viewBox="' +
          [x/scale,y/scale,w/scale,h/scale].join(' ') + '">' + svg + '</svg>';
        const url = URL.createObjectURL(new Blob([tile], { type: 'image/svg+xml' }));
        try {
          const img = new Image(); img.src = url; await img.decode();
          canvas.width = w; canvas.height = h;
          ctx.drawImage(img, 0, 0);
          const pixels = ctx.getImageData(0,0,w,h).data;
          for (let row = 0; row < h; row++) rows.set(pixels.subarray(row*w*4,(row+1)*w*4), row*stride+1+x*4);
        } finally { URL.revokeObjectURL(url); }
      }
      await writer.write(rows);
    }
    await writer.close(); await compressed;
    chunks.push(pngChunk('IEND',new Uint8Array()));
    download('family-tree.png','image/png',new Blob(chunks));
  } catch (error) {
    await writer.abort(error).catch(() => {});
    await compressed.catch(() => {});
    throw error;
  } finally { canvas.width = canvas.height = 0; }
}
