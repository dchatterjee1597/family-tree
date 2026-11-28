import { indexTree, siblingsOf } from './model.mjs';

export const CARD_WIDTH = 210;
export const CARD_HEIGHT = 80;
const PITCH = 254;
const MARGIN = 78;
const ROW_LABEL = 170;
const CHANNEL = 15;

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
  let lane = lanes.findIndex(segments => segments.every(([a, b]) => right + 12 < a || left - 12 > b));
  if (lane < 0) {
    lane = lanes.length;
    lanes.push([]);
  }
  lanes[lane].push([left, right]);
  return lane;
}

export function branchMembers(tree, id, limit = Infinity) {
  const index = indexTree(tree);
  const show = new Set([id]);
  function walk(next, depthLimit = limit) {
    const depths = new Map([[id, 0]]);
    const queue = [id];
    for (const person of queue) {
      const depth = depths.get(person);
      if (depth >= depthLimit) continue;
      for (const relative of next(person)) {
        if (depths.has(relative)) continue;
        depths.set(relative, depth + 1);
        queue.push(relative);
        show.add(relative);
      }
    }
  }
  walk(person => index.origin.get(person)?.parents || []);
  walk(person => index.unions.get(person).flatMap(family => family.children));
  for (const sibling of siblingsOf(tree, id, index)) show.add(sibling);
  for (const person of [...show]) {
    for (const family of index.unions.get(person)) {
      for (const parent of family.parents) show.add(parent);
    }
  }
  return show;
}

export function layoutTree(tree, show = null) {
  const index = indexTree(tree);
  const { levels, conflicts } = generationGraph(tree);
  const byLevel = new Map();
  for (const person of tree.people) {
    if (show && !show.has(person.id)) continue;
    const level = levels.get(person.id);
    if (!byLevel.has(level)) byLevel.set(level, { level, ids: [], marriages: [], descendants: [], siblings: [],
      marriageLanes: [], descendantLanes: [], routes: [] });
    byLevel.get(level).ids.push(person.id);
  }
  const rows = [...byLevel.values()].sort((a, b) => b.level - a.level);
  orderRows(rows, index);
  const columns = Math.max(1, ...rows.map(row => row.ids.length));
  const width = Math.max(800, ROW_LABEL + 2 * MARGIN + CARD_WIDTH + (columns - 1) * PITCH);
  const nodes = new Map();
  for (const row of rows) {
    const span = CARD_WIDTH + (row.ids.length - 1) * PITCH;
    const first = ROW_LABEL + (width - ROW_LABEL - span) / 2;
    row.ids.forEach((id, column) => nodes.set(id, { id, row, column, x: first + column * PITCH }));
  }

  const exceptional = [];
  for (const family of tree.families) {
    const parents = family.parents.map(id => nodes.get(id)).filter(Boolean);
    if (!parents.length) continue;
    const [left, right] = parents.sort((a, b) => a.x - b.x);
    const row = left.row;
    const adjacent = right && row === right.row && right.column === left.column + 1;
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
    if (right && row !== right.row) exceptional.push({ from: left, to: right, type: 'marriage', family });
    for (const id of family.children) {
      const child = nodes.get(id);
      if (!child) continue;
      if (row.level !== child.row.level + 1) {
        exceptional.push({ from: left, to: child, type: 'parent', family });
        continue;
      }
      route.groups.push(child);
    }
    if (route.groups.length) {
      const xs = [x, ...route.groups.map(child => child.x + CARD_WIDTH / 2)];
      route.childLane = allocate(row.descendantLanes, Math.min(...xs), Math.max(...xs));
      row.descendants.push(route);
    }
  }

  for (const [a, b] of tree.siblingLinks) {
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

  let y = 67;
  for (const row of rows) {
    row.y = y;
    const bottom = y + CARD_HEIGHT;
    row.marriageY = bottom + 18;
    row.childY = bottom + 43 + row.marriageLanes.length * CHANNEL;
    y = row.childY + Math.max(1, row.descendantLanes.length) * CHANNEL + 38;
  }
  return { width, height: Math.max(520, y - 38), rows, nodes, conflicts, exceptional };
}
