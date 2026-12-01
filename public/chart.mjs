import { CARD_WIDTH, CARD_HEIGHT, CHANNEL } from './layout.mjs';
import { genderLabels, indexTree, marriageNumbers, marriageStatus } from './model.mjs';

const chartStyle = `
  text { font-family: "Segoe UI", Arial, sans-serif; }
  .gene-label { fill: #63746f; font-size: 11px; font-weight: 700; letter-spacing: 1.3px; }
  .gene-count { fill: #6a7a75; font-size: 11px; }
  .legend-text { fill: #435d52; font-size: 12px; }
  .gene-line { stroke: #dce6e1; stroke-dasharray: 3 6; }
  .marriage-edge { stroke: #926042; }
  .marriage-edge.ended { stroke-dasharray: 7 4; }
  .marriage-edge.unknown { stroke-dasharray: 2 3; }
  .marriage-control { cursor: pointer; }
  .parent-edge { stroke: #577f76; }
  .sibling-edge { stroke: #68778f; stroke-dasharray: 4 5; }
  .edge { fill: none; stroke-width: 1.7; stroke-linejoin: round; stroke-linecap: round; }
  .exceptional { stroke-dasharray: 3 6; }
  .marriage-junction { stroke: #926042; fill: #fffaf3; stroke-width: 1.6; }
  .family-dot { fill: #577f76; stroke: #f8fbf9; stroke-width: 1.4; }
  .person { --node-fill: #fff; --node-stroke: #d4e0da; }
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
  .trace-dark { --trace-ink: #ffdc70; --trace-rim: #211c14; }
  .trace-light { --trace-ink: #a44900; --trace-rim: #fff; }
  .person.unrelated { opacity: .68; }
  .living-only .person.deceased, .living-only .person.unknown { filter: grayscale(1) opacity(.76); }
  .trace-context { opacity: .48; }
  .trace-route { fill: none; stroke: var(--trace-ink); stroke-width: 6; stroke-linecap: round; stroke-linejoin: round; }
  .trace-underlay { stroke: var(--trace-rim); stroke-width: 10; }
  .tree-chart .person.path-person .card { stroke: var(--trace-ink); stroke-width: 4.5; }
  .trace-endpoint { fill: none; stroke: var(--trace-ink); stroke-width: 2.5; }
`;

