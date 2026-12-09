// Competitors screen. Static site: data files are listed in data/manifest.json (built by CI),
// extra CSV files can be uploaded in the browser. No code change is needed for new data.

import { buildDataset, analyze, evaluate, fmtPct, LABELS, ACTIONS } from './logic/index.js';

const LS = {
  rules: 'wbc.rules.v1',
  overrides: 'wbc.overrides.v1',
  uploads: 'wbc.uploads.v1',
  decisions: 'wbc.decisions.v1',
};
const $ = (sel, root = document) => root.querySelector(sel);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const rub = (n) => (n === null || n === undefined || !Number.isFinite(n) ? '—' : `${Math.round(n).toLocaleString('ru-RU')} ₽`);
const load = (k, def) => {
  try {
    return JSON.parse(localStorage.getItem(k)) ?? def;
  } catch {
    return def;
  }
};
const save = (k, v) => {
  try {
    localStorage.setItem(k, JSON.stringify(v));
    return true;
  } catch (e) {
    alert(`Բրաուզերը չթողեց պահել (${e.message})`);
    return false;
  }
};

const state = {
  baseRules: null,
  columns: null,
  repoFiles: [],
  dataset: null,
  result: null,
  date: null,
  selected: null,
  filter: 'all',
  query: '',
  tab: 'today',
};

const rules = () => ({ ...state.baseRules, ...load(LS.rules, {}) });

async function fetchText(path) {
  const r = await fetch(path, { cache: 'no-cache' });
  if (!r.ok) throw new Error(`${path}: ${r.status}`);
  return r.text();
}

async function boot() {
  try {
    const [manifest, rulesJson, columnsJson] = await Promise.all([
      fetchText('./data/manifest.json').then(JSON.parse),
      fetchText('./data/rules.json').then(JSON.parse),
      fetchText('./data/columns.json').then(JSON.parse),
    ]);
    state.baseRules = rulesJson;
    state.columns = columnsJson;
    state.repoFiles = await Promise.all(manifest.files.map(async (f) => ({ name: f, text: await fetchText(`./data/${f}`), source: 'repo' })));
    state.builtAt = manifest.builtAt;
    state.commit = manifest.commit;
  } catch (e) {
    $('#subtitle').textContent = `Տվյալները չբեռնվեցին: ${e.message}`;
    return;
  }
  rebuild();
  wire();
  const hash = new URLSearchParams(location.hash.slice(1));
  if (hash.get('tab')) setTab(hash.get('tab'));
  if (hash.get('nm')) select(hash.get('nm'));
}

function allFiles() {
  const uploads = load(LS.uploads, []).map((f) => ({ ...f, source: 'upload' }));
  return [...state.repoFiles, ...uploads];
}

function rebuild() {
  state.dataset = buildDataset(allFiles(), { columns: state.columns });
  if (!state.date || !state.dataset.dates.includes(state.date)) state.date = state.dataset.dates.at(-1) ?? null;
  recompute();
  const sel = $('#date');
  sel.innerHTML = state.dataset.dates.map((d) => `<option ${d === state.date ? 'selected' : ''}>${esc(d)}</option>`).join('');
}

function recompute() {
  state.result = analyze(state.dataset, { date: state.date, rules: rules(), overrides: load(LS.overrides, {}) });
  const s = state.result.summary;
  $('#subtitle').textContent = `${s.products} ապրանք · ${s.date ?? 'առանց ամսաթվի'}${s.searchDate && s.searchDate !== s.date ? ` · որոնումը՝ ${s.searchDate}` : ''}`;
  render();
}

function render() {
  if (state.tab === 'today') renderToday();
  if (state.tab === 'accuracy') renderAccuracy();
  if (state.tab === 'data') renderData();
}

