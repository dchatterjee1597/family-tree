import { CARD_WIDTH, CARD_HEIGHT } from './layout.mjs';
import { genderLabels } from './model.mjs';

const chartStyle = `
  text { font-family: "Segoe UI", Arial, sans-serif; }
  .gene-label { fill: #63746f; font-size: 11px; font-weight: 700; letter-spacing: 1.3px; }
  .gene-count { fill: #6a7a75; font-size: 11px; }
  .legend-text { fill: #435d52; font-size: 12px; }
  .gene-line { stroke: #dce6e1; stroke-dasharray: 3 6; }
  .marriage-edge { stroke: #926042; }
  .parent-edge { stroke: #577f76; }
  .sibling-edge { stroke: #68778f; stroke-dasharray: 4 5; }
  .edge { fill: none; stroke-width: 1.7; stroke-linejoin: round; stroke-linecap: round; }
  .exceptional { stroke-dasharray: 3 6; }
  .marriage-junction { stroke: #926042; fill: #fffaf3; stroke-width: 1.6; }
  .family-dot { fill: #577f76; stroke: #f8fbf9; stroke-width: 1.4; }
  .gender-male { --node-fill: #eaf3ff; --node-stroke: #8eafd6; --gender-ink: #244f81; }
  .gender-female { --node-fill: #faedf6; --node-stroke: #c79abd; --gender-ink: #784671; }
  .card { fill: var(--node-fill, #fff); stroke: var(--node-stroke, #d4e0da); stroke-width: 1.15; }
  .card-shadow { fill: #183b31; opacity: .055; }
  .home .card { stroke: #7ca594; }
  .person:hover .card, .person:focus .card, .selected .card { stroke: #337763; stroke-width: 2; }
  .person:focus { outline: none; }
  .selected .card { fill: var(--node-fill, #f3fbf7); }
  .person { cursor: pointer; }
  .person-name { fill: #1b3730; font-size: 14.5px; font-weight: 700; }
  .person-nickname { fill: #465d55; font-size: 10.5px; }
  .gender-marker { fill: var(--gender-ink); font-size: 10px; font-weight: 700; text-anchor: middle; }
  .person-date { fill: #596e66; font-size: 11px; }
  .person-status { fill: #546862; font-size: 10px; }
  .monogram-bg { fill: #e8f2ed; }
  .monogram { fill: #245747; font-size: 14px; font-weight: 700; text-anchor: middle; dominant-baseline: central; }
  .deceased .monogram-bg { fill: #eeeef1; }
  .deceased .monogram { fill: #565b72; }
  .unknown .monogram-bg { fill: #f5eee4; }
  .unknown .monogram { fill: #775f43; }
  .starting-bg { fill: #dceee5; }
  .starting-text { fill: #2b604f; font-size: 8px; font-weight: 800; letter-spacing: .3px; text-anchor: middle; }
  .unrelated { opacity: .28; }
  .path-edge .edge { stroke: #2c6c58; stroke-width: 3.1; }
  .path-person .card { stroke: #347f67; stroke-width: 2; }
`;

