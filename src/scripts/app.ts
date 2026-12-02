interface Level { year: number; label: string; y: number; count: number }
interface NodeLite { id: string; kind: string; x: number; y: number; size: number }
interface Data {
  levels: Level[];
  width: number;
  height: number;
  nodes: NodeLite[];
  items: Record<string, any>;
  start: string;
}

const raw = document.getElementById('tree-data')?.textContent ?? '{}';
const data: Data = JSON.parse(raw);

const world = document.getElementById('world') as HTMLDivElement;
const viewport = document.getElementById('viewport') as HTMLDivElement;
const timeline = document.getElementById('timeline') as HTMLDivElement;
const hint = document.getElementById('hint') as HTMLElement;
const hintContent = document.getElementById('hint-content') as HTMLDivElement;
const zoomval = document.getElementById('zoomval') as HTMLSpanElement;

const nodeMap = new Map(data.nodes.map((n) => [n.id, n]));
const edgeEls = Array.from(document.querySelectorAll<SVGPathElement>('.edge'));

let k = 0.7;
let tx = 0;
let ty = 0;
const MIN_K = 0.045;
const MAX_K = 2.4;

/* ------------------------------------------------------------------ ticks */
const tickEls: HTMLDivElement[] = [];
for (const lvl of data.levels) {
  const t = document.createElement('div');
  t.className = 'tick';
  t.innerHTML = `<span class="bar"></span><span class="yr">${lvl.year}</span>`;
  timeline.appendChild(t);
  tickEls.push(t);
}

function apply() {
  const kk = Math.min(MAX_K, Math.max(MIN_K, k));
  k = kk;
  world.style.transform = `translate3d(${tx}px, ${ty}px, 0) scale(${k})`;
  zoomval.textContent = Math.round(k * 100) + '%';

  const vh = viewport.clientHeight;
  data.levels.forEach((lvl, i) => {
    const y = ty + lvl.y * k;
    const el = tickEls[i];
    el.style.transform = `translateY(${y.toFixed(1)}px)`;
    el.classList.toggle('off', y < -30 || y > vh + 30);
  });
}

function clampPan() {
  const vw = viewport.clientWidth;
  const vh = viewport.clientHeight;
  const ww = data.width * k;
  const hh = data.height * k;
  const marginX = 120;
  const marginY = 160;
  if (ww < vw) tx = (vw - ww) / 2;
  else tx = Math.min(marginX, Math.max(vw - ww - marginX, tx));
  if (hh < vh) ty = (vh - hh) / 2;
  else ty = Math.min(marginY, Math.max(vh - hh - marginY, ty));
}

/* ------------------------------------------------------------------ zoom */
function zoomAt(mx: number, my: number, factor: number) {
  const k2 = Math.min(MAX_K, Math.max(MIN_K, k * factor));
  const wx = (mx - tx) / k;
  const wy = (my - ty) / k;
  k = k2;
  tx = mx - wx * k;
  ty = my - wy * k;
  clampPan();
  apply();
}

function centerOn(id: string, scale?: number) {
  const n = nodeMap.get(id);
  if (!n) return;
  if (scale) k = scale;
  const vw = viewport.clientWidth;
  const vh = viewport.clientHeight;
  tx = vw / 2 - n.x * k;
  ty = vh / 2 - n.y * k;
  clampPan();
  apply();
}

function fitAll() {
  const vw = viewport.clientWidth;
  const vh = viewport.clientHeight;
  k = Math.min((vw - 60) / data.width, (vh - 60) / data.height);
  k = Math.max(MIN_K, Math.min(MAX_K, k));
  tx = (vw - data.width * k) / 2;
  ty = (vh - data.height * k) / 2;
  apply();
}

/* ------------------------------------------------------------------ drag */
let dragging = false;
let moved = false;
let lastX = 0;
let lastY = 0;
let downX = 0;
let downY = 0;

viewport.addEventListener('pointerdown', (e) => {
  if (e.button !== 0) return;
  dragging = true;
  moved = false;
  lastX = downX = e.clientX;
  lastY = downY = e.clientY;
  viewport.setPointerCapture(e.pointerId);
  viewport.classList.add('dragging');
});

viewport.addEventListener('pointermove', (e) => {
  if (!dragging) return;
  const dx = e.clientX - lastX;
  const dy = e.clientY - lastY;
  if (Math.abs(e.clientX - downX) + Math.abs(e.clientY - downY) > 4) moved = true;
  lastX = e.clientX;
  lastY = e.clientY;
  tx += dx;
  ty += dy;
  clampPan();
  apply();
});