// ---------- Today ----------
function renderToday() {
  const s = state.result.summary;
  $('#kpis').innerHTML = `
    <div class="kpi primary"><b>${s.needAction}</b><span>ապրանքի համար որոշում է պետք</span></div>
    <div class="kpi"><b>${s.lossMaking}</b><span>վաճառվում են հատակից ցածր</span></div>
    <div class="kpi"><b class="num">${rub(s.totalRisk)}</b><span>վտանգված գումար օրական</span></div>
    <div class="kpi"><b>${s.byAction.hold}</b><span>կարգին են, ձեռք չտալ</span></div>`;

  const chipDefs = [['all', 'Բոլորը', state.result.items.length], ...Object.entries(ACTIONS).map(([k, a]) => [k, a.short, s.byAction[k] ?? 0])];
  $('#chips').innerHTML = chipDefs
    .filter(([, , n]) => n > 0)
    .map(([k, label, n]) => `<button class="chip" data-filter="${k}" aria-pressed="${state.filter === k}">${esc(label)} · ${n}</button>`)
    .join('');

  const q = state.query.trim().toLowerCase();
  const items = state.result.items.filter((it) => (state.filter === 'all' || it.action === state.filter) && (!q || it.name.toLowerCase().includes(q) || it.nm_id.includes(q)));
  const decisions = load(LS.decisions, {});
  $('#items').innerHTML =
    items
      .map(
        (it) => `<li class="item" data-nm="${esc(it.nm_id)}" aria-current="${state.selected === it.nm_id}">
        <span class="name">${esc(it.name)}</span>
        <span class="risk num">${it.risk ? `${rub(it.risk)}/օր` : ''}</span>
        <span class="meta"><span class="badge a-${it.action}">${esc(ACTIONS[it.action].short)}</span>
          ${it.action === 'lower' || it.action === 'raise' ? `<span class="num">${rub(it.price)} → ${rub(it.target)}</span>` : `<span class="num">${rub(it.price)}</span>`}
          · ${it.counts.direct} ուղիղ${decisions[`${state.date}|${it.nm_id}`] ? ' · ✓ որոշված' : ''}</span>
      </li>`,
      )
      .join('') || '<li class="empty">Ոչինչ չգտնվեց</li>';
  renderDetail();
}

function scaleSvg(it) {
  const pts = it.competitors.filter((c) => (c.label === 'direct' || c.label === 'neighbor') && Number.isFinite(c.equiv));
  const values = [it.price, it.floor, it.target, ...pts.map((c) => c.equiv)].filter(Number.isFinite);
  if (!values.length) return '';
  let lo = Math.min(...values);
  let hi = Math.max(...values);
  const pad = (hi - lo) * 0.08 || hi * 0.1 || 10;
  lo = Math.max(0, lo - pad);
  hi += pad;
  const W = 640;
  const x = (v) => 20 + ((v - lo) / (hi - lo)) * (W - 40);
  const y = 44;
  const floorX = Number.isFinite(it.floor) ? x(it.floor) : null;
  const dots = pts
    .map((c) => `<circle cx="${x(c.equiv).toFixed(1)}" cy="${y}" r="${c.label === 'direct' ? 5 : 4}" class="${c.label}"><title>${esc(c.brand || c.name)}: ${rub(c.equiv)}</title></circle>`)
    .join('');
  return `<svg class="scale" viewBox="0 0 ${W} 104" role="img" aria-label="Գների սանդղակ. վնասի գոտի, մեր գինը, մրցակիցները">
    ${floorX !== null ? `<rect class="loss" x="20" y="${y - 12}" width="${Math.max(0, floorX - 20).toFixed(1)}" height="24"/><line class="floor" x1="${floorX.toFixed(1)}" x2="${floorX.toFixed(1)}" y1="${y - 16}" y2="${y + 16}"/><text x="${Math.max(22, floorX - 4).toFixed(1)}" y="${y - 20}" text-anchor="end">հատակ ${rub(it.floor)}</text>` : ''}
    <line class="axis" x1="20" x2="${W - 20}" y1="${y}" y2="${y}"/>
    ${dots}
    ${Number.isFinite(it.target) && it.target !== it.price ? `<line class="target" x1="${x(it.target).toFixed(1)}" x2="${x(it.target).toFixed(1)}" y1="${y - 14}" y2="${y + 14}"/><text x="${x(it.target).toFixed(1)}" y="${y + 30}" text-anchor="middle">առաջարկ ${rub(it.target)}</text>` : ''}
    ${Number.isFinite(it.price) ? `<circle cx="${x(it.price).toFixed(1)}" cy="${y}" r="7" class="ours"/><text x="${x(it.price).toFixed(1)}" y="${y - 20}" text-anchor="middle" style="fill:var(--accent);font-weight:600">մենք ${rub(it.price)}</text>` : ''}
    <text x="20" y="98"><tspan class="direct">●</tspan> ուղիղ մրցակից  <tspan class="neighbor">●</tspan> հարևան  · գինը վերահաշված է մեր փաթեթին</text>
  </svg>`;
}