export const fullName = person => [person.name, person.surname].filter(Boolean).join(' ');
const escape = value => String(value).replace(/[&<>"']/g, char =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[char]);
const graphemes = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
const short = (text, max) => {
  const chars = [...graphemes.segment(text)];
  return chars.length > max ? chars.slice(0, max - 1).map(part => part.segment).join('') + '…' : text;
};
const middle = node => node.x + CARD_WIDTH / 2;
const bottom = node => node.row.y + CARD_HEIGHT;
const laneStep = 15;
const line = (kind, points) => '<path class="edge ' + kind + '" d="' + points + '"/>';
const dot = (kind, x, y, size) => '<circle class="' + kind + '" cx="' + x + '" cy="' + y + '" r="' + size + '"/>';

export function generationName(level) {
  if (level === 0) return 'Starting generation';
  if (level === 1) return 'Parents’ generation';
  if (level === 2) return 'Grandparents’ generation';
  if (level === 3) return 'Great-grandparents’';
  if (level === -1) return 'Children’s generation';
  if (level === -2) return 'Grandchildren’s';
  return 'Generation ' + (level > 0 ? '+' : '') + level;
}

function familyMark(x, y) {
  return '<title>Marriage</title><rect class="marriage-junction" x="' + (x - 3.5) + '" y="' + (y - 3.5) +
    '" width="7" height="7" rx="1" transform="rotate(45 ' + x + ' ' + y + ')"/>';
}

function marriage(route) {
  const { left, right, x, adjacent, lane } = route;
  if (adjacent) {
    const y = left.row.y + 48;
    return line('marriage-edge', 'M ' + (left.x + CARD_WIDTH) + ' ' + y + ' H ' + right.x) + familyMark(x, y);
  }
  const y = left.row.marriageY + lane * laneStep;
  return line('marriage-edge', 'M ' + middle(left) + ' ' + bottom(left) + ' V ' + y + ' H ' +
    middle(right) + ' V ' + bottom(right)) + familyMark(x, y);
}

function descendants(route) {
  const { x, left, groups, adjacent, lane, childLane } = route;
  const y = left.row.childY + childLane * laneStep;
  const start = adjacent ? left.row.y + 48 : lane === null ? bottom(left) : left.row.marriageY + lane * laneStep;
  const childXs = groups.map(middle);
  const leftX = Math.min(x, ...childXs);
  const rightX = Math.max(x, ...childXs);
  let d = 'M ' + x + ' ' + start + ' V ' + y + ' M ' + leftX + ' ' + y + ' H ' + rightX;
  for (const child of groups) d += ' M ' + middle(child) + ' ' + y + ' V ' + child.row.y;
  return '<title>Parent and child links</title>' + line('parent-edge', d) +
    (groups.length > 1 ? childXs.map(childX => dot('family-dot', childX, y, 2.6)).join('') : '');
}

function explicitSibling(route) {
  const { left, right, lane } = route;
  const y = left.row.marriageY + lane * laneStep;
  return '<title>Sibling link</title>' + line('sibling-edge', 'M ' + middle(left) + ' ' + bottom(left) +
    ' V ' + y + ' H ' + middle(right) + ' V ' + bottom(right));
}

function personCard(person, node, home, selected, pathIds) {
  const name = fullName(person);
  const [nickname] = person.nicknames;
  const gender = genderLabels[person.gender];
  const initials = [person.name, person.surname || person.name.split(/\s+/)[1]].filter(Boolean)
    .map(part => graphemes.segment(part).containing(0).segment).join('').toLocaleUpperCase();
  const status = { living: '●  Living', deceased: '†  Deceased', unknown: '○  Unknown status' }[person.status];
  const date = person.born && person.died ? person.born + ' – ' + person.died
    : person.born ? 'b. ' + person.born : person.died ? 'd. ' + person.died : '';
  const classes = ['person', person.status, gender ? 'gender-' + person.gender : '', home ? 'home' : '', selected ? 'selected' : '',
    pathIds ? pathIds.has(person.id) ? 'path-person' : 'unrelated' : ''].filter(Boolean).join(' ');
  const x = node.x;
  const y = node.row.y;
  const details = [name, ...(nickname ? ['Nicknames ' + person.nicknames.join(', ')] : []), gender, status.slice(3)].filter(Boolean);
  const accessible = escape([...details, home ? 'starting person' : ''].filter(Boolean).join(', '));
  const tooltip = escape([...details, date].filter(Boolean).join(' · '));
  const nameY = nickname ? 8 : 12;
  const dateY = nickname ? 55 : 45;
  const statusY = nickname ? 70 : 62;
  return '<g class="' + classes + '" data-person="' + person.id + '" tabindex="0" role="button" aria-label="' + accessible +
    '" transform="translate(' + x + ' ' + y + ')"><title>' + tooltip +
    '</title><rect class="card-shadow" x="0" y="3" width="210" height="80" rx="10"/>' +
    '<rect class="card" width="210" height="80" rx="10"/><circle class="monogram-bg" cx="31" cy="38" r="19"/>' +
    '<text class="monogram" x="31" y="38">' + escape(initials) + '</text>' +
    (gender ? '<text class="gender-marker" x="31" y="71">' + gender[0] + '</text>' : '') +
    '<svg x="60" y="' + nameY + '" width="143" height="20" overflow="hidden"><text class="person-name" x="0" y="14">' + escape(short(name, 20)) + '</text></svg>' +
    (nickname ? '<svg x="60" y="27" width="143" height="15" overflow="hidden"><text class="person-nickname" x="0" y="11">' + escape(short(nickname, 24)) + '</text></svg>' : '') +
    '<text class="person-date" x="60" y="' + dateY + '">' + escape(short(date, 26) || 'Dates unknown') + '</text>' +
    '<text class="person-status" x="60" y="' + statusY + '">' + status + '</text>' +
    (home ? '<rect class="starting-bg" x="156" y="' + (statusY - 11) + '" width="44" height="15" rx="6"/>' +
      '<text class="starting-text" x="178" y="' + statusY + '">START</text>' : '') + '</g>';
}

function exportLegend() {
  return line('marriage-edge', 'M 38 30 h 24') + familyMark(50, 30) +
    '<text class="legend-text" x="69" y="34">Marriage</text>' +
    line('parent-edge', 'M 159 25 v 10') + '<text class="legend-text" x="169" y="34">Parent and child</text>' +
    line('parent-edge', 'M 282 35 V 27 H 306 V 35') +
    '<text class="legend-text" x="315" y="34">Siblings with shared parents</text>' +
    line('sibling-edge', 'M 497 30 h 24') + '<text class="legend-text" x="530" y="34">Sibling link</text>' +
    '<rect class="card gender-male" x="615" y="24" width="13" height="12" rx="3"/>' +
    '<text class="legend-text" x="635" y="34">Male</text>' +
    '<rect class="card gender-female" x="685" y="24" width="13" height="12" rx="3"/>' +
    '<text class="legend-text" x="705" y="34">Female</text>';
}

export function buildChart(tree, layout, options = {}) {
  const { selected, path = [], standalone = false } = options;
  const { width, height, rows, nodes, exceptional } = layout;
  const pathIds = path.length ? new Set(path.map(step => step.id)) : null;
  const pairOnPath = (a, b) => path.some((step, i) => i > 0 &&
    ((step.id === a && path[i - 1].id === b) || (step.id === b && path[i - 1].id === a)));
  const edgeClass = active => pathIds ? active ? 'path-edge' : 'unrelated' : '';
  function familyActive({ family }) {
    return (family.parents.length === 2 && pairOnPath(...family.parents)) ||
      family.children.some(child => pathIds?.has(child) && (family.parents.some(parent => pairOnPath(parent, child)) ||
        path.some(step => step.id !== child && family.children.includes(step.id) && pairOnPath(step.id, child))));
  }

  const levels = [];
  const relationships = [];
  for (const row of rows) {
    levels.push('<line class="gene-line" x1="174" x2="' + (width - 38) + '" y1="' + (row.y - 19) +
      '" y2="' + (row.y - 19) + '"/><text class="gene-label" x="37" y="' + (row.y + 30) + '">' +
      escape(generationName(row.level).toLocaleUpperCase()) + '</text><text class="gene-count" x="37" y="' +
      (row.y + 50) + '">' + row.ids.length + (row.ids.length === 1 ? ' person' : ' people') + '</text>');
    for (const route of row.descendants) relationships.push('<g class="' + edgeClass(familyActive(route)) + '">' + descendants(route) + '</g>');
    for (const route of row.marriages) relationships.push('<g class="' + edgeClass(familyActive(route)) + '">' + marriage(route) + '</g>');
    for (const route of row.siblings) relationships.push('<g class="' + edgeClass(pairOnPath(route.left.id, route.right.id)) + '">' + explicitSibling(route) + '</g>');
  }
  exceptional.forEach(({ from, to, type }, index) => {
    const edge = { marriage: 'marriage-edge', parent: 'parent-edge', sibling: 'sibling-edge' }[type];
    const outside = width - 26 - 5 * (index % 8);
    relationships.push('<g class="' + edgeClass(pairOnPath(from.id, to.id)) + '"><title>' + type +
      ' link across generation rows</title>' + line('exceptional ' + edge, 'M ' + middle(from) + ' ' + bottom(from) +
      ' V ' + (bottom(from) + 10) + ' H ' + outside + ' V ' + (bottom(to) + 10) + ' H ' + middle(to) +
      ' V ' + bottom(to)) + '</g>');
  });
  const cards = tree.people.filter(person => nodes.has(person.id)).map(person =>
    personCard(person, nodes.get(person.id), tree.homeId === person.id, !standalone && selected === person.id, pathIds));

  return '<svg xmlns="http://www.w3.org/2000/svg" class="tree-chart" width="' + width + '" height="' + height +
    '" viewBox="0 0 ' + width + ' ' + height + '" aria-label="Family tree chart">' +
    '<style>' + chartStyle + '</style>' +
    (standalone ? '<title>Family Tree</title><rect width="100%" height="100%" fill="#f8fbf9"/>' + exportLegend() : '') +
    levels.join('') + relationships.join('') + cards.join('') + '</svg>';
}
