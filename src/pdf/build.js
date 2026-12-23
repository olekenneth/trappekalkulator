// The paper versions of a stair, drawn as vectors with jsPDF. Loaded only when somebody asks for a PDF.
//
// Three documents:
//   plan      the working drawing: side view to scale, stringer layout with every mark, cut list and the check
//   workshop  one page with the numbers needed at the saw, in large type
//   template  one step (riser and going) at full size, to cut out and trace along the stringer
//
// Text uses the PDF's built-in Helvetica, so only Latin-1 characters: no arrows, check marks or "at least" signs.
import { jsPDF } from 'jspdf';
import { passes } from '../core/stair.js';

const TEXT = {
  no: {
    plan: 'Arbeidstegning',
    workshop: 'Verkstedark',
    template: 'Trinnmal 1:1',
    side: 'Trappen fra siden',
    scale: 'Målestokk',
    riser: 'Opptrinn',
    going: 'Inntrinn',
    risers: 'Antall opptrinn',
    goings: 'Antall inntrinn',
    height: 'Høyde',
    run: 'Lengde',
    pitch: 'Stigning',
    formula: 'Trappeformel (2 x opptrinn + inntrinn)',
    width: 'Bredde',
    stringer: 'Vange',
    stringerLayout: 'Oppmerking av vangen',
    stringerHelp: 'Mål alle merker fra samme ende, så hoper ikke avrundingsfeil seg opp. Merkene er trinnforkantene langs vangens overkant.',
    step: 'Trinn',
    along: 'Langs vangen',
    horizontal: 'Vannrett',
    vertical: 'Høyde',
    stepAlong: 'Avstand mellom trinnene langs vangen',
    levelCut: 'Kappvinkel for trinn (vannrett snitt)',
    plumbCut: 'Kappvinkel for opptrinn (loddrett snitt)',
    firstRiser: 'Nederste opptrinn på vangen (minus trinntykkelse)',
    notch: 'Dybde på hakkene',
    throat: 'Igjen av vangen under hakkene',
    boardLength: 'Emnelengde å kjøpe',
    pitchLength: 'Vangelengde langs trinnene',
    cutList: 'Kappliste',
    part: 'Del',
    count: 'Antall',
    size: 'Mål (mm)',
    stringers: 'Vanger',
    treads: 'Trinn',
    riserBoards: 'Opptrinnsbord (tett trapp)',
    rail: 'Håndløper, omtrent',
    balusters: 'Spiler (34 mm, åpning høyst 100 mm)',
    gap: 'åpning',
    opening: 'Trappeåpning i etasjeskillet, minst',
    openingFrom: 'Åpningen starter fra forkant av første trinn',
    check: 'Kontroll',
    ok: 'OK',
    deviation: 'AVVIK',
    advice: 'Råd',
    rule: 'Krav',
    allOk: 'Trappen er innenfor det som kan kontrolleres her.',
    notOk: 'Trappen har avvik. Se punktene under.',
    disclaimer: 'Veiledende beregning. Mål på stedet før du kapper, og kontroller mot TEK17 § 12-14 og § 12-15 (håndløper, rekkverk, fri høyde, repos).',
    floorAbove: 'Gulv oppe',
    floorBelow: 'Gulv nede',
    templateHelp: 'Skriv ut i 100 % (ikke «tilpass til siden»). Kontroller at linjalen under er nøyaktig 100 mm. Klipp ut trekanten og legg den langs vangens kant for hvert trinn.',
    ruler: 'Kontroll: 100 mm',
    edge: 'Denne siden langs vangens kant',
    page: 'Side',
    numbers: 'Mål ved saga',
    marks: 'Merker langs vangen (mm fra enden)',
  },
  en: {
    plan: 'Working drawing',
    workshop: 'Workshop sheet',
    template: 'Step template 1:1',
    side: 'The stair from the side',
    scale: 'Scale',
    riser: 'Riser',
    going: 'Going',
    risers: 'Number of risers',
    goings: 'Number of goings',
    height: 'Total rise',
    run: 'Total run',
    pitch: 'Pitch',
    formula: 'Stair formula (2 x riser + going)',
    width: 'Width',
    stringer: 'Stringer',
    stringerLayout: 'Marking out the stringer',
    stringerHelp: 'Measure every mark from the same end, so rounding errors do not add up. The marks are the nosings along the top edge of the board.',
    step: 'Step',
    along: 'Along the board',
    horizontal: 'Horizontal',
    vertical: 'Height',
    stepAlong: 'Distance between steps along the stringer',
    levelCut: 'Cut angle for treads (level cut)',
    plumbCut: 'Cut angle for risers (plumb cut)',
    firstRiser: 'Bottom riser on the stringer (less the tread thickness)',
    notch: 'Depth of the notches',
    throat: 'Left of the board under the notches',
    boardLength: 'Board length to buy',
    pitchLength: 'Stringer length along the steps',
    cutList: 'Cut list',
    part: 'Part',
    count: 'Count',
    size: 'Size (mm)',
    stringers: 'Stringers',
    treads: 'Treads',
    riserBoards: 'Riser boards (closed stair)',
    rail: 'Handrail, about',
    balusters: 'Balusters (34 mm, opening at most 100 mm)',
    gap: 'opening',
    opening: 'Stairwell opening in the floor above, at least',
    openingFrom: 'The opening starts, from the front of the first step',
    check: 'Check',
    ok: 'OK',
    deviation: 'DEVIATION',
    advice: 'Advice',
    rule: 'Rule',
    allOk: 'The stair is within what can be checked here.',
    notOk: 'The stair has deviations. See the points below.',
    disclaimer: 'A guide only. Measure on site before you cut, and check against TEK17 § 12-14 and § 12-15 (handrail, guard, headroom, landings).',
    floorAbove: 'Floor above',
    floorBelow: 'Floor below',
    templateHelp: 'Print at 100 % (not "fit to page"). Check that the ruler below is exactly 100 mm. Cut out the triangle and lay it along the edge of the stringer for each step.',
    ruler: 'Check: 100 mm',
    edge: 'This side along the edge of the board',
    page: 'Page',
    numbers: 'Numbers at the saw',
    marks: 'Marks along the stringer (mm from the end)',
  },
};

