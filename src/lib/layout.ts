export interface SchoolInput {
  id: string;
  title: string;
  short?: string;
  kind: string;
  city: string;
  founded: number;
  closed?: number | null;
  status: 'active' | 'closed' | 'merged';
  mergedInto?: string | null;
  size: number;
  parents: string[];
  body: string;
  photo?: string | null;
}

export interface PersonInput {
  id: string;
  name: string;
  birth: number;
  death?: number | null;
  city: string;
  size: number;
  schools: string[];
  teacher?: string | null;
  rank?: string;
  awards: string[];
  body: string;
  photo?: string | null;
}

export interface SchoolNode {
  id: string;
  kind: 'school';
  x: number;
  y: number;
  w: number;
  h: number;
  title: string;
  short: string;
  titleLines: string[];
  status: string;
  city: string;
  founded: number;
  closed: number | null;
  size: number;
  level: number;
  people: string[];
}

export interface PersonNode {
  id: string;
  kind: 'person';
  x: number;
  y: number;
  size: number;
  title: string;
  nameLines: string[];
  years: string;
  city: string;
  level: number;
  school: string | null;
}

export type TreeNode = SchoolNode | PersonNode;

export interface Edge {
  from: string;
  to: string;
  type: 'fan' | 'lineage' | 'teacher' | 'merge';
}

export interface Level {
  year: number;
  label: string;
  y: number;
  count: number;
}

const CLUSTER_W = 660;
const CLUSTER_GAP = 40;
const CITY_GAP = 170;
const PEOPLE_TOP = 255;
const ROW_H = 250;
const PER_ROW = 10;

function wrap(text: string, maxChars: number, maxLines = 3): string[] {
  const words = text.split(/\s+/);
  const lines: string[] = [];
  let cur = '';
  for (const w of words) {
    if (!cur) { cur = w; continue; }
    if ((cur + ' ' + w).length <= maxChars) cur += ' ' + w;
    else { lines.push(cur); cur = w; }
  }
  if (cur) lines.push(cur);
  if (lines.length > maxLines) {
    const kept = lines.slice(0, maxLines);
    kept[maxLines - 1] = kept[maxLines - 1].replace(/[,.;:]$/, '') + '…';
    return kept;
  }
  return lines;
}

function shortName(full: string): string[] {
  // "Пётр Николаевич Лебедев" -> ["Лебедев", "П. Н."]
  const parts = full.split(/\s+/).filter(Boolean);
  if (parts.length < 3) return [full];
  const surname = parts[parts.length - 1];
  const initials = parts.slice(0, -1).map((p) => p[0].toUpperCase() + '.').join(' ');
  return [surname, initials];
}

