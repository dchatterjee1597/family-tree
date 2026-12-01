import { ancestorsOf, indexTree, siblingsOf } from './model.mjs';

export const CARD_WIDTH = 210;
export const CARD_HEIGHT = 80;
const PARTNER_GAP = 48;
const HOUSEHOLD_GAP = 68;
const COUSIN_GAP = 132;
const STAGGER = 36;
const MARGIN = 78;
const ROW_LABEL = 170;
export const CHANNEL = 28;

function generationGraph(tree) {
  const owner = new Map(tree.people.map(({ id }) => [id, { parent: id, offset: 0, size: 1 }]));
  function find(id) {
    const entry = owner.get(id);
    if (entry.parent === id) return { root: id, offset: 0 };
    const up = find(entry.parent);
    entry.parent = up.root;
    entry.offset += up.offset;
    return { root: entry.parent, offset: entry.offset };
  }
  function link(a, b, difference) {
    const left = find(a);
    const right = find(b);
    if (left.root === right.root) return right.offset - left.offset === difference;
    const l = owner.get(left.root);
    const r = owner.get(right.root);
    const delta = difference + left.offset - right.offset;
    if (l.size < r.size) {
      l.parent = right.root;
      l.offset = -delta;
      r.size += l.size;
    } else {
      r.parent = left.root;
      r.offset = delta;
      l.size += r.size;
    }
    return true;
  }

  const conflicts = new Set();
  for (const family of tree.families) {
    for (const child of family.children) {
      if (!link(family.parents[0], child, -1)) conflicts.add(family.id + ':' + child);
    }
  }
  for (const family of tree.families) {
    const [first, spouse] = family.parents;
    if (spouse && !link(first, spouse, 0)) conflicts.add(family.id);
  }
  for (const pair of tree.siblingLinks) {
    if (!link(...pair, 0)) conflicts.add(pair.join(':'));
  }
  const minimum = new Map();
  for (const { id } of tree.people) {
    const { root, offset } = find(id);
    minimum.set(root, Math.min(minimum.get(root) ?? Infinity, offset));
  }
  const home = tree.homeId ? find(tree.homeId) : null;
  const levels = new Map(tree.people.map(({ id }) => {
    const { root, offset } = find(id);
    return [id, offset - (root === home?.root ? home.offset : minimum.get(root))];
  }));
  return { levels, conflicts };
}

function familyNeighbours(id, index) {
  return [...(index.origin.get(id)?.parents || []), ...index.unions.get(id).flatMap(family => family.children)];
}

function rowGroups(ids, index) {
  const members = new Set(ids);
  const seen = new Set();
  const groups = [];
  for (const id of ids) {
    if (seen.has(id)) continue;
    const group = [id];
    const spouses = person => index.unions.get(person)
      .flatMap(family => family.parents.filter(other => other !== person && members.has(other)));
    seen.add(id);
    // Extend both ends before branching, so serial marriages share short connectors.
    for (const side of ['push', 'unshift']) {
      let endpoint = id;
      for (;;) {
        const next = spouses(endpoint).find(person => !seen.has(person));
        if (!next) break;
        seen.add(next);
        group[side](next);
        endpoint = next;
      }
    }
    for (const member of group) {
      for (const other of spouses(member)) {
        if (seen.has(other)) continue;
        seen.add(other);
        group.push(other);
      }
    }
    groups.push(group);
  }
  return groups;
}

function orderRows(rows, index) {
  const rank = new Map();
  function rankRow(row) {
    row.ids.forEach((id, position) => rank.set(id, (position + 0.5) / row.ids.length));
  }
  for (const row of rows) rankRow(row);
  for (const order of [rows, [...rows].reverse(), rows]) {
    for (const row of order) {
      const groups = rowGroups(row.ids, index).map((ids, order) => {
        const neighbours = ids.flatMap(id => familyNeighbours(id, index)).filter(id => rank.has(id));
        const inputs = neighbours.length ? neighbours : ids;
        const score = inputs.reduce((sum, id) => sum + rank.get(id), 0) / inputs.length;
        return { ids, score, order };
      });
      row.ids = groups.sort((a, b) => a.score - b.score || a.order - b.order).flatMap(group => group.ids);
      rankRow(row);
    }
  }
}

