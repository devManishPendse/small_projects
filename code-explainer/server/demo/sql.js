// Rule-based analysis for SQL: tokenises the statements and explains each clause in plain English.
import { Builder, pick, tick, listify, clip, plural, uniq } from './common.js';

const CLAUSE_WORDS = new Set(['SELECT', 'FROM', 'WHERE', 'GROUP', 'HAVING', 'ORDER', 'LIMIT', 'OFFSET', 'UNION', 'INTERSECT', 'EXCEPT', 'WINDOW', 'FETCH', 'QUALIFY']);
const JOIN_MODS = new Set(['NATURAL', 'INNER', 'LEFT', 'RIGHT', 'FULL', 'CROSS', 'OUTER']);
const AGG = { COUNT: 'the number of', SUM: 'the total of', AVG: 'the average of', MIN: 'the smallest', MAX: 'the largest', STDDEV: 'the standard deviation of', STRING_AGG: 'a joined list of', GROUP_CONCAT: 'a joined list of', ARRAY_AGG: 'a list of' };
const WRAP_FUNCS = new Set(['YEAR', 'MONTH', 'DAY', 'DATE', 'LOWER', 'UPPER', 'TRIM', 'CAST', 'COALESCE', 'SUBSTR', 'SUBSTRING', 'LEFT', 'RIGHT', 'ROUND', 'TO_CHAR', 'DATE_TRUNC', 'LENGTH', 'ABS', 'IFNULL', 'ISNULL']);

