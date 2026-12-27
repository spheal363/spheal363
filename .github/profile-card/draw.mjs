// Draws the profile card as an SVG. No network access and no dependencies.

const INK = { bg: '#05070b', edge: '#1c222d', text: '#ffffff', sub: '#9aa5b5', faint: '#7b8698', line: '#1c222d', accent: '#7cc0f2', halo: '#4fa3e6' };
const FONT = `-apple-system, BlinkMacSystemFont, 'Segoe UI', 'Noto Sans', Helvetica, Arial, sans-serif`;
const DAY = 86400000;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const num = (n) => Number(n).toLocaleString('en-US');
const f = (n) => Number(n.toFixed(1));
const at = (date) => Date.parse(`${date}T00:00:00Z`);

// The same date always gives the same number from 0 to 1, so a star never moves up or down.
function hash(text) {
  let h = 2166136261;
  for (const c of text) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  h = Math.imul(h ^ (h >>> 15), 2246822519);
  return ((h ^ (h >>> 13)) >>> 0) / 4294967296;
}

export function summarize(days) {
  const active = days.filter(([, n]) => n > 0).sort((a, b) => (a[0] < b[0] ? -1 : 1));
  const months = new Map();
  let total = 0, streak = 0, run = 0, before = 0;
  for (const [date, n] of active) {
    total += n;
    months.set(date.slice(0, 7), (months.get(date.slice(0, 7)) ?? 0) + n);
    run = at(date) - before === DAY ? run + 1 : 1;
    before = at(date);
    streak = Math.max(streak, run);
  }
  const best = [...months].sort((a, b) => b[1] - a[1])[0]?.[0];
  return {
    active, total, streak,
    since: active[0]?.[0].slice(0, 4),
    best: best ? `${MONTHS[best.slice(5) - 1]} ${best.slice(0, 4)}` : '-',
  };
}

const LAYOUTS = {
  wide: {
    w: 690, pad: 28, big: 50, headY: 70, statY: 60, statX: [346, 446, 562], stat: 20, small: 13,
    sky: { x: 70, y: 122, h: 154 }, star: 1.05, cols: 2, row: 27, noteLines: 1,
  },
  phone: {
    w: 340, pad: 20, big: 46, headY: 60, statY: 118, statX: [20, 122, 222], stat: 18, small: 12,
    sky: { x: 54, y: 164, h: 150 }, star: 0.85, cols: 1, row: 26, noteLines: 2,
  },
};

function sky(L, active, today) {
  const { x, y, h } = L.sky;
  const right = L.w - L.pad - 4;
  // Whole months only, so the picture changes when there is new activity or a new month, not every day.
  const now = new Date(at(today));
  const start = Date.UTC(now.getUTCFullYear() - 3, now.getUTCMonth() + 1, 1);
  const end = Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 0);
  const px = (t) => x + ((t - start) / (end - start)) * (right - x);
  const rowH = h / 7;
  const out = [];

  ['Mon', '', 'Wed', '', 'Fri', '', 'Sun'].forEach((d, i) => {
    if (d) out.push(`<text x="${L.pad}" y="${f(y + rowH * (i + 0.5) + 4)}" class="s faint">${d}</text>`);
  });
  const axis = y + h + 8;
  out.push(`<path d="M${x} ${axis}H${right}" stroke="${INK.line}"/>`);
  for (let year = new Date(start).getUTCFullYear(); year <= now.getUTCFullYear(); year++) {
    const t = Math.max(at(`${year}-01-01`), start);
    const visible = Math.min(end, at(`${year}-12-31`)) - t;
    if (visible < 100 * DAY) continue; // no room for the label
    out.push(`<path d="M${f(px(t))} ${axis}v5" stroke="${INK.faint}"/><text x="${f(px(t))}" y="${axis + 20}" class="s faint">${year}</text>`);
  }

  const stars = active.filter(([d]) => at(d) >= start && at(d) <= end).map(([date, n]) => {
    const row = (new Date(at(date)).getUTCDay() + 6) % 7;
    return { t: at(date), n, x: px(at(date)), y: y + rowH * (row + 0.5 + (hash(date) - 0.5) * 0.8), r: Math.max(1.1, Math.sqrt(n) * L.star) };
  });
  const bright = new Set([...stars].sort((a, b) => b.n - a.n).slice(0, 7));
  for (const s of stars) {
    const twinkle = bright.has(s) ? ` class="tw" style="animation-delay:-${f(hash(String(s.t)) * 6)}s"` : '';
    if (s.n >= 5) out.push(`<circle cx="${f(s.x)}" cy="${f(s.y)}" r="${f(s.r * 3.4)}" fill="url(#halo)"${twinkle}/>`);
  }
  for (const s of stars) {
    out.push(`<circle cx="${f(s.x)}" cy="${f(s.y)}" r="${f(s.r)}" fill="${s.n >= 5 ? '#fff' : '#cfe4f7'}" opacity="${f(Math.min(1, 0.6 + s.n * 0.08))}"/>`);
  }
  return { svg: out.join('\n'), bottom: axis + 20 };
}