function allocate(lanes, left, right) {
  let lane = lanes.findIndex(segments => segments.every(([a, b]) => right + CHANNEL <= a || left - CHANNEL >= b));
  if (lane < 0) {
    lane = lanes.length;
    lanes.push([]);
  }
  lanes[lane].push([left, right]);
  return lane;
}

// On a card or a long marriage connector, prefer the midpoint, then the
// nearest free attachment. In a saturated span use the widest available gap.
function attachmentX(left, right, preferred, occupied) {
  const nearby = occupied.filter(x => x > left - CHANNEL && x < right + CHANNEL).sort((a,b) => a-b);
  if (!nearby.length) return preferred;
  const candidates = [preferred, left, right];
  for (const [i,x] of nearby.entries()) {
    candidates.push(x - CHANNEL, x + CHANNEL);
    if (i) candidates.push((nearby[i-1] + x) / 2);
  }
  let best = preferred, bestGap = -1;
  for (const x of candidates) {
    if (x < left || x > right) continue;
    const gap = Math.min(CHANNEL, ...nearby.map(other => Math.abs(x-other)));
    if (gap > bestGap || (gap === bestGap && Math.abs(x-preferred) < Math.abs(best-preferred))) {
      best = x;
      bestGap = gap;
    }
  }
  return best;
}

// The projected tree is used only for display. When the shared parent isn't
// visible, draw a sibling edge so that the trace still has a continuous path.
export function relationshipTraceTree(tree, path, includeRelatives = false) {
  const index = indexTree(tree);
  const visible = new Set(path.map(step => step.id));
  const siblingPairs = new Map();
  function addSibling(a, b) {
    siblingPairs.set([a,b].sort().join(':'), [a,b]);
  }
  for (let i = 1; i < path.length; i++) {
    if (path[i].relation === 'sibling') addSibling(path[i-1].id, path[i].id);
  }
  if (includeRelatives) {
    for (const {id} of path.slice(1,-1)) {
      for (const sibling of siblingsOf(tree,id,index)) {
        visible.add(sibling);
        addSibling(id,sibling);
      }
      for (const family of index.unions.get(id)) for (const parent of family.parents) visible.add(parent);
    }
  }
  for (const [a,b] of tree.siblingLinks) if (visible.has(a) && visible.has(b)) addSibling(a,b);
  const families = tree.families.map(family => ({
    ...family, parents: family.parents.filter(id => visible.has(id)), children: family.children.filter(id => visible.has(id)),
  })).filter(family => family.parents.length === 2 || (family.parents.length && family.children.length));
  const siblingLinks = [...siblingPairs.values()].filter(([a,b]) => {
    const otherParents = index.origin.get(b)?.parents || [];
    return !index.origin.get(a)?.parents.some(id => visible.has(id) && otherParents.includes(id));
  });
  return { ...tree, people: tree.people.filter(p => visible.has(p.id)), families, siblingLinks };
}

export function maleLineView(tree, ancestor) {
  const index = indexTree(tree);
  const line = new Set([ancestor]);
  const daughters = new Set();
  const families = new Set();
  for (const parent of line) {
    for (const family of index.unions.get(parent)) {
      families.add(family);
      for (const child of family.children) {
        const gender = index.people.get(child).gender;
        if (gender === 'male') line.add(child);
        if (gender === 'female') daughters.add(child);
      }
    }
  }
  const visible = new Set([...line, ...daughters]);
  const connections = [];
  for (const family of tree.families.filter(f => families.has(f))) {
    const parents = family.parents.filter(id => !daughters.has(id));
    for (const parent of parents) visible.add(parent);
    const children = family.children.filter(id => line.has(id) || daughters.has(id));
    if (parents.length === 2 || children.length) connections.push({ ...family, parents, children });
  }
  return {
    line, daughters,
    tree: { ...tree, homeId: ancestor, people: tree.people.filter(p => visible.has(p.id)), families: connections, siblingLinks: [] },
  };
}