function tokenize(code, lines) {
  const toks = [];
  const comments = lines.map(() => '');
  const lineStarts = [];
  let off = 0;
  lines.forEach((l) => { lineStarts.push(off); off += l.length + 1; });
  let depth = 0;
  let inBlock = false;
  lines.forEach((line, li) => {
    let i = 0;
    const base = lineStarts[li];
    while (i < line.length) {
      const c = line[i];
      const n = line[i + 1];
      if (inBlock) { const end = line.indexOf('*/', i); if (end === -1) { comments[li] += line.slice(i); i = line.length; } else { comments[li] += line.slice(i, end); inBlock = false; i = end + 2; } continue; }
      if (c === '-' && n === '-') { comments[li] += line.slice(i + 2).trim(); break; }
      if (c === '/' && n === '*') { inBlock = true; i += 2; continue; }
      if (/\s/.test(c)) { i++; continue; }
      const start = i;
      let tok;
      if (c === "'") {
        let j = i + 1;
        while (j < line.length) { if (line[j] === "'" && line[j + 1] === "'") j += 2; else if (line[j] === "'") break; else j++; }
        tok = { k: 'str', s: line.slice(i, j + 1) }; i = j + 1;
      } else if (c === '"' || c === '`') {
        const j = line.indexOf(c, i + 1);
        const end = j === -1 ? line.length : j;
        tok = { k: 'word', s: line.slice(i + 1, end), quoted: true }; i = end + 1;
      } else if (/[A-Za-z_@$]/.test(c)) {
        const m = /^[A-Za-z_@$][\w$@#]*(?:\.(?:[A-Za-z_@$][\w$@#]*|\*))*/.exec(line.slice(i));
        tok = { k: 'word', s: m[0] }; i += m[0].length;
      } else if (/\d/.test(c)) {
        const m = /^\d+(\.\d+)?/.exec(line.slice(i));
        tok = { k: 'num', s: m[0] }; i += m[0].length;
      } else {
        const two = line.slice(i, i + 2);
        const three = line.slice(i, i + 3);
        const op = three === '->>' ? three : ['<=', '>=', '<>', '!=', '||', '::', '->', ':='].includes(two) ? two : c;
        tok = { k: 'p', s: op }; i += op.length;
      }
      tok.u = tok.s.toUpperCase();
      tok.line = li;
      tok.start = base + start;
      tok.end = base + i;
      if (tok.s === '(' && tok.k === 'p') { tok.depth = depth; depth++; } else if (tok.s === ')' && tok.k === 'p') { depth = Math.max(0, depth - 1); tok.depth = depth; } else tok.depth = depth;
      toks.push(tok);
    }
  });
  return { toks, comments };
}

const nice = (code, toks) => (toks.length ? code.slice(toks[0].start, toks[toks.length - 1].end).replace(/\s+/g, ' ').trim() : '');

function splitTop(toks, sep, baseDepth) {
  const parts = [[]];
  for (const t of toks) {
    if (t.depth === baseDepth && t.k === 'p' && t.s === sep) parts.push([]);
    else parts[parts.length - 1].push(t);
  }
  return parts.filter((p) => p.length);
}

/** Splits a query's tokens into clauses at its own nesting depth. */
function parseClauses(toks) {
  const base = toks[0]?.depth ?? 0;
  const clauses = [];
  let i = 0;
  let cur = null;
  const push = (kind, startIdx, contentStart, extra = {}) => {
    if (cur) cur.end = startIdx;
    cur = { kind, start: startIdx, contentStart, end: toks.length, ...extra };
    clauses.push(cur);
  };
  while (i < toks.length) {
    const t = toks[i];
    if (t.depth === base && t.k === 'word' && !t.quoted) {
      if (t.u === 'WITH' && i === 0) { i++; continue; }
      if (t.u === 'SELECT') { push('SELECT', i, i + 1); i++; continue; }
      if (t.u === 'FROM' && !cur?.fromDelete) { push('FROM', i, i + 1); i++; continue; }
      if (t.u === 'WHERE') { push('WHERE', i, i + 1); i++; continue; }
      if (t.u === 'GROUP' && toks[i + 1]?.u === 'BY') { push('GROUP BY', i, i + 2); i += 2; continue; }
      if (t.u === 'ORDER' && toks[i + 1]?.u === 'BY' && !(cur && cur.kind === 'WINDOWFN')) { push('ORDER BY', i, i + 2); i += 2; continue; }
      if (t.u === 'HAVING') { push('HAVING', i, i + 1); i++; continue; }
      if (t.u === 'LIMIT' || t.u === 'FETCH') { push('LIMIT', i, i + 1); i++; continue; }
      if (t.u === 'OFFSET') { push('OFFSET', i, i + 1); i++; continue; }
      if (t.u === 'WINDOW' || t.u === 'QUALIFY') { push(t.u, i, i + 1); i++; continue; }
      if (JOIN_MODS.has(t.u) || t.u === 'JOIN') {
        let j = i; const mods = [];
        while (JOIN_MODS.has(toks[j]?.u)) { mods.push(toks[j].u); j++; }
        if (toks[j]?.u === 'JOIN') { push('JOIN', i, j + 1, { mods }); i = j + 1; continue; }
      }
    }
    i++;
  }
  clauses.forEach((c) => { c.tokens = toks.slice(c.contentStart, c.end); c.all = toks.slice(c.start, c.end); c.startLine = toks[c.start].line; c.endLine = (toks[c.end - 1] ?? toks[c.start]).line; });
  return clauses;
}

export function analyzeSql({ code, lines, level }) {
  const b = new Builder(level, lines.length);
  const { toks, comments } = tokenize(code, lines);
  const F = { functions: [], classes: [], loops: 0, conditionals: 0, tries: 0, activities: new Set(['database']), glossaryExtra: new Set(), hasWork: true, selfCalls: 0, closures: [], tables: [], joins: 0, statements: 0, subqueries: 0 };

  // ---- split into statements
  const statements = [];
  let cur = [];
  for (const t of toks) {
    if (t.k === 'p' && t.s === ';' && t.depth === 0) { if (cur.length) statements.push(cur); cur = []; } else cur.push(t);
  }
  if (cur.length) statements.push(cur);
  F.statements = statements.length;

  const intentAbove = (line) => {
    const parts = [];
    for (let k = line - 1; k >= 0; k--) { if (comments[k] && !toks.some((t) => t.line === k)) { parts.unshift(comments[k]); continue; } break; }
    const c = parts.join(' ').trim();
    return c.length > 3 ? ` The comment says: “${clip(c, 100)}”.` : '';
  };

  const predicateText = (s) => s
    .replace(/\bIS NOT NULL\b/gi, 'has a value').replace(/\bIS NULL\b/gi, 'is missing (NULL)')
    .replace(/>=/g, ' is at least ').replace(/<=/g, ' is at most ').replace(/<>|!=/g, ' is not ')
    .replace(/(?<![<>!])=(?!=)/g, ' equals ').replace(/>/g, ' is greater than ').replace(/</g, ' is less than ')
    .replace(/\bNOT IN\b/gi, 'is not one of').replace(/\bIN\b/g, 'is one of').replace(/\bLIKE\b/gi, 'matches the pattern').replace(/\bBETWEEN\b/gi, 'is between')
    .replace(/\s+/g, ' ').trim();

  const aggPhrase = (expr) => {
    const m = /^(\w+)\s*\(\s*(DISTINCT\s+)?(.*?)\s*\)(?:\s+OVER\s*\(.*\))?$/i.exec(expr);
    if (!m) return null;
    const fn = m[1].toUpperCase();
    if (!AGG[fn]) return null;
    if (fn === 'COUNT') return m[3] === '*' ? 'the number of rows' : `the number of ${m[2] ? 'different ' : ''}${m[3]} values`;
    return `${AGG[fn]} ${m[2] ? 'different ' : ''}${m[3]}`;
  };

  function explainSelect(qToks, stmtLabel, ctxIndex) {
    const clauses = parseClauses(qToks);
    const base = qToks[0].depth;
    const byKind = (k) => clauses.filter((c) => c.kind === k);
    const sel = byKind('SELECT')[0];
    const from = byKind('FROM')[0];
    const joins = byKind('JOIN');
    const where = byKind('WHERE')[0];
    const group = byKind('GROUP BY')[0];
    const having = byKind('HAVING')[0];
    const order = byKind('ORDER BY')[0];
    const limit = byKind('LIMIT')[0] ?? null;
    const info = { tables: [], cols: [], aggs: 0, hasStar: false, joinCount: joins.length, whereCount: 0, groupCols: [], orderText: '', limitText: '', leftAnti: null, indexCols: [], distinct: false };

    if (sel) {
      let colToks = sel.tokens;
      if (colToks[0]?.u === 'DISTINCT') { info.distinct = true; colToks = colToks.slice(1); }
      if (colToks[0]?.u === 'TOP' && colToks[1]) { info.limitText = colToks[1].s; colToks = colToks.slice(2); }
      const cols = splitTop(colToks, ',', base);
      const described = cols.map((c) => {
        const txt = nice(code, c);
        const asIdx = c.findIndex((t) => t.depth === base && t.u === 'AS');
        const alias = asIdx > 0 ? c[asIdx + 1]?.s : (c.length > 1 && c[c.length - 1].k === 'word' && c[c.length - 1].depth === base && !/^(END|NULL|DESC|ASC)$/i.test(c[c.length - 1].u) && c[c.length - 2]?.s !== '.' && !/[+\-*/|(]$/.test(c[c.length - 2]?.s ?? '(') ? c[c.length - 1].s : null);
        const expr = asIdx > 0 ? nice(code, c.slice(0, asIdx)) : alias ? nice(code, c.slice(0, -1)) : txt;
        const agg = aggPhrase(expr);
        if (agg) info.aggs++;
        if (/^\*$|\.\*$/.test(expr)) info.hasStar = true;
        const isWindow = /\bOVER\s*\(/i.test(expr);
        if (isWindow) F.glossaryExtra.add('window function');
        if (/\(\s*SELECT\b/i.test(expr)) { F.subqueries++; }
        return { expr, alias, agg, isWindow, caseExpr: /^CASE\b/i.test(expr), text: alias ?? expr };
      });
      info.cols = described;
      const parts = described.map((d) => (d.isWindow ? `${d.alias ?? 'a window calculation'} (computed across related rows)` : d.agg ? `${d.agg}${d.alias ? ` as ${tick(d.alias)}` : ''}` : d.caseExpr ? `${tick(d.alias ?? 'a CASE value')} (chosen by rules)` : d.expr === '*' || /\.\*$/.test(d.expr) ? 'every column' + (d.expr === '*' ? '' : ` of ${d.expr.replace('.*', '')}`) : tick(d.expr)));
      const colsText = parts.length > 4 ? `${parts.slice(0, 4).join(', ')} and ${parts.length - 4} more` : parts.join(', ');
      if (info.aggs) F.glossaryExtra.add('aggregate function');
      b.step(sel.startLine, sel.endLine, 'SELECT columns', pick(level, {
        e: `It decides which pieces of information to show: ${colsText}.${info.distinct ? ' It hides repeats, so each answer appears only once.' : ''}`,
        b: `SELECT lists what you want back: ${colsText}.${info.distinct ? ' DISTINCT removes duplicate rows.' : ''}${described.some((d) => d.alias) ? ' "AS name" gives a result column a friendlier name.' : ''}`,
        i: `Projects ${plural(described.length, 'column')}: ${colsText}.${info.distinct ? ' DISTINCT de-duplicates.' : ''}`,
        x: `SELECT${info.distinct ? ' DISTINCT' : ''} ${plural(described.length, 'expression')}${info.aggs ? `, ${plural(info.aggs, 'aggregate')}` : ''}${described.some((d) => d.isWindow) ? ', window function(s)' : ''}.`,
      }), 1);
      if (info.hasStar && !/COUNT\s*\(\s*\*/i.test(nice(code, colToks))) b.bug('warning', sel.startLine, 'SELECT * returns every column, including ones you do not need. That wastes bandwidth, defeats covering indexes and breaks when the table changes. List the columns you need.', `star${sel.startLine}`);
    }

    if (from) {
      const src = splitTop(from.tokens, ',', base);
      const named = src.map((s) => {
        const sub = s[0]?.s === '(';
        const name = sub ? 'a subquery' : s[0]?.s;
        const alias = !sub && s[1] ? (s[1].u === 'AS' ? s[2]?.s : s[1].s) : null;
        if (!sub && name) info.tables.push({ name, alias });
        if (sub) F.subqueries++;
        return { name, alias, sub };
      });
      F.tables.push(...info.tables.map((t) => t.name));
      const txt = named.map((n) => `${n.sub ? 'a subquery' : tick(n.name)}${n.alias ? ` (nicknamed ${tick(n.alias)})` : ''}`).join(' and ');
      b.step(from.startLine, from.endLine, 'FROM', pick(level, {
        e: `It opens the list called ${txt} to start picking from.`,
        b: `FROM names the table where the data starts: ${txt}. The nickname (alias) is a short name used in the rest of the query.`,
        i: `Reads from ${txt}.`,
        x: `Driving table: ${txt}.${named.length > 1 ? ' Comma-separated: implicit cross join.' : ''}`,
      }), 1);
      if (named.length > 1 && !where) b.bug('bug', from.startLine, 'Several tables are listed after FROM with no join condition, which produces a cartesian product (every row paired with every other row).', `cart${from.startLine}`);
      else if (named.length > 1) b.bug('info', from.startLine, 'Tables are combined with commas (old-style implicit join). Use explicit JOIN ... ON syntax; it is clearer and avoids accidental cartesian products.', `commajoin${from.startLine}`);
    }

    joins.forEach((j) => {
      F.joins++; F.glossaryExtra.add('JOIN');
      const kindWord = j.mods.filter((m) => m !== 'OUTER').join(' ') || 'INNER';
      const isLeft = kindWord === 'LEFT'; const isRight = kindWord === 'RIGHT'; const isCross = kindWord === 'CROSS'; const isFull = kindWord === 'FULL';
      if (isLeft) F.glossaryExtra.add('LEFT JOIN'); else F.glossaryExtra.add('INNER JOIN');
      const tTok = j.tokens[0];
      const name = tTok?.s === '(' ? 'a subquery' : tTok?.s;
      const aliasTok = j.tokens[1] && j.tokens[1].u !== 'ON' && j.tokens[1].u !== 'USING' ? (j.tokens[1].u === 'AS' ? j.tokens[2] : j.tokens[1]) : null;
      const onIdx = j.tokens.findIndex((t) => t.depth === base && (t.u === 'ON' || t.u === 'USING'));
      const cond = onIdx >= 0 ? nice(code, j.tokens.slice(onIdx + 1)) : '';
      if (name && tTok.s !== '(') info.tables.push({ name, alias: aliasTok?.s ?? null, joined: true, kind: kindWord });
      if (name && tTok.s !== '(') F.tables.push(name);
      if (!cond && !isCross) b.bug('bug', j.startLine, `This ${kindWord} JOIN has no ON/USING condition, so it pairs every row with every row (a cartesian product).`, `joinnoon${j.startLine}`);
      for (const m of cond.matchAll(/([A-Za-z_]\w*\.\w+)/g)) info.indexCols.push(m[1]);
      if (isLeft && aliasTok) info.leftAnti = { alias: aliasTok.s, name, line: j.startLine };
      const meaning = isLeft ? 'every row from the left side is kept, even if nothing matches; unmatched columns become NULL' : isRight ? 'every row from the right side is kept, even if nothing matches' : isFull ? 'rows from both sides are kept, matched where possible' : isCross ? 'every row is paired with every row' : 'only rows with a match on both sides survive';
      const label = `${kindWord} JOIN`;
      b.step(j.startLine, j.endLine, label, pick(level, {
        e: `It brings in a second list${name ? ` called ${tick(name)}` : ''} and connects it to the first by matching ${cond ? tick(cond) : 'everything'}${isLeft ? '. Everyone from the first list stays, even without a match' : ''}.`,
        b: `${label} adds the table ${name ? tick(name) : 'a subquery'}${aliasTok ? ` (alias ${tick(aliasTok.s)})` : ''} and connects rows where ${cond ? tick(cond) : 'no condition is given'}. With a ${kindWord} join ${meaning}.`,
        i: `${label} ${name ? tick(name) : 'subquery'}${aliasTok ? ` ${tick(aliasTok.s)}` : ''} on ${cond ? tick(cond) : '(no condition)'} - ${meaning}.`,
        x: `${label} ${name ?? '(subquery)'}${aliasTok ? ' ' + aliasTok.s : ''} ${onIdx >= 0 ? (qToks[0] && j.tokens[onIdx].u) : ''} ${cond}.`.replace(/\s+/g, ' '),
      }), 2);
    });

    if (where) {
      const preds = [];
      let curP = [];
      for (const t of where.tokens) {
        if (t.depth === base && (t.u === 'AND' || t.u === 'OR') && t.k === 'word' && !(curP.length && curP[curP.length - 1].u === 'BETWEEN') && !/\bBETWEEN\b/i.test(curP.map((x) => x.s).join(' ') + ' ') ) { preds.push({ toks: curP, op: t.u }); curP = []; }
        else if (t.depth === base && (t.u === 'AND') && /\bBETWEEN\b/i.test(curP.map((x) => x.s).join(' ')) && !curP.some((x) => x.u === 'AND')) curP.push(t);
        else curP.push(t);
      }
      if (curP.length) preds.push({ toks: curP, op: null });
      info.whereCount = preds.length;
      const texts = preds.map((p) => nice(code, p.toks));
      const orUsed = preds.some((p) => p.op === 'OR');
      for (const tx of texts) for (const m of tx.matchAll(/([A-Za-z_]\w*\.\w+|^\w+)\s*(?:=|>=|<=|>|<|<>|!=|LIKE|IN|BETWEEN)/gi)) info.indexCols.push(m[1]);
      b.step(where.startLine, where.endLine, 'WHERE', pick(level, {
        e: `It throws away every row that does not pass these checks: ${texts.slice(0, 3).map((t) => tick(clip(t, 40))).join(', ')}${texts.length > 3 ? ' and more' : ''}.`,
        b: `WHERE filters the rows before anything else is calculated. A row is kept only if ${orUsed ? 'the combination of' : 'all of'} these ${orUsed ? 'conditions holds' : 'are true'}: ${texts.map((t) => `${tick(clip(t, 50))} (${clip(predicateText(t), 60)})`).slice(0, 4).join('; ')}.`,
        i: `Filters rows (${plural(texts.length, 'predicate')}${orUsed ? ', mixing AND/OR' : ', ANDed'}): ${texts.slice(0, 4).map((t) => tick(clip(t, 45))).join(', ')}.`,
        x: `Predicate${texts.length > 1 ? 's' : ''}: ${texts.slice(0, 4).map((t) => tick(clip(t, 45))).join(' AND ')}${orUsed ? ' (contains OR)' : ''}.`,
      }), 1);
      // bug checks per predicate
      preds.forEach((p) => {
        const tx = nice(code, p.toks);
        const line = p.toks[0].line;
        if (/(=|<>|!=)\s*NULL\b/i.test(tx)) b.bug('bug', line, '`= NULL` and `<> NULL` are never true in SQL because NULL is unknown. Use IS NULL / IS NOT NULL.', `eqnull${line}`);
        if (/\bNOT\s+IN\s*\(\s*SELECT\b/i.test(tx)) b.bug('warning', line, 'NOT IN (subquery) returns no rows at all if the subquery produces a single NULL. Prefer NOT EXISTS or a LEFT JOIN ... IS NULL.', `notin${line}`);
        if (/\bLIKE\s+'%/i.test(tx)) b.bug('info', line, 'A LIKE pattern that starts with % cannot use a normal index, so the database scans the whole column. Consider full-text search or a trigram index.', `like${line}`);
        const fm = /\b([A-Za-z_]+)\s*\(\s*[A-Za-z_][\w.]*\s*[),]/.exec(tx);
        if (fm && WRAP_FUNCS.has(fm[1].toUpperCase())) b.bug('info', line, `Wrapping a column in ${fm[1].toUpperCase()}() inside WHERE stops the database from using an index on that column ("non-sargable"). Compare the raw column against a range or a computed constant instead.`, `sarg${line}`);
        if (/\b(\w+)\s*=\s*'[^']*'/.test(tx) && /(email|name|user|token|password|id)\s*=\s*'/i.test(tx)) b.improve(line, 'Pass user-provided values as bind parameters (?, $1, :name) instead of writing them into the SQL text, to prevent SQL injection.', 'bind');
      });
      // left join + filter on right table
      if (info.leftAnti) {
        const a = info.leftAnti.alias;
        const rightPreds = texts.filter((t) => new RegExp(`\\b${a}\\.\\w+`).test(t));
        const anti = rightPreds.filter((t) => /IS\s+NULL/i.test(t));
        const hard = rightPreds.filter((t) => !/IS\s+(NOT\s+)?NULL/i.test(t));
        if (hard.length) b.bug('warning', where.startLine, `The WHERE clause filters on the LEFT JOINed table ${tick(a)} (${tick(clip(hard[0], 40))}). That discards the unmatched rows and silently turns the LEFT JOIN into an INNER JOIN. Move the condition into the ON clause if you want to keep unmatched rows.`, `leftwhere`);
        if (anti.length) info.antiNote = `${tick(info.leftAnti.name)} (alias ${tick(a)}) is LEFT JOINed and then filtered with ${tick(clip(anti[0], 30))}: this is an "anti-join" that keeps only the rows that have NO match in ${tick(info.leftAnti.name)}.`;
      }
      if (info.antiNote) {
        // an extra, very informative step for the anti-join pattern
        const p = preds.find((q) => /IS\s+NULL/i.test(nice(code, q.toks)));
        if (p) b.step(p.toks[0].line, p.toks[p.toks.length - 1].line, 'Anti-join filter', pick(level, { e: 'Keep only the rows that found NO partner in the second list.', b: `Because ${tick(info.leftAnti.name)} was LEFT JOINed, rows without a partner have NULLs there. Checking IS NULL keeps exactly those rows (for example, orders with no refund).`, i: info.antiNote, x: `Anti-join idiom: LEFT JOIN + ${clip(nice(code, p.toks), 30)}.` }), 2);
      }
    }

    if (group) {
      F.glossaryExtra.add('GROUP BY');
      const cols = splitTop(group.tokens, ',', base).map((c) => nice(code, c));
      info.groupCols = cols;
      b.step(group.startLine, group.endLine, 'GROUP BY', pick(level, {
        e: `It sorts rows into piles that share the same ${listify(cols, 3)}, so it can add things up for each pile.`,
        b: `GROUP BY puts rows that share the same ${listify(cols, 4)} into one group. Totals such as SUM or COUNT are then worked out once per group instead of once for the whole table.`,
        i: `Groups by ${listify(cols, 4)}; aggregates are computed per group.`,
        x: `Hash/sort aggregate on ${cols.join(', ')}.`,
      }), 1);
      // non-aggregated columns not in group by
      if (sel) {
        const missing = info.cols.filter((c) => !c.agg && !c.isWindow && !c.caseExpr && /^[A-Za-z_][\w.]*$/.test(c.expr) && !cols.some((g) => g.toLowerCase() === c.expr.toLowerCase() || g.toLowerCase() === (c.alias ?? '').toLowerCase()));
        if (missing.length) b.bug('warning', sel.startLine, `${tick(missing[0].expr)} is selected but is neither aggregated nor listed in GROUP BY. Strict databases reject this and MySQL may return an arbitrary value.`, 'groupmissing');
      }
    } else if (info.aggs && info.cols.some((c) => !c.agg && !c.isWindow && !c.caseExpr)) {
      b.bug('warning', sel.startLine, 'Aggregate and non-aggregate columns are mixed without a GROUP BY. Add GROUP BY for the non-aggregated columns.', 'aggnogroup');
    }

    if (having) {
      F.glossaryExtra.add('HAVING');
      const txt = nice(code, having.tokens);
      b.step(having.startLine, having.endLine, 'HAVING', pick(level, {
        e: `After making the piles, it keeps only the piles that pass this check: ${tick(clip(txt, 50))}.`,
        b: `HAVING filters whole groups after they have been totalled (WHERE cannot do this because the totals do not exist yet): ${tick(clip(txt, 60))}.`,
        i: `Filters groups: ${tick(clip(txt, 60))}.`,
        x: `Post-aggregation filter: ${clip(txt, 60)}.`,
      }), 2);
      if (!/\b(COUNT|SUM|AVG|MIN|MAX)\s*\(/i.test(txt)) b.bug('info', having.startLine, 'HAVING without an aggregate function filters rows after grouping; a plain WHERE would filter earlier and is usually faster.', `having${having.startLine}`);
    }

    if (order) {
      const cols = splitTop(order.tokens, ',', base).map((c) => nice(code, c));
      info.orderText = cols.join(', ');
      const desc = cols.map((c) => /\bDESC\b/i.test(c));
      const phr = cols.map((c, k) => `${tick(c.replace(/\s+(ASC|DESC)\s*$/i, ''))} ${desc[k] ? 'from highest to lowest' : 'from lowest to highest'}`);
      b.step(order.startLine, order.endLine, 'ORDER BY', pick(level, {
        e: `Finally it lines up the answers in order: ${phr.slice(0, 2).join(', then ')}.`,
        b: `ORDER BY sorts the result: ${phr.slice(0, 3).join(', then ')}. Without it the database may return rows in any order.`,
        i: `Sorts by ${phr.slice(0, 3).join(', then ')}.`,
        x: `Sort: ${cols.join(', ')}.`,
      }), 2);
      if (cols.some((c) => /^\d+(\s+(ASC|DESC))?$/i.test(c.trim()))) b.bug('info', order.startLine, 'ORDER BY a column number breaks silently when the SELECT list changes. Order by the column name or alias.', `ordinal${order.startLine}`);
    }

    if (limit || info.limitText) {
      const n = limit ? nice(code, limit.tokens).replace(/\s+ROWS?\s+ONLY/i, '').replace(/^FIRST\s+/i, '') : info.limitText;
      info.limitText = n;
      const lineNo = limit ? limit.startLine : sel.startLine;
      if (limit) b.step(lineNo, limit.endLine, 'LIMIT', pick(level, { e: `It only keeps the first ${n} answers and ignores the rest.`, b: `LIMIT ${n} stops after ${n} rows. Combined with ORDER BY it gives a "top ${n}" list.`, i: `Returns at most ${n} rows${order ? ' (top-N)' : ''}.`, x: `LIMIT ${n}${order ? ' over the sorted set (top-N)' : ''}.` }), 2);
      if (!order) b.bug('info', lineNo, 'LIMIT without ORDER BY returns an arbitrary set of rows that can change between runs. Add ORDER BY (with a unique tie-breaker) for deterministic results.', `limitnoorder${lineNo}`);
    }
    if (info.distinct && joins.length) b.bug('info', sel.startLine, 'DISTINCT together with JOINs is often used to hide duplicates caused by a one-to-many join. Check whether the join (or a GROUP BY) is what you really want.', 'distinctjoin');

    // set operations
    for (const c of qToks.filter((t) => t.depth === base && ['UNION', 'INTERSECT', 'EXCEPT'].includes(t.u))) {
      const all = qToks[qToks.indexOf(c) + 1]?.u === 'ALL';
      b.step(c.line, c.line, c.u + (all ? ' ALL' : ''), pick(level, { e: 'It glues two answer lists together.', b: `${c.u}${all ? ' ALL' : ''} combines the results of the queries above and below${c.u === 'UNION' && !all ? ' and removes duplicates' : ''}.`, i: `${c.u}${all ? ' ALL' : ''} of two result sets.`, x: `${c.u}${all ? ' ALL' : ' (implicit DISTINCT sort)'}.` }), 2);
      if (c.u === 'UNION' && !all) b.bug('info', c.line, 'UNION removes duplicates, which needs a sort or hash over the whole result. Use UNION ALL if duplicates are impossible or acceptable.', `union${c.line}`);
    }
    return info;
  }

  const infos = [];
  statements.forEach((st, idx) => {
    const first = st[0].u;
    const label = statements.length > 1 ? `Statement ${idx + 1}` : '';
    const startLine = st[0].line;
    const endLine = st[st.length - 1].line;
    const multi = statements.length > 1;
    if (first === 'SELECT' || first === 'WITH' || first === '(') {
      let main = st;
      if (first === 'WITH') {
        // CTEs
        const ctes = [];
        let i = 1;
        if (st[i]?.u === 'RECURSIVE') i++;
        while (i < st.length) {
          const name = st[i]?.s;
          let j = i + 1;
          while (j < st.length && st[j].u !== 'AS') j++;
          const open = j + 1;
          if (st[open]?.s !== '(') break;
          let close = open + 1;
          while (close < st.length && !(st[close].s === ')' && st[close].depth === st[open].depth && st[close].k === 'p')) close++;
          ctes.push({ name, toks: st.slice(open + 1, close), startLine: st[i].line, endLine: st[close]?.line ?? st[i].line });
          i = close + 1;
          if (st[i]?.s === ',') i++; else break;
        }
        F.glossaryExtra.add('CTE (WITH)');
        ctes.forEach((c) => {
          b.step(c.startLine, c.endLine, `CTE ${c.name}`, pick(level, { e: `It first makes a small helper list called ${tick(c.name)} that the main question can use.`, b: `A CTE (WITH clause) named ${tick(c.name)}: a temporary, named query whose result the main query can read like a table.`, i: `CTE ${tick(c.name)}.`, x: `WITH ${c.name} AS (…).` }), 1);
          if (c.toks.length) infos.push(explainSelect(c.toks, c.name, idx));
        });
        main = st.slice(i);
      }
      if (main.length) {
        if (multi) b.step(startLine, endLine, label, 'A query that reads data.', 1);
        infos.push(explainSelect(main, label, idx));
      }
    } else if (first === 'INSERT' || first === 'REPLACE') {
      const into = st.findIndex((t) => t.u === 'INTO');
      const table = st[into + 1]?.s;
      const cols = st[into + 2]?.s === '(' ? nice(code, st.slice(into + 3, st.findIndex((t, k) => k > into + 2 && t.s === ')' && t.k === 'p'))).split(',').map((s) => s.trim()) : [];
      const hasSelect = st.some((t) => t.u === 'SELECT');
      F.tables.push(table);
      b.step(startLine, endLine, `INSERT into ${table}`, pick(level, { e: `It adds new information to the list called ${tick(table)}.`, b: `INSERT adds ${hasSelect ? 'the rows produced by a SELECT' : 'new rows'} to ${tick(table)}${cols.length ? `, filling the columns ${listify(cols, 5)}` : ''}.`, i: `Inserts ${hasSelect ? 'rows from a SELECT' : 'rows'} into ${tick(table)}${cols.length ? ` (${cols.join(', ')})` : ''}.`, x: `INSERT INTO ${table}${cols.length ? ` (${cols.join(', ')})` : ''}${hasSelect ? ' … SELECT' : ' VALUES'}.` }), 1);
      if (!cols.length && !hasSelect) b.bug('warning', startLine, 'INSERT without a column list depends on the table\'s column order, so adding a column later breaks the statement. Name the columns explicitly.', `insnocols${startLine}`);
      if (hasSelect) infos.push(explainSelect(st.slice(st.findIndex((t) => t.u === 'SELECT')), '', idx));
    } else if (first === 'UPDATE' || first === 'DELETE') {
      const isUpd = first === 'UPDATE';
      const table = isUpd ? st[1]?.s : st[st.findIndex((t) => t.u === 'FROM') + 1]?.s;
      const whereIdx = st.findIndex((t) => t.depth === 0 && t.u === 'WHERE');
      const setIdx = st.findIndex((t) => t.depth === 0 && t.u === 'SET');
      F.tables.push(table);
      const assigns = isUpd && setIdx >= 0 ? splitTop(st.slice(setIdx + 1, whereIdx >= 0 ? whereIdx : st.length), ',', 0).map((a) => nice(code, a)) : [];
      b.step(startLine, whereIdx >= 0 ? st[whereIdx - 1].line : endLine, `${first} ${table ?? ''}`.trim(), pick(level, {
        e: isUpd ? `It changes information in ${tick(table)}: ${assigns.slice(0, 2).map((a) => tick(a)).join(', ')}.` : `It throws away information from ${tick(table)}.`,
        b: isUpd ? `UPDATE changes existing rows in ${tick(table)}. SET says what changes: ${assigns.slice(0, 3).map((a) => tick(a)).join(', ')}.` : `DELETE removes rows from ${tick(table)}.`,
        i: isUpd ? `Updates ${tick(table)}: ${assigns.slice(0, 3).join(', ')}.` : `Deletes rows from ${tick(table)}.`,
        x: `${first} ${table}${assigns.length ? ' SET ' + assigns.slice(0, 3).join(', ') : ''}.`,
      }), 1);
      if (whereIdx >= 0) {
        const cond = nice(code, st.slice(whereIdx + 1));
        b.step(st[whereIdx].line, endLine, 'WHERE', pick(level, { e: `Only for rows that pass: ${tick(clip(cond, 50))}.`, b: `WHERE limits the change to rows where ${tick(clip(cond, 60))}.`, i: `Scope: ${tick(clip(cond, 60))}.`, x: `Predicate: ${clip(cond, 60)}.` }), 1);
      } else {
        b.bug('bug', startLine, `${first} without a WHERE clause affects EVERY row in ${table ?? 'the table'}. Add a WHERE (and run it as a SELECT first, inside a transaction).`, `nowhere${startLine}`);
      }
    } else if (first === 'CREATE' || first === 'ALTER' || first === 'DROP' || first === 'TRUNCATE') {
      const what = st[1]?.u === 'UNIQUE' ? 'UNIQUE INDEX' : st[1]?.u ?? '';
      const name = st.find((t, k) => k >= 2 && !['IF', 'NOT', 'EXISTS', 'UNIQUE', 'INDEX', 'TABLE', 'VIEW'].includes(t.u))?.s;
      b.step(startLine, endLine, `${first} ${what}`.trim(), pick(level, { e: `It sets up or changes the structure of the data: ${first.toLowerCase()} ${what.toLowerCase()} ${name ?? ''}.`, b: `${first} ${what} ${name ? tick(name) : ''} changes the database structure (schema), not the data inside it.`, i: `DDL: ${first} ${what} ${name ?? ''}.`, x: `DDL ${first} ${what} ${name ?? ''}.` }), 1);
      if (first === 'CREATE' && what === 'TABLE') {
        const open = st.findIndex((t) => t.s === '(');
        const closeIdx = (() => { for (let k = st.length - 1; k > open; k--) if (st[k].s === ')') return k; return st.length; })();
        const defs = splitTop(st.slice(open + 1, closeIdx), ',', st[open].depth + 1);
        defs.slice(0, 8).forEach((d) => {
          const tx = nice(code, d);
          const colName = d[0].s;
          const typ = d[1]?.s ?? '';
          const flags = [/PRIMARY\s+KEY/i.test(tx) && 'primary key', /NOT\s+NULL/i.test(tx) && 'required', /UNIQUE/i.test(tx) && 'unique', /REFERENCES/i.test(tx) && 'foreign key', /DEFAULT/i.test(tx) && 'has a default'].filter(Boolean);
          if (/^(PRIMARY|FOREIGN|UNIQUE|CONSTRAINT|CHECK|KEY|INDEX)$/i.test(colName)) b.step(d[0].line, d[d.length - 1].line, 'Table constraint', `Constraint: ${tick(clip(tx, 60))}.`, 4);
          else b.step(d[0].line, d[d.length - 1].line, `Column ${colName}`, pick(level, { e: `A box called ${tick(colName)} that holds ${typ.toLowerCase() || 'something'}${flags.length ? ` (${flags.join(', ')})` : ''}.`, b: `Defines the column ${tick(colName)} of type ${tick(typ)}${flags.length ? `; it is ${flags.join(', ')}` : ''}.`, i: `${tick(colName)} ${tick(typ)}${flags.length ? ` - ${flags.join(', ')}` : ''}.`, x: `${colName} ${typ}${flags.length ? ' [' + flags.join(', ') + ']' : ''}.` }), 3);
        });
      }
      if (first === 'DROP' || first === 'TRUNCATE') b.bug('warning', startLine, `${first} permanently removes data or structure and usually cannot be undone. Make sure you have a backup and are connected to the right database.`, `drop${startLine}`);
    } else {
      b.step(startLine, endLine, `Statement ${idx + 1}`, `A ${first} statement.`, 3);
    }
  });

  // ---- improvements
  const idx = uniq(infos.flatMap((i) => i.indexCols)).slice(0, 5);
  if (idx.length) b.improve(null, `Make sure the columns used to join and filter are indexed: ${idx.join(', ')}. Check the plan with EXPLAIN.`, 'index');
  if (infos.some((i) => i.hasStar)) b.improve(null, 'Select only the columns you need instead of *.', 'cols');
  if (infos.some((i) => i.joinCount >= 3)) b.improve(null, 'Many joins in one query are hard to read and tune. Split the logic into CTEs (WITH clauses) with meaningful names.', 'cte');
  if (infos.some((i) => i.groupCols.length && i.limitText && i.orderText)) b.improve(null, 'Add a unique tie-breaker (for example the id) to ORDER BY so the top-N result is deterministic when totals tie.', 'tiebreak');
  if (infos.some((i) => i.antiNote)) b.improve(null, 'NOT EXISTS (SELECT 1 FROM … WHERE …) expresses the same "no matching row" test more explicitly and is optimised well by most databases.', 'notexists');
  if (statements.some((s) => ['UPDATE', 'DELETE'].includes(s[0].u))) b.improve(null, 'Run data-changing statements inside a transaction and verify the affected row count before committing.', 'txn');

  // ---- narrative
  const main = infos[infos.length - 1] ?? infos[0];
  const narrative = buildSqlNarrative({ statements, infos, main, level, lines, code, comments, F });
  return { steps: b.finalSteps(), bugs: b.bugs, improvements: b.improvements, facts: F, narrative, complexity: sqlComplexity(infos, statements), skipIdioms: true };

  function sqlComplexity(infs, sts) {
    if (!infs.length) return { applicable: false, time: '', space: '', explanation: '' };
    const joins = infs.reduce((n, i) => n + i.joinCount, 0);
    const grouped = infs.some((i) => i.groupCols.length || i.aggs);
    const sorted = infs.some((i) => i.orderText);
    const bits = ['With indexes on the join and filter columns the database can look rows up in about O(log n) each; without them it falls back to scanning tables (O(n) per table, up to O(n × m) for nested-loop joins)'];
    if (grouped) bits.push('grouping needs a hash or a sort over the matching rows');
    if (sorted) bits.push('ORDER BY adds a sort of the result (O(k log k) for k rows, avoided if an index already provides the order)');
    return { applicable: true, time: 'Depends on the query plan', space: 'Depends on the result size', explanation: `${bits.join('; ')}. The exact cost depends on table sizes, indexes and the planner${joins ? `; this query touches ${joins + 1} tables` : ''}.` };
  }
}

function buildSqlNarrative({ statements, infos, main, level, lines, code, comments, F }) {
  const first = statements[0]?.[0]?.u;
  if (!main || statements.length > 1 || !['SELECT', 'WITH', '('].includes(first)) {
    const kinds = uniq(statements.map((s) => s[0].u));
    const risky = statements.filter((s) => ['UPDATE', 'DELETE'].includes(s[0].u) && !s.some((t) => t.depth === 0 && t.u === 'WHERE')).length;
    const verb = kinds.every((k) => k === 'SELECT' || k === 'WITH') ? 'read' : kinds.includes('SELECT') ? 'read and change' : 'change';
    return {
      summary: `${plural(statements.length, 'SQL statement')} (${kinds.join(', ')}) that ${verb} ${F.tables.length ? `data in ${listify(uniq(F.tables), 3).replace(/`/g, '')}` : 'the database'}${risky ? `; ${risky === 1 ? 'one has' : `${risky} have`} no WHERE clause and would affect every row` : ''}.`,
      whatItDoes: pick(level, {
        e: 'These are instructions for a database, which is like a giant, very organised set of spreadsheets. Each statement tells it to add, change, remove or reshape something.',
        b: `This SQL has ${plural(statements.length, 'statement')}. SQL is the language used to talk to databases: each statement below asks the database to ${kinds.map((k) => k.toLowerCase()).join(', ')} something. The walkthrough explains each one.`,
        i: `${plural(statements.length, 'statement')}: ${kinds.join(', ')}${F.tables.length ? ` on ${listify(uniq(F.tables), 4)}` : ''}.`,
        x: `${plural(statements.length, 'statement')} (${kinds.join(', ')}) touching ${listify(uniq(F.tables), 4) || 'no named tables'}.`,
      }),
    };
  }
  const tables = uniq(main.tables.map((t) => t.name));
  const colNames = main.cols.map((c) => c.alias ?? c.expr);
  const plain = (xs, n) => { const shown = xs.slice(0, n); const more = xs.length - shown.length; const all = more > 0 ? [...shown, `${more} more`] : shown; return all.length > 1 ? `${all.slice(0, -1).join(', ')} and ${all[all.length - 1]}` : all[0] ?? ''; };
  const segs = [];
  segs.push(`${main.limitText && main.orderText ? `Lists the top ${main.limitText} rows` : 'Reads rows'}${main.cols.length ? ` with ${main.hasStar ? 'all columns' : plain(colNames, 4)}` : ''}${tables.length ? ` from ${plain(tables, 3)}${main.joinCount ? ` (joined across ${main.joinCount + 1} tables)` : ''}` : ''}`);
  if (main.whereCount) segs.push(`filtered by ${plural(main.whereCount, 'condition')}`);
  if (main.groupCols.length) segs.push(`summarised per ${plain(main.groupCols, 3)}`);
  if (main.orderText) segs.push(`sorted by ${main.orderText.replace(/\s+/g, ' ')}`);
  const summary = segs.length > 2 ? `${segs.slice(0, -1).join(', ')} and ${segs[segs.length - 1]}.` : `${segs.join(', ')}.`;
  const comment = comments.find((c) => c && c.length > 8);

  const story = pick(level, {
    e: `Imagine a huge pile of order forms. This question says: go to ${tables.length ? tables.join(' and ') : 'the list'}${main.joinCount ? ', match the papers that belong together' : ''}${main.whereCount ? ', keep only the ones that fit the rules' : ''}${main.groupCols.length ? ', put them in piles' : ''}${main.aggs ? ' and count or add things up for each pile' : ''}${main.orderText ? ', then line the piles up in order' : ''}${main.limitText ? ` and show just the first ${main.limitText}` : ''}.`,
    b: `This SQL query asks the database a question. It starts from ${tables.length ? tables.map((t) => '`' + t + '`').join(' and ') : 'a table'}${main.joinCount ? ` and links ${main.joinCount} more table${main.joinCount > 1 ? 's' : ''} by matching columns (a JOIN)` : ''}${main.whereCount ? `, keeps only the rows that satisfy ${plural(main.whereCount, 'condition')}` : ''}${main.groupCols.length ? `, groups the remaining rows by ${main.groupCols.map((g) => '`' + g + '`').join(', ')}` : ''}${main.aggs ? `, calculates ${plural(main.aggs, 'total/count')} for each group` : ''}${main.orderText ? ' and finally sorts the answer' : ''}${main.limitText ? `, returning only ${main.limitText} rows` : ''}.`,
    i: `Query over ${tables.map((t) => '`' + t + '`').join(', ') || 'a table'}${main.joinCount ? ` with ${plural(main.joinCount, 'join')}` : ''}${main.whereCount ? `, ${plural(main.whereCount, 'filter')}` : ''}${main.groupCols.length ? `, grouped by ${main.groupCols.join(', ')}` : ''}${main.orderText ? `, ordered by ${main.orderText}` : ''}${main.limitText ? `, limited to ${main.limitText}` : ''}.`,
    x: `${tables.join(' ⨝ ') || 'Relation'}${main.whereCount ? ` -> σ(${plural(main.whereCount, 'predicate')})` : ''}${main.groupCols.length ? ` -> γ(${main.groupCols.join(', ')})` : ''}${main.orderText ? ` -> τ(${main.orderText})` : ''}${main.limitText ? ` -> LIMIT ${main.limitText}` : ''}.`,
  });
  const paras = [comment && level !== 'expert' ? `${story} (The author's comment: “${clip(comment, 80)}”.)` : story];
  if (level !== 'eli5') {
    paras.push(pick(level, {
      b: 'Good to know: the database does not run the clauses in the order you write them. Logically it runs FROM and JOIN first, then WHERE, then GROUP BY, then HAVING, then SELECT, and finally ORDER BY and LIMIT. That is why a column alias created in SELECT cannot be used in WHERE.',
      i: 'Logical evaluation order: FROM/JOIN -> WHERE -> GROUP BY -> HAVING -> SELECT -> ORDER BY -> LIMIT; the planner may reorder physically.',
      x: 'Logical order FROM/JOIN -> WHERE -> GROUP BY -> HAVING -> window -> SELECT -> DISTINCT -> ORDER BY -> LIMIT; the optimiser chooses join order and algorithms (hash, merge, nested loop) from statistics.',
    }));
  }
  if (main.antiNote && level !== 'eli5') paras.push(main.antiNote);
  return { summary, whatItDoes: paras.join('\n\n') };
}
