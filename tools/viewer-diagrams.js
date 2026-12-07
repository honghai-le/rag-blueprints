/*
 * rag-blueprints diagram engine.
 *
 * Draws the Mermaid diagrams in the docs as native SVG that follows the viewer's
 * theme. The Markdown keeps Mermaid source (GitHub still renders it); the viewer
 * parses that source and does its own layout, so no diagram library is loaded.
 *
 * Supported:
 *   flowchart / graph  TB, TD, BT, LR, RL; subgraphs (nested); node shapes
 *                      [] () ([]) [[]] [()] (()) {} {{}}; edges --> --- -.-> -.- ==> <-->;
 *                      labels as -- text --> and -->|text|; edges to and from subgraphs; A & B.
 *   sequenceDiagram    participant / actor (with "as"), ->> -->> -> --> -x --x -) --) messages,
 *                      notes (over, left of, right of), loop / alt / opt / par / critical / break.
 *
 * No dependencies. tools/build_viewer.py inlines this file into index.html.
 * It also runs under Node (module.exports) for layout tests.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.RBDiagrams = api;
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  /* ================= text ================= */

  // Fonts used for measuring. They must match the .dg-* styles in viewer-template.html.
  const FONTS = {
    node: '500 13px',
    edge: '400 11.5px',
    title: '650 11px',
    actor: '600 13px',
    msg: '400 12.5px',
    note: '400 12px'
  };
  const TITLE_TRACKING = 0.06; // em; matches letter-spacing on .dg-ctitle

  function approxWidth(text, font) {
    const size = parseFloat(String(FONTS[font] || '400 13px').split(' ')[1]);
    let w = 0;
    for (const ch of String(text)) w += /[ilI.,:;'|!]/.test(ch) ? 0.3 : /[mwMW@]/.test(ch) ? 0.85 : /[A-Z]/.test(ch) ? 0.66 : 0.55;
    return w * size;
  }

  function createMeasurer(family) {
    const cache = new Map();
    let ctx = null;
    try { ctx = document.createElement('canvas').getContext('2d'); } catch (e) { ctx = null; }
    return function measure(text, font) {
      const key = font + '\u0000' + text;
      let w = cache.get(key);
      if (w !== undefined) return w;
      const t = font === 'title' ? String(text).toUpperCase() : String(text);
      if (ctx) { ctx.font = FONTS[font] + ' ' + family; w = ctx.measureText(t).width; } else w = approxWidth(t, font);
      if (font === 'title') w += t.length * 11 * TITLE_TRACKING;
      cache.set(key, w);
      return w;
    };
  }

  function cleanLabel(s) {
    s = String(s == null ? '' : s).trim();
    if (s.length >= 2 && s[0] === '"' && s[s.length - 1] === '"') s = s.slice(1, -1);
    return s
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/#quot;/g, '"')
      .replace(/#(\d+);/g, (m, n) => String.fromCharCode(+n))
      .replace(/<[^>]+>/g, '')
      .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&')
      .replace(/\*\*([^*]+)\*\*/g, '$1')
      .replace(/`([^`]*)`/g, '$1')
      .split('\n').map(l => l.trim()).join('\n');
  }

  function wrapGreedy(text, maxW, measure) {
    const out = [];
    String(text).split('\n').forEach(par => {
      const words = par.split(/\s+/).filter(Boolean);
      if (!words.length) { out.push(''); return; }
      let line = words[0];
      for (let i = 1; i < words.length; i++) {
        const test = line + ' ' + words[i];
        if (measure(test) <= maxW) line = test; else { out.push(line); line = words[i]; }
      }
      out.push(line);
    });
    return out;
  }

  // Same number of lines as greedy wrapping, but with the narrowest width that keeps it,
  // so lines come out even instead of leaving one word alone on the last line.
  function wrapBalanced(text, maxW, measure) {
    const base = wrapGreedy(text, maxW, measure);
    if (base.length < 2) return base;
    const words = String(text).split(/\s+/).filter(Boolean);
    let lo = Math.max.apply(null, words.map(measure)), hi = maxW;
    if (lo >= hi) return base;
    for (let k = 0; k < 14; k++) {
      const mid = (lo + hi) / 2;
      if (wrapGreedy(text, mid, measure).length <= base.length) hi = mid; else lo = mid;
    }
    return wrapGreedy(text, hi + 0.01, measure);
  }

  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const f1 = v => (Math.round(v * 10) / 10).toString();

  /* ================= parsing ================= */

  function diagramError(msg, line) {
    const e = new Error(line ? 'Line ' + line + ': ' + msg : msg);
    e.line = line || 0;
    return e;
  }

  function parse(src) {
    const lines = String(src).replace(/\r\n?/g, '\n').split('\n');
    let first = 0;
    while (first < lines.length && (!lines[first].trim() || /^\s*%%/.test(lines[first]))) first++;
    if (first >= lines.length) throw diagramError('the diagram is empty');
    const head = lines[first].trim();
    if (/^(flowchart|graph)\b/i.test(head)) return parseFlow(lines, first);
    if (/^sequenceDiagram\b/.test(head)) return parseSeq(lines, first);
    throw diagramError('"' + head.split(/\s+/)[0] + '" diagrams are not supported by the viewer (only flowchart and sequenceDiagram)', first + 1);
  }

  const ID_RE = /^[\p{L}\p{N}_]+/u;
  const SHAPES = [
    ['([', '])', 'stadium'], ['[[', ']]', 'subroutine'], ['[(', ')]', 'cylinder'], ['((', '))', 'circle'],
    ['{{', '}}', 'hexagon'], ['[/', '/]', 'rect'], ['[/', '\\]', 'rect'], ['[\\', '\\]', 'rect'], ['[\\', '/]', 'rect'],
    ['(', ')', 'round'], ['[', ']', 'rect'], ['{', '}', 'decision'], ['>', ']', 'rect']
  ];
  const EDGE_PLAIN = /^(<)?(-{2,}>|={2,}>|-\.+->|-{3,}|={3,}|-\.+-|--[xo](?=\s))/;
  const EDGE_TEXT = /^(<)?(--|==|-\.)\s+(.+?)\s+(-{2,}>|={2,}>|\.+-+>|-{2,}-|={3,}|\.+-+)(?=[\s\p{L}\p{N}_]|$)/u;

  function parseNodeRef(s, i) {
    const m = ID_RE.exec(s.slice(i));
    if (!m) return null;
    const id = m[0];
    const j = i + id.length;
    for (const [open, close, shape] of SHAPES) {
      if (!s.startsWith(open, j)) continue;
      let k = j + open.length;
      if (s[k] === '"') {
        const q = s.indexOf('"', k + 1);
        if (q < 0) throw new Error('unclosed quote in node "' + id + '"');
        const text = s.slice(k + 1, q);
        k = q + 1;
        while (s[k] === ' ') k++;
        if (!s.startsWith(close, k)) continue;
        return { id, text, shape, end: k + close.length };
      }
      const q = s.indexOf(close, k);
      if (q < 0) continue;
      return { id, text: s.slice(k, q), shape, end: q + close.length };
    }
    return { id, end: j };
  }

  function edgeAttrs(lt, tok, label) {
    return {
      style: tok.indexOf('=') >= 0 ? 'thick' : tok.indexOf('.') >= 0 ? 'dotted' : 'solid',
      arrowEnd: /[>xo]$/.test(tok),
      arrowStart: !!lt,
      label: label ? cleanLabel(label) : ''
    };
  }

  function parseChain(line, touch, edges) {
    let i = 0;
    const ws = () => { while (i < line.length && /\s/.test(line[i])) i++; };
    const group = () => {
      const ids = [];
      for (;;) {
        ws();
        const r = parseNodeRef(line, i);
        if (!r) throw new Error('expected a node id at "' + line.slice(i, i + 24) + '"');
        touch(r);
        ids.push(r.id);
        i = r.end;
        ws();
        if (line[i] === '&') { i++; continue; }
        return ids;
      }
    };
    let left = group();
    while (i < line.length) {
      const rest = line.slice(i);
      let m, e;
      if ((m = EDGE_PLAIN.exec(rest))) { e = edgeAttrs(m[1], m[2], ''); i += m[0].length; }
      else if ((m = EDGE_TEXT.exec(rest))) { e = edgeAttrs(m[1], m[2] + m[4], m[3]); i += m[0].length; }
      else throw new Error('could not read "' + rest.slice(0, 24) + '"');
      const pm = /^\s*\|([^|]*)\|/.exec(line.slice(i));
      if (pm) { e.label = cleanLabel(pm[1]); i += pm[0].length; }
      const right = group();
      left.forEach(a => right.forEach(b => edges.push(Object.assign({ from: a, to: b, order: edges.length }, e))));
      left = right;
    }
  }

  function parseFlow(lines, first) {
    const m = /^(?:flowchart|graph)\s*(TB|TD|BT|LR|RL)?/i.exec(lines[first].trim());
    let dir = m && m[1] ? m[1].toUpperCase() : 'TB';
    if (dir === 'TD') dir = 'TB';
    const nodeMap = new Map(), nodes = [], edges = [], clusterMap = new Map(), clusters = [], stack = [];
    let auto = 0;
    const touch = ref => {
      let n = nodeMap.get(ref.id);
      if (!n) { n = { id: ref.id, label: ref.id, shape: 'rect', cluster: null, defined: false }; nodeMap.set(ref.id, n); nodes.push(n); }
      if (ref.text !== undefined) { n.label = cleanLabel(ref.text); n.shape = ref.shape; n.defined = true; }
      if (stack.length && !n.cluster) n.cluster = stack[stack.length - 1];
      return n;
    };
    for (let li = first + 1; li < lines.length; li++) {
      const line = lines[li].trim().replace(/;\s*$/, '');
      if (!line || line.startsWith('%%')) continue;
      try {
        let sm;
        if ((sm = /^subgraph\b\s*(.*)$/.exec(line))) {
          const rest = sm[1].trim();
          let id, title, mm;
          if ((mm = /^([^\s[\]"]+)\s*\[\s*([\s\S]*?)\s*\]$/.exec(rest))) { id = mm[1]; title = cleanLabel(mm[2]); }
          else if ((mm = /^"([\s\S]*)"$/.exec(rest))) { id = 'subgraph-' + (++auto); title = cleanLabel(mm[1]); }
          else if (rest) { id = rest; title = cleanLabel(rest); }
          else { id = 'subgraph-' + (++auto); title = ''; }
          if (clusterMap.has(id)) throw new Error('subgraph "' + id + '" is defined twice');
          const c = { id, title, parent: stack.length ? stack[stack.length - 1] : '', order: clusters.length };
          clusterMap.set(id, c);
          clusters.push(c);
          stack.push(id);
          continue;
        }
        if (line === 'end') {
          if (!stack.length) throw new Error('"end" without a matching subgraph');
          stack.pop();
          continue;
        }
        if (/^(classDef|class|style|linkStyle|click|direction|accTitle|accDescr)\b/.test(line)) continue;
        parseChain(line, touch, edges);
      } catch (err) {
        throw diagramError(err.message, li + 1);
      }
    }
    if (stack.length) throw diagramError('subgraph "' + stack[stack.length - 1] + '" is missing "end"');
    // An undefined "node" whose id is a subgraph id is a reference to that subgraph.
    edges.forEach(e => {
      ['from', 'to'].forEach(k => {
        const n = nodeMap.get(e[k]);
        if (clusterMap.has(e[k]) && (!n || !n.defined)) e[k + 'Cluster'] = true;
      });
    });
    const kept = nodes.filter(n => !(clusterMap.has(n.id) && !n.defined));
    kept.forEach((n, i) => { n.order = i; n.cluster = n.cluster || ''; delete n.defined; });
    if (!kept.length) throw diagramError('the flowchart has no nodes');
    return { type: 'flow', dir, nodes: kept, edges, clusters };
  }

  function parseSeq(lines, first) {
    const parts = [], pmap = new Map(), events = [], open = [];
    const part = (id, label) => {
      id = id.trim();
      let p = pmap.get(id);
      if (!p) { p = { id, label: cleanLabel(label || id), index: parts.length }; pmap.set(id, p); parts.push(p); }
      else if (label) p.label = cleanLabel(label);
      return p;
    };
    const MSG = /^([^\s:+<>-][^\s:+<>]*?)\s*(--?>>|--?>|--?x|--?\))\s*([+-]?)\s*([^\s:+-][^\s:]*?)\s*:\s*(.*)$/;
    for (let li = first + 1; li < lines.length; li++) {
      const line = lines[li].trim();
      if (!line || line.startsWith('%%')) continue;
      let m;
      try {
        if ((m = /^(participant|actor)\s+(.+?)(?:\s+as\s+(.+))?$/.exec(line))) { const p = part(m[2], m[3]); if (m[1] === 'actor') p.actor = true; continue; }
        if (/^(autonumber|activate|deactivate|create|destroy|title|accTitle|accDescr|links?|properties|details)\b/.test(line)) continue;
        if ((m = /^note\s+(left of|right of|over)\s+([^:]+?)\s*:\s*(.*)$/i.exec(line))) {
          const ids = m[2].split(',').map(s => s.trim()).filter(Boolean);
          events.push({ type: 'note', pos: m[1].toLowerCase(), parts: ids.map(id => part(id).index), text: cleanLabel(m[3]) });
          continue;
        }
        if ((m = /^(loop|alt|opt|par|critical|break|rect|box)\b\s*(.*)$/.exec(line))) {
          const f = { type: 'start', kind: m[1], text: m[1] === 'rect' ? '' : cleanLabel(m[2]) };
          events.push(f);
          open.push(f);
          continue;
        }
        if ((m = /^(else|and|option)\b\s*(.*)$/.exec(line))) {
          if (!open.length) throw new Error('"' + m[1] + '" outside a block');
          events.push({ type: 'divider', text: cleanLabel(m[2]) });
          continue;
        }
        if (line === 'end') {
          if (!open.length) throw new Error('"end" without a block');
          open.pop();
          events.push({ type: 'end' });
          continue;
        }
        if ((m = MSG.exec(line))) {
          const arrow = m[2];
          events.push({
            type: 'msg',
            from: part(m[1]).index,
            to: part(m[4]).index,
            dashed: arrow.startsWith('--'),
            head: /x$/.test(arrow) ? 'cross' : /\)$/.test(arrow) ? 'open' : />>$/.test(arrow) ? 'arrow' : 'none',
            text: cleanLabel(m[5])
          });
          continue;
        }
        throw new Error('could not read "' + line.slice(0, 32) + '"');
      } catch (err) {
        throw diagramError(err.message, li + 1);
      }
    }
    if (open.length) throw diagramError('a "' + open[open.length - 1].kind + '" block is missing "end"');
    if (!parts.length) throw diagramError('the sequence diagram has no participants');
    return { type: 'seq', participants: parts, events };
  }

  /* ================= flowchart layout ================= */

  const KIND = { decision: 'decision', hexagon: 'decision', stadium: 'terminal', circle: 'terminal', cylinder: 'store', subroutine: 'queue', rect: 'process', round: 'process' };

  const FLOW = {
    maxWTB: 190, maxWLR: 168, padX: 14, padY: 9, lineH: 17, minW: 64, minH: 38,
    labelMaxW: 150, labelLineH: 15, labelPadX: 7, labelPadY: 3,
    nodeSep: 30, dummySep: 14, pad: 16, titleH: 20, clusterSep: 26,
    laneSep: 9, minGapTB: 22, minGapLR: 26, margin: 14, portSep: 12, iterations: 80, sweeps: 24
  };

  function layoutFlow(model, opts) {
    opts = opts || {};
    const K = Object.assign({}, FLOW, opts.k || {});
    const dirName = String(opts.dir || model.dir || 'TB').toUpperCase().replace('TD', 'TB');
    const V = dirName === 'TB' || dirName === 'BT';
    const flip = dirName === 'BT' || dirName === 'RL';
    const measure = opts.measure || approxWidth;
    const mN = t => measure(t, 'node'), mE = t => measure(t, 'edge'), mT = t => measure(t, 'title');
    const minGap = V ? K.minGapTB : K.minGapLR;

    /* ---- clusters ---- */
    const CL = new Map();
    CL.set('', { id: '', title: '', parent: null, children: [], depth: -1, order: -1 });
    model.clusters.forEach(c => CL.set(c.id, { id: c.id, title: c.title, parent: c.parent || '', children: [], depth: 0, order: c.order }));
    model.clusters.forEach(c => CL.get(c.parent || '').children.push(c.id));
    (function depth(id, d) { const c = CL.get(id); c.depth = d; c.children.forEach(ch => depth(ch, d + 1)); })('', -1);
    const pathCache = new Map();
    const clusterPath = id => { // outermost → innermost, root excluded
      let p = pathCache.get(id);
      if (!p) { p = []; for (let c = id; c; c = CL.get(c).parent) p.unshift(c); pathCache.set(id, p); }
      return p;
    };
    const lca = (a, b) => {
      const pa = clusterPath(a), pb = clusterPath(b);
      let k = 0;
      while (k < pa.length && k < pb.length && pa[k] === pb[k]) k++;
      return k ? pa[k - 1] : '';
    };
    const childOnPath = (id, anc) => {
      if (id === anc) return null;
      const p = clusterPath(id);
      return p[anc ? p.indexOf(anc) + 1 : 0];
    };

    /* ---- nodes ---- */
    const N = model.nodes.map((n, i) => {
      const lines = wrapBalanced(n.label, V ? K.maxWTB : K.maxWLR, mN);
      const tw = Math.max(8, ...lines.map(mN));
      const shape = n.shape;
      let h = Math.max(lines.length * K.lineH + 2 * K.padY + (shape === 'cylinder' ? 12 : 0), K.minH);
      let w = tw + 2 * K.padX, inset = 0;
      if (shape === 'decision' || shape === 'hexagon') { inset = Math.min(18, h * 0.42); w += inset * 1.3; }
      else if (shape === 'stadium') w += h * 0.45;
      else if (shape === 'subroutine') w += 14;
      w = Math.max(w, K.minW);
      if (shape === 'circle') { w = h = Math.max(w, h); }
      return { i, id: n.id, label: n.label, lines, shape, kind: KIND[shape] || 'process', w, h, inset, cluster: CL.has(n.cluster) ? n.cluster : '' };
    });
    const nodeIdx = new Map(N.map(n => [n.id, n.i]));
    const subtree = new Map();
    CL.forEach((c, id) => subtree.set(id, []));
    N.forEach(n => { for (let c = n.cluster; c !== null; c = CL.get(c).parent) subtree.get(c).push(n.i); });

    /* ---- edges and ranking constraints ---- */
    const E = model.edges.map((e, k) => {
      const A = e.fromCluster ? (subtree.get(e.from) || []) : (nodeIdx.has(e.from) ? [nodeIdx.get(e.from)] : []);
      const B = e.toCluster ? (subtree.get(e.to) || []) : (nodeIdx.has(e.to) ? [nodeIdx.get(e.to)] : []);
      const overlap = (e.fromCluster || e.toCluster) && A.some(a => B.indexOf(a) >= 0);
      const selfLoop = !e.fromCluster && !e.toCluster && e.from === e.to;
      return { k, src: e, A, B, skip: !A.length || !B.length || overlap || selfLoop };
    });
    const RK = [];
    E.forEach(ed => {
      if (ed.skip) return;
      const w = ed.A.length * ed.B.length > 1 ? 0.25 : 1;
      ed.A.forEach(a => ed.B.forEach(b => { if (a !== b) RK.push({ a, b, w, rev: false }); }));
    });

    // cycle removal: DFS from sources first, in declaration order; edges to nodes on the stack flip
    const outRK = N.map(() => []);
    const indeg0 = N.map(() => 0);
    RK.forEach((r, idx) => { outRK[r.a].push(idx); indeg0[r.b]++; });
    const starts = N.map(n => n.i).sort((x, y) => (indeg0[x] ? 1 : 0) - (indeg0[y] ? 1 : 0) || x - y);
    const state = new Array(N.length).fill(0);
    starts.forEach(s => {
      if (state[s]) return;
      const st = [[s, 0]];
      state[s] = 1;
      while (st.length) {
        const top = st[st.length - 1];
        const v = top[0];
        if (top[1] < outRK[v].length) {
          const r = RK[outRK[v][top[1]++]];
          if (state[r.b] === 1) r.rev = true;
          else if (state[r.b] === 0) { state[r.b] = 1; st.push([r.b, 0]); }
        } else { state[v] = 2; st.pop(); }
      }
    });
    const dIn = N.map(() => []), dOut = N.map(() => []);
    RK.forEach(r => { const a = r.rev ? r.b : r.a, b = r.rev ? r.a : r.b; dOut[a].push(b); dIn[b].push(a); });

    /* ---- ranks (real nodes on even ranks; odd ranks carry edge labels and bends) ---- */
    const indeg = N.map(n => dIn[n.i].length);
    const topo = [];
    const queue = N.filter(n => !indeg[n.i]).map(n => n.i);
    while (queue.length) {
      const v = queue.shift();
      topo.push(v);
      dOut[v].forEach(u => { if (--indeg[u] === 0) queue.push(u); });
    }
    const rank = N.map(() => 0);
    topo.forEach(v => dOut[v].forEach(u => { rank[u] = Math.max(rank[u], rank[v] + 2); }));
    for (let it = 0; it < 8; it++) {
      (it % 2 ? topo.slice().reverse() : topo).forEach(v => {
        const ps = dIn[v], ss = dOut[v];
        if (!ps.length && !ss.length) return;
        let lo = -Infinity, hi = Infinity;
        ps.forEach(p => { lo = Math.max(lo, rank[p] + 2); });
        ss.forEach(s => { hi = Math.min(hi, rank[s] - 2); });
        if (!ps.length) { rank[v] = hi; return; }
        if (!ss.length) { rank[v] = lo; return; }
        const want = ps.map(p => rank[p] + 2).concat(ss.map(s => rank[s] - 2)).sort((x, y) => x - y);
        rank[v] = Math.max(lo, Math.min(hi, want[(want.length - 1) >> 1]));
      });
    }
    const isolated = N.map(n => !dIn[n.i].length && !dOut[n.i].length);
    const placed = N.map(n => !isolated[n.i]);
    let minRank = Infinity;
    N.forEach(n => { if (placed[n.i]) minRank = Math.min(minRank, rank[n.i]); });
    if (minRank === Infinity) minRank = 0;
    N.forEach(n => { if (placed[n.i]) rank[n.i] -= minRank; });
    // Unconnected nodes go after everything else in their subgraph, so nested
    // subgraphs read inside-out (like rings).
    (function visit(cid) {
      CL.get(cid).children.forEach(visit);
      const direct = N.filter(n => !placed[n.i] && n.cluster === cid);
      if (!direct.length) return;
      let mx = -2;
      if (cid) subtree.get(cid).forEach(i => { if (placed[i]) mx = Math.max(mx, rank[i]); });
      direct.forEach(n => { rank[n.i] = cid ? mx + 2 : 0; placed[n.i] = true; });
    })('');

    /* ---- routed edges: endpoints, dummies, label slots ---- */
    const rep = (list, other) => {
      let best = list[0], bd = Infinity;
      list.forEach(i => { const d = Math.abs(rank[i] - other); if (d < bd) { bd = d; best = i; } });
      return best;
    };
    const items = [];
    const mkItem = o => { o.id = items.length; o.up = []; o.down = []; items.push(o); return o; };
    const nodeItem = N.map(n => mkItem({ kind: 'node', n, rank: rank[n.i], os: V ? n.w : n.h, rs: V ? n.h : n.w, cluster: n.cluster }));
    const routed = [];
    const skipped = [];
    E.forEach(ed => {
      if (ed.skip) { skipped.push(ed.k); return; }
      const meanRank = l => l.reduce((s, i) => s + rank[i], 0) / l.length;
      const a = rep(ed.A, meanRank(ed.B));
      const b = rep(ed.B, rank[a]);
      if (a === b || rank[a] === rank[b]) { skipped.push(ed.k); return; }
      const rev = rank[a] > rank[b];
      const top = rev ? b : a, bot = rev ? a : b;
      const rt = { ed, a, b, rev, top, bot, segs: [] };
      const label = ed.src.label;
      let labelRank = -1;
      if (label) {
        rt.labelLines = wrapBalanced(label, K.labelMaxW, mE);
        rt.lw = Math.max(...rt.labelLines.map(mE)) + 2 * K.labelPadX;
        rt.lh = rt.labelLines.length * K.labelLineH + 2 * K.labelPadY;
        labelRank = rev ? rank[bot] - 1 : rank[top] + 1;
      }
      const cl = lca(N[top].cluster, N[bot].cluster);
      const chain = [nodeItem[top]];
      for (let r = rank[top] + 1; r < rank[bot]; r++) {
        const isLabel = r === labelRank;
        const d = mkItem({ kind: 'dummy', rank: r, os: isLabel ? (V ? rt.lw : rt.lh) : 0, rs: isLabel ? (V ? rt.lh : rt.lw) : 0, cluster: cl, label: isLabel, rt });
        if (isLabel) rt.labelItem = d;
        chain.push(d);
      }
      chain.push(nodeItem[bot]);
      for (let k = 0; k + 1 < chain.length; k++) {
        const p = chain[k], q = chain[k + 1];
        const w = p.kind === 'dummy' && q.kind === 'dummy' ? 6 : (p.kind === 'dummy' || q.kind === 'dummy') ? 2 : 1;
        p.down.push({ it: q, w });
        q.up.push({ it: p, w });
      }
      rt.chain = chain;
      routed.push(rt);
    });

    /* ---- subgraph spans; fillers keep a subgraph's box closed on rows where it has nothing ---- */
    const span = new Map();
    CL.forEach((c, id) => {
      if (!id) return;
      const l = subtree.get(id);
      if (!l.length) return;
      let lo = Infinity, hi = -Infinity;
      l.forEach(i => { lo = Math.min(lo, rank[i]); hi = Math.max(hi, rank[i]); });
      span.set(id, [lo, hi]);
    });
    const present = new Map();
    span.forEach((s, id) => present.set(id, new Set()));
    const mark = (cid, r) => { for (let c = cid; c; c = CL.get(c).parent) if (present.has(c)) present.get(c).add(r); };
    items.forEach(it => mark(it.cluster, it.rank));
    Array.from(span.keys()).sort((x, y) => CL.get(y).depth - CL.get(x).depth).forEach(id => {
      const s = span.get(id);
      for (let r = s[0]; r <= s[1]; r++) {
        if (!present.get(id).has(r)) { mkItem({ kind: 'fill', rank: r, os: 0, rs: 0, cluster: id }); mark(id, r); }
      }
    });
    const maxRank = Math.max(0, ...items.map(it => it.rank));

    /* ---- ordering: barycenter sweeps, subgraphs kept contiguous and in one order on every row ---- */
    // Initial order: depth-first discovery. Variants (children or roots reversed) give the
    // sweeps different starting points; the one with the fewest crossings wins.
    function initialKeys(variant) {
      let counter = 0;
      const key0 = new Map();
      const visit = it => {
        if (key0.has(it.id)) return;
        key0.set(it.id, counter++);
        (variant === 1 ? it.down.slice().reverse() : it.down).forEach(d => visit(d.it));
      };
      N.slice().sort((x, y) => rank[x.i] - rank[y.i] || (variant === 2 ? y.i - x.i : x.i - y.i)).forEach(n => visit(nodeItem[n.i]));
      const clusterMinKey = new Map();
      items.forEach(it => {
        if (!key0.has(it.id)) return;
        for (let c = it.cluster; c; c = CL.get(c).parent) clusterMinKey.set(c, Math.min(clusterMinKey.has(c) ? clusterMinKey.get(c) : Infinity, key0.get(it.id)));
      });
      items.forEach(it => { if (!key0.has(it.id)) key0.set(it.id, clusterMinKey.has(it.cluster) ? clusterMinKey.get(it.cluster) + 0.5 : counter++); });
      return key0;
    }

    function sortKeepingUndefined(entries) {
      const def = entries.filter(e => e.key !== undefined).sort((a, b) => a.key - b.key || a.idx - b.idx);
      let j = 0;
      return entries.map(e => (e.key !== undefined ? def[j++] : e));
    }
    function arrange(list, keyOf, corder) {
      return (function inside(cid, lst) {
        const entries = [], groups = new Map();
        lst.forEach((it, idx) => {
          const cc = childOnPath(it.cluster, cid);
          if (cc === null) { entries.push({ leaf: it, idx, key: keyOf(it) }); return; }
          let g = groups.get(cc);
          if (!g) { g = { cluster: cc, items: [], idx }; groups.set(cc, g); entries.push(g); }
          g.items.push(it);
        });
        groups.forEach(g => {
          const ks = g.items.map(keyOf).filter(k => k !== undefined);
          g.key = ks.length ? ks.reduce((s, k) => s + k, 0) / ks.length : undefined;
        });
        const sorted = sortKeepingUndefined(entries);
        if (corder) {
          const slots = [], cls = [];
          sorted.forEach((en, i) => { if (en.cluster) { slots.push(i); cls.push(en); } });
          cls.sort((a, b) => (corder[a.cluster] - corder[b.cluster]) || (CL.get(a.cluster).order - CL.get(b.cluster).order));
          slots.forEach((s, j) => { sorted[s] = cls[j]; });
        }
        const out = [];
        sorted.forEach(en => { if (en.leaf) out.push(en.leaf); else out.push.apply(out, inside(en.cluster, en.items)); });
        return out;
      })('', list);
    }
    function clusterOrderOf(order) {
      const sum = new Map(), cnt = new Map();
      order.forEach(L => {
        const n = Math.max(1, L.length - 1);
        L.forEach((it, idx) => {
          for (let c = it.cluster; c; c = CL.get(c).parent) { sum.set(c, (sum.get(c) || 0) + idx / n); cnt.set(c, (cnt.get(c) || 0) + 1); }
        });
      });
      const o = {};
      sum.forEach((s, c) => { o[c] = s / cnt.get(c); });
      return o;
    }
    function pairCross(order, r) {
      if (r < 0 || r + 1 >= order.length) return 0;
      const pos = new Map(order[r + 1].map((x, i) => [x.id, i]));
      const sg = [];
      let total = 0;
      order[r].forEach((x, i) => x.down.forEach(d => sg.push([i, pos.get(d.it.id)])));
      for (let a = 0; a < sg.length; a++) for (let b = a + 1; b < sg.length; b++) if ((sg[a][0] - sg[b][0]) * (sg[a][1] - sg[b][1]) < 0) total++;
      return total;
    }
    function countCross(order) {
      let total = 0;
      for (let r = 0; r + 1 < order.length; r++) total += pairCross(order, r);
      return total;
    }
    const byIndex = L => { const p = new Map(L.map((x, i) => [x.id, i])); return x => p.get(x.id); };
    const layers = [];
    for (let r = 0; r <= maxRank; r++) layers.push([]);
    items.forEach(it => layers[it.rank].push(it));
    const bary = (nbs, pos) => {
      if (!nbs.length) return undefined;
      let s = 0;
      nbs.forEach(nb => { s += pos.get(nb.it.id); });
      return s / nbs.length;
    };
    function orderFrom(key0) {
      let order = layers.map(L => arrange(L, it => key0.get(it.id), null));
      { const co = clusterOrderOf(order); order = order.map(L => arrange(L, byIndex(L), co)); }
      let best = order.map(L => L.slice()), bestC = countCross(order);
      for (let it = 0; it < K.sweeps && bestC > 0; it++) {
        const co = clusterOrderOf(order);
        const pos = new Map();
        order.forEach(L => L.forEach((x, i) => pos.set(x.id, i)));
        if (it % 2 === 0) {
          for (let r = 1; r <= maxRank; r++) { order[r] = arrange(order[r], x => bary(x.up, pos), co); order[r].forEach((x, i) => pos.set(x.id, i)); }
        } else {
          for (let r = maxRank - 1; r >= 0; r--) { order[r] = arrange(order[r], x => bary(x.down, pos), co); order[r].forEach((x, i) => pos.set(x.id, i)); }
        }
        const c = countCross(order);
        if (c < bestC) { bestC = c; best = order.map(L => L.slice()); }
      }
      order = best;
      { const co = clusterOrderOf(order); order = order.map(L => arrange(L, byIndex(L), co)); }
      // Transpose: swap neighbours in the same subgraph when that removes crossings.
      for (let pass = 0; pass < 6; pass++) {
        let improved = false;
        for (let r = 0; r <= maxRank; r++) {
          const L = order[r];
          for (let i = 0; i + 1 < L.length; i++) {
            const a = L[i], b = L[i + 1];
            if (a.cluster !== b.cluster) continue;
            const before = pairCross(order, r - 1) + pairCross(order, r);
            L[i] = b; L[i + 1] = a;
            if (pairCross(order, r - 1) + pairCross(order, r) < before) improved = true;
            else { L[i] = a; L[i + 1] = b; }
          }
        }
        if (!improved) break;
      }
      bestC = countCross(order);
      return { order, crossings: bestC };
    }
    let order = null, bestC = Infinity;
    for (let variant = 0; variant < 3 && bestC > 0; variant++) {
      const r = orderFrom(initialKeys(variant));
      if (r.crossings < bestC) { bestC = r.crossings; order = r.order; }
    }

    /* ---- positions along the row: springs on edges + separation constraints ---- */
    const X = [];
    items.forEach(() => X.push(0));
    const Lv = new Map(), Rv = new Map(), borderDepth = new Map();
    span.forEach((s, c) => { Lv.set(c, X.length); X.push(0); Rv.set(c, X.length); X.push(0); borderDepth.set(Lv.get(c), CL.get(c).depth); borderDepth.set(Rv.get(c), CL.get(c).depth); });
    const conMap = new Map();
    const addCon = (a, b, g) => { const key = a + ',' + b; const old = conMap.get(key); if (!old) conMap.set(key, [a, b, g]); else if (old[2] < g) old[2] = g; };
    const titleO = V ? 0 : K.titleH;
    const sepItems = (a, b) => {
      const na = a.kind === 'node', nb = b.kind === 'node';
      if (na && nb) return K.nodeSep;
      if (na || nb) return K.nodeSep * 0.6;
      return a.label || b.label ? K.dummySep + 2 : K.dummySep;
    };
    const varOf = el => (el.it ? el.it.id : el.b === 'L' ? Lv.get(el.c) : Rv.get(el.c));
    order.forEach(L => {
      const seq = [];
      let path = [];
      L.forEach(it => {
        const target = clusterPath(it.cluster);
        let k = 0;
        while (k < path.length && k < target.length && path[k] === target[k]) k++;
        for (let j = path.length - 1; j >= k; j--) seq.push({ b: 'R', c: path[j] });
        for (let j = k; j < target.length; j++) seq.push({ b: 'L', c: target[j] });
        path = target;
        seq.push({ it });
      });
      for (let j = path.length - 1; j >= 0; j--) seq.push({ b: 'R', c: path[j] });
      for (let i = 0; i + 1 < seq.length; i++) {
        const x = seq[i], y = seq[i + 1];
        const hx = x.it ? x.it.os / 2 : 0, hy = y.it ? y.it.os / 2 : 0;
        let s;
        if (x.it && y.it) s = sepItems(x.it, y.it);
        else if (x.b === 'L' && (y.it || y.b === 'L')) s = K.pad + titleO;
        else if ((x.it || x.b === 'R') && y.b === 'R') s = K.pad;
        else if (x.b === 'R' && y.b === 'L') s = K.clusterSep;
        else if (x.b === 'L' && y.b === 'R') s = 2 * K.pad + titleO;
        else s = K.nodeSep * 0.7;
        addCon(varOf(x), varOf(y), hx + hy + s);
      }
    });
    if (V) span.forEach((s, c) => { const t = CL.get(c).title; if (t) addCon(Lv.get(c), Rv.get(c), mT(t) + 2 * K.pad); });
    const cons = Array.from(conMap.values());
    const succ = new Map(), pred = new Map();
    cons.forEach(c => {
      if (!succ.has(c[0])) succ.set(c[0], []);
      succ.get(c[0]).push(c);
      if (!pred.has(c[1])) pred.set(c[1], []);
      pred.get(c[1]).push(c);
    });
    const Lsorted = Array.from(Lv.values()).sort((a, b) => borderDepth.get(b) - borderDepth.get(a));
    const Rsorted = Array.from(Rv.values()).sort((a, b) => borderDepth.get(b) - borderDepth.get(a));
    function topoPush(x) {
      const n = x.length, deg = new Array(n).fill(0);
      cons.forEach(c => { deg[c[1]]++; });
      const q = [];
      for (let i = 0; i < n; i++) if (!deg[i]) q.push(i);
      let seen = 0;
      while (q.length) {
        const v = q.pop();
        seen++;
        (succ.get(v) || []).forEach(c => { if (x[c[1]] < x[v] + c[2]) x[c[1]] = x[v] + c[2]; if (--deg[c[1]] === 0) q.push(c[1]); });
      }
      return seen === n;
    }
    function tighten(x) {
      Lsorted.forEach(v => { let m = Infinity; (succ.get(v) || []).forEach(c => { m = Math.min(m, x[c[1]] - c[2]); }); if (m < Infinity) x[v] = m; });
      Rsorted.forEach(v => { let m = -Infinity; (pred.get(v) || []).forEach(c => { m = Math.max(m, x[c[0]] + c[2]); }); if (m > -Infinity) x[v] = m; });
    }
    function project(x, passes) {
      for (let p = 0; p < passes; p++) {
        let worst = 0;
        for (let k = 0; k < cons.length; k++) {
          const c = cons[k];
          const v = x[c[0]] + c[2] - x[c[1]];
          if (v > 0.01) { x[c[0]] -= v / 2; x[c[1]] += v / 2; if (v > worst) worst = v; }
        }
        if (worst < 0.05) break;
      }
    }
    const acyclic = topoPush(X);
    const nbrs = items.map(it => it.up.concat(it.down));
    const flat = [];
    order.forEach(L => L.forEach(it => flat.push(it)));
    for (let iter = 0; iter < K.iterations; iter++) {
      (iter % 2 ? flat.slice().reverse() : flat).forEach(it => {
        const nb = nbrs[it.id];
        if (!nb.length) return;
        let s = 0, w = 0;
        nb.forEach(d => { s += X[d.it.id] * d.w; w += d.w; });
        X[it.id] = s / w;
      });
      tighten(X);
      project(X, 40);
    }
    topoPush(X);
    tighten(X);
    // Straighten long edges: put each run of bend points on one line wherever every
    // row it crosses has room, so the edge reads as one straight track, not a wobble.
    const loOf = v => { let m = -Infinity; (pred.get(v) || []).forEach(c => { m = Math.max(m, X[c[0]] + c[2]); }); return m; };
    const hiOf = v => { let m = Infinity; (succ.get(v) || []).forEach(c => { m = Math.min(m, X[c[1]] - c[2]); }); return m; };
    routed.slice().sort((a, b) => b.chain.length - a.chain.length).forEach(rt => {
      const ds = rt.chain.slice(1, -1);
      if (ds.length < 2) return;
      let k = 0;
      while (k < ds.length) {
        let lo = loOf(ds[k].id), hi = hiOf(ds[k].id), j = k + 1;
        while (j < ds.length) {
          const l2 = Math.max(lo, loOf(ds[j].id)), h2 = Math.min(hi, hiOf(ds[j].id));
          if (l2 > h2) break;
          lo = l2; hi = h2; j++;
        }
        const run = ds.slice(k, j);
        const anchors = run.map(d => X[d.id]);
        if (k === 0) anchors.push(X[rt.chain[0].id]);
        if (j === ds.length) anchors.push(X[rt.chain[rt.chain.length - 1].id]);
        let best = 0, bestCost = Infinity;
        anchors.forEach(a => {
          const c = Math.max(lo, Math.min(hi, a));
          const cost = anchors.reduce((s, b) => s + Math.abs(b - c), 0);
          if (cost < bestCost - 0.01) { bestCost = cost; best = c; }
        });
        if (run.length > 1) run.forEach(d => { X[d.id] = best; });
        k = j;
      }
    });
    tighten(X);

    /* ---- ports: where edges attach on a node's side ---- */
    const portRange = (n, c) => {
      const half = (V ? n.w : n.h) / 2;
      let inset;
      if (V) {
        if (n.shape === 'circle') inset = half;
        else if (n.shape === 'stadium') inset = n.h / 2;
        else if (n.kind === 'decision') inset = n.inset + 6;
        else inset = Math.min(16, half * 0.4);
      } else if (n.shape === 'circle' || n.shape === 'stadium' || n.kind === 'decision') inset = half;
      else inset = Math.min(10, half * 0.3);
      return inset >= half ? [c, c] : [c - half + inset, c + half - inset];
    };
    const conns = new Map();
    const addConn = (it, side, sg, ideal) => {
      const key = it.id + ':' + side;
      if (!conns.has(key)) conns.set(key, { it, side, list: [] });
      conns.get(key).list.push({ sg, ideal });
    };
    const segs = [];
    routed.forEach(rt => {
      for (let k = 0; k + 1 < rt.chain.length; k++) {
        const p = rt.chain[k], q = rt.chain[k + 1];
        const sg = { rt, p, q, r: p.rank, po: X[p.id], qo: X[q.id] };
        segs.push(sg);
        rt.segs.push(sg);
        let ip = X[q.id], iq = X[p.id];
        if (p.kind === 'node' && q.kind === 'node') {
          // Direct link: if the two sides overlap, attach both ends at one shared point so it runs straight.
          const a = portRange(p.n, X[p.id]), b = portRange(q.n, X[q.id]);
          const lo = Math.max(a[0], b[0]), hi = Math.min(a[1], b[1]);
          if (lo <= hi) ip = iq = Math.max(lo, Math.min(hi, (X[p.id] + X[q.id]) / 2));
        }
        if (p.kind === 'node') addConn(p, 'hi', sg, ip);
        if (q.kind === 'node') addConn(q, 'lo', sg, iq);
      }
    });
    conns.forEach(({ it, side, list }) => {
      const [lo, hi] = portRange(it.n, X[it.id]);
      list.sort((a, b) => a.ideal - b.ideal);
      const m = list.length;
      let ps;
      if (hi - lo < 0.5) ps = list.map(() => (lo + hi) / 2);
      else if ((m - 1) * K.portSep > hi - lo) ps = list.map((_, i) => lo + (hi - lo) * i / (m - 1));
      else {
        ps = list.map(c => Math.max(lo, Math.min(hi, c.ideal)));
        for (let i = 1; i < m; i++) ps[i] = Math.max(ps[i], ps[i - 1] + K.portSep);
        if (ps[m - 1] > hi) { ps[m - 1] = hi; for (let i = m - 2; i >= 0; i--) ps[i] = Math.min(ps[i], ps[i + 1] - K.portSep); }
      }
      list.forEach((c, i) => {
        let v = ps[i];
        if (Math.abs(v - c.ideal) < 4 && m === 1) v = c.ideal;
        if (side === 'hi') c.sg.po = v; else c.sg.qo = v;
      });
    });

    /* ---- lanes: each bend between two rows gets its own track ---- */
    const laneCount = new Array(maxRank + 1).fill(0);
    const gapSegs = layers.map(() => []);
    segs.forEach(sg => { if (Math.abs(sg.po - sg.qo) > 0.5) gapSegs[sg.r].push(sg); else { sg.straight = true; sg.qo = sg.po; } });
    gapSegs.forEach((js, r) => {
      if (!js.length) return;
      const parent = js.map((_, i) => i);
      const find = i => (parent[i] === i ? i : (parent[i] = find(parent[i])));
      const seen = new Map();
      js.forEach((sg, i) => {
        [['s', sg.p, sg.po], ['t', sg.q, sg.qo]].forEach(([end, it, o]) => {
          if (it.kind !== 'node') return;
          const key = end + it.id + ':' + Math.round(o);
          if (seen.has(key)) parent[find(i)] = find(seen.get(key)); else seen.set(key, i);
        });
      });
      const groups = new Map();
      js.forEach((sg, i) => { const g = find(i); if (!groups.has(g)) groups.set(g, []); groups.get(g).push(sg); });
      const G = Array.from(groups.values()).map(list => {
        let lo = Infinity, hi = -Infinity, dir = 0, from = 0;
        list.forEach(sg => { lo = Math.min(lo, sg.po, sg.qo); hi = Math.max(hi, sg.po, sg.qo); dir += Math.sign(sg.qo - sg.po); from += sg.po; });
        return { list, lo, hi, right: dir >= 0, from: from / list.length };
      });
      const ordered = G.filter(g => g.right).sort((a, b) => b.from - a.from || b.hi - a.hi)
        .concat(G.filter(g => !g.right).sort((a, b) => a.from - b.from || a.lo - b.lo));
      ordered.forEach((g, i) => {
        let lane = 0;
        for (let j = 0; j < i; j++) { const h = ordered[j]; if (h.lo < g.hi + 6 && g.lo < h.hi + 6) lane = Math.max(lane, h.lane + 1); }
        g.lane = lane;
        g.list.forEach(sg => { sg.lane = lane; });
      });
      laneCount[r] = 1 + Math.max(...ordered.map(g => g.lane));
    });

    /* ---- rows: sizes, subgraph bands, lane space ---- */
    const rowSize = order.map(L => Math.max(0, ...L.map(it => it.rs)));
    const band = c => K.pad + (V && CL.get(c).title ? K.titleH : 0);
    const startDepth = c => {
      const s = span.get(c)[0];
      let m = 0;
      CL.get(c).children.forEach(ch => { if (span.has(ch) && span.get(ch)[0] === s) m = Math.max(m, startDepth(ch)); });
      return band(c) + m;
    };
    const endDepth = c => {
      const e = span.get(c)[1];
      let m = 0;
      CL.get(c).children.forEach(ch => { if (span.has(ch) && span.get(ch)[1] === e) m = Math.max(m, endDepth(ch)); });
      return K.pad + m;
    };
    const startBand = new Array(maxRank + 2).fill(0), endBand = new Array(maxRank + 1).fill(0);
    span.forEach((s, c) => { startBand[s[0]] = Math.max(startBand[s[0]], startDepth(c)); endBand[s[1]] = Math.max(endBand[s[1]], endDepth(c)); });
    const laneRegion = r => Math.max(minGap, (laneCount[r] + 1) * K.laneSep);
    const rowTop = [];
    let totalR = 0;
    const placeRows = () => {
      let acc = K.margin + startBand[0];
      for (let r = 0; r <= maxRank; r++) {
        rowTop[r] = acc;
        acc += rowSize[r];
        if (r < maxRank) acc += endBand[r] + laneRegion(r) + startBand[r + 1];
      }
      totalR = acc + endBand[maxRank] + K.margin;
    };
    const clusterR = c => {
      const s = span.get(c);
      return [rowTop[s[0]] - startDepth(c), rowTop[s[1]] + rowSize[s[1]] + endDepth(c)];
    };
    placeRows();
    if (!V) { // in LR the title runs along the rank axis, so the box must be long enough for it
      for (let pass = 0; pass < 3; pass++) {
        let grew = false;
        span.forEach((s, c) => {
          const t = CL.get(c).title;
          if (!t) return;
          const [a, b] = clusterR(c);
          const need = mT(t) + 2 * K.pad - (b - a);
          if (need > 0.5) { rowSize[s[1]] += need; grew = true; }
        });
        if (!grew) break;
        placeRows();
      }
    }
    const rc = it => rowTop[it.rank] + rowSize[it.rank] / 2;
    const laneR = (r, lane) => {
      const n = laneCount[r];
      const start = rowTop[r] + rowSize[r] + endBand[r];
      return start + laneRegion(r) / 2 + (lane - (n - 1) / 2) * K.laneSep;
    };
    const boundary = (it, side, o) => {
      const n = it.n, c = rc(it), halfR = (V ? n.h : n.w) / 2;
      let d = halfR;
      const dx = Math.abs(o - X[it.id]);
      if (n.shape === 'circle') d = Math.sqrt(Math.max(0, halfR * halfR - dx * dx));
      else if (V && n.shape === 'cylinder') { const rx = n.w / 2, ry = 6, t = Math.min(1, dx / rx); d = halfR - ry + ry * Math.sqrt(1 - t * t); }
      return side === 'lo' ? c - d : c + d;
    };

    /* ---- geometry in screen space ---- */
    const toXY = (o, r) => { const rr = flip ? totalR - r : r; return V ? [o, rr] : [rr, o]; };
    const simplify = pts => {
      const out = [];
      pts.forEach(p => {
        const q = out[out.length - 1];
        if (q && Math.abs(q[0] - p[0]) < 0.01 && Math.abs(q[1] - p[1]) < 0.01) return;
        out.push(p);
      });
      for (let i = out.length - 2; i > 0; i--) {
        const a = out[i - 1], b = out[i], c = out[i + 1];
        if ((Math.abs(a[0] - b[0]) < 0.01 && Math.abs(b[0] - c[0]) < 0.01) || (Math.abs(a[1] - b[1]) < 0.01 && Math.abs(b[1] - c[1]) < 0.01)) out.splice(i, 1);
      }
      return out;
    };

    const clustersOut = [];
    span.forEach((s, c) => {
      const [r0, r1] = clusterR(c);
      const o0 = X[Lv.get(c)], o1 = X[Rv.get(c)];
      const p0 = toXY(o0, r0), p1 = toXY(o1, r1);
      const x = Math.min(p0[0], p1[0]), y = Math.min(p0[1], p1[1]);
      clustersOut.push({ id: c, title: CL.get(c).title, parent: CL.get(c).parent, depth: CL.get(c).depth, x, y, w: Math.abs(p1[0] - p0[0]), h: Math.abs(p1[1] - p0[1]) });
    });
    const clusterRect = new Map(clustersOut.map(c => [c.id, c]));

    const nodesOut = N.map(n => {
      const it = nodeItem[n.i];
      const [x, y] = toXY(X[it.id], rc(it));
      return { i: n.i, id: n.id, label: n.label, lines: n.lines, shape: n.shape, kind: n.kind, inset: n.inset, cluster: n.cluster, x, y, w: n.w, h: n.h };
    });

    const clip = (pts, rect, atStart) => {
      const inside = p => p[0] > rect.x + 0.01 && p[0] < rect.x + rect.w - 0.01 && p[1] > rect.y + 0.01 && p[1] < rect.y + rect.h - 0.01;
      const seq = atStart ? pts.slice() : pts.slice().reverse();
      for (let i = 0; i + 1 < seq.length; i++) {
        const a = seq[i], b = seq[i + 1];
        if (!inside(a)) return pts;
        if (inside(b)) continue;
        let t = 1;
        const dx = b[0] - a[0], dy = b[1] - a[1];
        [[rect.x, 0], [rect.x + rect.w, 0], [rect.y, 1], [rect.y + rect.h, 1]].forEach(([v, ax]) => {
          const d = ax ? dy : dx, s0 = ax ? a[1] : a[0];
          if (Math.abs(d) < 1e-9) return;
          const tt = (v - s0) / d;
          if (tt > 0 && tt < t) t = tt;
        });
        const cut = [a[0] + dx * t, a[1] + dy * t];
        const rest = [cut].concat(seq.slice(i + 1));
        return atStart ? rest : rest.reverse();
      }
      return pts;
    };

    const edgesOut = [];
    routed.forEach(rt => {
      const pts = [];
      rt.segs.forEach((sg, k) => {
        if (k === 0) pts.push([sg.po, boundary(sg.p, 'hi', sg.po)]);
        if (!sg.straight) { const lr = laneR(sg.r, sg.lane); pts.push([sg.po, lr], [sg.qo, lr]); }
        if (sg.q.kind === 'dummy') pts.push([sg.qo, rowTop[sg.q.rank]], [sg.qo, rowTop[sg.q.rank] + rowSize[sg.q.rank]]);
        else pts.push([sg.qo, boundary(sg.q, 'lo', sg.qo)]);
      });
      let xy = simplify(pts.map(p => toXY(p[0], p[1])));
      if (rt.rev) xy.reverse();
      const src = rt.ed.src;
      if (src.fromCluster && clusterRect.has(src.from)) xy = clip(xy, clusterRect.get(src.from), true);
      if (src.toCluster && clusterRect.has(src.to)) xy = clip(xy, clusterRect.get(src.to), false);
      let labelBox = null;
      if (rt.labelItem) {
        const [lx, ly] = toXY(X[rt.labelItem.id], rc(rt.labelItem));
        labelBox = { x: lx - rt.lw / 2, y: ly - rt.lh / 2, w: rt.lw, h: rt.lh };
      }
      edgesOut.push({
        k: rt.ed.k, from: src.from, to: src.to, fromCluster: !!src.fromCluster, toCluster: !!src.toCluster,
        fromNode: N[rt.a].id, toNode: N[rt.b].id, back: rt.rev,
        label: src.label, labelLines: rt.labelLines || [], labelBox, style: src.style,
        arrowStart: src.arrowStart, arrowEnd: src.arrowEnd, points: xy
      });
    });

    /* ---- normalize to a tight box ---- */
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    const grow = (x0, y0, x1, y1) => { minX = Math.min(minX, x0); minY = Math.min(minY, y0); maxX = Math.max(maxX, x1); maxY = Math.max(maxY, y1); };
    nodesOut.forEach(n => grow(n.x - n.w / 2, n.y - n.h / 2, n.x + n.w / 2, n.y + n.h / 2));
    clustersOut.forEach(c => grow(c.x, c.y, c.x + c.w, c.y + c.h));
    edgesOut.forEach(e => { e.points.forEach(p => grow(p[0], p[1], p[0], p[1])); if (e.labelBox) grow(e.labelBox.x, e.labelBox.y, e.labelBox.x + e.labelBox.w, e.labelBox.y + e.labelBox.h); });
    const dx = K.margin - minX, dy = K.margin - minY;
    nodesOut.forEach(n => { n.x += dx; n.y += dy; });
    clustersOut.forEach(c => { c.x += dx; c.y += dy; });
    edgesOut.forEach(e => { e.points = e.points.map(p => [p[0] + dx, p[1] + dy]); if (e.labelBox) { e.labelBox.x += dx; e.labelBox.y += dy; } });

    return {
      type: 'flow', dir: dirName, width: Math.ceil(maxX + dx + K.margin), height: Math.ceil(maxY + dy + K.margin),
      nodes: nodesOut, edges: edgesOut, clusters: clustersOut.sort((a, b) => a.depth - b.depth),
      stats: { crossings: bestC, skippedEdges: skipped, acyclic }
    };
  }

  /* ================= flowchart rendering ================= */

  function roundedPath(pts, rad) {
    if (!pts.length) return '';
    let d = 'M' + f1(pts[0][0]) + ' ' + f1(pts[0][1]);
    for (let i = 1; i < pts.length - 1; i++) {
      const [x0, y0] = pts[i - 1], [x1, y1] = pts[i], [x2, y2] = pts[i + 1];
      const l1 = Math.hypot(x1 - x0, y1 - y0), l2 = Math.hypot(x2 - x1, y2 - y1);
      const r = Math.min(rad, l1 / 2, l2 / 2);
      if (r < 0.5) { d += 'L' + f1(x1) + ' ' + f1(y1); continue; }
      const ax = x1 - (x1 - x0) / l1 * r, ay = y1 - (y1 - y0) / l1 * r;
      const bx = x1 + (x2 - x1) / l2 * r, by = y1 + (y2 - y1) / l2 * r;
      d += 'L' + f1(ax) + ' ' + f1(ay) + 'Q' + f1(x1) + ' ' + f1(y1) + ' ' + f1(bx) + ' ' + f1(by);
    }
    const last = pts[pts.length - 1];
    return d + 'L' + f1(last[0]) + ' ' + f1(last[1]);
  }

  // Shortens the polyline at one end by len and returns the arrowhead triangle for that end.
  function arrowAt(pts, atEnd, len, half) {
    const n = pts.length;
    const tip = atEnd ? pts[n - 1] : pts[0];
    const prev = atEnd ? pts[n - 2] : pts[1];
    const dx = tip[0] - prev[0], dy = tip[1] - prev[1];
    const l = Math.hypot(dx, dy) || 1;
    const ux = dx / l, uy = dy / l;
    const use = Math.min(len, l - 0.5);
    const bx = tip[0] - ux * use, by = tip[1] - uy * use;
    if (atEnd) pts[n - 1] = [bx + ux * 1.2, by + uy * 1.2]; else pts[0] = [bx + ux * 1.2, by + uy * 1.2];
    return 'M' + f1(tip[0]) + ' ' + f1(tip[1]) + 'L' + f1(bx - uy * half) + ' ' + f1(by + ux * half) + 'L' + f1(bx + uy * half) + ' ' + f1(by - ux * half) + 'Z';
  }

  function textLines(lines, cx, cy, lineH, cls) {
    const top = cy - lines.length * lineH / 2;
    return '<text' + (cls ? ' class="' + cls + '"' : '') + ' text-anchor="middle">' +
      lines.map((l, i) => '<tspan x="' + f1(cx) + '" y="' + f1(top + lineH * (i + 0.5)) + '" dominant-baseline="central">' + esc(l) + '</tspan>').join('') + '</text>';
  }

  function nodeShape(n) {
    const x0 = n.x - n.w / 2, y0 = n.y - n.h / 2, x1 = n.x + n.w / 2, y1 = n.y + n.h / 2;
    switch (n.shape) {
      case 'decision':
      case 'hexagon': {
        const s = n.inset;
        return '<path class="dg-shape" d="M' + f1(x0) + ' ' + f1(n.y) + 'L' + f1(x0 + s) + ' ' + f1(y0) + 'H' + f1(x1 - s) + 'L' + f1(x1) + ' ' + f1(n.y) + 'L' + f1(x1 - s) + ' ' + f1(y1) + 'H' + f1(x0 + s) + 'Z"/>';
      }
      case 'stadium':
        return '<rect class="dg-shape" x="' + f1(x0) + '" y="' + f1(y0) + '" width="' + f1(n.w) + '" height="' + f1(n.h) + '" rx="' + f1(n.h / 2) + '"/>';
      case 'circle':
        return '<circle class="dg-shape" cx="' + f1(n.x) + '" cy="' + f1(n.y) + '" r="' + f1(n.w / 2) + '"/>';
      case 'cylinder': {
        const rx = n.w / 2, ry = 6;
        return '<path class="dg-shape" d="M' + f1(x0) + ' ' + f1(y0 + ry) + 'A' + f1(rx) + ' ' + ry + ' 0 0 1 ' + f1(x1) + ' ' + f1(y0 + ry) + 'V' + f1(y1 - ry) +
          'A' + f1(rx) + ' ' + ry + ' 0 0 1 ' + f1(x0) + ' ' + f1(y1 - ry) + 'Z"/>' +
          '<path class="dg-detail" d="M' + f1(x0) + ' ' + f1(y0 + ry) + 'A' + f1(rx) + ' ' + ry + ' 0 0 0 ' + f1(x1) + ' ' + f1(y0 + ry) + '"/>';
      }
      case 'subroutine':
        return '<rect class="dg-shape" x="' + f1(x0) + '" y="' + f1(y0) + '" width="' + f1(n.w) + '" height="' + f1(n.h) + '" rx="5"/>' +
          '<path class="dg-detail" d="M' + f1(x0 + 7) + ' ' + f1(y0) + 'V' + f1(y1) + 'M' + f1(x1 - 7) + ' ' + f1(y0) + 'V' + f1(y1) + '"/>';
      case 'round':
        return '<rect class="dg-shape" x="' + f1(x0) + '" y="' + f1(y0) + '" width="' + f1(n.w) + '" height="' + f1(n.h) + '" rx="14"/>';
      default:
        return '<rect class="dg-shape" x="' + f1(x0) + '" y="' + f1(y0) + '" width="' + f1(n.w) + '" height="' + f1(n.h) + '" rx="8"/>';
    }
  }

  const KIND_NAME = { decision: 'decision', terminal: 'start or end', store: 'data store', queue: 'queue', process: 'step' };

  function renderFlow(L, opts) {
    opts = opts || {};
    const out = [];
    out.push('<svg class="dg dg-flow" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + L.width + ' ' + L.height + '" width="' + L.width + '" height="' + L.height +
      '" role="group" aria-label="' + esc(opts.label || 'Flowchart with ' + L.nodes.length + ' steps') + '">');
    out.push('<g class="dg-clusters">');
    L.clusters.forEach(c => {
      out.push('<g class="dg-cluster d' + (c.depth % 3) + '" data-c="' + esc(c.id) + '"><rect x="' + f1(c.x) + '" y="' + f1(c.y) + '" width="' + f1(c.w) + '" height="' + f1(c.h) + '" rx="12"/>' +
        (c.title ? '<text class="dg-ctitle" x="' + f1(c.x + 14) + '" y="' + f1(c.y + 19) + '">' + esc(c.title) + '</text>' : '') + '</g>');
    });
    out.push('</g><g class="dg-edges">');
    L.edges.forEach((e, idx) => {
      const pts = e.points.map(p => p.slice());
      if (pts.length < 2) return;
      let heads = '';
      if (e.arrowEnd) heads += '<path class="dg-head" d="' + arrowAt(pts, true, 8, 4.2) + '"/>';
      if (e.arrowStart) heads += '<path class="dg-head" d="' + arrowAt(pts, false, 8, 4.2) + '"/>';
      const d = roundedPath(pts, 7);
      let label = '';
      if (e.labelBox) {
        const b = e.labelBox;
        label = '<g class="dg-elabel"><rect x="' + f1(b.x) + '" y="' + f1(b.y) + '" width="' + f1(b.w) + '" height="' + f1(b.h) + '" rx="5"/>' +
          textLines(e.labelLines, b.x + b.w / 2, b.y + b.h / 2, 15) + '</g>';
      }
      out.push('<g class="dg-edge ' + e.style + (e.back ? ' back' : '') + '" data-e="' + idx + '"><path class="dg-hit" d="' + roundedPath(e.points, 7) + '"/><path class="dg-line" d="' + d + '"/>' + heads + label + '</g>');
    });
    out.push('</g><g class="dg-nodes">');
    L.nodes.forEach(n => {
      const cy = n.shape === 'cylinder' ? n.y + 3 : n.y;
      out.push('<g class="dg-node k-' + n.kind + ' s-' + n.shape + '" data-n="' + n.i + '" tabindex="0" role="button" aria-label="' + esc(n.label.replace(/\n/g, ' ') + ' (' + KIND_NAME[n.kind] + ')') + '">' +
        nodeShape(n) + textLines(n.lines, n.x, cy, 17) + '</g>');
    });
    out.push('</g></svg>');
    return out.join('');
  }

  /* ================= sequence layout and rendering ================= */

  const SEQ = { actorMaxW: 150, actorPadX: 14, actorPadY: 9, actorLineH: 16, actorMinW: 96, gap: 44, msgMaxW: 200, selfMaxW: 150, msgLineH: 16, noteMaxW: 210, noteLineH: 15, margin: 14 };

  function layoutSeq(model, opts) {
    opts = opts || {};
    const S = Object.assign({}, SEQ, opts.k || {});
    const measure = opts.measure || approxWidth;
    const mA = t => measure(t, 'actor'), mM = t => measure(t, 'msg'), mNo = t => measure(t, 'note');
    const P = model.participants.map(p => {
      const lines = wrapBalanced(p.label, S.actorMaxW, mA);
      const w = Math.max(S.actorMinW, Math.max(...lines.map(mA)) + 2 * S.actorPadX);
      return { id: p.id, label: p.label, lines, w, h: lines.length * S.actorLineH + 2 * S.actorPadY, actor: !!p.actor };
    });
    const headH = Math.max(38, ...P.map(p => p.h));
    const cx = [];
    P.forEach((p, i) => { cx[i] = i ? cx[i - 1] + P[i - 1].w / 2 + p.w / 2 + S.gap : p.w / 2; });
    const ev = model.events.map(e => Object.assign({}, e));
    const needs = [];
    let extraRight = 0, extraLeft = 0;
    ev.forEach(e => {
      if (e.type === 'msg') {
        e.lines = wrapBalanced(e.text, e.from === e.to ? S.selfMaxW : S.msgMaxW, mM);
        e.tw = Math.max(0, ...e.lines.map(mM));
        if (e.from === e.to) needs.push([e.from, e.from + 1, 46 + e.tw + 14]);
        else needs.push([Math.min(e.from, e.to), Math.max(e.from, e.to), e.tw + 46]);
      } else if (e.type === 'note') {
        e.lines = wrapBalanced(e.text, S.noteMaxW, mNo);
        e.tw = Math.max(0, ...e.lines.map(mNo));
        e.w = e.tw + 22;
        e.h = e.lines.length * S.noteLineH + 14;
        const p = e.parts[0];
        if (e.pos === 'right of') needs.push([p, p + 1, e.w + 24]);
        else if (e.pos === 'left of') needs.push([p - 1, p, e.w + 24]);
        else if (e.parts.length > 1) needs.push([Math.min.apply(null, e.parts), Math.max.apply(null, e.parts), 0]);
      }
    });
    needs.sort((a, b) => (a[1] - a[0]) - (b[1] - b[0]));
    needs.forEach(([i, j, d]) => {
      if (j >= P.length) { extraRight = Math.max(extraRight, d - P[i].w / 2); return; }
      if (i < 0) { extraLeft = Math.max(extraLeft, d - P[j].w / 2); return; }
      const cur = cx[j] - cx[i];
      if (cur >= d) return;
      const add = (d - cur) / (j - i);
      for (let k = i + 1; k < P.length; k++) cx[k] += add * Math.min(k - i, j - i);
    });

    let y = headH + 26;
    const frames = [], stack = [];
    let step = 0;
    const involve = (lo, hi, right) => stack.forEach(f => { f.lo = Math.min(f.lo, lo); f.hi = Math.max(f.hi, hi); f.right = Math.max(f.right, right || 0); });
    ev.forEach(e => {
      if (e.type === 'msg') {
        e.step = step++;
        const lh = e.lines.length * S.msgLineH;
        if (e.from === e.to) {
          const loopH = Math.max(24, lh + 4);
          e.y0 = y + 2;
          e.y1 = e.y0 + loopH;
          e.labelY = e.y0 + loopH / 2;
          y = e.y1 + 20;
          involve(cx[e.from], cx[e.from], cx[e.from] + 46 + e.tw);
        } else {
          e.labelY = y + lh / 2;
          e.y = y + lh + 7;
          y = e.y + 20;
          involve(Math.min(cx[e.from], cx[e.to]), Math.max(cx[e.from], cx[e.to]));
        }
      } else if (e.type === 'note') {
        e.step = step++;
        const xs = e.parts.map(p => cx[p]);
        if (e.pos === 'over') {
          const lo = Math.min.apply(null, xs), hi = Math.max.apply(null, xs);
          e.w = Math.max(e.w, hi - lo + 40);
          e.x = (lo + hi) / 2 - e.w / 2;
        } else if (e.pos === 'right of') e.x = xs[0] + 12;
        else e.x = xs[0] - 12 - e.w;
        e.y = y;
        y += e.h + 16;
        involve(e.x + 10, e.x + e.w - 10);
      } else if (e.type === 'start') {
        const f = { kind: e.kind, text: e.text, y0: y, lo: Infinity, hi: -Infinity, right: 0, dividers: [], below: 0, depth: stack.length, hidden: e.kind === 'box' };
        frames.push(f);
        stack.push(f);
        if (!f.hidden) y += 30;
      } else if (e.type === 'divider') {
        const f = stack[stack.length - 1];
        f.dividers.push({ y: y, text: e.text });
        y += 28;
      } else if (e.type === 'end') {
        const f = stack.pop();
        f.y1 = y + 2;
        if (stack.length) stack[stack.length - 1].below = Math.max(stack[stack.length - 1].below, f.below + 1);
        if (!f.hidden) y += 16;
      }
    });
    const lifeEnd = y + 6;
    frames.forEach(f => {
      if (f.lo === Infinity) { f.lo = cx[0]; f.hi = cx[cx.length - 1]; }
      const pad = 22 + 8 * f.below;
      f.x0 = f.lo - pad;
      f.x1 = Math.max(f.hi, f.right) + pad;
    });

    // bounds
    let minX = Math.min(cx[0] - P[0].w / 2 - extraLeft, ...frames.filter(f => !f.hidden).map(f => f.x0), ...ev.filter(e => e.type === 'note').map(e => e.x));
    let maxX = Math.max(cx[cx.length - 1] + P[P.length - 1].w / 2 + extraRight, ...frames.filter(f => !f.hidden).map(f => f.x1), ...ev.filter(e => e.type === 'note').map(e => e.x + e.w),
      ...ev.filter(e => e.type === 'msg' && e.from === e.to).map(e => cx[e.from] + 46 + e.tw));
    const shift = S.margin - minX;
    const X = cx.map(v => v + shift);
    ev.forEach(e => { if (e.type === 'note') e.x += shift; });
    frames.forEach(f => { f.x0 += shift; f.x1 += shift; });
    const top = S.margin;
    return {
      type: 'seq', width: Math.ceil(maxX + shift + S.margin), height: Math.ceil(lifeEnd + headH + S.margin + top),
      top, headH, lifeEnd: lifeEnd + top, participants: P.map((p, i) => Object.assign(p, { x: X[i] })), events: ev, frames, steps: step, shiftY: top
    };
  }

  function renderSeq(L, opts) {
    opts = opts || {};
    const T = L.top;
    const out = [];
    out.push('<svg class="dg dg-seq" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + L.width + ' ' + L.height + '" width="' + L.width + '" height="' + L.height +
      '" role="group" aria-label="' + esc(opts.label || 'Sequence diagram with ' + L.participants.length + ' participants and ' + L.steps + ' steps') + '">');
    // frames
    L.frames.filter(f => !f.hidden).forEach(f => {
      const y0 = f.y0 + T, y1 = f.y1 + T;
      const tag = f.kind;
      const tw = tag.length * 7 + 16;
      out.push('<g class="sq-frame"><rect x="' + f1(f.x0) + '" y="' + f1(y0) + '" width="' + f1(f.x1 - f.x0) + '" height="' + f1(y1 - y0) + '" rx="8"/>' +
        '<path class="sq-tag" d="M' + f1(f.x0) + ' ' + f1(y0 + 8) + 'Q' + f1(f.x0) + ' ' + f1(y0) + ' ' + f1(f.x0 + 8) + ' ' + f1(y0) + 'H' + f1(f.x0 + tw) + 'V' + f1(y0 + 14) + 'L' + f1(f.x0 + tw - 6) + ' ' + f1(y0 + 20) + 'H' + f1(f.x0) + 'Z"/>' +
        '<text class="sq-tagtext" x="' + f1(f.x0 + 8) + '" y="' + f1(y0 + 10.5) + '" dominant-baseline="central">' + esc(tag) + '</text>' +
        (f.text ? '<text class="sq-cond" x="' + f1(f.x0 + tw + 8) + '" y="' + f1(y0 + 10.5) + '" dominant-baseline="central">[' + esc(f.text) + ']</text>' : '') +
        f.dividers.map(d => '<line class="sq-div" x1="' + f1(f.x0) + '" x2="' + f1(f.x1) + '" y1="' + f1(d.y + T) + '" y2="' + f1(d.y + T) + '"/>' +
          (d.text ? '<text class="sq-cond" x="' + f1(f.x0 + 10) + '" y="' + f1(d.y + T + 13) + '" dominant-baseline="central">[' + esc(d.text) + ']</text>' : '')).join('') +
        '</g>');
    });
    // lifelines and actors
    L.participants.forEach((p, i) => {
      out.push('<line class="sq-life" data-p="' + i + '" x1="' + f1(p.x) + '" x2="' + f1(p.x) + '" y1="' + f1(T + L.headH) + '" y2="' + f1(L.lifeEnd) + '"/>');
    });
    const actor = (p, i, y) => '<g class="sq-actor" data-p="' + i + '" tabindex="0" role="button" aria-label="' + esc(p.label) + ': highlight its messages">' +
      '<rect x="' + f1(p.x - p.w / 2) + '" y="' + f1(y + (L.headH - p.h) / 2) + '" width="' + f1(p.w) + '" height="' + f1(p.h) + '" rx="8"/>' +
      textLines(p.lines, p.x, y + L.headH / 2, 16) + '</g>';
    L.participants.forEach((p, i) => { out.push(actor(p, i, T)); out.push(actor(p, i, L.lifeEnd)); });
    // events
    L.events.forEach(e => {
      if (e.type === 'msg') {
        const P = L.participants;
        const x1 = P[e.from].x, x2 = P[e.to].x;
        let line, head = '', num, label;
        const cls = 'sq-msg' + (e.dashed ? ' dashed' : '');
        if (e.from === e.to) {
          const y0 = e.y0 + T, y1 = e.y1 + T;
          line = 'M' + f1(x1) + ' ' + f1(y0) + 'H' + f1(x1 + 30) + 'Q' + f1(x1 + 36) + ' ' + f1(y0) + ' ' + f1(x1 + 36) + ' ' + f1(y0 + 6) + 'V' + f1(y1 - 6) + 'Q' + f1(x1 + 36) + ' ' + f1(y1) + ' ' + f1(x1 + 30) + ' ' + f1(y1) + 'H' + f1(x1 + 1);
          head = seqHead(e.head, x1, y1, -1);
          num = numBadge(e.step + 1, x1 + 14, y0);
          label = '<text class="sq-label" x="' + f1(x1 + 46) + '">' + e.lines.map((l, k) => '<tspan x="' + f1(x1 + 46) + '" y="' + f1(e.labelY + T + (k - (e.lines.length - 1) / 2) * 16) + '" dominant-baseline="central">' + esc(l) + '</tspan>').join('') + '</text>';
        } else {
          const y = e.y + T, dir = x2 > x1 ? 1 : -1;
          line = 'M' + f1(x1) + ' ' + f1(y) + 'H' + f1(x2 - dir * (e.head === 'none' ? 0 : 1));
          head = seqHead(e.head, x2, y, dir);
          num = numBadge(e.step + 1, x1 + dir * 15, y);
          label = textLines(e.lines, (x1 + x2) / 2, e.labelY + T, 16, 'sq-label');
        }
        out.push('<g class="' + cls + '" data-step="' + e.step + '" data-from="' + e.from + '" data-to="' + e.to + '"><path class="sq-hit" d="' + line + '"/><path class="sq-line" d="' + line + '"/>' + head + label + num + '</g>');
      } else if (e.type === 'note') {
        const y = e.y + T;
        out.push('<g class="sq-note" data-step="' + e.step + '"><rect x="' + f1(e.x) + '" y="' + f1(y) + '" width="' + f1(e.w) + '" height="' + f1(e.h) + '" rx="6"/>' +
          textLines(e.lines, e.x + e.w / 2, y + e.h / 2, 15) + '</g>');
      }
    });
    out.push('</svg>');
    return out.join('');
  }

  function seqHead(kind, x, y, dir) {
    if (kind === 'none') return '';
    if (kind === 'cross') return '<path class="sq-cross" d="M' + f1(x - dir * 10 - 4) + ' ' + f1(y - 4) + 'l8 8M' + f1(x - dir * 10 - 4) + ' ' + f1(y + 4) + 'l8 -8"/>';
    const bx = x - dir * 9;
    if (kind === 'open') return '<path class="sq-open" d="M' + f1(bx) + ' ' + f1(y - 4.5) + 'L' + f1(x) + ' ' + f1(y) + 'L' + f1(bx) + ' ' + f1(y + 4.5) + '"/>';
    return '<path class="sq-head" d="M' + f1(x) + ' ' + f1(y) + 'L' + f1(bx) + ' ' + f1(y - 4.5) + 'L' + f1(bx) + ' ' + f1(y + 4.5) + 'Z"/>';
  }
  function numBadge(n, x, y) {
    return '<g class="sq-num"><circle cx="' + f1(x) + '" cy="' + f1(y) + '" r="8.5"/><text x="' + f1(x) + '" y="' + f1(y) + '" text-anchor="middle" dominant-baseline="central">' + n + '</text></g>';
  }

  /* ================= quality checks (used by the diagram check page and tests) ================= */

  function check(L) {
    const issues = [];
    if (L.type !== 'flow') return { issues, crossings: 0 };
    const R = n => ({ x: n.x - n.w / 2, y: n.y - n.h / 2, w: n.w, h: n.h });
    const hit = (a, b, m) => a.x < b.x + b.w - m && b.x < a.x + a.w - m && a.y < b.y + b.h - m && b.y < a.y + a.h - m;
    const nodes = L.nodes.map(n => Object.assign(R(n), { id: n.id, cluster: n.cluster }));
    for (let i = 0; i < nodes.length; i++) for (let j = i + 1; j < nodes.length; j++) if (hit(nodes[i], nodes[j], 1)) issues.push('nodes overlap: ' + nodes[i].id + ' / ' + nodes[j].id);
    const labels = L.edges.filter(e => e.labelBox).map(e => Object.assign({ id: e.from + '→' + e.to }, e.labelBox));
    labels.forEach((l, i) => {
      nodes.forEach(n => { if (hit(l, n, 1)) issues.push('label ' + l.id + ' overlaps node ' + n.id); });
      for (let j = i + 1; j < labels.length; j++) if (hit(l, labels[j], 1)) issues.push('labels overlap: ' + l.id + ' / ' + labels[j].id);
    });
    const segHits = (a, b, r) => {
      const x0 = Math.min(a[0], b[0]), x1 = Math.max(a[0], b[0]), y0 = Math.min(a[1], b[1]), y1 = Math.max(a[1], b[1]);
      return x0 < r.x + r.w - 2 && x1 > r.x + 2 && y0 < r.y + r.h - 2 && y1 > r.y + 2;
    };
    L.edges.forEach(e => {
      nodes.forEach(n => {
        if (n.id === e.fromNode || n.id === e.toNode) return;
        for (let k = 0; k + 1 < e.points.length; k++) if (segHits(e.points[k], e.points[k + 1], n)) { issues.push('edge ' + e.from + '→' + e.to + ' crosses node ' + n.id); break; }
      });
    });
    const within = (cid, anc) => { const byId = new Map(L.clusters.map(c => [c.id, c])); for (let c = cid; c; c = byId.has(c) ? byId.get(c).parent : '') if (c === anc) return true; return false; };
    L.clusters.forEach(c => {
      nodes.forEach(n => {
        const inC = within(n.cluster, c.id);
        const inside = n.x >= c.x && n.y >= c.y && n.x + n.w <= c.x + c.w && n.y + n.h <= c.y + c.h;
        if (inC && !inside) issues.push('node ' + n.id + ' sticks out of subgraph ' + c.id);
        if (!inC && hit(n, c, 1)) issues.push('node ' + n.id + ' intrudes into subgraph ' + c.id);
      });
      L.clusters.forEach(d => {
        if (d === c || within(d.id, c.id) || within(c.id, d.id)) return;
        if (c.id < d.id && hit(c, d, 1)) issues.push('subgraphs overlap: ' + c.id + ' / ' + d.id);
      });
    });
    let crossings = 0;
    const segsOf = e => { const s = []; for (let k = 0; k + 1 < e.points.length; k++) s.push([e.points[k], e.points[k + 1]]); return s; };
    const all = L.edges.map(segsOf);
    const cross = (p, q) => {
      const [a, b] = p, [c, d] = q;
      const h1 = Math.abs(a[1] - b[1]) < 0.5, h2 = Math.abs(c[1] - d[1]) < 0.5;
      if (h1 === h2) return false;
      const H = h1 ? p : q, Vv = h1 ? q : p;
      const hx0 = Math.min(H[0][0], H[1][0]), hx1 = Math.max(H[0][0], H[1][0]), hy = H[0][1];
      const vx = Vv[0][0], vy0 = Math.min(Vv[0][1], Vv[1][1]), vy1 = Math.max(Vv[0][1], Vv[1][1]);
      return vx > hx0 + 0.5 && vx < hx1 - 0.5 && hy > vy0 + 0.5 && hy < vy1 - 0.5;
    };
    for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++) all[i].forEach(p => all[j].forEach(q => { if (cross(p, q)) crossings++; }));
    if (L.stats && L.stats.skippedEdges.length) issues.push(L.stats.skippedEdges.length + ' edge(s) could not be drawn');
    return { issues, crossings };
  }

  return { parse, layoutFlow, layoutSeq, renderFlow, renderSeq, check, createMeasurer, wrapBalanced, FONTS };
}));