viewport.addEventListener('pointerup', (e) => {
  if (!dragging) return;
  dragging = false;
  viewport.classList.remove('dragging');
  try { viewport.releasePointerCapture(e.pointerId); } catch { /* noop */ }
  if (moved) return;
  const hit = document.elementFromPoint(e.clientX, e.clientY) as Element | null;
  const target = hit?.closest?.('.node') as Element | null;
  if (target) {
    const id = target.getAttribute('data-id');
    if (id) select(id, true);
  }
});

viewport.addEventListener('pointercancel', () => {
  dragging = false;
  viewport.classList.remove('dragging');
});

viewport.addEventListener(
  'wheel',
  (e) => {
    e.preventDefault();
    if (e.shiftKey) {
      const rect = viewport.getBoundingClientRect();
      const factor = Math.exp(-e.deltaY * 0.0022);
      zoomAt(e.clientX - rect.left, e.clientY - rect.top, factor);
    } else {
      ty -= e.deltaY;
      clampPan();
      apply();
    }
  },
  { passive: false }
);

/* ------------------------------------------------------------------ hint */
function initials(name: string) {
  const paren = name.match(/\(([^)]+)\)/);
  if (paren) return paren[1].slice(0, 3).toUpperCase();
  const parts = name.replace(/[^\p{L}\p{N}\s.]/gu, ' ').split(/\s+/).filter(Boolean);
  if (parts.length < 2) return (parts[0] ?? name).slice(0, 2);
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

function statusLabel(item: any) {
  if (item.kind === 'person') return null;
  if (item.status === 'closed') return item.closed ? `закрыта в ${item.closed}` : 'закрыта';
  if (item.status === 'merged') return item.mergedInto ? `в составе: ${item.mergedInto}` : 'вошла в состав';
  return 'действует';
}

function renderHint(id: string) {
  const it = data.items[id];
  if (!it) return;

  const chips: string[] = [];
  if (it.kind === 'school') {
    chips.push(it.type);
    chips.push(it.city);
    chips.push(`${it.founded}${it.closed ? '–' + it.closed : ''}`);
    const st = statusLabel(it);
    if (st) chips.push(st);
  } else {
    chips.push(it.rank || 'физик');
    chips.push(it.city);
    chips.push(`${it.birth}–${it.death ?? 'н. в.'}`);
  }

  const chipHtml = chips
    .map((c, i) => {
      let cls = 'chip';
      if (it.kind === 'school' && i === chips.length - 1 && statusLabel(it)) cls += ' status-' + it.status;
      return `<span class="${cls}">${escapeHtml(c)}</span>`;
    })
    .join('');

  const photo = it.photo
    ? `<img class="hint-photo" src="${it.photo}" alt="${escapeHtml(it.title)}" />`
    : `<div class="hint-monogram">${escapeHtml(initials(it.title))}</div>`;

  const awards =
    it.kind === 'person' && it.awards && it.awards.length
      ? `<div class="awards"><h3>Награды и признание</h3><ul>${it.awards
          .map((a: string) => `<li>${escapeHtml(a)}</li>`)
          .join('')}</ul></div>`
      : '';

  const rels = (it.rels ?? [])
    .map(
      (r: any) =>
        `<span class="rel" data-goto="${r.id}">${escapeHtml(r.label)}</span>`
    )
    .join('');

  const hasTeacher = it.kind === 'person' && (!!it.teacher || (it.students ?? []).length > 0);
  const edgeNote = hasTeacher
    ? `<div class="edge-note"><span class="ln teach"></span>учитель<span class="ln stud"></span>ученики</div>`
    : '';

  hintContent.innerHTML = `
    <div class="hint-head">
      ${photo}
      <div>
        <h2>${escapeHtml(it.title)}</h2>
        <div class="chips">${chipHtml}</div>
      </div>
    </div>
    <div class="body">${it.body || ''}</div>
    ${awards}
    ${rels ? `<div class="links"><h3>Связи</h3>${edgeNote}${rels}</div>` : ''}
  `;

  hintContent.querySelectorAll<HTMLElement>('[data-goto]').forEach((el) => {
    el.addEventListener('click', () => {
      const gid = el.getAttribute('data-goto');
      if (gid) select(gid, true);
    });
  });

  hint.classList.remove('hidden');
}