function compRow(it, c) {
  const chg = c.priceChange
    ? ` <span class="${c.priceChange > 0 ? 'chg-up' : 'chg-down'} num">${c.priceChange > 0 ? '▲' : '▼'} ${rub(Math.abs(c.priceChange))}</span>`
    : '';
  const stock = c.wentOutOfStock ? ' · <b>պահեստը դատարկվեց</b>' : c.cameBackInStock ? ' · վերադարձավ պահեստ' : '';
  const sameBasis = c.basis === 'item' || Math.round(c.equiv) === Math.round(c.price);
  return `<div class="comp">
    <span class="badge l-${c.label}">${esc(LABELS[c.label])}</span>
    <span><span class="cname">${esc(c.brand || '—')}</span> · ${esc(c.name)}</span>
    <span class="right num">${rub(c.price)}${sameBasis ? '' : ` <span class="muted">(${rub(c.equiv)} մեր փաթեթով)</span>`}${chg}<br>
      <span class="muted">${c.position ? `${c.position}-րդ տեղ` : 'դիրք չկա'}${c.rating ? ` · ★ ${c.rating}` : ''}${c.feedbacks ? ` · ${c.feedbacks.toLocaleString('ru-RU')} կարծիք` : ''}${stock}</span>
      <br><button class="btn small" data-exclude="${esc(c.nm_id)}">${c.excluded ? 'Վերադարձնել' : 'Մրցակից չէ'}</button></span>
    <ul class="why">${c.reasons.map((r) => `<li>${esc(r)}</li>`).join('')}</ul>
  </div>`;
}