const SCALES = [5, 10, 20, 25, 50, 100, 200];
const pickScale = (w, h, boxW, boxH) => SCALES.find((n) => w / n <= boxW && h / n <= boxH) ?? 500;

/** Characters Helvetica does not have are replaced, so nothing prints as a blank. */
const latin = (s) => String(s).replace(/[\u2013\u2014]/g, '-').replace(/\u00d7/g, 'x').replace(/[\u00a0\u202f]/g, ' ').replace(/[\u00ab\u00bb\u201c\u201d]/g, '"');

function tools(doc, lang) {
  const loc = lang === 'no' ? 'nb-NO' : 'en-GB';
  const n = (v, dec = 0) => latin(new Intl.NumberFormat(loc, { maximumFractionDigits: dec, minimumFractionDigits: 0 }).format(v));
  const text = (s, x, y, o = {}) => {
    doc.setFont('helvetica', o.bold ? 'bold' : 'normal');
    doc.setFontSize(o.size ?? 10);
    doc.setTextColor(o.gray ? 90 : 0);
    doc.text(latin(s), x, y, { align: o.align ?? 'left', angle: o.angle ?? 0, maxWidth: o.maxWidth });
  };
  const line = (x1, y1, x2, y2, w = 0.25, dash = null) => {
    doc.setLineWidth(w);
    doc.setDrawColor(0);
    doc.setLineDashPattern(dash ?? [], 0);
    doc.line(x1, y1, x2, y2);
    doc.setLineDashPattern([], 0);
  };
  /** A horizontal measurement: a line with end ticks and the number above it. */
  const dimH = (x1, x2, y, label) => {
    line(x1, y, x2, y, 0.15);
    line(x1, y - 1.5, x1, y + 1.5, 0.15);
    line(x2, y - 1.5, x2, y + 1.5, 0.15);
    text(label, (x1 + x2) / 2, y - 1.2, { size: 9, align: 'center' });
  };
  const dimV = (x, y1, y2, label) => {
    line(x, y1, x, y2, 0.15);
    line(x - 1.5, y1, x + 1.5, y1, 0.15);
    line(x - 1.5, y2, x + 1.5, y2, 0.15);
    text(label, x - 1.2, (y1 + y2) / 2, { size: 9, align: 'center', angle: 90 });
  };
  /** Rows of label and value with a thin rule between them. Returns the y after the last row. */
  const rows = (list, x, y, w, o = {}) => {
    const h = o.rowHeight ?? 6.5;
    for (const [label, value] of list) {
      text(label, x, y, { size: o.size ?? 10 });
      text(value, x + w, y, { size: o.size ?? 10, bold: true, align: 'right' });
      line(x, y + 1.8, x + w, y + 1.8, 0.1);
      y += h;
    }
    return y;
  };
  return { n, text, line, dimH, dimV, rows };
}