function escapeHtml(s: string) {
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/* ------------------------------------------------------------------ select */
function select(id: string, focus: boolean) {
  document.querySelectorAll('.node.selected').forEach((el) => el.classList.remove('selected'));
  const el = document.querySelector(`.node[data-id="${cssEscape(id)}"]`);
  el?.classList.add('selected');

  edgeEls.forEach((e) => {
    e.classList.remove('hot', 'hot-teacher', 'hot-student', 'dim');
    const on = e.dataset.from === id || e.dataset.to === id;
    if (!on) {
      e.classList.add('dim');
      return;
    }
    if (e.classList.contains('edge-teacher')) {
      // ребро ведёт от учителя к ученику: входящее — учитель, исходящее — ученики
      e.classList.add(e.dataset.to === id ? 'hot-teacher' : 'hot-student');
    } else {
      e.classList.add('hot');
    }
  });
  document.querySelectorAll<SVGGElement>('.node').forEach((n) => {
    n.classList.remove('hidden-rel');
  });

  renderHint(id);
  if (focus) {
    const n = nodeMap.get(id);
    if (n) {
      const vw = viewport.clientWidth;
      const vh = viewport.clientHeight;
      const panel = hint.classList.contains('hidden') ? 0 : Math.min(560, vw * 0.45);
      tx = (vw - panel) / 2 - n.x * k;
      ty = vh * 0.42 - n.y * k;
      clampPan();
      apply();
    }
  }
}

function cssEscape(s: string) {
  return s.replace(/["\\]/g, '\\$&');
}

/* ------------------------------------------------------------------ ui */
document.getElementById('zoom-in')?.addEventListener('click', () => {
  zoomAt(viewport.clientWidth / 2, viewport.clientHeight / 2, 1.28);
});
document.getElementById('zoom-out')?.addEventListener('click', () => {
  zoomAt(viewport.clientWidth / 2, viewport.clientHeight / 2, 1 / 1.28);
});
document.getElementById('fit')?.addEventListener('click', fitAll);
document.getElementById('legend-hide')?.addEventListener('click', () => {
  document.getElementById('legend')?.classList.add('hidden');
});
document.getElementById('hint-close')?.addEventListener('click', () => {
  hint.classList.add('hidden');
  document.querySelectorAll('.node.selected').forEach((el) => el.classList.remove('selected'));
  edgeEls.forEach((e) => e.classList.remove('hot', 'hot-teacher', 'hot-student', 'dim'));
});
document.getElementById('hint-toggle')?.addEventListener('click', () => {
  if (hint.classList.contains('hidden')) {
    const sel = document.querySelector('.node.selected')?.getAttribute('data-id');
    select(sel ?? data.start, false);
  } else {
    hint.classList.add('hidden');
  }
});

window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    hint.classList.add('hidden');
    document.querySelectorAll('.node.selected').forEach((el) => el.classList.remove('selected'));
    edgeEls.forEach((el) => el.classList.remove('hot', 'hot-teacher', 'hot-student', 'dim'));
  }
  if (e.key === '+' || e.key === '=') zoomAt(viewport.clientWidth / 2, viewport.clientHeight / 2, 1.2);
  if (e.key === '-') zoomAt(viewport.clientWidth / 2, viewport.clientHeight / 2, 1 / 1.2);
});

window.addEventListener('resize', () => {
  clampPan();
  apply();
});

/* ------------------------------------------------------------------ init */
function showToast() {
  const t = document.getElementById('toast');
  if (!t) return;
  setTimeout(() => t.classList.add('show'), 700);
  const hide = () => {
    t.classList.remove('show');
    viewport.removeEventListener('pointerdown', hide);
    viewport.removeEventListener('wheel', hide);
  };
  setTimeout(hide, 9000);
  viewport.addEventListener('pointerdown', hide, { once: true });
  viewport.addEventListener('wheel', hide, { once: true });
}

function init() {
  apply();
  requestAnimationFrame(() => {
    const y = viewport.clientHeight;
    const start = nodeMap.get(data.start);
    if (start) {
      k = Math.min(0.62, Math.max(0.34, viewport.clientWidth / 2400));
      tx = viewport.clientWidth * 0.52 - start.x * k;
      ty = y * 0.28 - start.y * k;
      clampPan();
      apply();
    } else {
      fitAll();
    }
  });
}

init();
showToast();

(window as any).__tree = {
  centerOn,
  select,
  fitAll,
  zoom: (f: number) => zoomAt(viewport.clientWidth / 2, viewport.clientHeight / 2, f),
  state: () => ({ k, tx, ty }),
};