export function buildLayout(schools: SchoolInput[], people: PersonInput[]) {
  const byId = new Map(schools.map((s) => [s.id, s]));

  // ---- уровни: десятилетия, в которых есть школы
  const decades = Array.from(new Set(schools.map((s) => Math.floor(s.founded / 10) * 10))).sort((a, b) => a - b);
  const levelOfDecade = new Map<number, number>();
  decades.forEach((d, i) => levelOfDecade.set(d, i));
  const levels: Level[] = decades.map((d) => ({
    year: d,
    label: `${d}-е`,
    y: 0,
    count: 0,
  }));

  // ---- люди по школам
  const peopleBySchool = new Map<string, PersonInput[]>();
  for (const p of people) {
    const primary = p.schools.find((s) => byId.has(s));
    if (!primary) continue;
    if (!peopleBySchool.has(primary)) peopleBySchool.set(primary, []);
    peopleBySchool.get(primary)!.push(p);
  }
  for (const list of peopleBySchool.values()) {
    list.sort((a, b) => b.size - a.size || a.birth - b.birth);
  }

  // ---- вертикальный шаг уровней зависит от содержимого
  const levelRows = new Map<number, number>();
  for (const s of schools) {
    const lvl = levelOfDecade.get(Math.floor(s.founded / 10) * 10)!;
    const rows = Math.ceil((peopleBySchool.get(s.id)?.length ?? 0) / PER_ROW);
    levelRows.set(lvl, Math.max(levelRows.get(lvl) ?? 0, rows));
  }
  let cursorY = 0;
  levels.forEach((lvl, i) => {
    lvl.y = cursorY;
    const rows = levelRows.get(i) ?? 0;
    cursorY += rows ? 600 + (rows - 1) * ROW_H : 360;
  });

  // ---- размеры домиков
  const houseW = (size: number) => 96 + size * 16;
  const houseH = (size: number) => 66 + size * 11;

  const nodes: TreeNode[] = [];
  const edges: Edge[] = [];

  // ---- раскладка по уровням
  const rowsByLevel: Map<number, SchoolInput[]> = new Map();
  for (const s of schools) {
    const lvl = levelOfDecade.get(Math.floor(s.founded / 10) * 10)!;
    if (!rowsByLevel.has(lvl)) rowsByLevel.set(lvl, []);
    rowsByLevel.get(lvl)!.push(s);
  }

  const levelWidths = new Map<number, number>();
  const levelOrder = new Map<number, Array<{ s: SchoolInput; clusterX: number; clusterW: number }>>();

  for (const [lvl, list] of rowsByLevel) {
    // сортировка: сначала по городу, внутри города по дате
    const cityMin = new Map<string, number>();
    for (const s of list) {
      cityMin.set(s.city, Math.min(cityMin.get(s.city) ?? 9999, s.founded));
    }
    list.sort((a, b) => {
      const ca = cityMin.get(a.city)!;
      const cb = cityMin.get(b.city)!;
      if (ca !== cb) return ca - cb;
      if (a.city !== b.city) return a.city.localeCompare(b.city);
      return a.founded - b.founded || a.title.localeCompare(b.title);
    });
    const placed: Array<{ s: SchoolInput; clusterX: number; clusterW: number }> = [];
    let x = 0;
    let prevCity = '';
    for (const s of list) {
      const folks = peopleBySchool.get(s.id)?.length ?? 0;
      const cw = Math.max(CLUSTER_W, folks * 172 + 150);
      const gap = prevCity && prevCity !== s.city ? CITY_GAP : CLUSTER_GAP;
      if (prevCity) x += gap;
      placed.push({ s, clusterX: x, clusterW: cw });
      x += cw;
      prevCity = s.city;
    }
    levelOrder.set(lvl, placed);
    levelWidths.set(lvl, Math.max(0, x));
    levels[lvl].count = list.length;
  }

  const maxWidth = Math.max(...Array.from(levelWidths.values()), CLUSTER_W);

  const personNodes: PersonNode[] = [];
  const cityGroups: Array<{ city: string; level: number; x: number; y: number; w: number; h: number }> = [];
  const schoolBounds = new Map<string, { l: number; t: number; r: number; b: number }>();

  for (const [lvl, placed] of levelOrder) {
    const width = levelWidths.get(lvl)!;
    const offX = (maxWidth - width) / 2;
    for (const { s, clusterX, clusterW } of placed) {
      const cx = offX + clusterX + clusterW / 2;
      const cy = levels[lvl].y;
      const w = houseW(s.size);
      const h = houseH(s.size);
      const folks = peopleBySchool.get(s.id) ?? [];

      const sn: SchoolNode = {
        id: s.id,
        kind: 'school',
        x: cx,
        y: cy,
        w,
        h,
        title: s.title,
        short: s.short ?? s.title,
        titleLines: wrap(s.short ?? s.title, Math.round((clusterW - 60) / 8.2), 3),
        status: s.status,
        city: s.city,
        founded: s.founded,
        closed: s.closed ?? null,
        size: s.size,
        level: lvl,
        people: folks.map((f) => f.id),
      };
      nodes.push(sn);

      // границы кластера (для рамки города)
      let boundsX1 = cx - w / 2;
      let boundsX2 = cx + w / 2;
      let boundsY2 = cy + (folks.length ? PEOPLE_TOP + 120 : h / 2 + 96);

      // веер людей
      if (folks.length) {
        const rows: PersonInput[][] = [];
        for (let i = 0; i < folks.length; i += PER_ROW) rows.push(folks.slice(i, i + PER_ROW));
        rows.forEach((row, ri) => {
          const n = row.length;
          const usable = clusterW - 150;
          row.forEach((p, i) => {
            const px = n === 1 ? cx : cx - usable / 2 + (usable * i) / (n - 1);
            const py = cy + PEOPLE_TOP + ri * ROW_H + (n === 1 ? 0 : Math.abs(i - (n - 1) / 2) * -14);
            const pn: PersonNode = {
              id: p.id,
              kind: 'person',
              x: px,
              y: py,
              size: p.size,
              title: p.name,
              nameLines: shortName(p.name),
              years: `${p.birth}–${p.death ?? 'н. в.'}`,
              city: p.city,
              level: lvl,
              school: s.id,
            };
            personNodes.push(pn);
            nodes.push(pn);
            const nameHalf = Math.max(74, Math.max(...pn.nameLines.map((l) => l.length)) * 3.9);
            boundsX1 = Math.min(boundsX1, px - nameHalf);
            boundsX2 = Math.max(boundsX2, px + nameHalf);
            edges.push({ from: s.id, to: p.id, type: 'fan' });
          });
        });
      }

      const plateHalf = Math.max(...sn.titleLines.map((l) => l.length)) * 4.55 + 16;
      schoolBounds.set(s.id, {
        l: Math.min(boundsX1, cx - plateHalf),
        t: cy - h / 2 - w * 0.44,
        r: Math.max(boundsX2, cx + plateHalf),
        b: boundsY2,
      });
    }

    // ---- рамки городов внутри уровня
    let cur: { city: string; level: number; l: number; t: number; r: number; b: number } | null = null;
    for (const { s } of placed) {
      const bb = schoolBounds.get(s.id);
      if (!bb) continue;
      if (cur && cur.city === s.city) {
        cur.l = Math.min(cur.l, bb.l);
        cur.t = Math.min(cur.t, bb.t);
        cur.r = Math.max(cur.r, bb.r);
        cur.b = Math.max(cur.b, bb.b);
      } else {
        if (cur) cityGroups.push(toGroup(cur));
        cur = { city: s.city, level: lvl, l: bb.l, t: bb.t, r: bb.r, b: bb.b };
      }
    }
    if (cur) cityGroups.push(toGroup(cur));
  }

  function toGroup(g: { city: string; level: number; l: number; t: number; r: number; b: number }) {
    const padX = 34;
    const padTop = 54;
    const padBottom = 26;
    const minW = g.city.length * 10.4 + 40;
    const rawW = g.r - g.l + padX * 2;
    const w = Math.max(rawW, minW);
    return {
      city: g.city,
      level: g.level,
      x: g.l - padX - (w - rawW) / 2,
      y: g.t - padTop,
      w,
      h: g.b - g.t + padTop + padBottom,
    };
  }

  // ---- родственные связи школ
  for (const s of schools) {
    for (const parent of s.parents) {
      if (!byId.has(parent)) continue;
      edges.push({ from: parent, to: s.id, type: 'lineage' });
    }
    if (s.status === 'merged' && s.mergedInto && byId.has(s.mergedInto)) {
      edges.push({ from: s.id, to: s.mergedInto, type: 'merge' });
    }
  }

  // ---- учитель → ученик
  for (const p of people) {
    if (p.teacher && people.some((x) => x.id === p.teacher)) {
      edges.push({ from: p.teacher, to: p.id, type: 'teacher' });
    }
  }

  // ---- bbox
  let minX = 0, maxX = maxWidth, maxY = 0, maxH = 0;
  for (const n of nodes) {
    minX = Math.min(minX, n.x - 220);
    maxX = Math.max(maxX, n.x + 220);
    maxY = Math.max(maxY, n.y + (n.kind === 'school' ? 260 : 120));
  }
  maxH = Math.max(maxY + 260, levels[levels.length - 1].y + 620);

  // нормализация: сдвиг вправо, чтобы не было отрицательных координат
  const shiftX = -minX + 80;
  for (const n of nodes) n.x += shiftX;
  for (const g of cityGroups) g.x += shiftX;

  return {
    nodes,
    edges,
    levels,
    cityGroups,
    width: maxX - minX + 160,
    height: maxH,
    shiftX,
    personSchool: Object.fromEntries(people.map((p) => [p.id, p.schools])),
  };
}