/** The stair from the side inside a box on the page; returns the scale used (1:N). */
function elevation(doc, T, k, d, box) {
  const pad = { left: 16, right: 22, top: 12, bottom: 14 };
  const N = pickScale(d.run + 600, d.height, box.w - pad.left - pad.right, box.h - pad.top - pad.bottom);
  const s = 1 / N;
  const ox = box.x + pad.left;
  const oy = box.y + box.h - pad.bottom;
  const X = (mm) => ox + mm * s;
  const Y = (mm) => oy - mm * s;
  const { input } = d;

  // Floors.
  k.line(box.x, Y(0), X(d.run) + 22, Y(0), 0.6);
  k.text(T.floorBelow, X(d.run) + 22, Y(0) - 1.5, { size: 8, align: 'right', gray: true });
  k.line(X(d.run), Y(d.height), X(d.run) + 22, Y(d.height), 0.6);
  k.text(T.floorAbove, X(d.run) + 22, Y(d.height) - 1.5, { size: 8, align: 'right', gray: true });
  if (d.opening) {
    doc.setFillColor(225);
    doc.rect(box.x, Y(d.height), Math.max(0, X(d.opening.from) - box.x), d.opening.slab * s, 'FD');
    if (d.opening.needed) k.dimH(X(d.opening.from), X(d.run), Y(d.height) - 5, `${k.n(d.opening.length)}`);
  }

  // The steps as they are cut in the stringer, and the treads lying on them.
  let px = 0;
  let py = 0;
  for (let i = 0; i < d.risers; i++) {
    k.line(X(px), Y(py), X(px), Y(py + d.riser), 0.35);
    py += d.riser;
    if (i < d.goings) {
      k.line(X(px), Y(py), X(px + d.going), Y(py), 0.35);
      if (input.treadThickness > 0) {
        doc.setLineWidth(0.15);
        doc.setFillColor(240);
        doc.rect(X(px - input.nosing), Y(py), (d.going + input.nosing) * s, input.treadThickness * s, 'FD');
      }
      px += d.going;
    }
  }

  // The underside of the stringer.
  const { step, throat } = d.stringer;
  if (step > 0 && throat > 0 && d.going > 0) {
    const ux = (d.riser / step) * throat;
    const uy = (-d.going / step) * throat;
    const slope = d.riser / d.going;
    const xa = ux - uy / slope;
    k.line(X(xa), Y(0), X(d.run), Y(uy + (d.run - ux) * slope), 0.25, [2, 1]);
  }

  k.dimH(X(0), X(d.run), Y(0) + 8, `${k.n(d.run)}`);
  k.dimV(box.x + 6, Y(0), Y(d.height), `${k.n(d.height)}`);
  return N;
}

/** The stringer lying flat with its notches, and the marks along its edge. Returns the scale. */
function stringerDrawing(doc, T, k, d, box) {
  const st = d.stringer;
  const total = st.marks.length * st.step;
  const lead = 150; // some board before the first notch and after the last
  const N = pickScale(total + 2 * lead, d.input.stringerWidth, box.w, box.h - 14);
  const s = 1 / N;
  const x0 = box.x;
  const yTop = box.y + 10;
  const U = (mm) => x0 + (lead + mm) * s;
  const w = d.input.stringerWidth * s;
  // The board's outline, with the notched edge up.
  k.line(x0, yTop + w, U(total + lead), yTop + w, 0.35);
  k.line(x0, yTop, x0, yTop + w, 0.35);
  k.line(U(total + lead), yTop, U(total + lead), yTop + w, 0.35);
  k.line(x0, yTop, U(0), yTop, 0.35);
  k.line(U(total), yTop, U(total + lead), yTop, 0.35);
  for (let i = 0; i < st.marks.length; i++) {
    const a = i * st.step;
    const corner = a + (d.going * d.going) / st.step;
    k.line(U(a), yTop, U(corner), yTop + st.notch * s, 0.35);
    k.line(U(corner), yTop + st.notch * s, U(a + st.step), yTop, 0.35);
    k.line(U(a), yTop - 1.5, U(a), yTop - 4, 0.15);
  }
  if (st.marks.length) {
    k.line(U(total), yTop - 1.5, U(total), yTop - 4, 0.15);
    k.dimH(U(0), U(st.step), yTop - 5.5, k.n(st.step, 1));
  }
  return N;
}