function sizeKey(L, y) {
  const right = L.w - L.pad;
  const parts = [];
  let x = right;
  for (const n of [25, 10, 1]) {
    const r = Math.max(1.1, Math.sqrt(n) * L.star);
    parts.push(`<text x="${f(x)}" y="${y}" text-anchor="end" class="s sub">${n}</text>`);
    x -= String(n).length * 8 + r + 5;
    parts.push(`<circle cx="${f(x)}" cy="${y - 4}" r="${f(r)}" fill="#fff"/>`);
    x -= r + 12;
  }
  return parts.join('');
}

function languages(L, data, top) {
  const right = L.w - L.pad;
  const gap = 40;
  const colW = (right - L.pad - gap * (L.cols - 1)) / L.cols;
  const list = data.top.slice(0, L.cols === 1 ? 6 : 8);
  const perCol = Math.ceil(list.length / L.cols);
  const max = list[0][1];
  const nameW = 88, valueW = 40;
  const out = [
    `<path d="M${L.pad} ${top}H${right}" stroke="${INK.line}"/>`,
    `<text x="${L.pad}" y="${top + 32}" class="h">Languages</text>`,
    `<text x="${right}" y="${top + 32}" text-anchor="end" class="s sub">average across ${num(data.repos)} repositories</text>`,
  ];
  list.forEach(([name, share], i) => {
    const x = L.pad + Math.floor(i / perCol) * (colW + gap);
    const y = top + 60 + (i % perCol) * L.row;
    const w = Math.max(3, ((colW - nameW - valueW) * share) / max);
    out.push(`<text x="${f(x)}" y="${y}" class="l">${esc(name)}</text>`);
    out.push(`<path d="M${f(x + nameW)} ${y - 8}h${f(w - 3)}a3 3 0 0 1 0 6h${f(3 - w)}z" fill="${INK.accent}"/>`);
    out.push(`<text x="${f(x + colW)}" y="${y}" text-anchor="end" class="l sub num">${Math.round(share)}%</text>`);
  });
  return { svg: out.join('\n'), bottom: top + 60 + (perCol - 1) * L.row };
}

export function draw({ days, today, languages: lang }, layout) {
  const L = LAYOUTS[layout];
  const s = summarize(days);
  const field = sky(L, s.active, today);
  const notes = L.noteLines === 1 ? ['Each star is one active day, sized by contributions'] : ['Each star is one active day', 'Size shows contributions'];
  const noteY = field.bottom + 30;
  const captionY = noteY + (notes.length - 1) * 20;
  const body = [];

  body.push(`<text x="${L.pad - 2}" y="${L.headY}" class="big">${num(s.total)}</text>`);
  body.push(`<text x="${L.pad}" y="${L.headY + 24}" class="l sub">contributions since ${s.since}</text>`);
  [[num(s.active.length), 'active days'], [`${s.streak} days`, 'longest streak'], [s.best, 'busiest month']].forEach(([value, label], i) => {
    body.push(`<text x="${L.statX[i]}" y="${L.statY}" class="v">${value}</text><text x="${L.statX[i]}" y="${L.statY + 20}" class="s sub">${label}</text>`);
  });
  body.push(field.svg);
  notes.forEach((note, i) => body.push(`<text x="${L.pad}" y="${noteY + i * 20}" class="s sub">${note}</text>`));
  body.push(sizeKey(L, captionY));

  let height = captionY + 24;
  if (lang?.top?.length) {
    const part = languages(L, lang, captionY + 24);
    body.push(part.svg);
    height = part.bottom + 26;
  }
  const label = `${num(s.total)} contributions since ${s.since}. ${s.active.length} active days, longest streak ${s.streak} days, busiest month ${s.best}.`
    + (lang?.top?.length ? ` Languages: ${lang.top.slice(0, 8).map(([n, p]) => `${n} ${Math.round(p)}%`).join(', ')}.` : '');

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${L.w}" height="${height}" viewBox="0 0 ${L.w} ${height}" role="img" aria-label="${esc(label)}">
<title>${esc(label)}</title>
<style>
text{font-family:${FONT};fill:${INK.text}}
.big{font-size:${L.big}px;font-weight:700;letter-spacing:-1px}
.v{font-size:${L.stat}px;font-weight:600}
.h{font-size:14px;font-weight:600}
.l{font-size:14px}
.s{font-size:${L.small}px}
.sub{fill:${INK.sub}}
.faint{fill:${INK.faint}}
.num{font-variant-numeric:tabular-nums}
.tw{animation:tw 6s ease-in-out infinite}
@keyframes tw{50%{opacity:.35}}
@media (prefers-reduced-motion:reduce){.tw{animation:none}}
</style>
<defs><radialGradient id="halo"><stop offset="0" stop-color="${INK.halo}" stop-opacity=".55"/><stop offset="1" stop-color="${INK.halo}" stop-opacity="0"/></radialGradient></defs>
<rect x=".5" y=".5" width="${L.w - 1}" height="${height - 1}" rx="6" fill="${INK.bg}" stroke="${INK.edge}"/>
${body.join('\n')}
</svg>
`;
}