export function focusLineage(tree, id) {
  const index = indexTree(tree);
  const ancestors = ancestorsOf(tree, id, index);
  const descendants = new Set([id]);
  for (const person of descendants) {
    for (const family of index.unions.get(person)) for (const child of family.children) descendants.add(child);
  }
  const line = new Set([...ancestors, ...descendants]);
  const siblings = new Set(siblingsOf(tree,id,index));
  const sharedParents = new Set(index.origin.get(id)?.parents);
  const highlighted = new Set([...line, ...siblings]);
  const visible = new Set(highlighted);
  const families = [];
  function highlightParentChild(parent, child) {
    return (ancestors.has(parent) && ancestors.has(child)) || (descendants.has(parent) && descendants.has(child)) ||
      (sharedParents.has(parent) && siblings.has(child));
  }
  for (const family of tree.families) {
    if (!family.parents.some(parent => highlighted.has(parent))) continue;
    for (const parent of family.parents) visible.add(parent);
    const children = family.children.filter(child => family.parents.some(parent => highlightParentChild(parent, child)));
    if (family.parents.length === 2 || children.length) families.push({ ...family, children });
  }
  const siblingLinks = tree.siblingLinks.filter(pair => {
    if (!pair.includes(id)) return false;
    const other = pair.find(person => person !== id);
    return !index.origin.get(other)?.parents.some(parent => sharedParents.has(parent));
  });
  return { root: id, line, siblings, highlighted, visible, highlightParentChild, tree: {
    ...tree, people: tree.people.filter(p => visible.has(p.id)), families, siblingLinks,
  } };
}

// Keep partners together, then collect sibling households in their sibling order.
function householdClusters(tree, row, index) {
  const units = rowGroups(row.ids, index);
  const owners = new Map(units.flatMap(unit => unit.map(id => [id, unit])));
  const neighbours = new Map(units.map(unit => [unit, new Set()]));
  const preceding = new Map(units.map(unit => [unit, new Set()]));
  function joinSiblings(ids) {
    const visible = ids.filter(id => owners.has(id));
    if (visible.length < 2) return;
    const first = owners.get(visible[0]);
    for (const id of visible) {
      const unit = owners.get(id);
      neighbours.get(first).add(unit);
      neighbours.get(unit).add(first);
    }
    visible.sort((a,b) => (index.people.get(a).seniority ?? Infinity) - (index.people.get(b).seniority ?? Infinity));
    let previous = [], equal = [], previousRank = null;
    for (const id of visible) {
      const rank = index.people.get(id).seniority ?? Infinity;
      if (rank !== previousRank) {
        previous = equal;
        equal = [];
        previousRank = rank;
      }
      const unit = owners.get(id);
      for (const before of previous) if (before !== unit) preceding.get(unit).add(before);
      equal.push(unit);
    }
  }
  for (const f of tree.families) joinSiblings(f.children);
  const explicit = new Map();
  for (const [a,b] of tree.siblingLinks) {
    if (!explicit.has(a)) explicit.set(a,[]);
    if (!explicit.has(b)) explicit.set(b,[]);
    explicit.get(a).push(b);
    explicit.get(b).push(a);
  }
  for (const id of explicit.keys()) {
    const chain = new Set([id]);
    for (const member of chain) {
      for (const sibling of explicit.get(member) || []) chain.add(sibling);
      explicit.delete(member);
    }
    joinSiblings([...chain]);
  }
  const seen = new Set(), clusters = [];
  for (const unit of units) {
    if (seen.has(unit)) continue;
    const cluster = new Set([unit]);
    for (const member of cluster) {
      seen.add(member);
      for (const next of neighbours.get(member)) cluster.add(next);
    }
    const ordered = [];
    const remaining = new Set(cluster);
    for (const member of cluster) {
      // Preserve the crossing-reducing layout order when ranks tie. Conflicting
      // preferences across married households fall back to that order as well.
      const next = [...remaining].find(unit => [...preceding.get(unit)].every(before => !remaining.has(before)))
        || remaining.values().next().value;
      ordered.push(next);
      remaining.delete(next);
    }
    clusters.push(ordered);
  }
  return clusters;
}