function footer(doc, T, k, title, name, lang) {
  const pages = doc.getNumberOfPages();
  const date = new Date().toLocaleDateString(lang === 'no' ? 'nb-NO' : 'en-GB');
  for (let i = 1; i <= pages; i++) {
    doc.setPage(i);
    const w = doc.internal.pageSize.getWidth();
    const h = doc.internal.pageSize.getHeight();
    k.line(15, h - 14, w - 15, h - 14, 0.1);
    k.text(T.disclaimer, 15, h - 10, { size: 7, gray: true, maxWidth: w - 30 });
    k.text(`${title}${name ? ` - ${name}` : ''} - ${date}`, 15, h - 5, { size: 7, gray: true });
    k.text(`${T.page} ${i} / ${pages}`, w - 15, h - 5, { size: 7, gray: true, align: 'right' });
  }
}

function heading(k, title, name, w) {
  k.text(title, 15, 18, { size: 16, bold: true });
  if (name) k.text(name, w - 15, 18, { size: 12, align: 'right' });
  k.line(15, 21, w - 15, 21, 0.4);
}

const keyRows = (T, k, d) => [
  [T.risers, `${d.risers}`],
  [T.riser, `${k.n(d.riser, 1)} mm`],
  [T.goings, `${d.goings}`],
  [T.going, `${k.n(d.going, 1)} mm`],
  [T.formula, `${k.n(d.formula)} mm`],
  [T.pitch, `${k.n(d.angle, 1)}°`],
  [T.height, `${k.n(d.height)} mm`],
  [T.run, `${k.n(d.run)} mm`],
  [T.width, `${k.n(d.input.width)} mm`],
];

const stringerRows = (T, k, d) => [
  [T.stepAlong, `${k.n(d.stringer.step, 1)} mm`],
  [T.levelCut, `${k.n(d.stringer.levelCut, 1)}°`],
  [T.plumbCut, `${k.n(d.stringer.plumbCut, 1)}°`],
  [T.firstRiser, `${k.n(d.stringer.firstRiser, 1)} mm`],
  [T.notch, `${k.n(d.stringer.notch)} mm`],
  [T.throat, `${k.n(d.stringer.throat)} mm`],
  [T.pitchLength, `${k.n(d.stringer.pitchLength)} mm`],
  [T.boardLength, `${k.n(d.stringer.boardLength)} mm`],
];

/** The table of marks, in as many columns as the rows need. Returns the y below it. */
function marksTable(T, k, d, x, y, w, maxY) {
  const marks = d.stringer.marks;
  const rowH = 5.2;
  const perCol = Math.max(1, Math.floor((maxY - y - 6) / rowH));
  const cols = Math.max(1, Math.ceil(marks.length / perCol));
  const colW = w / cols;
  for (let c = 0; c < cols; c++) {
    const cx = x + c * colW;
    const right = [cx + colW * 0.42, cx + colW * 0.68, cx + colW - 3];
    k.text(T.step, cx, y, { size: 8, bold: true });
    k.text(T.along, right[0], y, { size: 8, bold: true, align: 'right' });
    k.text(T.horizontal, right[1], y, { size: 8, bold: true, align: 'right' });
    k.text(T.vertical, right[2], y, { size: 8, bold: true, align: 'right' });
    k.line(cx, y + 1.5, cx + colW - 3, y + 1.5, 0.2);
    marks.slice(c * perCol, (c + 1) * perCol).forEach((m, i) => {
      const ry = y + 6 + i * rowH;
      k.text(`${m.n}`, cx, ry, { size: 9 });
      k.text(k.n(m.along, 1), right[0], ry, { size: 9, bold: true, align: 'right' });
      k.text(k.n(m.x, 1), right[1], ry, { size: 9, align: 'right' });
      k.text(k.n(m.y, 1), right[2], ry, { size: 9, align: 'right' });
    });
  }
  return y + 6 + Math.min(perCol, marks.length) * rowH + 2;
}