function renderDetail() {
  const el = $('#detail');
  const it = state.result.items.find((i) => i.nm_id === state.selected);
  if (!it) {
    el.innerHTML = $('#empty-detail').innerHTML;
    document.body.classList.remove('show-detail');
    return;
  }
  const key = `${state.date}|${it.nm_id}`;
  const decision = load(LS.decisions, {})[key];
  const by = (l) => it.competitors.filter((c) => c.label === l);
  const idx = state.result.items.indexOf(it);
  const prev = state.result.items[idx - 1];
  const next = state.result.items[idx + 1];
  el.innerHTML = `
    <button class="btn back" data-back>← Ցանկ</button>
    <div class="d-head">
      <h2>${esc(it.name)}</h2>
      <div class="d-sub">Արտիկուլ ${esc(it.nm_id)} · №${it.rank} ըստ կարևորության${it.queries.length ? ` · հարցումներ՝ ${it.queries.map(esc).join(', ')}` : ''}</div>
    </div>
    <div class="facts">
      <div><span>Մեր գինը</span><b>${rub(it.price)}</b></div>
      <div><span>Գնի հատակը</span><b>${rub(it.floor)}</b></div>
      <div><span>Շահույթ հիմա</span><b class="${it.profitNow < 0 ? 'chg-up' : ''}">${rub(it.profitNow)}/հատ</b></div>
      <div><span>Պատվեր/օր</span><b>${it.orders_per_day ?? '—'}</b></div>
      <div><span>Պահեստ</span><b>${it.stock ?? '—'}${it.stockDays !== null ? ` (${it.stockDays} օր)` : ''}</b></div>
      <div><span>Որոնման դիրք</span><b>${it.position ?? '—'}</b></div>
    </div>
    <div class="action-box ${it.action}">
      <h3>${esc(it.actionLabel)}${it.action === 'lower' || it.action === 'raise' ? ` մինչև ${rub(it.target)}` : ''}</h3>
      <p>${esc(it.reason)}</p>
      <div class="action-row">
        ${it.action !== 'hold' ? `<button class="btn primary" data-decide="accept">Ընդունել</button><button class="btn" data-decide="reject">Չեմ համաձայն</button>` : ''}
        ${decision ? `<span class="decided">${decision === 'accept' ? '✓ Ընդունված' : '✗ Մերժված'} (${esc(state.date)})</span>` : ''}
      </div>
    </div>
    ${scaleSvg(it)}
    <h3 class="sec">Ուղիղ մրցակիցներ՝ ${by('direct').length}</h3>
    ${by('direct').map((c) => compRow(it, c)).join('') || '<p class="muted">Չկան։</p>'}
    <h3 class="sec">Հարևաններ՝ ${by('neighbor').length} <span class="muted">(հետևում ենք, գնով չենք արձագանքում)</span></h3>
    ${by('neighbor').map((c) => compRow(it, c)).join('') || '<p class="muted">Չկան։</p>'}
    ${by('ours').length ? `<h3 class="sec">Մեր այլ քարտերը նույն որոնման մեջ՝ ${by('ours').length}</h3>${by('ours').map((c) => compRow(it, c)).join('')}` : ''}
    <details class="others"><summary>Ոչ մրցակիցներ՝ ${by('not').length} (ինչու չեն)</summary>${by('not').map((c) => compRow(it, c)).join('')}</details>
    <div class="pager">${prev ? `<button class="btn" data-go="${esc(prev.nm_id)}">← Նախորդ</button>` : '<span></span>'}${next ? `<button class="btn" data-go="${esc(next.nm_id)}">Հաջորդ →</button>` : ''}</div>`;
}

function select(nm) {
  state.selected = nm;
  document.body.classList.toggle('show-detail', !!nm);
  history.replaceState(null, '', `#${new URLSearchParams({ tab: state.tab, ...(nm ? { nm } : {}) })}`);
  renderToday();
  if (matchMedia('(max-width: 820px)').matches) window.scrollTo(0, 0);
}