export const fullName = person => [person.name || person.nicknames[0], person.surname].filter(Boolean).join(' ');
const escape = value => String(value).replace(/[&<>"']/g, char =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[char]);
const graphemes = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
const short = (text, max) => {
  const chars = [...graphemes.segment(text)];
  return chars.length > max ? chars.slice(0, max - 1).map(part => part.segment).join('') + '…' : text;
};
const middle = node => node.x + CARD_WIDTH / 2;
const bottom = node => node.y + CARD_HEIGHT;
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

function junctionY(route) {
  if (route.adjacent) return route.left.y + 48;
  return route.lane === null ? bottom(route.left) : route.left.row.marriageY + route.lane * CHANNEL;
}

function marriageArm(route, parent) {
  const y = junctionY(route);
  if (route.adjacent) {
    const edge = parent === route.left ? parent.x + CARD_WIDTH : parent.x;
    return 'M ' + edge + ' ' + y + ' H ' + route.x;
  }
  return 'M ' + middle(parent) + ' ' + bottom(parent) + ' V ' + y + ' H ' + route.x;
}

function descendantPoints(route) {
  const { x, left, groups, childLane } = route;
  const y = left.row.childY + childLane * CHANNEL;
  const start = junctionY(route);
  const childXs = groups.map(child => child.entryX);
  const leftX = Math.min(x, ...childXs);
  const rightX = Math.max(x, ...childXs);
  let d = 'M ' + x + ' ' + start + ' V ' + y + ' M ' + leftX + ' ' + y + ' H ' + rightX;
  for (const child of groups) d += ' M ' + child.entryX + ' ' + y + ' V ' + child.y;
  return d;
}

function siblingPoints(route) {
  const { left, right, lane } = route;
  const y = left.row.marriageY + lane * CHANNEL;
  return 'M ' + middle(left) + ' ' + bottom(left) + ' V ' + y + ' H ' + middle(right) + ' V ' + bottom(right);
}

function parentChildPoints(route, parent, child) {
  const busY = route.left.row.childY + route.childLane * CHANNEL;
  const arm = route.parents.length === 2 && route.left.row === route.right.row ? marriageArm(route, parent) + ' ' : '';
  return arm + 'M ' + route.x + ' ' + junctionY(route) + ' V ' + busY + ' H ' + child.entryX + ' V ' + child.y;
}

const pairKey = (a, b) => a < b ? a + ':' + b : b + ':' + a;

function tracePoints(path, layout, directLinks) {
  const origins = new Map();
  for (const row of layout.rows) for (const route of row.descendants) {
    for (const child of route.groups) origins.set(child.id, route);
  }
  const parts = [];
  for (let i = 1; i < path.length; i++) {
    const a = layout.nodes.get(path[i-1].id), b = layout.nodes.get(path[i].id);
    const relation = path[i].relation;
    const direct = directLinks.get(relation + ':' + pairKey(a.id,b.id));
    if (direct) { parts.push(direct); continue; }
    if (relation === 'child' || relation === 'parent') {
      const [parent, child] = relation === 'child' ? [a,b] : [b,a];
      const route = origins.get(child.id);
      if (route) parts.push(parentChildPoints(route,parent,child));
    } else if (relation === 'sibling') {
      const left = origins.get(a.id), right = origins.get(b.id);
      if (!left || !right) continue;
      if (left === right) {
        const y = left.left.row.childY + left.childLane * CHANNEL;
        parts.push('M ' + a.entryX + ' ' + a.y + ' V ' + y + ' H ' + b.entryX + ' V ' + b.y);
      } else {
        const parent = left.parents.find(p => right.parents.includes(p));
        if (parent) parts.push(parentChildPoints(left,parent,a), parentChildPoints(right,parent,b));
      }
    }
  }
  return parts.join(' ');
}

function personCard(person, node, home, selected, pathIds, maleView, endpoint) {
  const name = fullName(person);
  if (maleView?.daughters.has(person.id)) {
    return '<g class="line-daughter" role="img" aria-label="' + escape(name) +
      '" transform="translate(' + node.x + ' ' + node.y + ')"><title>' + escape(name) +
      '</title><rect width="210" height="80" rx="10"/><svg x="12" y="28" width="186" height="24" overflow="hidden">' +
      '<text x="0" y="17">' + escape(short(name, 26)) + '</text></svg></g>';
  }
  const nickname = person.nicknames[person.name ? 0 : 1];
  const gender = genderLabels[person.gender];
  const display = person.name || person.nicknames[0];
  const initials = [display, person.surname || display.split(/\s+/)[1]].filter(Boolean)
    .map(part => graphemes.segment(part).containing(0).segment).join('').toLocaleUpperCase();
  const status = { living: '●  Living', deceased: '†  Deceased', unknown: '○  Unknown status' }[person.status];
  const date = person.born && person.died ? person.born + ' – ' + person.died
    : person.born ? 'b. ' + person.born : person.died ? 'd. ' + person.died : '';
  const classes = ['person', person.status, gender ? 'gender-' + person.gender : '', home ? 'home' : '', selected ? 'selected' : '',
    maleView?.line.has(person.id) ? 'line-member' : '',
    pathIds ? pathIds.has(person.id) ? 'path-person' : 'unrelated' : ''].filter(Boolean).join(' ');
  const x = node.x;
  const y = node.y;
  const details = [name, ...(nickname ? ['Nicknames ' + person.nicknames.join(', ')] : []), gender, status.slice(3)].filter(Boolean);
  const accessible = escape([...details, home ? 'starting person' : ''].filter(Boolean).join(', '));
  const tooltip = escape([...details, date].filter(Boolean).join(' · '));
  const nameY = nickname ? 8 : 12;
  const dateY = nickname ? 55 : 45;
  const statusY = nickname ? 70 : 62;
  return '<g class="' + classes + '" data-person="' + person.id + '" tabindex="0" role="button" aria-label="' + accessible +
    '" transform="translate(' + x + ' ' + y + ')"><title>' + tooltip +
    '</title>' + (endpoint ? '<rect class="trace-endpoint" x="-6" y="-6" width="222" height="92" rx="15"/>' : '') +
    '<rect class="card-shadow" x="0" y="3" width="210" height="80" rx="10"/>' +
    '<rect class="card" width="210" height="80" rx="10"/><circle class="monogram-bg" cx="31" cy="38" r="19"/>' +
    (person.photo ? '<image x="10" y="17" width="42" height="42" href="' + escape(person.photo) + '"/>' :
      '<text class="monogram" x="31" y="38">' + escape(initials) + '</text>') +
    (gender ? '<text class="gender-marker" x="31" y="71">' + gender[0] + '</text>' : '') +
    '<svg x="60" y="' + nameY + '" width="143" height="20" overflow="hidden"><text class="person-name" x="0" y="14">' + escape(short(name, 20)) + '</text></svg>' +
    (nickname ? '<svg x="60" y="27" width="143" height="15" overflow="hidden"><text class="person-nickname" x="0" y="11">' + escape(short(nickname, 24)) + '</text></svg>' : '') +
    (date ? '<text class="person-date" x="60" y="' + dateY + '">' + escape(short(date, 26)) + '</text>' : '') +
    '<text class="person-status" x="60" y="' + statusY + '">' + status + '</text>' +
    (home ? '<rect class="starting-bg" x="156" y="' + (statusY - 11) + '" width="44" height="15" rx="6"/>' +
      '<text class="starting-text" x="178" y="' + statusY + '">START</text>' : '') + '</g>';
}

function maleLineStyle(dark) {
  return '.person.line-member .card { stroke:' + (dark ? '#74efd1' : '#176650') + '; stroke-width:2.6 }' +
    '.line-daughter rect { fill:' + (dark ? '#292b2f' : '#eeeeef') + '; stroke:' + (dark ? '#565960' : '#a5a7ac') + ' }' +
    '.line-daughter text { font-size:14px; fill:' + (dark ? '#b5b7bc' : '#54575e') + ' }';
}

function exportLegend(maleView, focusView) {
  if (focusView) return '<text class="legend-text" x="38" y="34">Focus · Gold outlines mark the direct line and siblings · Spouse-only cards are muted</text>';
  if (maleView) return '<text class="legend-text" x="38" y="34">Male line · Outlined cards follow the direct line · Grey cards show daughters by name only</text>';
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

export function traceReadout(tree, path) {
  const names = new Map(tree.people.map(p => [p.id, fullName(p)]));
  return path.map(({id, relation}, i) => (i ? ' → ' + relation + ' → ' : '') + names.get(id)).join('');
}

// Screen layout reserves room for panning. Fit exports to the legend, cards and routed lines.
export function exportLayout(layout) {
  const nodes = [...layout.nodes.values()];
  const width = Math.max(780, ...nodes.map(n => n.x + CARD_WIDTH + 36),
    ...layout.exceptional.map(edge => edge.outside + 36));
  const bottom = Math.max(...nodes.map(n => n.y + CARD_HEIGHT),
    ...layout.rows.filter(row => row.marriageLanes.length).map(row => row.marriageY + (row.marriageLanes.length-1)*CHANNEL));
  return { ...layout, width, height: bottom + 30 };
}

export function withTraceCaption(layout, text) {
  if (!text) return layout;
  const margin = 38;
  const available = layout.width - 2 * margin;
  const context = globalThis.document?.createElement('canvas').getContext('2d');
  if (context) context.font = '16px "Segoe UI", Arial, sans-serif';
  const measure = value => context ? context.measureText(value).width : Array.from(value).length * 16;
  const lines = [];
  let line = '';
  for (const word of text.split(/\s+/u)) {
    const next = line ? line + ' ' + word : word;
    if (measure(next) <= available) { line = next; continue; }
    if (line) lines.push(line);
    line = '';
    for (const {segment} of graphemes.segment(word)) {
      if (line && measure(line + segment) > available) { lines.push(line); line = ''; }
      line += segment;
    }
  }
  if (line) lines.push(line);
  return { ...layout, caption: { top: layout.height, lines }, height: layout.height + 62 + lines.length * 24 };
}

export function buildChart(tree, layout, options = {}) {
  const { selected, path = [], standalone = false } = options;
  const { width, height, rows, nodes, exceptional } = layout;
  const pathIds = path.length ? new Set(path.map(step => step.id)) : null;
  const focus = options.highlightDirectRelations ? options.focusView : null;
  const highlighted = focus?.highlighted || pathIds;
  const focusSegments = [];
  const directLinks = new Map();
  const dark = options.theme ? options.theme === 'dark' : !standalone;
  const scale = options.scale || 1;
  const levels = [];
  const relationships = [];
  const index = indexTree(options.fullTree || tree);
  const numbers = new Map();
  function marriageControl(family,x,y,points) {
    const status = marriageStatus(family);
    const label = status[0].toUpperCase() + status.slice(1);
    const interactive = !standalone && !options.maleView && !path.length;
    const spouses = family.parents.map(id => {
      if (!numbers.has(id)) numbers.set(id,marriageNumbers(index.unions.get(id),id));
      return fullName(index.people.get(id)) + ' #' + numbers.get(id).get(family.id);
    });
    const summary = escape('Marriage · ' + label + ' · ' + spouses.join(' & ') +
      (family.start || family.end ? ' · ' + [family.start || '?',family.end || '…'].join('–') : ''));
    const attrs = interactive ? ' class="marriage-control" role="button" tabindex="0" data-marriage="' + family.id + '" aria-label="' + summary + '"' : '';
    return '<g' + attrs + '><title>' + summary + '</title>' + line('marriage-edge '+status,points) +
      familyMark(x,y).replace('<title>Marriage</title>','') +
      '<rect x="' + (x-13) + '" y="' + (y-11) + '" width="26" height="22" fill="transparent"/>' +
      '<text class="gene-count" text-anchor="middle" x="' + x + '" y="' + (y-8) + '">' + label + '</text></g>';
  }
  for (const row of rows) {
    levels.push('<line class="gene-line" x1="174" x2="' + (width - 38) + '" y1="' + (row.y - 19) +
      '" y2="' + (row.y - 19) + '"/><text class="gene-label" x="37" y="' + (row.y + 30) + '">' +
      escape(generationName(row.level).toLocaleUpperCase()) + '</text><text class="gene-count" x="37" y="' +
      (row.y + 50) + '">' + row.ids.length + (row.ids.length === 1 ? ' person' : ' people') + '</text>');
    for (const route of row.descendants) {
      const points = descendantPoints(route);
      const y = row.childY + route.childLane * CHANNEL;
      const dots = route.groups.length > 1 ? route.groups.map(n => dot('family-dot',n.entryX,y,2.6)).join('') : '';
      relationships.push('<g><title>Parent and child links</title>' + line('parent-edge',points) + dots + '</g>');
      if (focus) {
        focusSegments.push(points);
        if (route.right && route.right.row === row) {
          for (const parent of route.parents) {
            if (route.groups.some(child => focus.highlightParentChild(parent.id,child.id))) focusSegments.push(marriageArm(route,parent));
          }
        }
      }
    }
    for (const route of row.marriages) {
      const points = marriageArm(route,route.left) + ' ' + marriageArm(route,route.right);
      relationships.push(marriageControl(route.family,route.x,junctionY(route),points));
      if (pathIds) directLinks.set('spouse:' + pairKey(route.left.id,route.right.id),points);
    }
    for (const route of row.siblings) {
      const points = siblingPoints(route);
      if (focus) focusSegments.push(points);
      relationships.push('<g><title>Sibling link</title>' + line('sibling-edge',points) + '</g>');
      if (pathIds) directLinks.set('sibling:' + pairKey(route.left.id,route.right.id),points);
    }
  }
  exceptional.forEach(({ from, to, type, outside, fromLane, toLane, family, route }) => {
    const edge = { marriage: 'marriage-edge', parent: 'parent-edge', sibling: 'sibling-edge' }[type];
    const fromY = from.row.marriageY + fromLane * CHANNEL;
    const toY = to.row.marriageY + toLane * CHANNEL;
    const start = type === 'parent' && route.right ? 'M ' + route.x + ' ' + junctionY(route) :
      'M ' + middle(from) + ' ' + bottom(from);
    const points = start + ' V ' + fromY + ' H ' + outside +
      ' V ' + toY + ' H ' + middle(to) + ' V ' + bottom(to);
    relationships.push(type === 'marriage' ? marriageControl(family,outside,fromY,points) :
      '<g><title>' + type + ' link across generation rows</title>' + line('exceptional ' + edge, points) + '</g>');
    if (focus && (type === 'sibling' || (type === 'parent' && focus.highlightParentChild(from.id,to.id)))) focusSegments.push(points);
    if (pathIds) {
      const key = pairKey(from.id,to.id);
      directLinks.set((type === 'marriage' ? 'spouse' : type) + ':' + key, points);
      if (type === 'parent') directLinks.set('child:' + key, points);
    }
  });
  const cards = tree.people.filter(person => nodes.has(person.id)).map(person =>
    personCard(person, nodes.get(person.id), tree.homeId === person.id, !standalone && selected === person.id, highlighted, options.maleView,
      person.id === focus?.root || person.id === path[0]?.id || person.id === path.at(-1)?.id));
  const points = pathIds ? tracePoints(path,layout,directLinks) : focusSegments.join(' ');
  const overlay = points ? '<g aria-hidden="true" pointer-events="none"><path class="trace-route trace-underlay" d="' +
    points + '"/><path class="trace-route" d="' + points + '"/></g>' : '';

  const caption = layout.caption;
  const captionSvg = caption ? '<g class="trace-caption" fill="' + (dark ? '#eef2f6' : '#24362f') +
    '"><text x="38" y="' + (caption.top + 20) + '" font-size="16" font-weight="700">Relationship trace</text>' +
    caption.lines.map((text,i) => '<text x="38" y="' + (caption.top + 48 + i*24) +
      '" font-size="16">' + escape(text) + '</text>').join('') + '</g>' : '';
  const themeClass = highlighted ? (dark ? ' trace-dark' : ' trace-light') : '';
  const statusClass = options.livingOnly ? ' living-only' : '';
  return '<svg xmlns="http://www.w3.org/2000/svg" class="tree-chart' + themeClass + statusClass + '" width="' + width * scale + '" height="' + height * scale +
    '" viewBox="0 0 ' + width + ' ' + height + '" aria-label="Family tree chart">' +
    '<style>' + chartStyle + (dark ? darkChart : '') + (options.maleView ? maleLineStyle(dark) : '') + '</style>' +
    (standalone ? '<title>Family Tree</title><rect width="100%" height="100%" fill="' + (dark ? '#17191d' : '#ffffff') + '"/>' + exportLegend(options.maleView,focus) : '') +
    levels.join('') + '<g' + (highlighted ? ' class="trace-context"' : '') + '>' + relationships.join('') +
    '</g>' + overlay + cards.join('') + captionSvg + '</svg>';
}

const darkChart = `
  .gene-label,.gene-count,.legend-text{fill:#bec6d2}
  .gene-line{stroke:#464d58}
  .marriage-edge,.marriage-junction{stroke:#ffc581}
  .parent-edge{stroke:#6ce1cd}
  .sibling-edge{stroke:#acafff}
  .family-dot{fill:#6ce1cd;stroke:#17191d}
  .person{--node-fill:#2b3038;--node-stroke:#717b89}
  .gender-male{--node-fill:#213953;--node-stroke:#79baff;--gender-ink:#a9d3ff}
  .gender-female{--node-fill:#482f43;--node-stroke:#ee98cf;--gender-ink:#ffc2ea}
  .person-name{fill:#fff}
  .person-date,.person-nickname,.person-status{fill:#d2d9e3}
  .home .card,.person.selected .card,.person:hover .card{stroke:#7bf2cf}
`;