function plan(d, o) {
  const T = TEXT[o.lang];
  const doc = new jsPDF({ unit: 'mm', format: 'a4', orientation: 'landscape' });
  const k = tools(doc, o.lang);

  // Page 1: the side view to scale, and the main numbers.
  heading(k, T.plan, o.name, 297);
  const box = { x: 15, y: 26, w: 190, h: 150 };
  const N = elevation(doc, T, k, d, box);
  k.text(`${T.side} - ${T.scale} 1:${N}`, 15, 181, { size: 9, gray: true });
  // A scale bar, so a print that was shrunk can still be read.
  const bar = N <= 10 ? 500 : 1000;
  k.line(110, 180, 110 + bar / N, 180, 0.8);
  k.text(`${k.n(bar)} mm`, 112 + bar / N, 181, { size: 8 });
  k.text(T.numbers, 215, 32, { size: 11, bold: true });
  let y = k.rows(keyRows(T, k, d), 215, 40, 67, { size: 9, rowHeight: 6 });
  if (d.opening?.needed) y = k.rows([[T.opening, `${k.n(d.opening.length)} mm`]], 215, y + 3, 67, { size: 8, rowHeight: 6 });
  const ok = passes(d);
  k.text(`${T.check}: ${ok ? T.ok : T.deviation}`, 215, y + 8, { size: 11, bold: true });

  // Page 2: the stringer.
  doc.addPage('a4', 'portrait');
  heading(k, T.stringerLayout, o.name, 210);
  const sN = stringerDrawing(doc, T, k, d, { x: 15, y: 28, w: 180, h: 50 });
  k.text(`${T.stringer} - ${T.scale} 1:${sN}`, 15, 82, { size: 9, gray: true });
  k.text(T.stringerHelp, 15, 90, { size: 9, maxWidth: 180 });
  y = k.rows(stringerRows(T, k, d), 15, 104, 180);
  marksTable(T, k, d, 15, y + 6, 180, 275);

  // Page 3: parts and the check.
  doc.addPage('a4', 'portrait');
  heading(k, T.cutList, o.name, 210);
  const p = d.parts;
  k.text(T.part, 15, 30, { size: 9, bold: true });
  k.text(T.count, 120, 30, { size: 9, bold: true, align: 'right' });
  k.text(T.size, 195, 30, { size: 9, bold: true, align: 'right' });
  k.line(15, 31.8, 195, 31.8, 0.3);
  const parts = [
    [T.stringers, p.stringers.count, `${k.n(p.stringers.length)} x ${k.n(p.stringers.width)}`],
    [T.treads, p.treads.count, `${k.n(p.treads.length)} x ${k.n(p.treads.depth)} x ${k.n(p.treads.thickness)}`],
    [T.riserBoards, p.risers.count, `${k.n(p.risers.length)} x ${k.n(p.risers.height)}`],
    [T.rail, 1, `${k.n(p.rail.length)}`],
    [T.balusters, p.balusters.count, `${T.gap} ${k.n(p.balusters.gap)}`],
  ];
  y = 38;
  for (const [label, count, size] of parts) {
    k.text(label, 15, y);
    k.text(`${count}`, 120, y, { bold: true, align: 'right' });
    k.text(size, 195, y, { bold: true, align: 'right' });
    k.line(15, y + 1.8, 195, y + 1.8, 0.1);
    y += 7;
  }
  if (d.opening?.needed) {
    y = k.rows(
      [
        [T.opening, `${k.n(d.opening.length)} mm`],
        [T.openingFrom, `${k.n(d.opening.from)} mm`],
      ],
      15,
      y + 6,
      180,
    );
  }
  y += 10;
  k.text(T.check, 15, y, { size: 13, bold: true });
  k.text(ok ? T.allOk : T.notOk, 15, y + 7, { size: 10 });
  y += 15;
  for (const c of d.checks) {
    k.text(c.ok ? T.ok : c.kind === 'krav' ? T.deviation : T.advice, 15, y, { size: 9, bold: true });
    k.text(o.t(`check_${c.id}`)(c, o.f), 40, y, { size: 9, maxWidth: 120 });
    k.text(c.ref ? `TEK17 ${c.ref}` : c.kind === 'krav' ? T.rule : T.advice, 195, y, { size: 8, gray: true, align: 'right' });
    y += 8;
  }

  footer(doc, T, k, T.plan, o.name, o.lang);
  return doc;
}