// ---------- Accuracy ----------
function renderAccuracy() {
  const el = $('#tab-accuracy');
  const gold = state.dataset.gold;
  if (!gold.length) {
    el.innerHTML = `<div class="card"><h2>Ճշտություն</h2><p>Ճիշտ պատասխանների ֆայլ դեռ չկա։ Բեռնիր CSV՝ <code>our_nm_id, cand_nm_id, label, note</code> սյունակներով «Տվյալներ» ներդիրում։</p></div>`;
    return;
  }
  // measure on the automatic labels: seller exclusions are ignored here on purpose
  const res = analyze(state.dataset, { date: state.date, rules: rules() });
  const ev = evaluate(res.items, gold);
  const L = ['direct', 'neighbor', 'not', 'ours'];
  const kinds = Object.entries(ev.errorKinds).sort((a, b) => b[1] - a[1]);
  el.innerHTML = `
    <div class="card">
      <h2>Լոգիկան համընկնում է ձեռքով նշված պատասխանների ${fmtPct(ev.exact)}-ի հետ</h2>
      <p class="muted">${ev.n} զույգ «մեր ապրանք — քարտ», նշված ձեռքով, առանց մեր կանոնները տեսնելու։ Ֆայլեր՝ ${esc([...new Set(state.dataset.files.filter((f) => f.kind === 'gold').map((f) => f.name))].join(', '))}։ Որոնման օրը՝ ${esc(res.summary.searchDate)}։</p>
      <table style="max-width:560px">
        <tr><th>Չափ</th><th class="n">Արժեք</th><th>Ինչ է նշանակում</th></tr>
        <tr><td>Ուղիղ մրցակցի ճշգրտություն</td><td class="n">${fmtPct(ev.direct.precision)}</td><td>մեր «ուղիղներից» քանիսն են իսկապես ուղիղ</td></tr>
        <tr><td>Ուղիղ մրցակցի ամբողջականություն</td><td class="n">${fmtPct(ev.direct.recall)}</td><td>իսկական ուղիղներից քանիսն ենք գտել</td></tr>
        <tr><td>F1 (ուղիղ)</td><td class="n">${fmtPct(ev.direct.f1)}</td><td>երկուսի միջինը</td></tr>
      </table>
    </div>
    <div class="card wide-table">
      <h2>Որտեղ է սխալվում</h2>
      <p>Տողը՝ ճիշտ պատասխանը, սյունակը՝ մերը։ Կանաչը համընկնում է, կարմիրը՝ սխալ։</p>
      <table class="matrix" style="max-width:560px">
        <tr><th>Ճիշտ \\ Մերը</th>${L.map((l) => `<th class="n">${LABELS[l]}</th>`).join('')}</tr>
        ${L.map((g) => `<tr><th>${LABELS[g]}</th>${L.map((p) => `<td class="n ${ev.confusion[g][p] ? (g === p ? 'hit' : 'miss') : ''}">${ev.confusion[g][p]}</td>`).join('')}</tr>`).join('')}
      </table>
      <p>Սխալների տեսակները՝ ${kinds.map(([k, n]) => `${esc(k.split('→').map((x) => LABELS[x]).join(' → '))}: ${n}`).join(' · ') || 'չկան'}</p>
    </div>
    <div class="card wide-table">
      <h2>Բոլոր անհամընկնումները (${ev.mismatches.length})</h2>
      <table>
        <tr><th>Մեր ապրանքը</th><th>Քարտը</th><th>Ճիշտ</th><th>Մերը</th><th>Մեր պատճառը</th><th>Նշողի նշումը</th></tr>
        ${ev.mismatches
          .map(
            (m) => `<tr><td>${esc(m.our_name)}</td><td>${esc(m.cand_name || m.cand_nm_id)}</td><td><span class="badge l-${m.gold}">${LABELS[m.gold]}</span></td><td><span class="badge l-${m.predicted}">${LABELS[m.predicted]}</span></td><td>${esc(m.reasons.join(' / '))}</td><td>${esc(m.note)}</td></tr>`,
          )
          .join('')}
      </table>
    </div>`;
}