// Project desired block positions onto the nearest positions that preserve the
// order and minimum gaps. Pool adjacent blocks whose desired positions overlap.
function alignBlocks(blocks) {
  let base = 0;
  const pools = [];
  for (const [i,block] of blocks.entries()) {
    base += block.gap;
    block.base = base;
    base += block.width;
    if (block.target === null) continue;
    const pool = { first: i, last: i, total: block.target - block.base, count: 1 };
    while (pools.length && pools.at(-1).total / pools.at(-1).count > pool.total / pool.count) {
      const prev = pools.pop();
      pool.first = prev.first;
      pool.total += prev.total;
      pool.count += prev.count;
    }
    pools.push(pool);
  }
  // A household with no visible children has no preferred position. Pack it
  // against the nearest anchored household, sharing any necessary space
  // evenly when there are expanded branches on both sides.
  let start = 0;
  let previousShift = pools.length ? pools[0].total / pools[0].count : 0;
  for (const pool of pools) {
    const shift = pool.total / pool.count;
    for (let i = start; i < pool.first; i++) {
      const fraction = (i - start + 1) / (pool.first - start + 1);
      blocks[i].x = blocks[i].base + previousShift + fraction * (shift - previousShift);
    }
    for (let i = pool.first; i <= pool.last; i++) blocks[i].x = blocks[i].base + shift;
    start = pool.last + 1;
    previousShift = shift;
  }
  for (let i = start; i < blocks.length; i++) blocks[i].x = blocks[i].base + previousShift;
}