function workshop(d, o) {
  const T = TEXT[o.lang];
  const doc = new jsPDF({ unit: 'mm', format: 'a4', orientation: 'portrait' });
  const k = tools(doc, o.lang);
  heading(k, T.workshop, o.name, 210);
  // The four numbers that matter most, large enough to read from across the bench.
  const big = [
    [T.riser, `${k.n(d.riser, 1)}`, `x ${d.risers}`],
    [T.going, `${k.n(d.going, 1)}`, `x ${d.goings}`],
    [T.stepAlong, `${k.n(d.stringer.step, 1)}`, 'mm'],
    [T.pitch, `${k.n(d.angle, 1)}°`, ''],
  ];
  big.forEach(([label, value, unit], i) => {
    const x = 15 + (i % 2) * 92;
    const y = 30 + Math.floor(i / 2) * 34;
    doc.setLineWidth(0.3);
    doc.rect(x, y, 88, 30);
    k.text(label, x + 3, y + 6, { size: 9, maxWidth: 82 });
    k.text(value, x + 3, y + 24, { size: 34, bold: true });
    k.text(unit, x + 85, y + 24, { size: 12, align: 'right' });
  });
  let y = k.rows(stringerRows(T, k, d).slice(1), 15, 106, 180, { size: 11, rowHeight: 7.5 });
  k.text(T.marks, 15, y + 6, { size: 11, bold: true });
  // The marks as a run of numbers, eight to a line.
  const marks = d.stringer.marks;
  const per = 8;
  marks.forEach((m, i) => {
    const x = 15 + (i % per) * 22.5;
    const my = y + 17 + Math.floor(i / per) * 12;
    if (my < 270) {
      k.text(`${m.n}`, x, my - 5.5, { size: 7, gray: true });
      k.text(k.n(m.along), x, my, { size: 13, bold: true });
    }
  });
  footer(doc, T, k, T.workshop, o.name, o.lang);
  return doc;
}

function template(d, o) {
  const T = TEXT[o.lang];
  // A4 holds an ordinary indoor step; a long or tall one goes on A3.
  const format = d.going <= 262 && d.riser <= 183 ? 'a4' : 'a3';
  const doc = new jsPDF({ unit: 'mm', format, orientation: 'landscape' });
  const k = tools(doc, o.lang);
  const H = doc.internal.pageSize.getHeight();
  // Title, instructions and ruler sit in the upper left corner, which the triangle leaves free.
  k.text(`${T.template} (${format.toUpperCase()})`, 15, 14, { size: 14, bold: true });
  k.text(T.templateHelp, 15, 21, { size: 9, maxWidth: 120 });
  const ry = 46;
  k.line(15, ry, 115, ry, 0.4);
  for (let i = 0; i <= 10; i++) k.line(15 + i * 10, ry, 15 + i * 10, ry - (i % 5 === 0 ? 4 : 2), 0.25);
  k.text(T.ruler, 15, ry + 5, { size: 9 });

  // The right angle is at the bottom right: going along the bottom, riser up the right side.
  const x0 = 20;
  const y0 = H - 20;
  const xr = x0 + d.going;
  const yt = y0 - d.riser;
  k.line(x0, y0, xr, y0, 0.3);
  k.line(xr, y0, xr, yt, 0.3);
  k.line(x0, y0, xr, yt, 0.5);
  k.line(xr - 6, y0, xr - 6, y0 - 6, 0.15);
  k.line(xr - 6, y0 - 6, xr, y0 - 6, 0.15);
  const a = (Math.atan2(d.riser, d.going) * 180) / Math.PI;
  k.text(`${T.going} ${k.n(d.going, 1)} mm`, x0 + d.going * 0.68, y0 - 3, { size: 11, bold: true, align: 'center' });
  k.text(`${T.riser} ${k.n(d.riser, 1)} mm`, xr - 3, y0 - d.riser * 0.5, { size: 11, bold: true, align: 'center', angle: 90 });
  k.text(`${T.edge}: ${k.n(d.stringer.step, 1)} mm`, (x0 + xr) / 2 - 3, (y0 + yt) / 2 - 4, { size: 10, align: 'center', angle: a });
  k.text(`${k.n(a, 1)}°`, x0 + 28, y0 - 3, { size: 9 });
  footer(doc, T, k, T.template, o.name, o.lang);
  return doc;
}

const BUILDERS = { plan, workshop, template };

/** Makes the document. `o`: { lang, name, t, f } where t and f are the page's translator and formatter. */
export function buildPdf(kind, d, o) {
  return BUILDERS[kind](d, o);
}

export function fileName(kind, name, lang) {
  const base = { plan: lang === 'no' ? 'arbeidstegning' : 'working-drawing', workshop: lang === 'no' ? 'verkstedark' : 'workshop-sheet', template: lang === 'no' ? 'trinnmal' : 'step-template' }[kind];
  const slug = (name ?? '').toLowerCase().replace(/æ/g, 'ae').replace(/ø/g, 'o').replace(/å/g, 'a').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40);
  return `${lang === 'no' ? 'trapp' : 'stair'}-${base}${slug ? `-${slug}` : ''}.pdf`;
}