// ---------- Data & rules ----------
function renderData() {
  const el = $('#tab-data');
  const r = rules();
  const custom = load(LS.rules, {});
  const uploads = load(LS.uploads, []);
  const field = (path, label, step = 'any') => {
    const v = path.split('.').reduce((o, k) => o?.[k], r);
    return `<label>${esc(label)}<input type="number" step="${step}" data-rule="${path}" value="${esc(v)}"></label>`;
  };
  el.innerHTML = `
    <div class="card">
      <h2>Նոր տվյալ բեռնել</h2>
      <p>Քաշիր CSV ֆայլերը այստեղ կամ ընտրիր։ Ապրանքներ, որոնման արդյունքներ, օրվա գներ, ճիշտ պատասխաններ. տեսակը որոշվում է սյունակներից, ոչ թե անունից։ Սյունակի նոր անունը ավելացվում է <code>data/columns.json</code>-ում, կոդը չի փոխվում։ Ամսաթիվը վերցվում է <code>date</code> սյունակից կամ ֆայլի անունից (<code>prices_2026-12-08.csv</code>)։</p>
      <div class="drop" id="drop">Քաշիր ֆայլերը այստեղ<br><input type="file" id="file" accept=".csv,.tsv,.txt" multiple></div>
      ${uploads.length ? `<p>Բեռնված է այս բրաուզերում՝ ${uploads.map((u) => esc(u.name)).join(', ')} <button class="btn small" data-clear-uploads>Ջնջել բեռնածը</button></p>` : ''}
      <p class="muted">Repo-ում ֆայլ ավելացնելիս (data/ պանակ) կայքը թարմանում է ավտոմատ. ${state.builtAt ? `վերջին տեղադրումը՝ ${esc(state.builtAt)}${state.commit ? `, commit ${esc(state.commit.slice(0, 7))}` : ''}` : ''}</p>
    </div>
    <div class="card wide-table">
      <h2>Ինչ է կարդացվել</h2>
      <table><tr><th>Ֆայլ</th><th>Տեսակ</th><th class="n">Տողեր</th><th>Օր</th></tr>
      ${state.dataset.files.map((f) => `<tr><td>${esc(f.name)}</td><td>${esc(f.kind)}</td><td class="n">${f.rows}</td><td>${esc(f.date ?? '')}</td></tr>`).join('')}</table>
      ${state.result.warnings.length ? `<p class="warn-list">${state.result.warnings.slice(0, 30).map(esc).join('<br>')}</p>` : ''}
    </div>
    <div class="card">
      <h2>Կանոններ</h2>
      <p>Մաս 1-ի շեմերը վարկած են։ Փոխիր և տես, թե ինչպես է փոխվում ցանկը և ճշտությունը։ Փոփոխությունը պահվում է այս բրաուզերում${Object.keys(custom).length ? ' · <b>կան փոփոխված արժեքներ</b> <button class="btn small" data-reset-rules>Վերադարձնել սկզբնականը</button>' : ''}։</p>
      <div class="form-grid">
        ${field('priceBand.min', 'Գնի միջակայք՝ նվազագույնը (մեր գնի մասը)', '0.05')}
        ${field('priceBand.max', 'Գնի միջակայք՝ առավելագույնը', '0.05')}
        ${field('visibilityTopN', 'Տեսանելիություն՝ որոնման առաջին N-ը', '1')}
        ${field('variantOverlapMin', 'Նույն համ՝ անվան բառերի ընդհանուր մասը', '0.05')}
        ${field('packRatio.min', 'Փաթեթ՝ նվազագույն հարաբերություն', '0.05')}
        ${field('packRatio.max', 'Փաթեթ՝ առավելագույն հարաբերություն', '0.5')}
        ${field('restockDays', 'Համալրել, եթե պահեստը բավական է < օր', '1')}
        ${field('maxDropPct', 'Մեկ օրում առավելագույն իջեցում, %', '1')}
        ${field('priceTolerancePct', 'Գնի հանդուրժողականություն, %', '1')}
        ${field('raiseGapPct', 'Բարձրացնել, եթե ամենամոտ մրցակիցը թանկ է > %', '1')}
        ${field('defaults.commissionPct', 'WB միջնորդավճար, եթե ֆայլում չկա, %', '1')}
        ${field('defaults.logisticsRub', 'Լոգիստիկա, եթե ֆայլում չկա, ₽', '1')}
        ${field('defaults.returnsPct', 'Վերադարձներ, %', '0.5')}
        ${field('defaults.taxPct', 'Հարկ, %', '0.5')}
        ${field('defaults.adsPct', 'Գովազդ, %', '0.5')}
      </div>
      <p class="muted">Կարևոր հատկանիշները (նվերի տուփ, առանց շաքարի) և ապրանքի տեսակների բառերը՝ <code>data/rules.json</code>-ում։</p>
    </div>`;
}