function placeHouseholds(rows, tree, index, highlighted) {
  const nodes = new Map();
  for (const row of rows) {
    const clusters = householdClusters(tree, row, index).map(units => {
      const parents = units.flat().flatMap(id => index.origin.get(id)?.parents || []).map(id => nodes.get(id)).filter(Boolean);
      const rank = parents.length ? parents.reduce((sum,p) => sum + p.column, 0) / parents.length : Infinity;
      return { units, rank, households: [] };
    }).sort((a,b) => a.rank - b.rank);
    row.clusters = clusters;
    row.ids = [];
    let cursor = 0, largeGroups = 0;
    for (const cluster of clusters) {
      const offset = cluster.units.length >= 4 ? (largeGroups++ % 2) * STAGGER : 0;
      for (const unit of cluster.units) {
        // In Focus, orient partners within their household before routing any connectors.
        if (highlighted && unit.length > 1) {
          unit.sort((a,b) => Number(highlighted.has(b)) - Number(highlighted.has(a)));
        }
        const gap = !row.ids.length ? 0 : cluster.households.length ? HOUSEHOLD_GAP : COUSIN_GAP;
        cursor += gap;
        const members = unit.map((id,i) => {
          const node = { id, row, column: row.ids.length, offset, x: cursor + i * (CARD_WIDTH + PARTNER_GAP) };
          row.ids.push(id);
          nodes.set(id,node);
          return node;
        });
        const width = members.at(-1).x + CARD_WIDTH - cursor;
        cluster.households.push({ members, width, x: cursor, gap });
        cursor += width;
      }
    }
  }

  // Work upwards first so a prolific branch gets enough space for its children.
  for (const row of [...rows].reverse()) {
    const units = row.clusters.flatMap(cluster => cluster.households);
    for (const unit of units) {
      const families = new Set(unit.members.flatMap(node => index.unions.get(node.id)));
      const targets = [];
      for (const family of families) {
        const kids = family.children.map(id => nodes.get(id)).filter(n => n?.row.level === row.level - 1);
        if (!kids.length) continue;
        const parents = unit.members.filter(n => family.parents.includes(n.id));
        const junction = (parents[0].x + parents.at(-1).x + CARD_WIDTH) / 2;
        const xs = kids.map(n => n.x + CARD_WIDTH / 2);
        targets.push((Math.min(...xs) + Math.max(...xs)) / 2 - (junction - unit.x));
      }
      unit.target = targets.length ? targets.reduce((a,b) => a+b,0) / targets.length : null;
    }
    alignBlocks(units);
    for (const unit of units) unit.members.forEach((node,i) => { node.x = unit.x + i * (CARD_WIDTH + PARTNER_GAP); });
  }

  // Translate each sibling group intact towards its visible parents. Cousins
  // keep independent space and married siblings retain their adjacent spouses.
  for (const row of rows) {
    for (const cluster of row.clusters) {
      const members = cluster.households.flatMap(unit => unit.members);
      cluster.start = members[0].x;
      cluster.width = members.at(-1).x + CARD_WIDTH - cluster.start;
      cluster.gap = cluster.households[0].gap;
      const byFamily = new Map();
      for (const member of members) {
        const origin = index.origin.get(member.id);
        if (!origin) continue;
        if (!byFamily.has(origin)) byFamily.set(origin, []);
        byFamily.get(origin).push(member.x);
      }
      const targets = [];
      for (const [family,xs] of byFamily) {
        const parents = family.parents.map(id => nodes.get(id)).filter(n => n?.row.level === row.level + 1);
        if (!parents.length) continue;
        const midpoint = parents.reduce((sum,n) => sum+n.x,0) / parents.length;
        targets.push(cluster.start + midpoint - (Math.min(...xs) + Math.max(...xs)) / 2);
      }
      cluster.target = targets.length ? targets.reduce((a,b) => a+b,0) / targets.length : cluster.start;
    }
    alignBlocks(row.clusters);
    for (const cluster of row.clusters) {
      for (const unit of cluster.households) for (const node of unit.members) node.x += cluster.x - cluster.start;
    }
  }
  return nodes;
}