function setRule(path, value) {
  const custom = load(LS.rules, {});
  const keys = path.split('.');
  if (keys.length === 1) custom[keys[0]] = value;
  else custom[keys[0]] = { ...(state.baseRules[keys[0]] ?? {}), ...(custom[keys[0]] ?? {}), [keys[1]]: value };
  save(LS.rules, custom);
  recompute();
}

async function addUploads(fileList) {
  const uploads = load(LS.uploads, []);
  for (const f of fileList) {
    const text = await f.text();
    const i = uploads.findIndex((u) => u.name === f.name);
    if (i >= 0) uploads[i] = { name: f.name, text };
    else uploads.push({ name: f.name, text });
  }
  if (save(LS.uploads, uploads)) rebuild();
}

function setTab(tab) {
  state.tab = tab;
  for (const b of document.querySelectorAll('.tabs button')) b.setAttribute('aria-selected', b.dataset.tab === tab);
  for (const s of document.querySelectorAll('.tab')) s.hidden = s.id !== `tab-${tab}`;
  history.replaceState(null, '', `#${new URLSearchParams({ tab, ...(state.selected && tab === 'today' ? { nm: state.selected } : {}) })}`);
  render();
}

function wire() {
  $('.tabs').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-tab]');
    if (b) setTab(b.dataset.tab);
  });
  $('#date').addEventListener('change', (e) => {
    state.date = e.target.value;
    recompute();
  });
  $('#search').addEventListener('input', (e) => {
    state.query = e.target.value;
    renderToday();
  });
  $('#chips').addEventListener('click', (e) => {
    const b = e.target.closest('[data-filter]');
    if (!b) return;
    state.filter = b.dataset.filter;
    renderToday();
  });
  $('#items').addEventListener('click', (e) => {
    const li = e.target.closest('[data-nm]');
    if (li) select(li.dataset.nm);
  });
  $('#detail').addEventListener('click', (e) => {
    const t = e.target.closest('button');
    if (!t) return;
    if (t.hasAttribute('data-back')) return select(null);
    if (t.dataset.go) return select(t.dataset.go);
    if (t.dataset.decide) {
      const d = load(LS.decisions, {});
      d[`${state.date}|${state.selected}`] = t.dataset.decide;
      save(LS.decisions, d);
      return renderToday();
    }
    if (t.dataset.exclude) {
      const o = load(LS.overrides, {});
      const cur = new Set(o[state.selected]?.excluded ?? []);
      if (cur.has(t.dataset.exclude)) cur.delete(t.dataset.exclude);
      else cur.add(t.dataset.exclude);
      o[state.selected] = { excluded: [...cur] };
      save(LS.overrides, o);
      recompute();
    }
  });
  const data = $('#tab-data');
  data.addEventListener('change', (e) => {
    if (e.target.id === 'file') addUploads(e.target.files);
    if (e.target.dataset.rule) {
      const v = Number(e.target.value);
      if (Number.isFinite(v)) setRule(e.target.dataset.rule, v);
    }
  });
  data.addEventListener('click', (e) => {
    if (e.target.closest('[data-clear-uploads]')) {
      localStorage.removeItem(LS.uploads);
      rebuild();
    }
    if (e.target.closest('[data-reset-rules]')) {
      localStorage.removeItem(LS.rules);
      recompute();
    }
  });
  data.addEventListener('dragover', (e) => {
    const d = e.target.closest('#drop');
    if (!d) return;
    e.preventDefault();
    d.classList.add('over');
  });
  data.addEventListener('dragleave', (e) => e.target.closest('#drop')?.classList.remove('over'));
  data.addEventListener('drop', (e) => {
    const d = e.target.closest('#drop');
    if (!d) return;
    e.preventDefault();
    d.classList.remove('over');
    addUploads(e.dataTransfer.files);
  });
}

boot();