export function layoutTree(tree, show = null, connections = tree, highlighted = null) {
  const { levels, conflicts } = generationGraph(tree);
  const index = indexTree(connections);
  const byLevel = new Map();
  for (const person of tree.people) {
    if (show && !show.has(person.id)) continue;
    const level = levels.get(person.id);
    if (!byLevel.has(level)) byLevel.set(level, { level, ids: [], marriages: [], descendants: [], siblings: [],
      marriageLanes: [], descendantLanes: [], routes: [] });
    byLevel.get(level).ids.push(person.id);
  }
  const rows = [...byLevel.values()].sort((a,b) => b.level - a.level);
  orderRows(rows, index);
  const nodes = placeHouseholds(rows, connections, index, highlighted);
  const placed = [...nodes.values()];
  const minX = placed.length ? Math.min(...placed.map(n => n.x)) : 0;
  for (const node of placed) node.x += ROW_LABEL + MARGIN - minX;
  let width = Math.max(800, ...placed.map(n => n.x + CARD_WIDTH + MARGIN));

  const exceptional = [];
  const routedPairs = new Set();
  for (const family of connections.families) {
    const parents = family.parents.map(id => nodes.get(id)).filter(Boolean);
    if (!parents.length) continue;
    const [left, right] = parents.sort((a, b) => a.x - b.x);
    const row = left.row;
    const pair = right && [left.id,right.id].sort().join(':');
    const adjacent = right && row === right.row && right.column === left.column + 1 && !routedPairs.has(pair);
    if (right) routedPairs.add(pair);
    const spread = right && row === right.row && !adjacent;
    const x = right && adjacent ? (left.x + CARD_WIDTH + right.x) / 2
      : right && spread ? (left.x + right.x + CARD_WIDTH) / 2 : left.x + CARD_WIDTH / 2;
    const route = { family, parents, left, right, x, adjacent, lane: null, groups: [] };
    row.routes.push(route);
    if (adjacent) row.marriages.push(route);
    if (spread) {
      route.lane = allocate(row.marriageLanes, left.x + CARD_WIDTH / 2, right.x + CARD_WIDTH / 2);
      row.marriages.push(route);
    }
    if (right && row !== right.row) exceptional.push({ from: left, to: right, type: 'marriage', family, route });
    for (const id of family.children) {
      const child = nodes.get(id);
      if (!child) continue;
      if (row.level !== child.row.level + 1) {
        exceptional.push({ from: left, to: child, type: 'parent', family, route });
        continue;
      }
      route.groups.push(child);
    }
    if (route.groups.length) row.descendants.push(route);
  }

  for (const [a, b] of connections.siblingLinks) {
    const left = nodes.get(a);
    const right = nodes.get(b);
    if (!left || !right) continue;
    if (left.row !== right.row) {
      exceptional.push({ from: left, to: right, type: 'sibling' });
      continue;
    }
    const lane = allocate(left.row.marriageLanes, Math.min(left.x, right.x) + CARD_WIDTH / 2,
      Math.max(left.x, right.x) + CARD_WIDTH / 2);
    left.row.siblings.push({ left, right, lane });
  }

  // Inconsistent generations in imported trees use separate outside tracks.
  const outsideLanes = [];
  const outsideStart = width - MARGIN / 2;
  for (const edge of exceptional) {
    const a = edge.from.row.level * CHANNEL, b = edge.to.row.level * CHANNEL;
    edge.outside = outsideStart + CHANNEL * allocate(outsideLanes, Math.min(a,b), Math.max(a,b));
    edge.fromLane = allocate(edge.from.row.marriageLanes, edge.from.x + CARD_WIDTH/2, edge.outside);
    edge.toLane = allocate(edge.to.row.marriageLanes, edge.to.x + CARD_WIDTH/2, edge.outside);
    if (edge.type === 'marriage') {
      edge.route.x = edge.outside;
      edge.route.lane = edge.fromLane;
    }
  }
  width += CHANNEL * outsideLanes.length;
  let y = 67;
  for (const row of rows) {
    const movable = route => route.lane !== null && route.right?.row === row;
    const stems = row.descendants.filter(route => !movable(route)).map(route => route.x);
    for (const route of row.descendants.filter(movable)) {
      route.x = attachmentX(route.left.x + CARD_WIDTH/2 + CHANNEL,
        route.right.x + CARD_WIDTH/2 - CHANNEL, route.x, stems);
      stems.push(route.x);
    }
    for (const route of row.descendants) {
      for (const child of route.groups) {
        const centre = child.x + CARD_WIDTH / 2;
        child.entryX = attachmentX(child.x + 18, child.x + CARD_WIDTH - 18, centre, stems.filter(x => x !== route.x));
      }
      const xs = [route.x, ...route.groups.map(child => child.entryX)];
      route.childLane = allocate(row.descendantLanes, Math.min(...xs), Math.max(...xs));
    }
    row.y = y;
    for (const id of row.ids) nodes.get(id).y = y + nodes.get(id).offset;
    const bottom = Math.max(...row.ids.map(id => nodes.get(id).y)) + CARD_HEIGHT;
    row.marriageY = bottom + 18;
    row.childY = bottom + 43 + row.marriageLanes.length * CHANNEL;
    y = row.childY + Math.max(1, row.descendantLanes.length) * CHANNEL + 38;
  }
  return { width, height: Math.max(520, y - 38), rows, nodes, conflicts, exceptional };
}
