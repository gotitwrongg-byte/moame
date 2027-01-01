'use strict';
const $ = (q, el = document) => el.querySelector(q);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
const pad = n => String(n).padStart(2, '0');
const iso = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const today = () => iso(new Date());
const parse = s => new Date(s + 'T12:00:00');
const shift = (s, n) => { const d = parse(s); d.setDate(d.getDate() + n); return iso(d); };
const won = n => Math.round(n).toLocaleString('ko-KR') + '원';
const fmt = n => (+n).toLocaleString('ko-KR', { maximumFractionDigits: 1 });
const sum = (a, f) => a.reduce((t, x) => t + f(x), 0);
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const number = s => { const n = parseFloat(String(s ?? '').replace(/,/g, '')); return Number.isFinite(n) && n > 0 ? n : 0; };
const DOW = '일월화수목금토';
const dayLabel = s => { const d = parse(s); return s === today() ? '오늘' : `${d.getMonth() + 1}월 ${d.getDate()}일 (${DOW[d.getDay()]})`; };
const CATS = { out: ['식비', '카페', '교통', '쇼핑', '생활', '주거', '구독', '보험', '건강', '여가', '기타'], in: ['월급', '부수입', '용돈', '기타'] };
const SLOTS = ['아침', '점심', '저녁', '간식'];
const METRICS = { w: ['몸무게', 'kg'], fat: ['체지방률', '%'], mus: ['골격근량', 'kg'] };

/* ---------- storage: everything stays in this device's IndexedDB ---------- */
const blank = () => ({ workouts: [], body: [], meals: [], tx: [], fixed: [], goals: [], steps: [], routines: [], shots: [], draft: null, pills: [], took: [], height: 0, budget: 0, kcalGoal: 0, sex: '', born: 0, lastBackup: '' });
let S = blank(), db = null, loaded = false;
const VERSION = '13';
// iPhones may cut or freeze the storage connection while the app sleeps. Every read and write
// therefore has a time limit, and is tried again once on a fresh connection.
const limit = (p, ms) => { let t; return Promise.race([p, new Promise((_, no) => { t = setTimeout(() => no(new DOMException('no answer', 'TimeoutError')), ms); })]).finally(() => clearTimeout(t)); };
const open = () => new Promise((ok, no) => {
  const r = indexedDB.open('olla', 1);
  r.onupgradeneeded = () => r.result.createObjectStore('kv');
  r.onsuccess = () => { const d = r.result; d.onclose = () => { if (db === d) db = null; }; d.onversionchange = () => { d.close(); if (db === d) db = null; }; ok(d); };
  r.onerror = () => no(r.error);
});
async function store(job, ms) {
  for (let again = false; ; again = true) {
    try { db ||= await limit(open(), 5000); return await limit(job(db), ms); }
    catch (e) {
      if (again || e?.name === 'QuotaExceededError') throw e;
      console.warn('storage: reconnecting', e);
      try { db?.close(); } catch { /* already closed */ }
      db = null;
    }
  }
}
const get = k => store(d => new Promise((ok, no) => { const r = d.transaction('kv').objectStore('kv').get(k); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); }), 5000);
const write = (fn, ms = 12000) => store(d => new Promise((ok, no) => { const t = d.transaction('kv', 'readwrite'); t.oncomplete = () => ok(); t.onerror = t.onabort = () => no(t.error || new DOMException('aborted', 'AbortError')); fn(t.objectStore('kv')); }), ms);
const why = e => e?.name === 'QuotaExceededError' ? '아이폰 저장 공간이 부족해요' : `저장하지 못했어요. 앱을 껐다 켜 주세요 (${e?.name || '오류'})`;
async function save(extra) {
  try { await write(s => { s.put(S, 'state'); extra?.(s); }, extra ? 12000 : 4000); }
  catch (e) { toast(why(e)); e.told = true; throw e; }
}

// Backup files are untrusted input: rebuild every record with known fields and types.
// null means the calories are unknown, 0 is a real value (sparkling water).
const kcalNum = v => { const n = v === null || v === undefined || v === '' ? NaN : parseFloat(String(v).replace(/,/g, '')); return Number.isFinite(n) && n >= 0 ? Math.min(99999, Math.round(n)) : null; };
const pillItems = a => (Array.isArray(a) ? a : []).filter(i => i && Object.hasOwn(NUT, i.k)).slice(0, 30).map(i => ({ k: i.k, a: number(i.a) }));
function normalize(x) {
  const arr = a => Array.isArray(a) ? a.filter(r => r && typeof r === 'object') : [];
  const str = (v, n = 500) => typeof v === 'string' ? v.slice(0, n) : '';
  const id = v => /^[\w-]{1,40}$/.test(v) ? v : uid();
  const date = v => /^\d{4}-\d\d-\d\d$/.test(v) && !isNaN(parse(v)) && iso(parse(v)) === v ? v : today();
  const src = v => v === 'health' ? v : '';
  const kind = v => v === 'in' ? 'in' : 'out';
  const sets = a => arr(a).map(s => ({ w: number(s.w), r: Math.round(number(s.r)), done: s.done === true }));
  const dr = x.draft && typeof x.draft === 'object' ? x.draft : null;
  return {
    routines: arr(x.routines).map(r => ({ id: id(r.id), name: str(r.name, 40), items: (Array.isArray(r.items) ? r.items : []).filter(n => typeof n === 'string' && n).map(n => n.slice(0, 60)) })),
    draft: dr && { name: str(dr.name, 40), date: date(dr.date), items: arr(dr.items).map(i => ({ name: str(i.name, 60), sets: sets(i.sets) })) },
    workouts: arr(x.workouts).map(r => ({ id: id(r.id), date: date(r.date), type: r.type === 'cardio' ? 'cardio' : 'gym', name: str(r.name, 60), sets: arr(r.sets).map(s => ({ w: number(s.w), r: number(s.r) })), km: number(r.km), min: number(r.min), memo: str(r.memo), src: src(r.src) })),
    body: arr(x.body).map(r => ({ id: id(r.id), date: date(r.date), w: number(r.w), fat: number(r.fat), mus: number(r.mus), photo: /^[\w-]{1,40}$/.test(r.photo || '') ? r.photo : '', src: src(r.src) })),
    meals: arr(x.meals).map(r => ({ id: id(r.id), date: date(r.date), time: /^\d\d:\d\d$/.test(r.time) ? r.time : '', slot: SLOTS.includes(r.slot) ? r.slot : '간식', text: str(r.text), photo: /^[\w-]{1,40}$/.test(r.photo || '') ? r.photo : '', kcal: kcalNum(r.kcal), hand: r.hand === true, foods: arr(r.foods).slice(0, 30).map(f => ({ t: str(f.t, 80), n: str(f.n, 120), g: number(f.g), u: f.u === 'ml' ? 'ml' : 'g', k: number(f.k), l: str(f.l, 20), x: number(f.x) })).filter(f => f.t && f.n && f.g && f.x) })),
    tx: arr(x.tx).map(r => ({ id: id(r.id), date: date(r.date), kind: kind(r.kind), amt: number(r.amt), cat: str(r.cat, 20) || '기타', memo: str(r.memo), fixId: str(r.fixId, 40) })),
    fixed: arr(x.fixed).map(r => ({ id: id(r.id), name: str(r.name, 60), amt: number(r.amt), day: Math.min(31, Math.max(1, Math.round(number(r.day)))), cat: str(r.cat, 20) || '기타' })),
    goals: arr(x.goals).map(r => ({ id: id(r.id), name: str(r.name, 60), target: number(r.target), saved: number(r.saved) })),
    shots: arr(x.shots).map(r => ({ id: id(r.id), date: date(r.date), time: /^\d\d:\d\d$/.test(r.time) ? r.time : '', photo: /^[\w-]{1,40}$/.test(r.photo || '') ? r.photo : '' })).filter(r => r.photo),
    steps: arr(x.steps).map(r => ({ id: id(r.id), date: date(r.date), n: Math.round(number(r.n)) })).filter(r => r.n),
    pills: arr(x.pills).map(r => ({ id: id(r.id), name: str(r.name, 60), items: pillItems(r.items) })).filter(r => r.name),
    took: arr(x.took).map(r => ({ id: id(r.id), date: date(r.date), pill: str(r.pill, 40), name: str(r.name, 60), items: pillItems(r.items) })),
    kcalGoal: Math.round(number(x.kcalGoal)), sex: x.sex === 'f' || x.sex === 'm' ? x.sex : '', born: Math.round(number(x.born)),
    height: number(x.height), budget: number(x.budget), lastBackup: str(x.lastBackup, 10)
  };
}

/* ---------- view state ---------- */
let tab = 'home', sel = today(), known = today(), wk = 'gym', metric = 'w', mon = today().slice(0, 7), money = 'book', cal = today().slice(0, 7);
let timer;
// An open dialog covers the whole page, so the message has to sit inside it to be seen.
const note = $('#toast');
function toast(t) { const e = note, home = sheet.open ? sheet : document.body; if (e.parentNode !== home) home.append(e); e.textContent = t; e.classList.add('on'); clearTimeout(timer); timer = setTimeout(() => e.classList.remove('on'), 2400); }

const TABS = { home: '오늘', work: '운동', meal: '식사', money: '자산' };
const row = (act, id, title, sub, val = '', cls = '') => `<button class="row" data-act="${act}" data-id="${esc(id)}"><span class="m"><b>${esc(title)}</b>${sub ? `<span class="sub">${esc(sub)}</span>` : ''}</span><span class="v num ${cls}">${esc(val)}</span></button>`;
const list = (items, empty) => `<div class="list">${items.length ? items.join('') : `<div class="empty">${empty}</div>`}</div>`;
const sec = (t, act, label) => `<div class="sec"><h2>${t}</h2>${act ? `<button class="link" data-act="${act}">${label}</button>` : ''}</div>`;
const seg = (act, opts, cur) => `<div class="seg">${Object.entries(opts).map(([k, v]) => `<button data-act="${act}" data-id="${k}" aria-pressed="${k === cur}">${v}</button>`).join('')}</div>`;
const bar = (v, max, warn) => `<div class="bar ${warn && v > max ? 'over' : ''}"><i style="width:${max ? Math.min(100, v / max * 100) : 0}%"></i></div>`;
const recent = a => [...a].sort((x, y) => (y.date + (y.time || '')).localeCompare(x.date + (x.time || '')));
const weekStart = d => shift(d, -parse(d).getDay());
const short = n => Math.abs(n) >= 100000 ? fmt(Math.round(n / 10000)) + '만원' : won(n);
const signed = (n, f) => (n > 0 ? '+' : n < 0 ? '−' : '') + f(Math.abs(n));
const setText = a => a.map(s => `${s.w ? fmt(s.w) + 'kg×' : ''}${fmt(s.r)}회`).join(', ');
const lastGym = (name, skip) => recent(S.workouts).find(w => w !== skip && w.type === 'gym' && w.name === name);

// A running week is compared with the same weekdays of the week before.
function weekStats(start) {
  const now = today(), full = shift(start, 6), end = start <= now && now < full ? now : full;
  const calc = (a, b) => {
    const on = l => l.filter(x => x.date >= a && x.date <= b), ws = on(S.workouts), out = on(S.tx).filter(t => t.kind === 'out'), cat = {};
    out.forEach(t => cat[t.cat] = (cat[t.cat] || 0) + t.amt);
    const st = on(S.steps);
    return { days: new Set(ws.map(w => w.date)).size, sets: sum(ws, w => w.sets.length), km: sum(ws, w => w.km), meals: new Set(on(S.meals).map(m => m.date)).size, spent: sum(out, t => t.amt), top: Object.entries(cat).sort((x, y) => y[1] - x[1])[0], steps: st.length ? sum(st, x => x.n) / st.length : 0 };
  };
  const weights = recent(S.body).filter(b => b.w), w = weights.find(b => b.date >= start && b.date <= end), base = weights.find(b => b.date < start);
  return { end, partial: end < full, cur: calc(start, end), prev: calc(shift(start, -7), shift(end, -7)), w, base, diff: w && base ? Math.round((w.w - base.w) * 10) / 10 : null };
}

const workRow = (w, d) => w.type === 'gym'
  ? row('gym', w.id, w.name, (d ? dayLabel(w.date) + ' · ' : '') + w.sets.map(s => `${s.w ? fmt(s.w) + 'kg×' : ''}${fmt(s.r)}회`).join(', '), w.sets.length + '세트')
  : row('cardio', w.id, w.name, [d && dayLabel(w.date), w.min && fmt(w.min) + '분', w.km && w.min && pace(w), w.memo].filter(Boolean).join(' · '), w.km ? fmt(w.km) + 'km' : fmt(w.min) + '분');
const pace = w => { const s = Math.round(w.min * 60 / w.km); return `${Math.floor(s / 60)}'${pad(s % 60)}"/km`; };
const kcalText = n => n === null || n === undefined ? '' : Math.round(n).toLocaleString('ko-KR') + 'kcal';
const kcalSum = ms => { const a = ms.filter(m => kcalNum(m.kcal) !== null); return a.length ? { n: sum(a, m => m.kcal), miss: ms.length - a.length } : null; };
const mealRow = m => row('meal', m.id, m.text || m.slot + ' 사진', [m.text && m.slot, m.time].filter(Boolean).join(' · '), kcalText(m.kcal));
const txRow = (t, d) => row('tx', t.id, t.memo || t.cat, [d && dayLabel(t.date), t.memo && t.cat].filter(Boolean).join(' · '), (t.kind === 'in' ? '+' : '−') + won(t.amt), t.kind === 'in' ? 'in' : '');
const bmi = w => S.height && w ? fmt(w / (S.height / 100) ** 2) : '';
const bodyText = b => Object.entries(METRICS).filter(([k]) => b[k]).map(([k, [n, u]]) => `${n} ${fmt(b[k])}${u}`).concat(bmi(b.w) ? 'BMI ' + bmi(b.w) : []).join(' · ') || '사진';

const led = (act, label, sub, value, words) => `<button class="led" data-act="${act}"><span class="l">${label}${sub ? `<span class="sub num">${esc(sub)}</span>` : ''}</span><span class="v num ${value ? (words ? 'words' : '') : 'none'}">${esc(value || '기록하기')}</span><span class="plus" aria-hidden="true"></span></button>`;
// Every photo that may be shown or shared. Body photos are never part of this.
const pics = () => [...S.shots, ...S.meals.filter(m => m.photo)];
const coverOf = d => recent(S.shots.filter(x => x.date === d))[0] || recent(S.meals.filter(x => x.photo && x.date === d))[0];
const josa = list => list.length > 1 ? `${list[0]} 외 ${list.length - 1}` : list[0] || '';
// Words that may leave the phone: workouts and food only. Weight and spending never go in here.
function dayWords(d) {
  const w = S.workouts.filter(x => x.date === d), m = recent(S.meals.filter(x => x.date === d)), c = w.find(x => x.type === 'cardio');
  const gym = [...new Set(w.filter(x => x.type === 'gym').map(x => x.name))], did = gym.length ? josa(gym) : c ? c.name + (c.min ? ` ${fmt(c.min)}분` : c.km ? ` ${fmt(c.km)}km` : '') : '';
  return { title: w.length ? '오운완' : S.shots.some(x => x.date === d) ? (d === today() ? '오늘의 나' : '이날의 나') : m.length ? '잘 챙겨 먹은 날' : d === today() ? '오늘 한 장' : '비어 있는 날', line: [did, m.find(x => x.text)?.text.replace(/\s+/g, ' ')].filter(Boolean).join(', 그리고 ') };
}
const clock = t => t ? `${+t.slice(0, 2) < 12 ? '오전' : '오후'} ${+t.slice(0, 2) % 12 || 12}:${t.slice(3)}` : '';
const fullDate = d => { const p = parse(d); return `${p.getMonth() + 1}월 ${p.getDate()}일 ${DOW[p.getDay()]}요일`; };
const shotInput = '<input type="file" accept="image/*" multiple data-shot>';
function home() {
  const start = weekStart(sel);
  const on = a => a.filter(x => x.date === sel);
  const w = on(S.workouts), m = recent(on(S.meals)), t = on(S.tx), b = on(S.body), st = on(S.steps), sh = recent(on(pics())), cover = coverOf(sel), words = dayWords(sel);
  const ym = sel.slice(0, 7), spent = sum(S.tx.filter(x => x.kind === 'out' && x.date.startsWith(ym)), x => x.amt);
  const dayOut = sum(t.filter(x => x.kind === 'out'), x => x.amt), k = weekStats(start), money = k.cur.spent - k.prev.spent;
  const kg = recent(S.body).find(x => x.w && x.date <= sel), kgs = [...new Set(w.map(x => x.name))];
  const week = Array.from({ length: 7 }, (_, i) => {
    const d = shift(start, i), c = coverOf(d), any = S.workouts.some(x => x.date === d) || S.meals.some(x => x.date === d);
    return `<button data-act="day" data-id="${d}" aria-pressed="${d === sel}" aria-label="${dayLabel(d)}, ${c ? '사진 있음' : any ? '기록 있음' : '기록 없음'}" class="${any ? 'has' : ''}">${c ? `<img data-thumb="${esc(c.photo)}" alt="">` : DOW[i]}</button>`;
  }).join('');
  const old = S.lastBackup ? shift(S.lastBackup, 30) <= today() : S.workouts.length + S.meals.length + S.tx.length + S.shots.length >= 20;
  const isNow = start === weekStart(today());
  const cell = (label, value, diff) => `<span><span>${label}</span><b class="num">${value}</b><span class="sub num">${diff}</span></span>`;
  const inWeek = pics().filter(x => x.date >= start && x.date <= shift(start, 6)), need = Math.max(0, 4 - inWeek.length), fresh = !pics().length;
  const mini = recent(inWeek).slice(0, 4).reverse();
  if (fresh) { words.title = '사진 4장이면<br>첫 네컷 완성'; words.line = ''; }
  const stage = cover ? '' : fresh ? `<div class="samples" tabindex="0" aria-label="완성된 네컷 예시">${Object.entries(STYLES).reverse().map(([k, n]) => `<figure><img src="sample-${k}.jpg" alt="${n} 네컷 예시" width="400" height="720"><figcaption>${n} 예시</figcaption></figure>`).join('')}</div>`
    : `<button class="mini" data-act="cut" data-id="${start}" aria-label="이번 주 네컷 만들기, 사진 ${mini.length}장"><span>${[0, 1, 2, 3].map(i => mini[i] ? `<img data-thumb="${esc(mini[i].photo)}" alt="">` : '<i>+</i>').join('')}</span><b>${need ? `네컷까지 ${need}장` : '네컷 만들기'}</b></button>`;
  return `<section class="today ${cover ? 'pic' : ''}">${cover ? `<img class="cover" data-photo="${esc(cover.photo)}" alt="${fullDate(sel)} 사진">` : ''}
  <div class="top"><h1 class="logo" role="img" aria-label="MOAME 모아미"></h1><div><button data-act="month">한 달 보기</button><button class="icon" data-act="settings" aria-label="설정">⋯</button></div></div>
  ${stage}<div class="say"><p>${fresh ? '운동도, 밥도, 하늘도 좋아요' : [fullDate(sel), clock(cover?.time)].filter(Boolean).join(', ')}</p><h2>${words.title}</h2><p>${esc(words.line) || (cover || fresh ? '' : sel === today() ? '사진 한 장이면 오늘 기록 끝' : '사진이나 기록을 남길 수 있어요')}</p></div>
  ${fresh ? '' : `<div class="strip">${week}</div>`}
  <div class="acts">${cover ? '<button class="pill solid" data-act="add">기록 더하기</button><button class="pill" data-act="sharing">공유</button>' : `<label class="pill solid">${fresh ? '나도 만들기' : '사진 올리기'}${shotInput}</label><button class="pill" data-act="add">기록 더하기</button>`}</div></section>
  ${S.draft ? `<button class="row resume" data-act="session"><span class="m"><b>${esc(S.draft.name)} 하는 중</b><span class="sub">${sum(S.draft.items, i => i.sets.filter(x => x.done).length)}세트 끝냄</span></span><span class="v">이어하기</span></button>` : ''}
  <div class="ledger">
  ${led('addwork', '운동', '', josa(kgs), true)}
  ${led('meal', '식사', SLOTS.filter(x => m.some(y => y.slot === x)).join(' · '), m.find(x => x.text)?.text || (m[0] && '사진'), true)}
  ${led('body', '몸무게', kg ? [kg.date === sel ? '' : dayLabel(kg.date), bmi(kg.w) && 'BMI ' + bmi(kg.w)].filter(Boolean).join(' · ') : '', kg && fmt(kg.w) + 'kg')}
  ${led('tx', '지출', S.budget ? (spent > S.budget ? `예산 ${short(spent - S.budget)} 초과` : `예산 ${short(S.budget - spent)} 남음`) : spent ? `${+ym.slice(5)}월 ${short(spent)}` : '', dayOut && won(dayOut))}
  </div>
  <div class="sec"><h2>${isNow ? '이번 주' : `${dayLabel(start)}부터 한 주`}</h2><button class="link" data-act="cut" data-id="${start}">네컷 만들기</button></div>
  <button class="cmp" data-act="review" aria-label="주간 돌아보기">${cell('운동', k.cur.days + '일', vs(k.cur.days - k.prev.days, n => n + '일'))}${cell('몸무게', k.w ? fmt(k.w.w) + 'kg' : '–', k.diff === null ? '' : vs(k.diff, n => fmt(n) + 'kg'))}${cell('지출', short(k.cur.spent), vs(money, short))}</button>
  <p class="sub note">${k.partial ? '오른쪽은 지난주 같은 요일까지와의 차이' : '오른쪽은 그 전주와의 차이'}</p>
  ${old ? `<div class="sec"><span class="sub">기록은 이 기기에만 있어요. 백업해 두세요.</span><button class="link" data-act="export">백업</button></div>` : ''}
  ${sh.length ? sec('이날 사진') + `<div class="photos">${sh.map(x => `<button data-act="${x.slot ? 'meal' : 'shot'}" data-id="${esc(x.id)}"><img data-thumb="${esc(x.photo)}" alt="${x.slot || ''} 사진 ${clock(x.time)}">${[x.slot, clock(x.time)].filter(Boolean).join(' ') || '시간 없음'}</button>`).join('')}</div>` : ''}
  ${w.length + m.length + t.length + b.length + st.length ? sec('이날 남긴 기록') + list([...w.map(x => workRow(x)), ...b.map(x => row('body', x.id, '몸무게·신체', bodyText(x))), ...st.map(x => row('steps', x.id, '걸음 수', '', fmt(x.n) + '보')), ...[...m].reverse().map(mealRow), ...t.map(x => txRow(x))], '') : ''}`;
}

function month() {
  const first = cal + '-01', n = new Date(+cal.slice(0, 4), +cal.slice(5), 0).getDate(), inM = a => a.filter(x => x.date.startsWith(cal));
  const days = Array.from({ length: n }, (_, i) => {
    const d = `${cal}-${pad(i + 1)}`, c = coverOf(d), any = S.workouts.some(x => x.date === d) || S.meals.some(x => x.date === d);
    return `<button data-act="open" data-id="${d}" aria-label="${dayLabel(d)}, ${c ? '사진 있음' : any ? '기록 있음' : '기록 없음'}" ${d === today() ? 'aria-current="date"' : ''}>${c ? `<img data-thumb="${esc(c.photo)}" alt="">` : `<u class="${any ? 'r' : ''}"></u>`}${i + 1}</button>`;
  }).join('');
  return `<header><div class="mtitle"><button class="icon" data-act="cal" data-id="-1" aria-label="이전 달">‹</button><h1>${cal.slice(0, 4) === today().slice(0, 4) ? '' : cal.slice(0, 4) + '년 '}${+cal.slice(5)}월의 나</h1><button class="icon" data-act="cal" data-id="1" aria-label="다음 달">›</button></div><button class="link" data-act="cut" data-id="${cal}">네컷 만들기</button></header>
  <div class="cal"><span>${[...DOW].join('</span><span>')}</span>${'<i></i>'.repeat(parse(first).getDay())}${days}</div>
  <p class="monthly">운동 ${new Set(inM(S.workouts).map(x => x.date)).size}일, 식사 기록 ${inM(S.meals).length}번<br><span class="sub">몸무게와 지출은 나만 볼 수 있어요</span></p>`;
}

/* ---------- four-cut: drawn on a canvas so the preview is exactly what gets shared ---------- */
const FRAMES = { '#c6d6e6': '하늘', '#f3d3da': '분홍', '#f4e8b8': '노랑', '#d3e0cc': '초록', '#23262b': '검정' };
const FONT = '-apple-system,"Apple SD Gothic Neo","Malgun Gothic",sans-serif';
const STYLES = { basic: '기본', film: '필름', receipt: '영수증', mag: '잡지' };
const cut = { picks: [], style: 'basic', color: '#c6d6e6', title: '이번 주도 나 챙김', stats: true, doodle: true };
const dot = d => d.replace(/-/g, '.');
function cutSpan() {
  const ds = cut.picks.map(id => pics().find(x => x.id === id)?.date).filter(Boolean).sort();
  if (!ds.length) return null;
  const a = weekStart(ds[0]), same = weekStart(ds.at(-1)) === a;
  return same ? [a, shift(a, 6)] : [ds[0], ds.at(-1)];
}
function cutRange() {
  const r = cutSpan();
  return r ? `${dot(r[0])} - ${dot(r[1]).slice(r[0].slice(0, 4) === r[1].slice(0, 4) ? 5 : 0)}` : '';
}
// Only counts that are fine to show off. Weight and spending stay out.
function cutStats() {
  const r = cutSpan(), on = a => r ? a.filter(x => x.date >= r[0] && x.date <= r[1]) : [];
  return [['운동', new Set(on(S.workouts).map(x => x.date)).size, '일'], ['식사 기록', on(S.meals).length, '번'], ['사진', on(pics()).length, '장']].filter(x => x[1]);
}
function cutView() {
  return `<header><button class="link" data-act="tab" data-id="home">닫기</button><button class="link" data-act="picks">사진 바꾸기</button></header>
  <canvas id="frame" class="frame" role="img" aria-label="네컷 미리보기, 사진 ${cut.picks.length}장"></canvas>
  <div class="chips mid" role="group" aria-label="프레임 모양">${Object.entries(STYLES).map(([k, n]) => `<button data-act="style" data-id="${k}" aria-pressed="${k === cut.style}">${n}</button>`).join('')}</div>
  <div class="sw" role="group" aria-label="색">${Object.entries(FRAMES).map(([c, n]) => `<button data-act="color" data-id="${c}" aria-label="${n}" aria-pressed="${c === cut.color}" style="--c:${c}"></button>`).join('')}</div>
  <label>네컷에 넣을 말<input id="cuttitle" maxlength="20" value="${esc(cut.title)}" autocomplete="off"></label>
  <div class="chips" style="margin-top:14px"><button data-act="flag" data-id="stats" aria-pressed="${cut.stats}">이번 기록 넣기</button><button data-act="flag" data-id="doodle" aria-pressed="${cut.doodle}">낙서 넣기</button></div>
  ${cut.picks.length < 4 ? `<button class="primary" data-act="picks">사진 ${4 - cut.picks.length}장 더 고르기</button>` : '<button class="primary" data-act="sendcut">스토리에 올리기</button>'}`;
}
const pic = src => new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = src; });
let logoImg;
async function logo(x, cx, y, h, color) {
  logoImg ||= await pic('logo.png');
  const c = document.createElement('canvas'), w = logoImg.width; c.width = w; c.height = logoImg.height;
  const g = c.getContext('2d'); g.drawImage(logoImg, 0, 0); g.globalCompositeOperation = 'source-in'; g.fillStyle = color; g.fillRect(0, 0, w, c.height);
  const W = w * h / c.height; x.imageSmoothingQuality = 'high'; x.drawImage(c, cx === null ? 84 : cx - W / 2, y, W, h);
}
function coverDraw(x, i, X, Y, W, H) { const k = Math.max(W / i.width, H / i.height), w = W / k, h = H / k; x.drawImage(i, (i.width - w) / 2, (i.height - h) / 2, w, h, X, Y, W, H); }
function clip(x, t, max) { if (x.measureText(t).width <= max) return t; const a = [...t]; while (a.length && x.measureText(a.join('') + '…').width > max) a.pop(); return a.join('').trimEnd() + '…'; }
// Shrinks the text before it ever gets cut off.
function fitText(x, t, X, Y, size, max, weight = 600) {
  for (;;) { x.font = `${weight} ${size}px ${FONT}`; if (x.measureText(t).width <= max || size <= 22) break; size -= 2; }
  x.fillText(clip(x, t, max), X, Y);
}
// Pen marks: each is a list of points joined by a smooth line, in a 100 by 100 box.
const MARKS = {
  heart: [[50, 88], [22, 62], [8, 38], [18, 16], [36, 14], [50, 34], [62, 13], [82, 14], [93, 36], [80, 62], [47, 92]],
  ring: [[88, 20], [55, 5], [18, 14], [3, 48], [16, 84], [52, 96], [88, 84], [98, 46], [80, 12], [44, 1]],
  wave: [[0, 40], [20, 62], [38, 36], [56, 64], [74, 38], [100, 54]]
};
function mark(x, name, X, Y, W, H, color, line) {
  const p = MARKS[name].map(([a, b]) => [X + a * W / 100, Y + b * H / 100]);
  x.save(); x.strokeStyle = color; x.lineWidth = line; x.lineCap = x.lineJoin = 'round'; x.beginPath(); x.moveTo(...p[0]);
  for (let i = 1; i < p.length - 1; i++) x.quadraticCurveTo(p[i][0], p[i][1], (p[i][0] + p[i + 1][0]) / 2, (p[i][1] + p[i + 1][1]) / 2);
  x.lineTo(...p.at(-1)); x.stroke(); x.restore();
}
function sparkle(x, X, Y, r, color) {
  x.save(); x.fillStyle = color; x.beginPath(); x.moveTo(X, Y - r);
  for (const [a, b] of [[r, 0], [0, r], [-r, 0], [0, -r]]) x.quadraticCurveTo(X, Y, X + a, Y + b);
  x.fill(); x.restore();
}
const put4 = (x, ims, n, X, Y, W, H, empty) => { if (ims[n]) coverDraw(x, ims[n], X, Y, W, H); else { x.fillStyle = empty; x.fillRect(X, Y, W, H); } };
const DRAW = {
  async basic(x, ims) {
    const dark = cut.color === '#23262b', ink = dark ? '#fff' : '#23262b', st = cut.stats ? cutStats().slice(0, 2).map(s => s.join(' ').replace(/ (\S+)$/, '$1')).join(', ') : '';
    x.fillStyle = cut.color; x.fillRect(0, 0, 800, 1440);
    for (let n = 0; n < 4; n++) put4(x, ims, n, 38 + n % 2 * 375, 38 + (n >> 1) * 552, 349, 526, dark ? '#ffffff22' : '#ffffff80');
    x.textAlign = 'center'; x.fillStyle = ink;
    fitText(x, cut.title.trim(), 400, 1232, 58, 660);
    x.globalAlpha = .8; fitText(x, [cutRange(), st].filter(Boolean).join('   '), 400, 1300, 32, 720, 400); x.globalAlpha = 1;
    await logo(x, 400, 1346, 40, ink);
    if (cut.doodle) { mark(x, 'heart', 640, 985, 116, 108, '#fff', 9); sparkle(x, 84, 92, 34, '#fff'); sparkle(x, 128, 142, 17, '#fff'); }
  },
  async film(x, ims) {
    const pen = cut.color === '#23262b' ? '#ff6a4d' : cut.color;
    x.fillStyle = '#101112'; x.fillRect(0, 0, 800, 1440);
    for (let c = 0; c < 2; c++) {
      const X = 24 + c * 384;
      x.fillStyle = '#1d1a18'; x.fillRect(X, 0, 368, 1160);
      x.fillStyle = '#f3efe8'; for (let y = 14; y < 1150; y += 44) { x.beginPath(); x.roundRect(X + 10, y, 20, 26, 5); x.roundRect(X + 338, y, 20, 26, 5); x.fill(); }
      for (let r = 0; r < 2; r++) put4(x, ims, r * 2 + c, X + 42, 44 + r * 556, 284, 500, '#3a3633');
      x.fillStyle = '#ffb45c'; x.font = `600 20px ${FONT}`; x.textAlign = 'left';
      for (let r = 0; r < 2; r++) { const n = r * 2 + c + 1; x.fillText(`MOAME 400     ${n}     ${n}A`, X + 48, 574 + r * 556); }
    }
    x.fillStyle = '#fff'; x.textAlign = 'left';
    fitText(x, cut.title.trim(), 34, 1262, 56, 730);
    x.globalAlpha = .8; fitText(x, cutRange(), 34, 1318, 30, 420, 400); x.globalAlpha = 1;
    if (cut.stats) { x.fillStyle = pen; fitText(x, cutStats().map(s => `${s[0]} ${s[1]}${s[2]}`).join(', '), 34, 1376, 32, 500); }
    await logo(x, 678, 1340, 38, '#fff');
    if (cut.doodle) { mark(x, 'ring', 394, 20, 392, 540, pen, 11); mark(x, 'heart', 62, 960, 110, 102, pen, 10); mark(x, 'wave', 30, 1264, 300, 34, pen, 7); }
  },
  async receipt(x, ims) {
    x.fillStyle = cut.color; x.fillRect(0, 0, 800, 1440);
    const L = 70, R = 730, T = 40, B = 1400, ink = '#26282b';
    x.save(); x.shadowColor = '#0003'; x.shadowBlur = 30; x.shadowOffsetY = 10; x.fillStyle = '#fdfcf9'; x.beginPath(); x.moveTo(L, T);
    for (let i = 0; i < 30; i++) x.lineTo(L + (i + .5) * 22, T + 14), x.lineTo(L + (i + 1) * 22, T);
    x.lineTo(R, B); for (let i = 0; i < 30; i++) x.lineTo(R - (i + .5) * 22, B - 14), x.lineTo(R - (i + 1) * 22, B);
    x.fill(); x.restore();
    const dash = y => { x.save(); x.strokeStyle = ink; x.lineWidth = 2.5; x.setLineDash([11, 9]); x.beginPath(); x.moveTo(L + 40, y); x.lineTo(R - 40, y); x.stroke(); x.restore(); };
    await logo(x, 400, 92, 52, ink);
    x.fillStyle = ink; x.textAlign = 'center'; x.font = `400 27px ${FONT}`; x.fillText(cutRange(), 400, 190); dash(218);
    x.save(); x.beginPath(); x.rect(L, 0, R - L, B); x.clip();
    for (let n = 0; n < 4; n++) put4(x, ims, n, L + 40 + n % 2 * 294, 244 + (n >> 1) * 344, 286, 336, '#e7e5e0');
    x.restore(); dash(950);
    const st = cutStats(), items = cut.stats && st.length ? st.map(s => [s[0], s[1] + s[2]]) : cut.picks.map((id, i) => [`사진 ${i + 1}`, dot(pics().find(y => y.id === id)?.date.slice(5) || '')]).slice(0, 3);
    items.forEach(([a, b], i) => { const y = 1002 + i * 50; x.textAlign = 'left'; x.font = `500 33px ${FONT}`; x.fillText(a, L + 42, y); x.textAlign = 'right'; x.font = `600 35px ${FONT}`; x.fillText(b, R - 42, y); });
    dash(1130); x.textAlign = 'center'; fitText(x, cut.title.trim(), 400, 1202, 50, 560);
    let bx = 190, k = 7; while (bx < 604) { k = (k * 37 + 11) % 101; const w = 3 + k % 4 * 2; x.fillRect(bx, 1244, w, 92); bx += w + 4 + k % 3 * 3; }
    x.font = `400 24px ${FONT}`; x.fillText('교환, 환불 불가. 내 한 주니까', 400, 1372);
    if (cut.doodle) { const pen = '#e0483a'; mark(x, 'ring', 548, 956, 156, 66, pen, 6); mark(x, 'heart', 574, 818, 96, 90, '#fff', 8); mark(x, 'wave', 250, 1206, 300, 26, pen, 6); }
  },
  async mag(x, ims) {
    const top = cut.color === '#23262b' ? '#fff' : cut.color;
    put4(x, ims, 0, 0, 0, 800, 1440, '#8d939b');
    const g = x.createLinearGradient(0, 0, 0, 1440); g.addColorStop(0, '#0007'); g.addColorStop(.28, '#0000'); g.addColorStop(.48, '#0000'); g.addColorStop(1, '#000c');
    x.fillStyle = g; x.fillRect(0, 0, 800, 1440);
    await logo(x, 400, 54, 139, top);
    x.fillStyle = '#fff'; x.textAlign = 'left'; x.font = `500 27px ${FONT}`; x.fillText(cutRange(), 50, 242); x.textAlign = 'right'; x.fillText('나를 모은 한 주', 750, 242);
    x.textAlign = 'left';
    const w = cut.title.trim().split(/\s+/), t = cut.title.trim(); let a = t, b = '';
    if (w.length > 1) { let n = 1; while (n < w.length - 1 && w.slice(0, n).join(' ').length < t.length / 2) n++; a = w.slice(0, n).join(' '); b = w.slice(n).join(' '); }
    fitText(x, a, 46, b ? 880 : 985, 104, 700); if (b) fitText(x, b, 46, 1000, 104, 700);
    if (cut.stats) { x.fillStyle = top; fitText(x, cutStats().map(s => `${s[0]} ${s[1]}${s[2]}`).join('  /  '), 50, 1062, 34, 700); }
    for (let n = 1; n < 4; n++) { const X = 50 + (n - 1) * 238; x.fillStyle = '#fff'; x.fillRect(X - 5, 1101, 234, 290); put4(x, ims, n, X, 1106, 224, 280, '#c9cdd2'); }
    if (cut.doodle) { mark(x, 'wave', 46, b ? 1004 : 989, 420, 30, top, 8); sparkle(x, 700, 800, 44, '#fff'); sparkle(x, 752, 862, 22, '#fff'); mark(x, 'heart', 648, 1080, 104, 96, top, 9); }
  }
};
async function drawFrame(c) {
  const at = JSON.stringify(cut);
  const ims = await Promise.all([0, 1, 2, 3].map(async n => { const s = pics().find(y => y.id === cut.picks[n]), d = s && await full(s.photo); return d ? pic(d) : null; }));
  const t = document.createElement('canvas'); t.width = 800; t.height = 1440;
  await DRAW[cut.style](t.getContext('2d'), ims);
  if (at !== JSON.stringify(cut)) return false; // a newer drawing has started
  c.width = 800; c.height = 1440; c.getContext('2d').drawImage(t, 0, 0);
  return true;
}
const mix = (hex, k) => '#' + [1, 3, 5].map(i => Math.round(parseInt(hex.slice(i, i + 2), 16) * (1 - k) + 255 * k).toString(16).padStart(2, '0')).join('');
const jpeg = (c, name) => new Promise((ok, no) => c.toBlob(b => b ? ok(new File([b], name, { type: 'image/jpeg' })) : no(Error('blob')), 'image/jpeg', .92));
const story = () => { const c = document.createElement('canvas'); c.width = 1080; c.height = 1920; return [c, c.getContext('2d')]; };
let ready = null; // finished file, so the tap can open the share sheet right away
async function refreshCut() {
  ready = null;
  const c = $('#frame');
  if (!c) return;
  try {
    if (!await drawFrame(c) || cut.picks.length < 4) return;
    const at = JSON.stringify(cut), [o, x] = story();
    x.fillStyle = cut.style === 'film' ? '#101112' : cut.style === 'receipt' ? cut.color : mix(cut.color, cut.color === '#23262b' ? .82 : .55); x.fillRect(0, 0, 1080, 1920);
    if (cut.style === 'basic' || cut.style === 'mag') x.shadowColor = '#0003'; x.shadowBlur = 50; x.shadowOffsetY = 18; x.drawImage(c, 140, 240);
    const f = await jpeg(o, `moame-4cut-${today()}.jpg`);
    if (at === JSON.stringify(cut)) ready = f;
  } catch (e) { console.error(e); toast('네컷을 그리지 못했어요'); }
}
async function dayStory(d) {
  const s = coverOf(d), w = dayWords(d), [c, x] = story();
  coverDraw(x, await pic(await full(s.photo)), 0, 0, 1080, 1920);
  const g = x.createLinearGradient(0, 0, 0, 1920); g.addColorStop(0, '#0005'); g.addColorStop(.25, '#0000'); g.addColorStop(.5, '#0000'); g.addColorStop(1, '#000a');
  x.fillStyle = g; x.fillRect(0, 0, 1080, 1920); x.fillStyle = '#fff';
  await logo(x, null, 250, 64, '#fff');
  x.font = `500 44px ${FONT}`; x.fillText([fullDate(d), clock(s.time)].filter(Boolean).join(', '), 84, 1410);
  x.font = `600 124px ${FONT}`; x.fillText(w.title, 78, 1550);
  x.font = `500 48px ${FONT}`; x.fillText(clip(x, w.line, 912), 84, 1630);
  return c;
}
// Resolves to false when the person cancels the share sheet.
async function deliver(file) {
  if (/iPhone|iPad|Android/.test(navigator.userAgent) && navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file] }); } catch (e) { if (e.name !== 'AbortError') throw e; return false; }
  } else { const a = document.createElement('a'); a.href = URL.createObjectURL(file); a.download = file.name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60000); }
  return true;
}
async function send(file) {
  if (!file) return toast('사진을 만드는 중이에요. 잠시 뒤 다시 눌러 주세요');
  try { if (await deliver(file) && !/iPhone|iPad|Android/.test(navigator.userAgent)) toast('사진 파일로 저장했어요'); } catch (e) { console.error(e); toast('공유하지 못했어요. 다시 눌러 주세요'); }
}
async function addShots(files, date) {
  const n = new Date(), time = date === today() ? `${pad(n.getHours())}:${pad(n.getMinutes())}` : '', before = S.shots, add = [];
  if (files.length > 1) toast(`사진 ${files.length}장을 넣는 중이에요`);
  for (const f of files) try { add.push({ data: await shrink(f, 1280), rec: { id: uid(), date, time, photo: uid() } }); } catch (e) { console.error(e); }
  if (!add.length) return toast('사진을 읽지 못했어요');
  S.shots = [...before, ...add.map(a => a.rec)];
  try { await save(s => add.forEach(a => s.put(a.data, 'photo:' + a.rec.photo))); } catch (e) { S.shots = before; return console.error(e); }
  toast(add.length < files.length ? `${files.length - add.length}장은 읽지 못했어요` : '저장했어요');
  if (sheet.open) sheet.close();
  if (add.length >= 4) { ACT.cut(weekStart(date)); cut.picks = add.slice(0, 4).map(a => a.rec.id); }
  render(); scrollTo(0, 0);
}
const vs = (n, f) => n ? signed(n, f) : '변화 없음';

function chart() {
  const p = [...S.body].filter(b => b[metric]).sort((a, b) => a.date.localeCompare(b.date)).slice(-40);
  const [name, unit] = METRICS[metric];
  if (p.length < 2) return `<div class="empty">${name} 기록이 2번 이상 쌓이면 그래프가 보여요.</div>`;
  const v = p.map(b => b[metric]), lo = Math.min(...v), hi = Math.max(...v), t0 = +parse(p[0].date), span = +parse(p.at(-1).date) - t0;
  const xy = p.map((b, i) => [8 + 304 * (span ? (+parse(b.date) - t0) / span : i / (p.length - 1)), 92 - 74 * (hi > lo ? (b[metric] - lo) / (hi - lo) : .5)]);
  const diff = v.at(-1) - v[0];
  return `<div class="pad"><span class="sub">${name}</span><div class="big num">${fmt(v.at(-1))}${unit}</div><div class="sub num">${dayLabel(p[0].date)}보다 ${diff ? fmt(Math.abs(diff)) + (unit === '%' ? '%p' : unit) + (diff > 0 ? ' 늘었어요' : ' 줄었어요') : '변화 없어요'}</div>${metric === 'w' && bmi(v.at(-1)) ? `<div class="sub num">키 ${fmt(S.height)}cm · BMI ${bmi(v.at(-1))}</div>` : ''}
  <svg viewBox="0 0 320 106" role="img" aria-label="${name} 추이, 최저 ${fmt(lo)}, 최고 ${fmt(hi)}"><polyline points="${xy.map(q => q.map(n => n.toFixed(1)).join()).join(' ')}" fill="none" stroke="var(--accent)" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round"/><circle cx="${xy.at(-1)[0]}" cy="${xy.at(-1)[1]}" r="5" fill="var(--accent)"/></svg>
  <div class="sub num" style="display:flex;justify-content:space-between"><span>최저 ${fmt(lo)}${unit}</span><span>최고 ${fmt(hi)}${unit}</span></div></div>`;
}

// Heaviest set of the latest day against the day before it, per exercise.
function progress(a) {
  const by = new Map(), better = (x, y) => !y || x.w > y.w || (x.w === y.w && x.r > y.r) ? x : y;
  a.forEach(w => { const d = by.get(w.name) || new Map(); w.sets.forEach(s => d.set(w.date, better(s, d.get(w.date)))); by.set(w.name, d); });
  return [...by].filter(([, d]) => d.size).map(([name, d]) => {
    const [top, prev] = [...d.values()], dw = prev ? top.w - prev.w : 0, dr = prev ? top.r - prev.r : 0;
    return { name, top, best: Math.max(...[...d.values()].map(s => s.w)), note: !prev ? '첫 기록' : dw ? `지난번보다 ${signed(dw, n => fmt(n) + 'kg')}` : dr ? `지난번보다 ${signed(dr, n => n + '회')}` : '지난번과 같음' };
  });
}
function work() {
  let h = `<header><h1>운동</h1></header>` + seg('wk', { gym: '헬스', cardio: '유산소', body: '신체 변화' }, wk);
  if (wk === 'body') {
    const ph = recent(S.body).filter(b => b.photo);
    return h + `<div class="chips" style="margin-bottom:12px">${Object.entries(METRICS).map(([k, [n]]) => `<button data-act="metric" data-id="${k}" aria-pressed="${k === metric}">${n}</button>`).join('')}</div><div class="list">${chart()}</div>
    ${ph.length ? sec('눈바디') + `<div class="photos">${ph.map(b => `<button data-act="body" data-id="${esc(b.id)}"><img data-photo="${esc(b.photo)}" alt="${dayLabel(b.date)} 눈바디">${dayLabel(b.date)}</button>`).join('')}</div>` : ''}
    ${sec('기록', 'body', '추가')}${list(recent(S.body).map(b => row('body', b.id, dayLabel(b.date), bodyText({ ...b, w: 0 }).replace(/^사진$/, b.photo ? '사진' : '') || (bmi(b.w) && 'BMI ' + bmi(b.w)), b.w ? fmt(b.w) + 'kg' : '')), '몸무게나 눈바디를 남겨 보세요.')}`;
  }
  const a = recent(S.workouts.filter(w => w.type === wk)), st = weekStart(today()), old = a.filter(w => w.date >= shift(st, -7) && w.date < st), now = a.filter(w => w.date >= st && w.date <= today());
  const gym = wk === 'gym';
  const days = l => new Set(l.map(w => w.date)).size;
  h += `<section class="hero"><div class="sub">이번 주 ${gym ? '운동한 날' : '총 거리'}</div><div class="big num">${gym ? days(now) + '일' : fmt(sum(now, w => w.km)) + 'km'}</div><div class="split"><div><span class="sub">지난주 전체</span><b class="num">${gym ? days(old) + '일' : fmt(sum(old, w => w.km)) + 'km'}</b></div><div><span class="sub">이번 주 ${gym ? '세트' : '시간'}</span><b class="num">${gym ? sum(now, w => w.sets.length) + '세트' : fmt(sum(now, w => w.min)) + '분'}</b></div></div></section>`;
  if (gym) {
    h += sec('루틴', 'routine', '만들기') + list(S.routines.map(r => `<div class="row"><button class="grow" data-act="session" data-id="${esc(r.id)}"><span class="m"><b>${esc(r.name)}</b><span class="sub">${esc(r.items.join(', '))}</span></span><span class="v in">시작</span></button><button class="link sub" data-act="routine" data-id="${esc(r.id)}" aria-label="${esc(r.name)} 수정">수정</button></div>`), '자주 하는 종목을 묶어 두면<br>지난번 무게까지 한 번에 불러와요.');
    const e = progress(a).slice(0, 8);
    if (e.length) h += sec('종목별 변화') + `<div class="list">${e.map(x => `<div class="row"><span class="m"><b>${esc(x.name)}</b><span class="sub num">${x.note}${x.best ? ` · 최고 ${fmt(x.best)}kg` : ''}</span></span><span class="v num">${setText([x.top])}</span></div>`).join('')}</div>`;
  }
  return h + sec('기록', wk, '추가') + list(a.slice(0, 100).map(w => workRow(w, true)), gym ? '첫 운동을 기록해 보세요.' : '첫 유산소를 기록해 보세요.');
}

const ateAge = () => S.born ? new Date().getFullYear() - S.born : 0;
function kcalBox(k) {
  const n = k?.n || 0, G = S.kcalGoal, left = G - n;
  if (!k && !G) return '<div class="kline"><button class="link" data-act="me">하루 목표 칼로리 정하기</button></div>';
  return `<div class="kday"><span>오늘 먹은 칼로리<span class="sub num">${G ? `목표 ${kcalText(G)}` : ''}</span>${k?.miss ? `<span class="sub">칼로리 없는 기록 ${k.miss}개는 빠졌어요</span>` : ''}</span><b class="num">${kcalText(n)}</b></div>${G ? bar(n, G) : ''}<div class="kline">${G ? `<span class="num">${left >= 0 ? `${kcalText(left)} 남음` : `목표보다 ${kcalText(-left)} 더 먹음`}</span>` : ''}<button class="link" data-act="me">${G ? '목표 바꾸기' : '하루 목표 정하기'}</button></div>`;
}
const pillText = items => items.map(i => NUT[i.k].name + (i.a ? ` ${fmt(i.a)}${NUT[i.k].unit}` : '')).join(', ');
const tookToday = p => S.took.find(t => t.pill === p.id && t.date === today());
function pillBox() {
  return sec('영양제', 'pill', '추가') + list(S.pills.map(p => { const on = !!tookToday(p); return `<div class="row"><button class="checkb" role="checkbox" aria-checked="${on}" aria-label="${esc(p.name)} 오늘 먹음" data-act="take" data-id="${esc(p.id)}"><span class="check">${on ? '✓' : ''}</span></button><button class="grow" data-act="pill" data-id="${esc(p.id)}"><span class="m"><b>${esc(p.name)}</b><span class="sub">${esc(pillText(p.items))}</span></span></button></div>`; }), '먹는 영양제를 등록하면 매일 눌러서 기록할 수 있어요.') + '<button class="row" data-act="nutri"><span class="m"><b>영양 살펴보기</b><span class="sub">내 식사와 영양제에서 더 필요한 영양소</span></span><span class="v">보기</span></button>';
}
function meal() {
  const a = recent(S.meals).slice(0, 150), g = a.reduce((m, x) => m.set(x.date, [...(m.get(x.date) || []), x]), new Map());
  const st = weekStart(today()), wkM = S.meals.filter(m => m.date >= st && m.date <= today()), now = a.filter(m => m.date === today()), sharp = shift(today(), -6);
  const tile = slot => {
    const on = now.filter(m => m.slot === slot), m = on.find(x => x.photo) || on[0];
    return m ? `<button data-act="meal" data-id="${esc(m.id)}" aria-label="${slot}, ${esc(m.text || '사진')}"><span class="ph">${m.photo ? `<img data-thumb="${esc(m.photo)}" alt="">` : `<em>${esc(m.text)}</em>`}</span>${slot}</button>`
      : `<label><span class="ph"><i aria-hidden="true">+</i></span>${slot}<input type="file" accept="image/*" class="hid" data-mealshot="${slot}" aria-label="${slot} 사진 올리기"></label>`;
  };
  const todayK = kcalSum(now);
  const day = ([d, ms]) => {
    const all = [...ms].reverse(), ph = all.filter(m => m.photo), words = all.filter(m => !m.photo);
    const k = kcalSum(ms);
    return sec(dayLabel(d) + (k ? ` <span class="sub num">${kcalText(k.n)}</span>` : '')) + (ph.length ? `<div class="feed">${ph.map((m, i) => `<button data-act="meal" data-id="${esc(m.id)}"><img ${d >= sharp && !i && ph.length % 2 ? 'data-photo' : 'data-thumb'}="${esc(m.photo)}" alt=""><b>${esc(m.text || m.slot)}</b><span class="sub">${[m.text && m.slot, clock(m.time), kcalText(m.kcal)].filter(Boolean).join(' ')}</span></button>`).join('')}</div>` : '') + (words.length ? list(words.map(mealRow)) : '');
  };
  return `<header><h1>식사</h1><button class="link" data-act="meal">글로 적기</button></header><section class="hero"><h2>오늘 뭐 먹었어요?</h2><div class="plates">${SLOTS.map(tile).join('')}</div>${kcalBox(todayK)}<div class="wkline"><span>${wkM.length ? `이번 주 ${new Set(wkM.map(m => m.date)).size}일, ${wkM.length}번 기록` : '칸을 누르면 사진을 올릴 수 있어요'}</span>${wkM.some(m => m.photo) ? '<button class="link" data-act="mealcut">밥상 네컷</button>' : ''}</div></section>${pillBox()}` +
    ([...g].map(day).join('') || list([], '밥 사진 한 장이면 충분해요.'));
}

function moneyView() {
  const M = S.tx.filter(t => t.date.startsWith(mon)), out = M.filter(t => t.kind === 'out'), o = sum(out, t => t.amt), i = sum(M, t => t.kind === 'in' ? t.amt : 0);
  let h = `<header><h1>자산</h1></header>` + seg('money', { book: '가계부', fixed: '고정비', goal: '저축 목표' }, money);
  const nav = `<header><button class="icon" data-act="mon" data-id="-1" aria-label="이전 달">‹</button><h2>${mon.slice(0, 4)}년 ${+mon.slice(5)}월</h2><button class="icon" data-act="mon" data-id="1" aria-label="다음 달">›</button></header>`;
  if (money === 'book') {
    const c = {}; out.forEach(t => c[t.cat] = (c[t.cat] || 0) + t.amt);
    return h + nav + `<section class="hero"><div class="sub">지출</div><div class="big num">${won(o)}</div>${S.budget ? bar(o, S.budget, true) : ''}<div class="split"><div><span class="sub">수입</span><b class="num">${won(i)}</b></div>${i || !S.budget ? `<div><span class="sub">수입 − 지출</span><b class="num">${i ? signed(i - o, won) : '수입 입력 전'}</b></div>` : `<div><span class="sub">${o > S.budget ? '예산 초과' : '예산 남음'}</span><b class="num">${won(Math.abs(S.budget - o))}</b></div>`}</div></section>
    <button class="link" data-act="budget" style="margin-top:8px">${S.budget ? `한 달 예산 ${won(S.budget)} 수정` : '한 달 예산 정하기'}</button>
    ${o ? sec('어디에 썼나') + `<div class="list pad">${Object.entries(c).sort((a, b) => b[1] - a[1]).map(([k, v], n) => `<div style="${n ? 'margin-top:14px' : ''}"><div style="display:flex;justify-content:space-between"><span>${esc(k)}</span><span class="num">${won(v)} <span class="sub">${Math.round(v / o * 100)}%</span></span></div>${bar(v, o)}</div>`).join('')}</div>` : ''}
    ${sec('내역', 'tx', '추가')}${list(recent(M).map(t => txRow(t, true)), '이 달 내역이 없어요.')}`;
  }
  if (money === 'fixed') {
    const paid = f => S.tx.some(t => t.fixId === f.id && t.date.startsWith(mon)), left = sum(S.fixed.filter(f => !paid(f)), f => f.amt);
    return h + nav + `<section class="hero"><div class="sub">남은 고정비</div><div class="big num">${won(left)}</div><div class="split"><div><span class="sub">매달 총액</span><b class="num">${won(sum(S.fixed, f => f.amt))}</b></div><div><span class="sub">낸 항목</span><b>${S.fixed.filter(paid).length} / ${S.fixed.length}</b></div></div></section>
    ${sec('매달 나가는 돈', 'fixed', '추가')}${list([...S.fixed].sort((a, b) => a.day - b.day).map(f => `<div class="row"><button class="checkb" role="checkbox" aria-checked="${paid(f)}" aria-label="${esc(f.name)} 납부" data-act="pay" data-id="${esc(f.id)}"><span class="check">${paid(f) ? '✓' : ''}</span></button><button class="grow" data-act="fixed" data-id="${esc(f.id)}"><span class="m"><b>${esc(f.name)}</b><span class="sub">매달 ${f.day}일 · ${esc(f.cat)}</span></span><span class="v num">${won(f.amt)}</span></button></div>`), '월세, 구독료, 보험료를 등록해 보세요.')}
    <p class="sub">체크하면 그 달 가계부에 지출로 들어가요.</p>`;
  }
  const sv = sum(S.goals, g => g.saved);
  return h + `<section class="hero"><div class="sub">모은 돈</div><div class="big num">${won(sv)}</div><div class="split"><div><span class="sub">전체 목표</span><b class="num">${won(sum(S.goals, g => g.target))}</b></div></div></section>
  ${sec('목표', 'goal', '추가')}${list(S.goals.map(g => `<div class="pad" style="border-bottom:1px solid var(--line)"><button data-act="goal" data-id="${esc(g.id)}" style="width:100%"><b>${esc(g.name)}</b><div class="sub num">${won(g.saved)} / ${won(g.target)} · ${Math.floor(g.saved / g.target * 100) || 0}%</div>${bar(g.saved, g.target)}</button><button class="ghost" data-act="deposit" data-id="${esc(g.id)}">넣기 · 빼기</button></div>`), '여행, 비상금 같은 목표를 만들어 보세요.')}`;
}

// Only small previews stay in memory; full photos are read when a screen needs them.
const thumbs = new Map();
const full = k => get('photo:' + k);
async function thumb(k) {
  if (thumbs.has(k)) return thumbs.get(k);
  let d = await get('thumb:' + k);
  if (!d) {
    const src = await full(k); if (!src) return '';
    const i = await pic(src), c = document.createElement('canvas'), z = Math.min(1, 360 / Math.min(i.width, i.height));
    c.width = Math.round(i.width * z); c.height = Math.round(i.height * z); c.getContext('2d').drawImage(i, 0, 0, c.width, c.height);
    d = c.toDataURL('image/jpeg', .78);
    write(s => s.put(d, 'thumb:' + k)).catch(console.error);
  }
  thumbs.set(k, d); return d;
}
async function photos(el) {
  await Promise.all([...el.querySelectorAll('img[data-photo],img[data-thumb]')].map(async i => {
    try { const d = await (i.dataset.photo ? full(i.dataset.photo) : thumb(i.dataset.thumb)); if (d) i.src = d; } catch (e) { console.error(e); }
  }));
}
function render() {
  const a = $('#app'); a.className = tab;
  a.innerHTML = { home, month, cut: cutView, work, meal, money: moneyView }[tab]();
  $('#tabs').hidden = tab === 'cut';
  $('#tabs').innerHTML = Object.entries(TABS).map(([k, v]) => `<button data-act="tab" data-id="${k}" ${k === tab || (k === 'home' && tab === 'month') ? 'aria-current="page"' : ''}>${v}</button>`).join('');
  photos(a);
  if (tab === 'cut') refreshCut();
}

/* ---------- Apple Health via Shortcuts: plain text, one value per line ---------- */
const HEALTH_SAMPLE = '걸음: 8432\n체중: 71.2\n체지방률: 17.2\n운동: 러닝 | 31분 | 5.2km';
const HEALTH_TEMPLATE = '걸음: \n체중: \n체지방률: \n운동시간: ';
const HEALTH_GUIDE = `<details style="margin-top:18px"><summary class="link" style="min-height:44px;padding-top:10px">단축어 만드는 법 (처음 한 번)</summary><ol style="padding-left:22px;margin-top:4px">
<li>아이폰 <b>단축어</b> 앱에서 새 단축어를 만들어요.</li>
<li><b>건강 샘플 찾기</b>를 넣고 유형은 걸음 수, 시작일은 오늘로 정해요. 바로 뒤에 <b>통계 계산</b>을 넣고 <b>합계</b>를 골라요.</li>
<li><b>건강 샘플 찾기</b>를 하나 더 넣어요. 유형은 체중, 시작일은 오늘, 최신순 정렬, 1개 제한. 체지방률도 똑같이 만들어요.</li>
<li>운동 시간도 원하면 걸음 수처럼 찾아서 합계를 내요.</li>
<li><b>텍스트</b>에 아래 양식을 붙여넣고, 각 콜론 뒤에 위 결과를 넣어요. 안 쓰는 줄은 지워요.</li>
<li>마지막에 <b>클립보드에 복사</b>를 넣어요.</li></ol>
<pre class="list pad" style="margin:8px 0;font:inherit;-webkit-user-select:text;user-select:text">${HEALTH_TEMPLATE}</pre><button type="button" class="ghost" id="tpl">양식 복사</button>
<p class="sub">메뉴 이름은 iOS 버전에 따라 조금 다를 수 있어요. 러닝 거리처럼 자세한 운동은 “운동: 러닝 | 31분 | 5.2km”로 적으면 돼요. 애플워치를 함께 쓰면 걸음 수가 겹칠 수 있으니 건강 앱 숫자와 비교해 보세요.</p></details>`;
function healthDate(v) {
  const m = v.match(/^(\d{4})\s*[-./년]\s*(\d{1,2})\s*[-./월]\s*(\d{1,2})(?!\d)/);
  if (!m) return '';
  const d = `${m[1]}-${pad(m[2])}-${pad(m[3])}`, p = parse(d);
  return !isNaN(p) && iso(p) === d && d <= today() ? d : '';
}
const qty = v => { const m = v.match(/^(\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?)\s*([^\d\s]*)$/); return m && { n: +m[1].replace(/,/g, ''), u: m[2].toLowerCase() }; };
function minutes(v) {
  let m = v.match(/^(?:(\d+):)?(\d+):(\d\d)$/);
  if (m) return (+m[1] || 0) * 60 + +m[2] + m[3] / 60;
  m = v.match(/^(\d+)\s*시간(?:\s*(\d+)\s*분)?$/);
  if (m) return m[1] * 60 + (+m[2] || 0);
  const q = qty(v), f = q && { '': 1, '분': 1, min: 1, mins: 1, '초': 1 / 60, s: 1 / 60, sec: 1 / 60, h: 60, hr: 60 }[q.u];
  return f ? q.n * f : 0;
}
function kilometers(v) { const q = qty(v), f = q && { '': 1, km: 1, '킬로미터': 1, m: .001, '미터': .001, mi: 1.609344 }[q.u]; return f ? q.n * f : 0; }
// Builds the next state without touching S, so the preview and the save always agree.
function healthPlan(text) {
  const next = { ...S, steps: [...S.steps], body: [...S.body], workouts: [...S.workouts] }, items = [], errs = [], empty = [];
  const r1 = n => Math.round(n * 10) / 10, r2 = n => Math.round(n * 100) / 100;
  let date = today(), dateOk = true;
  const set = (key, old, rec) => { next[key] = old ? next[key].map(x => x === old ? { ...old, ...rec } : x) : [...next[key], { id: uid(), date, ...rec }]; };
  const body = (k, n) => {
    const a = next.body.filter(b => b.date === date), h = a.find(b => b.src === 'health'), o = h || a.at(-1);
    let state = '저장';
    if (o?.[k] === n) state = '이미 있음';
    else if (o?.[k] && !h) state = '직접 쓴 값 유지';
    else { if (o?.[k]) state = '바꾸기'; set('body', o, o ? { [k]: n } : { w: 0, fat: 0, mus: 0, photo: '', src: 'health', [k]: n }); }
    items.push({ name: METRICS[k][0], val: fmt(n) + METRICS[k][1], date, state });
  };
  const workout = (name, min, km, total) => {
    const rec = { type: 'cardio', name, min: r1(min), km: r2(km), memo: '', sets: [], src: 'health' };
    const same = next.workouts.filter(w => w.date === date && w.type === 'cardio' && w.name === name);
    const old = total ? same.find(w => w.src === 'health') : null, dup = same.some(w => w.min === rec.min && w.km === rec.km);
    if (!dup) set('workouts', old, rec);
    items.push({ name, val: [rec.min && fmt(rec.min) + '분', rec.km && rec.km + 'km'].filter(Boolean).join(' · '), date, state: dup ? '이미 있음' : old ? '바꾸기' : '저장' });
  };
  for (const raw of text.normalize('NFC').split(/[\r\n\u2028]+/)) {
    const line = raw.replace(/[\u00a0\u202f]/g, ' ').trim();
    if (!line) continue;
    const m = line.match(/^([^:：=]+)[:：=](.*)$/), key = m?.[1].replace(/\s/g, ''), v = m?.[2].trim();
    const bad = () => errs.push(line.slice(0, 80));
    if (!m) { bad(); continue; }
    if (key === '날짜') { const d = healthDate(v); dateOk = !!d; if (d) date = d; else bad(); continue; }
    if (!dateOk) continue;
    if (!v) { empty.push(key); continue; }
    const q = qty(v);
    if (key === '걸음' || key === '걸음수') {
      const n = q && ['', '보', '걸음', 'steps', 'count'].includes(q.u) ? Math.round(q.n) : -1;
      if (n === 0) { empty.push(key); continue; }
      if (n < 0 || n > 200000) { bad(); continue; }
      const o = next.steps.find(x => x.date === date);
      if (o?.n !== n) set('steps', o, { n });
      items.push({ name: '걸음 수', val: fmt(n) + '보', date, state: o?.n === n ? '이미 있음' : o ? '바꾸기' : '저장' });
    } else if (key === '체중' || key === '몸무게') {
      const f = q && { '': 1, kg: 1, '킬로그램': 1, lb: .45359237, lbs: .45359237 }[q.u], n = f ? r1(q.n * f) : 0;
      n >= 20 && n <= 400 ? body('w', n) : bad();
    } else if (key === '체지방률' || key === '체지방') {
      const n = q && ['', '%'].includes(q.u) ? r1(!q.u && q.n < 1 ? q.n * 100 : q.n) : 0;
      n >= 1 && n <= 75 ? body('fat', n) : bad();
    } else if (key === '운동시간') {
      const n = minutes(v);
      if (q?.n === 0) empty.push(key); else n > 0 && n <= 1440 ? workout('건강 앱 운동', n, 0, true) : bad();
    } else if (key === '운동') {
      const [name, a = '', b = '', ...rest] = v.split('|').map(x => x.trim()), min = a ? minutes(a) : 0, km = b ? kilometers(b) : 0;
      !name || rest.length || (a && !min) || (b && !km) || (!min && !km) || min > 1440 || km > 500 ? bad() : workout(name.slice(0, 60), min, km, false);
    } else bad();
  }
  return { next, items, errs, empty };
}

/* ---------- forms ---------- */
const sheet = $('#sheet');
const F = (label, name, val = '', attr = '') => `<label>${label}<input name="${name}" value="${esc(val)}" autocomplete="off" ${attr}></label>`;
const DEC = 'inputmode="decimal"', WON = 'inputmode="numeric" data-won';
const money0 = n => n ? Math.round(n).toLocaleString('ko-KR') : '';
const pick = (label, name, opts, cur) => `<div class="lab">${label}</div><div class="chips" data-pick style="margin-top:6px"><input type="hidden" name="${name}" value="${esc(cur)}">${opts.map(o => `<button type="button" data-val="${esc(o)}" aria-pressed="${o === cur}">${esc(o)}</button>`).join('')}</div>`;
function show(title, html, submit, { del, button = '저장' } = {}) {
  sheet.innerHTML = `<form novalidate><header><h2>${title}</h2><button type="button" class="link" data-close>닫기</button></header>${html}${submit ? `<button class="primary">${button}</button>` : ''}${del ? '<button type="button" class="danger" data-del>삭제</button>' : ''}</form>`;
  let busy = false;
  const run = async fn => {
    if (busy) return toast('저장하는 중이에요');
    busy = true; const slow = setTimeout(() => toast('저장하는 중이에요'), 700);
    try { const err = await fn(); if (err) return toast(err); sheet.close(); render(); }
    catch (e) { console.error(e); if (!e?.told) toast(`처리하지 못했어요 (${e?.name || '오류'})`); }
    finally { busy = false; clearTimeout(slow); }
  };
  $('form', sheet).onsubmit = e => { e.preventDefault(); if (submit) run(() => submit(Object.fromEntries(new FormData(e.target)), e.submitter)); };
  if (del) $('[data-del]', sheet).onclick = () => confirm('이 기록을 삭제할까요?') && run(del);
  if (!sheet.open) sheet.showModal();
  sheet.scrollTop = 0;
}
sheet.addEventListener('click', e => {
  if (e.target === sheet || e.target.closest('[data-close]')) return sheet.close();
  const b = e.target.closest('[data-val]');
  if (b) {
    const p = b.closest('[data-pick]');
    $('input', p).value = b.dataset.val;
    p.querySelectorAll('[data-val]').forEach(x => x.setAttribute('aria-pressed', x === b));
    p.dispatchEvent(new Event('picked', { bubbles: true }));
  }
  const f = e.target.closest('[data-fill]');
  if (f) { const i = $(`[name=${f.dataset.fill}]`, sheet); i.value = f.textContent; i.dispatchEvent(new Event('change')); }
});
// On iPhone the keyboard can move the sheet between touch and click, and the click is then lost.
// Submit as soon as the finger lifts from the save button instead.
let press = null;
sheet.addEventListener('touchstart', e => { const b = e.target.closest('form button.primary:not([type=button])'), t = e.touches[0]; press = b && e.touches.length === 1 ? { b, x: t.clientX, y: t.clientY } : null; }, { passive: true });
sheet.addEventListener('touchend', e => {
  const p = press, t = e.changedTouches[0]; press = null;
  if (!p || !p.b.isConnected || p.b.disabled || Math.hypot(t.clientX - p.x, t.clientY - p.y) > 12) return;
  e.preventDefault(); p.b.click();
});
const vv = window.visualViewport;
const fit = () => { const gap = Math.max(0, innerHeight - vv.height - vv.offsetTop), up = gap > 80; sheet.style.marginBottom = up ? gap + 'px' : ''; sheet.style.maxHeight = up ? vv.height - 12 + 'px' : ''; };
vv?.addEventListener('resize', fit); vv?.addEventListener('scroll', fit);
sheet.addEventListener('close', () => { document.body.append(note); if (S.draft && !sheet.open) render(); });
sheet.addEventListener('input', e => { if ('won' in e.target.dataset) e.target.value = money0(+e.target.value.replace(/\D/g, '').slice(0, 13)); });
async function put(key, old, rec, extra) {
  const before = S[key];
  S[key] = old ? before.map(x => x === old ? { ...old, ...rec } : x) : [...before, { id: uid(), ...rec }];
  try { await save(extra); } catch (e) { S[key] = before; throw e; }
  toast('저장했어요');
}
const remove = (key, old, extra) => async () => {
  const before = S[key]; S[key] = before.filter(x => x !== old);
  try { await save(extra); } catch (e) { S[key] = before; throw e; }
  toast('삭제했어요');
};

/* ---------- nutrients ---------- */
// help and care: wording recognised by 식품의약품안전처. f, m: 2025 한국인 영양소 섭취기준 (보건복지부), ages 12, 15, 19, 30, 50, 65, 75 and up.
// i: column in foods.txt. ul: daily upper limit by the same ages.
const AGES = [12, 15, 19, 30, 50, 65, 75];
const same = (a, b, c) => [a, b, c, c, c, c, c];
const NUT = {
  prot: { name: '단백질', unit: 'g', i: 0, help: '근육, 결합조직 등 신체조직을 이루고 효소, 호르몬, 항체를 만드는 데 필요해요.', f: [55, 55, 55, 50, 50, 50, 50], m: [60, 65, 65, 65, 60, 60, 60], rich: ['닭가슴살', '고등어구이', '스테이크 소안심', '두부김치', '삶은 달걀'] },
  fib: { name: '식이섬유', unit: 'g', i: 1, help: '식이섬유를 보충해요.', care: '물을 충분히 마시면서 드세요.', f: [20, 20, 20, 20, 25, 25, 25], m: [25, 25, 30, 30, 30, 30, 30], rich: ['잡곡밥', '비빔밥', '깻잎나물볶음', '아보카도', '찐 고구마'] },
  va: { name: '비타민 A', unit: 'μg', i: 4, help: '어두운 곳에서 시각 적응, 피부와 점막 형성과 기능 유지에 필요해요.', f: [650, 650, 650, 650, 600, 600, 600], m: [750, 850, 800, 800, 750, 700, 700], ul: same(2300, 2800, 3000), rich: ['깻잎나물볶음', '비빔밥', '시금치나물 소금', '삼치구이'] },
  vb1: { name: '비타민 B1', unit: 'mg', help: '탄수화물과 에너지 대사에 필요해요.', f: [1.1, 1.1, 1.1, 1.1, 1.1, 1, .8], m: [1.1, 1.3, 1.2, 1.2, 1.2, 1.1, 1.1] },
  vb2: { name: '비타민 B2', unit: 'mg', help: '체내 에너지 생성에 필요해요.', f: [1.2, 1.2, 1.2, 1.2, 1.2, 1.1, 1], m: [1.5, 1.7, 1.5, 1.5, 1.5, 1.4, 1.4] },
  vb6: { name: '비타민 B6', unit: 'mg', help: '단백질 및 아미노산 이용, 혈액의 호모시스테인 수준을 정상으로 유지하는 데 필요해요.', f: same(1.4, 1.4, 1.4), m: same(1.5, 1.5, 1.5), ul: same(40, 45, 50) },
  fol: { name: '엽산', unit: 'μg', help: '세포와 혈액 생성, 태아 신경관의 정상 발달에 필요해요.', f: same(360, 400, 400), m: same(360, 400, 400), ul: same(800, 900, 1000) },
  vb12: { name: '비타민 B12', unit: 'μg', help: '정상적인 엽산 대사에 필요해요.', f: same(2.3, 2.4, 2.4), m: same(2.3, 2.4, 2.4) },
  bio: { name: '비오틴', unit: 'μg', help: '지방, 탄수화물, 단백질 대사와 에너지 생성에 필요해요.', f: same(25, 30, 30), m: same(25, 30, 30) },
  vc: { name: '비타민 C', unit: 'mg', i: 5, help: '결합조직 형성과 기능 유지, 철의 흡수, 유해산소로부터 세포를 보호하는 데 필요해요.', f: same(90, 100, 100), m: same(90, 100, 100), ul: same(1400, 1600, 2000), rich: ['오렌지', '키위', '딸기', '찐 고구마', '귤'] },
  vd: { name: '비타민 D', unit: 'μg', i: 6, help: '칼슘과 인의 흡수와 이용, 뼈의 형성과 유지에 필요하고 골다공증 발생 위험 감소에 도움을 줘요.', f: [10, 10, 10, 10, 10, 15, 15], m: [10, 10, 10, 10, 10, 15, 15], ul: same(100, 100, 100), rich: ['연어구이', '삼치구이', '갈치구이', '고등어구이'] },
  ve: { name: '비타민 E', unit: 'mg', help: '유해산소로부터 세포를 보호하는 데 필요해요.', f: same(11, 12, 12), m: same(11, 12, 12), ul: same(400, 500, 540) },
  ca: { name: '칼슘', unit: 'mg', i: 2, help: '뼈와 치아 형성, 신경과 근육 기능 유지, 정상적인 혈액응고에 필요하고 골다공증 발생 위험 감소에 도움을 줘요.', f: [850, 700, 650, 650, 750, 750, 750], m: [950, 800, 800, 800, 800, 800, 800], ul: { f: [2500, 2500, 2500, 2000, 2000, 2000, 2000], m: [3000, 3000, 3000, 2500, 2500, 2500, 2500] }, rich: ['멸치볶음', '추어탕', '깻잎나물볶음', '우유'] },
  mg: { name: '마그네슘', unit: 'mg', help: '에너지 이용, 신경과 근육 기능 유지에 필요해요.', f: [290, 340, 280, 280, 280, 280, 280], m: [320, 410, 360, 380, 380, 380, 380], ul: same(270, 330, 350) },
  fe: { name: '철', unit: 'mg', i: 3, help: '체내 산소 운반과 혈액 생성, 에너지 생성에 필요해요.', f: [13, 12, 12, 12, 7, 6, 6], m: [11, 11, 8, 8, 8, 8, 7], ul: same(40, 45, 45), rich: ['꼬막찜', '굴밥', '순대', '스테이크 소안심'] },
  zn: { name: '아연', unit: 'mg', help: '정상적인 면역 기능과 세포분열에 필요해요.', f: [8, 9, 8, 8, 8, 7, 7], m: [8, 10, 10, 10, 10, 9, 9], ul: same(27, 33, 35) },
  om3: { name: '오메가3', unit: 'mg', help: '혈중 중성지질 개선, 혈행 개선, 기억력 개선, 건조한 눈 개선에 도움을 줄 수 있어요. 먹는 양에 따라 인정된 기능이 달라요.', care: 'EPA와 DHA를 더한 양을 적어 주세요.', f: same(200, 200, 250), m: same(200, 200, 250) },
  pro: { name: '유산균', help: '유산균 증식 및 유해균 억제, 배변활동 원활, 장 건강에 도움을 줄 수 있어요.' },
  lut: { name: '루테인', help: '노화로 줄어들 수 있는 황반색소밀도를 유지해 눈 건강에 도움을 줄 수 있어요.', care: '임신, 수유 중이면 피하고, 담배를 피우면 전문가와 상담하세요.' },
  hya: { name: '히알루론산', help: '피부 보습과 자외선에 의한 피부 손상으로부터 피부 건강을 유지하는 데 도움을 줄 수 있어요.' },
  col: { name: '콜라겐', help: '제품마다 인정받은 기능이 달라요. 포장지의 기능성 문구를 확인해 주세요.' },
  mil: { name: '밀크씨슬', help: '간 건강에 도움을 줄 수 있어요.', care: '임신, 수유 중이면 피하세요.' },
  gar: { name: '가르시니아', help: '탄수화물이 지방으로 합성되는 것을 억제하여 체지방 감소에 도움을 줄 수 있어요.', care: '임신, 수유 중이면 피하세요. 간, 신장, 심장질환, 알레르기, 천식이 있거나 약을 먹고 있으면 전문가와 먼저 상담하세요.' },
  q10: { name: '코엔자임Q10', help: '항산화와 높은 혈압 감소에 도움을 줄 수 있어요.', care: '수유 중이면 피하고, 항응고제를 먹고 있으면 전문가와 상담하세요.' },
  gin: { name: '홍삼', help: '면역력 증진, 피로 개선, 혈액 흐름, 기억력 개선, 항산화, 갱년기 여성의 건강에 도움을 줄 수 있어요. 먹는 양에 따라 인정된 기능이 달라요.' },
  the: { name: '테아닌', help: '스트레스로 인한 긴장 완화에 도움을 줄 수 있어요.', care: '임신, 수유 중이면 피하고, 커피나 녹차와 함께 먹을 때 주의하세요.' },
  msm: { name: 'MSM', help: '관절 및 연골 건강에 도움을 줄 수 있어요.', care: '신장질환이 있으면 먼저 전문가와 상담하세요.' }
};
const EER = { f: [2000, 2000, 2000, 1900, 1700, 1600, 1500], m: [2500, 2700, 2600, 2500, 2200, 2000, 1900] };
const PILL_CARE = '영양제는 치료약이 아니에요. 약을 먹고 있거나 병이 있거나 임신, 수유 중이면 먼저 의사나 약사와 상의해 주세요.';
const ageBand = age => AGES.findLastIndex(a => age >= a);
const limits = (sex, age) => { const b = ageBand(age); return Object.fromEntries(Object.entries(NUT).filter(([, n]) => n.ul).map(([k, n]) => [k, (Array.isArray(n.ul) ? n.ul : n.ul[sex])[b]])); };
function needs(sex, born) {
  const age = born ? new Date().getFullYear() - born : 0, b = ageBand(age);
  if (!sex || b < 0 || age > 110) return null;
  return { kcal: EER[sex][b], max: limits(sex, age), ...Object.fromEntries(Object.entries(NUT).filter(([, n]) => n[sex]).map(([k, n]) => [k, n[sex][b]])) };
}
const median = a => { const b = [...a].sort((x, y) => x - y), m = b.length >> 1; return b.length % 2 ? b[m] : (b[m - 1] + b[m]) / 2; };
// Looks at the last 14 finished days. A day counts only when most of its meals were calculated from the food table,
// because a half-recorded day would look like a shortage.
function nutriStats(db) {
  const days = [];
  for (let i = 1; i <= 14; i++) {
    const d = shift(today(), -i), ms = S.meals.filter(m => m.date === d), ok = ms.filter(m => m.foods?.length && !m.hand);
    if (ok.length < 2 || ok.length * 3 < ms.length * 2) continue;
    const day = { food: {}, known: {}, pill: {}, all: 0 };
    for (const f of ok.flatMap(m => m.foods)) {
      const v = db.names.get(f.n)?.v, kc = f.k * f.g * f.x / 100; day.all += kc;
      for (const [k, n] of Object.entries(NUT)) if (n.i !== undefined && v && v[n.i] !== null) { day.food[k] = (day.food[k] || 0) + v[n.i] * f.g * f.x / 100; day.known[k] = (day.known[k] || 0) + kc; }
    }
    for (const t of S.took.filter(t => t.date === d)) for (const it of t.items) day.pill[it.k] = (day.pill[it.k] || 0) + it.a;
    days.push(day);
  }
  const out = { days: days.length, n: {} };
  if (days.length) for (const [k, n] of Object.entries(NUT)) {
    const all = sum(days, d => d.all), known = sum(days, d => d.known[k] || 0);
    out.n[k] = { got: median(days.map(d => (d.food[k] || 0) + (d.pill[k] || 0))), pill: median(days.map(d => d.pill[k] || 0)), sure: n.i !== undefined && all > 0 && known / all >= .7 };
  }
  return out;
}
function nutriHtml(need, st, db) {
  const daily = S.pills.flatMap(p => p.items), over = Object.entries(need.max).map(([k, max]) => [k, sum(daily.filter(i => i.k === k), i => i.a), max]).filter(x => x[1] > x[2]);
  const q = (k, v) => `${v >= 100 ? Math.round(v).toLocaleString('ko-KR') : fmt(v)}${NUT[k].unit}`;
  const warn = over.map(([k, a, max]) => `<p class="warn"><b>${NUT[k].name}</b> 등록한 영양제를 다 먹으면 ${q(k, a)}로, 하루 상한 ${q(k, max)}을 넘어요. 약사나 의사와 상의해 주세요.</p>`).join('');
  const food = Object.keys(NUT).filter(k => NUT[k].i !== undefined), foot = `<p class="sub">먹은 음식을 표의 보통 1인분으로 계산한 어림값이에요. 병원 검사처럼 몸 상태를 알려주는 것은 아니에요. ${PILL_CARE}</p><p class="sub">기준: 2025 한국인 영양소 섭취기준(보건복지부). 임신, 수유 중이면 기준이 달라요.</p>`;
  const extra = [...new Set(daily.map(i => i.k))].filter(k => NUT[k].i === undefined && need[k]), pills = extra.length ? `<h3>영양제로 챙기는 것</h3><p class="sub">음식에 얼마나 들었는지 자료가 없어서, 영양제 양만 보여드려요.</p>${extra.map(k => { const a = sum(daily.filter(i => i.k === k), i => i.a); return `<div class="nu"><span><b>${NUT[k].name}</b></span><span class="num">${a ? `${q(k, a)} / ${q(k, need[k])}` : '함량을 안 적었어요'}</span></div>`; }).join('')}` : '';
  if (st.days < 3) return `${warn}<h3>아직 기록이 조금 모자라요</h3><p>하루 두 끼 넘게 음식 이름을 적은 날이 <b>3일</b> 모이면 더 필요한 영양소를 알려드려요. 지금 <b class="num">${st.days}일</b> 모였어요.</p><p class="sub">오늘은 아직 끝나지 않아서 내일부터 세요. 적게 기록한 날까지 세면 부족하다고 잘못 나올 수 있어요.</p>${pills}<h3>내 하루 기준</h3>${food.map(k => `<div class="nu"><span><b>${NUT[k].name}</b></span><span class="num">${q(k, need[k])}</span></div>`).join('')}${foot}`;
  const rows = food.map(k => ({ k, ...st.n[k], pct: st.n[k].got / need[k] })).sort((a, b) => a.pct - b.pct), low = rows.filter(r => r.sure && r.pct < .7), ok = rows.filter(r => r.sure && r.pct >= .7), un = rows.filter(r => !r.sure);
  const line = r => `<div class="nu"><span><b>${NUT[r.k].name}</b></span><span class="num">${q(r.k, r.got)} / ${q(r.k, need[r.k])}</span></div>${bar(r.got, need[r.k])}`;
  const rich = k => NUT[k].rich.map(n => db.names.get(n)).filter(f => f?.v?.[NUT[k].i]).sort((a, b) => b.v[NUT[k].i] * b.g - a.v[NUT[k].i] * a.g).map(f => `${f.n} ${q(k, f.v[NUT[k].i] * f.g / 100)}`).slice(0, 4).join(', ');
  return `${warn}<p class="sub">지난 2주 중 잘 기록한 ${st.days}일의 보통 하루예요. 영양제도 더했어요.</p><h3>${low.length ? '더 챙기면 좋은 영양소' : '기록으로는 크게 모자란 것이 없어요'}</h3>${low.map(r => `<div class="low">${line(r)}<p>${NUT[r.k].help}</p><p class="sub">1인분에 많이 든 음식: ${esc(rich(r.k))}</p>${r.k === 'vd' ? '<p class="sub">비타민 D는 햇빛을 쬐면 몸에서도 만들어져서 실제로는 더 많을 수 있어요.</p>' : ''}</div>`).join('')}${ok.length ? '<h3>잘 챙기고 있어요</h3>' + ok.map(line).join('') : ''}${un.length ? `<h3>아직 알 수 없어요</h3><p class="sub">${un.map(r => NUT[r.k].name).join(', ')}${josaEun(NUT[un.at(-1).k].name)} 먹은 음식 중에 자료가 없는 것이 많아요. 브랜드 메뉴는 단백질만 나와 있어요.</p>` : ''}${pills}${foot}`;
}

/* ---------- calories ---------- */
// foods.txt: official dish data (식품의약품안전처), one food per line. Loaded once, when a meal is opened.
const foodKey = s => [['계란', '달걀'], ['프라이', '후라이'], ['돈까스', '돈가스'], ['떡볶기', '떡볶이'], ['자장면', '짜장면'], ['라테', '라떼'], ['케익', '케이크'], ['쥬스', '주스']].reduce((t, [a, b]) => t.replaceAll(a, b), s.toLowerCase().replace(/[\s()/·,]/g, ''));
let foodsP = null, foodsDb = null;
const loadFoods = () => foodsP ||= fetch('foods.txt').then(r => { if (!r.ok) throw Error('foods ' + r.status); return r.text(); }).then(t => {
  const all = [], exact = new Map(), names = new Map(), alias = []; let brand = false;
  for (const line of t.split('\n')) {
    if (line === '#') { brand = true; continue; }
    const c = line.split('\t');
    if (c[0][0] === '=') { alias.push([foodKey(c[0].slice(1)), foodKey(c[1])]); continue; }
    if (c.length < 4) continue;
    const f = { n: c[0], g: +c[1], u: c[2], k: +c[3], l: c[4] || '', brand, key: foodKey(c[0]), v: c[5] ? Array.from({ length: 7 }, (_, i) => { const x = c[5].split(',')[i]; return x ? +x : null; }) : null };
    // Whole pizzas and cakes are eaten by the slice.
    if (/피자|케이크/.test(f.n) && f.g >= 350) { f.g = Math.round(f.g / 8); f.l = '1/8조각'; }
    all.push(f); if (!names.has(f.n)) names.set(f.n, f); if (!exact.has(f.key)) exact.set(f.key, f);
  }
  for (const [a, b] of alias) if (exact.has(b)) exact.set(a, exact.get(b));
  return foodsDb = { all, exact, names };
}).catch(e => { foodsP = null; throw e; });
function nearFoods(db, q) {
  const words = q.trim().split(/\s+/).map(foodKey).filter(Boolean), key = foodKey(q);
  if (key.length < 2) return [];
  const score = f => (f.brand ? 4 : 0) + (f.key.startsWith(key) ? 0 : f.key.endsWith(key) ? 1 : 2);
  let found = db.all.filter(f => f.key.includes(key) || words.every(w => f.key.includes(w)));
  if (!found.length && words.length > 1) { const w = words.filter(x => x.length > 1 && db.all.some(f => f.key.includes(x))).sort((a, b) => b.length - a.length)[0]; if (w) found = db.all.filter(f => f.key.includes(w)); }
  return found.map(f => [score(f), f.key.length, f]).sort((a, b) => a[0] - b[0] || a[1] - b[1]).slice(0, 6).map(x => x[2]);
}
const AMT = '(?:인분|그릇|공기|접시|조각|줄|잔|개|알|판|캔|병|컵|쪽|줌|장|팩|kg|g|ml)';
// "김밥 2줄, 라면" -> [{ name, n, unit }]
function splitFoods(text, db) {
  const out = [], one = p => {
    const lead = p.match(new RegExp(`^(\\d+(?:\\.\\d+)?)\\s*(${AMT})\\s+(.+)$`, 'i')); if (lead) p = `${lead[3]} ${lead[1]}${lead[2]}`;
    const m = p.match(new RegExp(`^(.*?\\S)(?:\\s*(\\d+(?:\\.\\d+)?)|\\s+(반|한|두|세|네))\\s*(${AMT})?$`, 'i'));
    const exact = db?.exact.has(foodKey(p));
    return m && !exact ? { t: p, name: m[1], n: m[2] ? +m[2] : { 반: .5, 한: 1, 두: 2, 세: 3, 네: 4 }[m[3]], unit: (m[4] || '').toLowerCase() } : { t: p, name: p, n: 0, unit: '' };
  };
  for (const p of text.replace(/([가-힣])(?:이랑|랑|하고)\s+/g, '$1, ').split(/[,\n+&]|그리고/).map(x => x.trim()).filter(Boolean)) {
    const whole = one(p);
    if (!db || db.exact.has(foodKey(whole.name)) || !/\s/.test(p)) { out.push(whole); continue; }
    // "김치찌개 공기밥 2공기": split on spaces only when every piece is a known food.
    const bits = []; for (const w of p.split(/\s+/)) { if (bits.length && new RegExp(`^(?:\\d+(?:\\.\\d+)?|반|한|두|세|네)${AMT}?$|^${AMT}$`, 'i').test(w)) bits[bits.length - 1] += ' ' + w; else bits.push(w); }
    const each = bits.map(one); out.push(...(each.length > 1 && each.every(x => db.exact.has(foodKey(x.name))) ? each : [whole]));
  }
  return out.slice(0, 30);
}
// How many servings the typed amount means. 0: the unit says nothing about the weight (만두 5개).
function servings(f, n, unit) {
  if (!n) return 1;
  if (unit === 'kg') return n * 1000 / f.g;
  if (unit === 'g' || unit === 'ml') return n / f.g;
  if (!unit) return n <= 10 ? n : 0;
  if ('개조각쪽알장판줌팩'.includes(unit)) return f.l.endsWith(unit) ? n : unit === '판' && f.l === '1/8조각' ? n * 8 : unit === '개' && !f.l && /버거|샌드위치|토스트|도넛|김밥|주먹밥|핫도그|베이글|크루아상/.test(f.n) ? n : 0;
  return n;
}
function calorieBox(box, input, old) {
  const own = new Map((old?.foods || []).map(f => [f.t, f])), open = new Set();
  let db = null, failed = false, items = [], hand = old?.hand ? old.kcal : undefined, wait = 0;
  const kc = f => Math.round(f.k * f.g * f.x / 100); // rounded per food, so the total equals the numbers on screen
  const calc = () => {
    items = splitFoods(input.value, db).map(p => {
      const mine = own.get(p.t); if (mine) return { p, f: mine };
      const hit = db?.exact.get(foodKey(p.name));
      return { p, f: hit ? { t: p.t, n: hit.n, g: hit.g, u: hit.u, k: hit.k, l: hit.l, x: servings(hit, p.n, p.unit) || 1 } : null, vague: !!hit && !servings(hit, p.n, p.unit) };
    });
  };
  const size = f => `${f.l || (f.g === 100 ? '' : '1인분')} ${Math.round(f.g)}${f.u}`.trim();
  const auto = () => { const on = items.filter(i => i.f); return on.length ? sum(on, i => kc(i.f)) : null; };
  const total = () => hand !== undefined ? hand : auto();
  const note = () => {
    const miss = items.filter(i => !i.f).map(i => i.p.name);
    return hand === null ? '칼로리를 비워 뒀어요' : hand !== undefined ? '직접 적은 값이에요' : failed ? '음식 표를 못 불러왔어요. 숫자를 직접 적어도 돼요' : !items.length ? '음식을 적으면 자동으로 계산해요' : !db && miss.length ? '계산하는 중이에요' : miss.length === items.length ? '아직 계산한 음식이 없어요' : miss.length ? `${miss.join(', ')} 빼고 계산했어요` : '보통 1인분 기준이라 실제와 다를 수 있어요';
  };
  const draw = () => {
    const rows = items.map((it, i) => {
      const f = it.f, near = db && (!f || open.has(it.p.t)) ? nearFoods(db, it.p.name) : [];
      const choices = near.length ? `<div class="near">${near.map((c, j) => `<button type="button" data-k="pick" data-i="${i}" data-j="${j}"><span>${esc(c.n)}<span class="sub">${esc(size(c))}</span></span><b class="num">${kcalText(c.k * c.g / 100)}</b></button>`).join('')}</div>` : '';
      if (!f) return db ? `<div class="food"><p>${near.length ? `<b>${esc(it.p.name)}</b>, 어떤 음식인가요?` : `<b>${esc(it.p.name)}</b>${josaEun(it.p.name)} 표에 없어요. 아래 숫자를 직접 적어 주세요`}</p>${choices}</div>` : '';
      return `<div class="food"><div class="fl"><button type="button" data-k="open" data-i="${i}" aria-expanded="${open.has(it.p.t)}"><b>${esc(f.n)}</b><span class="sub num">${esc(size(f))}${Math.abs(f.x - 1) > .001 ? ' × ' + fmt(f.x) : ''}</span></button><div class="step"><button type="button" data-k="less" data-i="${i}" aria-label="${esc(f.n)} 줄이기">−</button><button type="button" data-k="more" data-i="${i}" aria-label="${esc(f.n)} 늘리기">+</button></div><b class="num">${kcalText(kc(f))}</b></div>${it.vague ? `<p class="sub">${fmt(it.p.n)}${esc(it.p.unit)}의 무게를 몰라서 ${f.l || (f.g === 100 ? '100' + f.u : '1인분')} 기준으로 계산했어요. 다르면 −, +로 맞춰 주세요</p>` : ''}${open.has(it.p.t) ? choices || '<p class="sub">비슷한 음식이 없어요</p>' : ''}</div>`;
    }).join('');
    $('.foods', box).innerHTML = rows;
    const t = $('input', box); if (document.activeElement !== t || hand === undefined) t.value = total() ?? '';
    $('.kn', box).textContent = note(); $('[data-k=auto]', box).hidden = hand === undefined;
  };
  box.innerHTML = `<div class="foods"></div><label>칼로리 (kcal)<input name="kcal" inputmode="numeric" maxlength="5" autocomplete="off" placeholder="0"></label><div class="kfoot"><span class="sub kn"></span><button type="button" class="link" data-k="auto" hidden>자동 계산</button></div>`;
  $('input', box).oninput = e => { const v = e.target.value.replace(/\D/g, ''); e.target.value = v; hand = v === '' ? null : +v; draw(); };
  box.onclick = e => {
    const b = e.target.closest('[data-k]'); if (!b) return;
    const it = items[b.dataset.i], k = b.dataset.k;
    if (k === 'auto') hand = undefined;
    else if (k === 'open') open.has(it.p.t) ? open.delete(it.p.t) : open.add(it.p.t);
    else if (k === 'pick') { const c = nearFoods(db, it.p.name)[b.dataset.j]; own.set(it.p.t, { t: it.p.t, n: c.n, g: c.g, u: c.u, k: c.k, l: c.l, x: servings(c, it.p.n, it.p.unit) || 1 }); open.delete(it.p.t); hand = undefined; }
    else { const x = it.f.x, s = k === 'more' ? Math.floor(x * 2 + 1.001) / 2 : Math.ceil(x * 2 - 1.001) / 2; own.set(it.p.t, { ...it.f, x: Math.min(50, Math.max(.5, s)) }); hand = undefined; }
    calc(); draw();
  };
  const typed = () => { clearTimeout(wait); wait = setTimeout(() => { calc(); draw(); }, 250); };
  input.addEventListener('input', typed); input.addEventListener('change', typed);
  calc(); draw();
  const ready = loadFoods().then(d => { db = d; }, e => { console.error(e); failed = true; }).then(() => { if (box.isConnected) { calc(); draw(); } });
  // Called on save: finish a calculation that is still waiting, but never hold the save up for long.
  return async () => {
    await Promise.race([ready, new Promise(r => setTimeout(r, 2000))]);
    clearTimeout(wait); calc();
    return { kcal: total(), hand: hand !== undefined, foods: items.filter(i => i.f).map(i => i.f) };
  };
}
const josaEun = w => { const c = w.charCodeAt(w.length - 1) - 0xac00; return c >= 0 && c < 11172 && c % 28 ? '은' : '는'; };
const defDate = () => tab === 'home' ? sel : today();
const dateF = o => F('날짜', 'date', o?.date || defDate(), 'type="date" required');
const names = (a, f, n = 8) => { const c = new Map(); recent(a).slice(0, 200).forEach(x => c.set(f(x), (c.get(f(x)) || 0) + 1)); return [...c].sort((x, y) => y[1] - x[1]).slice(0, n).map(x => x[0]); };
const fills = (name, a) => a.length ? `<div class="chips" style="margin-top:8px">${a.map(x => `<button type="button" data-fill="${name}">${esc(x)}</button>`).join('')}</div>` : '';

let draftTimer;
const flushDraft = () => { clearTimeout(draftTimer); draftTimer = 0; return save().catch(console.error); };
const FORM = {
  add() {
    show(sel === today() ? '무엇을 남길까요?' : `${dayLabel(sel)}에 남기기`, `<label class="primary file">사진${shotInput}</label><button type="button" class="ghost" data-go="addwork">운동</button><button type="button" class="ghost" data-go="meal">식사</button><button type="button" class="ghost" data-go="body">몸무게</button><button type="button" class="ghost" data-go="tx">지출</button>`);
    sheet.querySelectorAll('[data-go]').forEach(b => b.onclick = () => FORM[b.dataset.go]());
  },
  shot(id) {
    const o = S.shots.find(x => x.id === id);
    show('사진', `<img class="one" data-photo="${esc(o.photo)}" alt="${dayLabel(o.date)} 사진"><div class="two">${dateF(o)}${F('시간', 'time', o.time, 'type="time"')}</div>`,
      d => d.date ? put('shots', o, { date: d.date, time: d.time }) : '날짜를 골라 주세요',
      { del: remove('shots', o, s => { s.delete('photo:' + o.photo); s.delete('thumb:' + o.photo); }) });
    photos(sheet);
  },
  async sharing() {
    const d = sel; let f;
    show('공유', '<div id="pv" class="pv">사진을 만드는 중이에요</div><p class="sub">몸무게와 지출은 들어가지 않아요.</p><button type="button" class="primary" id="go" disabled>스토리에 올리기</button>');
    const box = $('#pv', sheet), go = $('#go', sheet);
    try { const c = await dayStory(d); f = await jpeg(c, `moame-${d}.jpg`); if (!box.isConnected) return; c.setAttribute('role', 'img'); c.setAttribute('aria-label', '공유할 사진 미리보기'); box.replaceChildren(c); go.disabled = false; go.onclick = () => send(f); }
    catch (e) { console.error(e); box.textContent = '사진을 만들지 못했어요'; }
  },
  picks() {
    const a = recent(pics()).slice(0, 120); let p = cut.picks.filter(id => a.some(x => x.id === id));
    if (!a.length) { tab = 'home'; render(); return toast('오늘 화면에서 사진을 먼저 올려 주세요'); }
    show('사진 4장 고르기', `<p class="sub">누른 순서대로 들어가요.</p><div class="picks">${a.map(x => `<button type="button" data-p="${esc(x.id)}" aria-pressed="false" aria-label="${dayLabel(x.date)} 사진"><img data-thumb="${esc(x.photo)}" alt=""><b></b></button>`).join('')}</div>`, () => { cut.picks = p; }, { button: '이 사진으로' });
    const draw = () => sheet.querySelectorAll('[data-p]').forEach(b => { const n = p.indexOf(b.dataset.p); b.setAttribute('aria-pressed', n >= 0); b.lastElementChild.textContent = n >= 0 ? n + 1 : ''; });
    sheet.querySelectorAll('[data-p]').forEach(b => b.onclick = () => { const id = b.dataset.p; if (p.includes(id)) p = p.filter(x => x !== id); else if (p.length < 4) p = [...p, id]; else return toast('4장까지 고를 수 있어요'); draw(); });
    draw(); photos(sheet);
  },
  addwork() {
    show('무엇을 했나요?', (S.draft ? `<button type="button" class="primary" data-go="session" style="margin-top:8px">${esc(S.draft.name)} 이어하기</button>` : '') + (S.routines.length ? `<div class="lab">내 루틴</div>${S.routines.map(r => `<button type="button" class="ghost" data-go="session" data-rid="${esc(r.id)}">${esc(r.name)}</button>`).join('')}<div class="lab">따로 기록</div>` : '') + `<button type="button" class="ghost" data-go="gym">헬스 한 종목</button><button type="button" class="ghost" data-go="cardio">유산소</button><button type="button" class="danger" style="color:var(--accent)" data-go="routine">새 루틴 만들기</button>`);
    sheet.querySelectorAll('[data-go]').forEach(b => b.onclick = () => FORM[b.dataset.go](b.dataset.rid));
  },
  routine(id) {
    const o = S.routines.find(r => r.id === id), used = names(S.workouts.filter(w => w.type === 'gym'), w => w.name, 12);
    const opts = [...new Set([...used, '스쿼트', '벤치프레스', '데드리프트', '랫풀다운', '숄더프레스', '레그프레스'])].slice(0, 12);
    show(o ? '루틴 수정' : '루틴 만들기', F('이름', 'name', o?.name, 'placeholder="예: 가슴 날" maxlength="40"') + `<label>종목 (한 줄에 하나, 하는 순서대로)<textarea name="items" rows="5" placeholder="벤치프레스">${esc(o?.items.join('\n'))}</textarea></label><div class="chips" style="margin-top:8px">${opts.map(x => `<button type="button" data-add>${esc(x)}</button>`).join('')}</div>`,
      d => {
        const items = [...new Set(d.items.split('\n').map(x => x.trim().slice(0, 60)).filter(Boolean))];
        return !d.name.trim() ? '루틴 이름을 적어 주세요' : !items.length ? '종목을 하나 이상 적어 주세요' : put('routines', o, { name: d.name.trim(), items });
      }, { del: o && remove('routines', o) });
    const t = $('[name=items]', sheet);
    sheet.querySelectorAll('[data-add]').forEach(b => b.onclick = () => { const l = t.value.split('\n').map(x => x.trim()).filter(Boolean); if (!l.includes(b.textContent)) t.value = [...l, b.textContent].join('\n'); });
  },
  // The running session lives in S.draft, so closing the app mid-workout loses nothing.
  async session(id) {
    const ro = S.routines.find(r => r.id === id);
    const item = name => { const p = lastGym(name); return { name, sets: p?.sets.length ? p.sets.map(x => ({ w: x.w, r: x.r, done: false })) : [1, 2, 3].map(() => ({ w: 0, r: 0, done: false })) }; };
    if (ro) {
      if (S.draft && !confirm(`하던 운동(${S.draft.name})을 버리고 새로 시작할까요?`)) return;
      S.draft = { name: ro.name, date: defDate(), items: ro.items.map(item) };
      try { await save(); } catch { return; }
      render();
    }
    const D = S.draft;
    if (!D) return;
    const keep = () => { clearTimeout(draftTimer); draftTimer = setTimeout(flushDraft, 250); };
    show(esc(D.name), `<p class="sub">지난번 기록을 채워 뒀어요. 끝낸 세트만 체크하세요.</p><div id="ex"></div><div class="two" style="grid-template-columns:1fr auto;align-items:end"><label>종목 추가<input id="newex" maxlength="60" autocomplete="off"></label><button type="button" class="ghost" id="addex" style="padding:0 18px;min-height:48px">추가</button></div>` + F('날짜', 'date', D.date, 'type="date"') + '<button type="button" class="danger" id="quit">이 운동 버리기</button>',
      async d => {
        const done = D.items.map(i => ({ name: i.name, sets: i.sets.filter(x => x.done && x.r).map(({ w, r }) => ({ w, r })) })).filter(i => i.sets.length);
        if (!done.length) return '끝낸 세트를 체크해 주세요';
        if (!d.date) return '날짜를 골라 주세요';
        clearTimeout(draftTimer);
        const before = S.workouts;
        S.workouts = [...before, ...done.map(i => ({ id: uid(), type: 'gym', name: i.name, sets: i.sets, date: d.date, km: 0, min: 0, memo: '', src: '' }))]; S.draft = null;
        try { await save(); } catch (e) { S.workouts = before; S.draft = D; throw e; }
        toast(`${done.length}종목, ${sum(done, i => i.sets.length)}세트 저장했어요`);
      }, { button: '운동 끝내기' });
    const box = $('#ex', sheet);
    const draw = () => box.innerHTML = D.items.map((i, n) => { const p = lastGym(i.name); return `<section class="ex" data-n="${n}"><h2>${esc(i.name)}</h2><div class="sub num">${p ? `지난번 ${esc(setText(p.sets))}` : '첫 기록'}</div><div class="set head sub" aria-hidden="true"><span></span><span>kg</span><span>회</span><span>끝</span></div>${i.sets.map((x, k) => `<div class="set" data-k="${k}"><span class="sub num">${k + 1}</span><input aria-label="${k + 1}세트 무게 kg" placeholder="kg" ${DEC} data-f="w" value="${x.w || ''}"><input aria-label="${k + 1}세트 횟수" placeholder="회" inputmode="numeric" data-f="r" value="${x.r || ''}"><button type="button" class="checkb" role="checkbox" aria-checked="${x.done}" aria-label="${k + 1}세트 끝냄" data-done><span class="check">${x.done ? '✓' : ''}</span></button></div>`).join('')}<button type="button" class="link" data-more>세트 추가</button></section>`; }).join('');
    draw();
    box.oninput = e => { const f = e.target.dataset.f, x = D.items[e.target.closest('.ex').dataset.n].sets[e.target.closest('.set').dataset.k]; x[f] = f === 'r' ? Math.round(number(e.target.value)) : number(e.target.value); keep(); };
    box.onclick = e => {
      const ex = e.target.closest('.ex'), i = ex && D.items[ex.dataset.n], b = e.target.closest('[data-done]');
      if (b) {
        const x = i.sets[b.closest('.set').dataset.k];
        if (!x.r) return toast('횟수를 먼저 적어 주세요');
        x.done = !x.done; b.setAttribute('aria-checked', x.done); b.firstElementChild.textContent = x.done ? '✓' : ''; keep();
      } else if (e.target.closest('[data-more]')) { const l = i.sets.at(-1); i.sets.push({ w: l?.w || 0, r: l?.r || 0, done: false }); draw(); keep(); }
    };
    $('form', sheet).onkeydown = e => { if (e.key === 'Enter' && e.target.matches('input')) e.preventDefault(); };
    $('[name=date]', sheet).onchange = e => { if (e.target.value) { D.date = e.target.value; keep(); } };
    $('#addex', sheet).onclick = () => { const n = $('#newex', sheet), v = n.value.trim(); if (!v) return; if (D.items.some(i => i.name === v)) return toast('이미 있는 종목이에요'); D.items.push(item(v)); n.value = ''; draw(); keep(); };
    $('#quit', sheet).onclick = async () => { if (!confirm('체크한 세트도 모두 사라져요. 버릴까요?')) return; clearTimeout(draftTimer); S.draft = null; try { await save(); sheet.close(); render(); } catch { S.draft = D; } };
  },
  review() {
    const start = weekStart(sel), k = weekStats(start), c = k.cur, p = k.prev;
    const line = (t, v, sub) => `<div class="row"><span class="m"><b>${t}</b>${sub ? `<span class="sub num">${esc(sub)}</span>` : ''}</span><span class="v num">${esc(v)}</span></div>`;
    const cmp = (n, f) => `지난주보다 ${vs(n, f)}`.replace('지난주보다 변화 없음', '지난주와 같음');
    show('주간 돌아보기', `<p class="sub">${dayLabel(start)} ~ ${dayLabel(k.end)}${k.partial ? '. 지난주도 같은 요일까지만 비교해요.' : ''}</p><div class="list">${[
      line('운동한 날', c.days + '일', cmp(c.days - p.days, n => n + '일')),
      c.sets || p.sets ? line('헬스', c.sets + '세트', cmp(c.sets - p.sets, n => n + '세트')) : '',
      c.km || p.km ? line('유산소', fmt(c.km) + 'km', cmp(Math.round((c.km - p.km) * 10) / 10, n => fmt(n) + 'km')) : '',
      line('몸무게', k.w ? fmt(k.w.w) + 'kg' : '기록 없음', k.diff === null ? '' : `${dayLabel(k.base.date)}보다 ${vs(k.diff, n => fmt(n) + 'kg')}`.replace('보다 변화 없음', '와 같음')),
      line('식사를 적은 날', c.meals + '일', cmp(c.meals - p.meals, n => n + '일')),
      c.steps ? line('하루 평균 걸음', fmt(Math.round(c.steps)) + '보', p.steps ? cmp(Math.round(c.steps - p.steps), n => fmt(n) + '보') : '') : '',
      line('지출', won(c.spent), cmp(c.spent - p.spent, won)),
      c.top ? line('가장 많이 쓴 곳', c.top[0], won(c.top[1])) : ''].join('')}</div>`);
  },
  gym(id) {
    const o = S.workouts.find(w => w.id === id), used = names(S.workouts.filter(w => w.type === 'gym'), w => w.name);
    const setRow = (s = {}) => `<div class="set"><span class="sub num"></span><input aria-label="무게 kg" placeholder="kg" ${DEC} data-w value="${s.w || ''}"><input aria-label="횟수" placeholder="회" inputmode="numeric" data-r value="${s.r || ''}"><button type="button" class="icon" data-rm aria-label="세트 삭제">×</button></div>`;
    show(o ? '헬스 수정' : '헬스 기록', F('종목', 'name', o?.name, 'placeholder="예: 스쿼트" maxlength="60"') + (o ? '' : fills('name', used.length ? used : ['스쿼트', '벤치프레스', '데드리프트', '랫풀다운'])) + `<div class="sub" id="prev" style="margin-top:8px"></div><div class="lab">세트</div><div class="set head sub" aria-hidden="true"><span></span><span>kg</span><span>회</span><span></span></div><div id="sets">${(o?.sets.length ? o.sets : [{}]).map(setRow).join('')}</div><button type="button" class="ghost" id="more">세트 추가</button>` + dateF(o),
      d => {
        const sets = [...sheet.querySelectorAll('#sets .set')].map(r => ({ w: number($('[data-w]', r).value), r: Math.round(number($('[data-r]', r).value)) })).filter(s => s.r);
        if (!d.name.trim()) return '종목을 적어 주세요';
        if (!sets.length) return '횟수를 1세트 이상 적어 주세요';
        if (!d.date) return '날짜를 골라 주세요';
        return put('workouts', o, { type: 'gym', name: d.name.trim(), sets, date: d.date, km: 0, min: 0, memo: '' });
      }, { del: o && remove('workouts', o) });
    const box = $('#sets', sheet), renum = () => [...box.children].forEach((r, i) => r.firstElementChild.textContent = i + 1);
    renum();
    $('#more', sheet).onclick = () => { const l = box.lastElementChild; box.insertAdjacentHTML('beforeend', setRow(l ? { w: number($('[data-w]', l).value), r: number($('[data-r]', l).value) } : {})); renum(); };
    box.onclick = e => { if (e.target.closest('[data-rm]')) { e.target.closest('.set').remove(); renum(); } };
    const n = $('[name=name]', sheet);
    n.onchange = () => { const p = recent(S.workouts).find(w => w !== o && w.type === 'gym' && w.name === n.value.trim()); $('#prev', sheet).textContent = p ? `지난번 (${dayLabel(p.date)}): ` + p.sets.map(s => `${s.w ? fmt(s.w) + 'kg×' : ''}${s.r}회`).join(', ') : ''; };
    n.onchange();
  },
  cardio(id) {
    const o = S.workouts.find(w => w.id === id);
    show(o ? '유산소 수정' : '유산소 기록', pick('종류', 'name', [...new Set(['러닝', '걷기', '자전거', '수영', '계단', ...(o ? [o.name] : [])])], o?.name || '러닝') + `<div class="two">${F('시간 (분)', 'min', o?.min || '', DEC)}${F('거리 (km)', 'km', o?.km || '', DEC)}</div>` + F('메모', 'memo', o?.memo, 'maxlength="200"') + dateF(o),
      d => { const min = number(d.min), km = number(d.km); if (!min && !km) return '시간이나 거리를 적어 주세요'; if (!d.date) return '날짜를 골라 주세요'; return put('workouts', o, { type: 'cardio', name: d.name, min, km, memo: d.memo.trim(), date: d.date, sets: [] }); }, { del: o && remove('workouts', o) });
  },
  body(id) {
    const o = S.body.find(b => b.id === id);
    show(o ? '몸무게·신체 수정' : '몸무게·신체 기록', `<div class="two">${F('키 (cm)', 'height', S.height || '', DEC)}${F('몸무게 (kg)', 'w', o?.w || '', DEC + (o || !S.height ? '' : ' autofocus'))}</div><details class="extra" ${o?.fat || o?.mus || o?.photo ? 'open' : ''}><summary>체지방률 · 골격근량 · 사진 더 적기</summary>` + `<div class="two">${F('체지방률 (%)', 'fat', o?.fat || '', DEC)}${F('골격근량 (kg)', 'mus', o?.mus || '', DEC)}</div>` + (o?.photo ? `<img data-photo="${esc(o.photo)}" alt="눈바디" class="one">` : '') + `<label>눈바디 사진 ${o?.photo ? '바꾸기' : '(선택)'}<input type="file" name="file" accept="image/*"></label></details>` + dateF(o) + (o ? '' : '<button type="button" class="ghost" id="hk">아이폰 건강 기록 붙여넣기</button>'),
      async d => {
        const has = d.file?.size > 0, r = { w: number(d.w), fat: number(d.fat), mus: number(d.mus), date: d.date };
        const height = number(d.height), oldHeight = S.height;
        if (d.height.trim() && (height < 50 || height > 250)) return '키를 cm로 적어 주세요 (예: 172.5)';
        const none = !r.w && !r.fat && !r.mus && !has && !o?.photo;
        if (none && (o || height === oldHeight)) return '하나 이상 적어 주세요';
        if (!d.date) return '날짜를 골라 주세요';
        let data; if (has) try { data = await shrink(d.file); } catch { return '사진을 읽지 못했어요'; }
        S.height = height; // one current value, not a dated record
        try {
          if (none) { await save(); toast('저장했어요'); }
          else if (!has) await put('body', o, { ...r, photo: o?.photo || '' });
          else { const k = uid(); await put('body', o, { ...r, photo: k }, s => { s.put(data, 'photo:' + k); if (o?.photo) s.delete('photo:' + o.photo); }); }
        } catch (e) { S.height = oldHeight; throw e; }
      }, { del: o && remove('body', o, s => o.photo && s.delete('photo:' + o.photo)) });
    photos(sheet);
    if (!o) $('#hk', sheet).onclick = () => FORM.health();
  },
  meal(id, pre = {}) {
    const o = S.meals.find(m => m.id === id), n = new Date(), h = n.getHours(), usual = h >= 5 && h < 11 ? '아침' : h >= 11 && h < 15 ? '점심' : h >= 17 && h < 21 ? '저녁' : '간식';
    let key = o?.photo || '', data = '', work = null, turn = 0;
    show(o ? '식사 수정' : '식사 기록', `<label class="plate"><span id="pl"></span><input type="file" accept="image/*" class="hid" id="plf" aria-label="식사 사진 고르기"></label><button type="button" class="link" id="plx" hidden>사진 빼기</button><label>무엇을 먹었나요?<textarea name="text" rows="2" maxlength="500" placeholder="예) 김치찌개, 공기밥">${esc(o?.text)}</textarea></label>` + (o ? '' : fills('text', names(S.meals.filter(m => m.text), m => m.text, 6))) + '<div id="kc"></div>' + pick('구분', 'slot', SLOTS, o?.slot || pre.slot || usual) + `<div class="two">${dateF(o)}${F('시간', 'time', o ? o.time : pre.slot && pre.slot !== usual ? '' : `${pad(h)}:${pad(n.getMinutes())}`, 'type="time"')}</div>`,
      async d => {
        await work;
        const text = d.text.trim(), old = o?.photo || '';
        if (!text && !data && !key) return '사진을 올리거나 음식을 적어 주세요';
        if (!d.date) return '날짜를 골라 주세요';
        const photo = data ? uid() : key, k = await calories();
        return put('meals', o, { text, slot: d.slot, date: d.date, time: d.time, photo, ...k }, s => { if (data) s.put(data, 'photo:' + photo); if (old && old !== photo) { s.delete('photo:' + old); s.delete('thumb:' + old); } });
      }, { del: o && remove('meals', o, s => { if (o.photo) { s.delete('photo:' + o.photo); s.delete('thumb:' + o.photo); } }) });
    const calories = calorieBox($('#kc', sheet), $('[name=text]', sheet), o);
    const box = $('#pl', sheet), x = $('#plx', sheet);
    const draw = () => { box.innerHTML = data ? `<img src="${data}" alt="고른 식사 사진">` : key ? `<img data-photo="${esc(key)}" alt="식사 사진">` : '<b>사진 올리기</b>'; x.hidden = !data && !key; photos(box); };
    const take = f => { const t = ++turn; box.innerHTML = '<b>사진을 넣는 중이에요</b>'; work = shrink(f, 1280).then(r => { if (t === turn) data = r; }, e => { console.error(e); toast('사진을 읽지 못했어요'); }).then(() => { if (t === turn) draw(); }); };
    $('#plf', sheet).onchange = e => { const f = e.target.files[0]; if (f) take(f); };
    x.onclick = () => { turn++; data = key = ''; $('#plf', sheet).value = ''; draw(); };
    draw(); if (pre.file) take(pre.file);
  },
  tx(id) {
    const o = S.tx.find(t => t.id === id), k = o?.kind || 'out';
    const cats = (kind, cur) => pick('분류', 'cat', [...new Set([...CATS[kind], ...(cur ? [cur] : [])])], cur || CATS[kind][0]);
    show(o ? '내역 수정' : '내역 기록', F('금액 (원)', 'amt', money0(o?.amt), WON + ' placeholder="0" class="huge"' + (o ? '' : ' autofocus')) + pick('종류', 'kind', ['지출', '수입'], k === 'in' ? '수입' : '지출') + `<div id="cats">${cats(k, o?.cat)}</div>` + F('메모', 'memo', o?.memo, 'maxlength="200" placeholder="예: 점심 김밥"') + dateF(o),
      d => !number(d.amt) ? '금액을 적어 주세요' : !d.date ? '날짜를 골라 주세요' : put('tx', o, { kind: d.kind === '수입' ? 'in' : 'out', amt: number(d.amt), cat: d.cat, memo: d.memo.trim(), date: d.date, fixId: o?.fixId || '' }), { del: o && remove('tx', o) });
    $('form', sheet).addEventListener('picked', e => { const i = $('[name=kind]', e.target); if (i) $('#cats', sheet).innerHTML = cats(i.value === '수입' ? 'in' : 'out'); });
  },
  fixed(id) {
    const o = S.fixed.find(f => f.id === id);
    show(o ? '고정비 수정' : '고정비 추가', F('이름', 'name', o?.name, 'placeholder="예: 월세" maxlength="60"') + `<div class="two">${F('금액 (원)', 'amt', money0(o?.amt), WON)}${F('매달 며칠', 'day', o?.day || '', 'inputmode="numeric" placeholder="1~31"')}</div>` + pick('분류', 'cat', CATS.out, o?.cat || '주거'),
      d => { const day = Math.round(number(d.day)); return !d.name.trim() ? '이름을 적어 주세요' : !number(d.amt) ? '금액을 적어 주세요' : day < 1 || day > 31 ? '날짜는 1~31로 적어 주세요' : put('fixed', o, { name: d.name.trim(), amt: number(d.amt), day, cat: d.cat }); }, { del: o && remove('fixed', o) });
  },
  goal(id) {
    const o = S.goals.find(g => g.id === id);
    show(o ? '목표 수정' : '저축 목표 추가', F('이름', 'name', o?.name, 'placeholder="예: 비상금" maxlength="60"') + F('목표 금액 (원)', 'target', money0(o?.target), WON) + F('지금까지 모은 돈 (원)', 'saved', money0(o?.saved), WON),
      d => !d.name.trim() ? '이름을 적어 주세요' : !number(d.target) ? '목표 금액을 적어 주세요' : put('goals', o, { name: d.name.trim(), target: number(d.target), saved: number(d.saved) }), { del: o && remove('goals', o) });
  },
  deposit(id) {
    const o = S.goals.find(g => g.id === id);
    show(esc(o.name), `<div class="sub num">지금 ${won(o.saved)}</div>` + pick('종류', 'dir', ['넣기', '빼기'], '넣기') + F('금액 (원)', 'amt', '', WON),
      d => { const a = number(d.amt); if (!a) return '금액을 적어 주세요'; if (d.dir === '빼기' && a > o.saved) return '모은 돈보다 많아요'; return put('goals', o, { saved: o.saved + (d.dir === '빼기' ? -a : a) }); });
  },
  budget() { show('한 달 예산', F('금액 (원)', 'amt', money0(S.budget), WON) + '<p class="sub">비워 두면 예산을 쓰지 않아요.</p>', async d => { S.budget = number(d.amt); await save(); toast('저장했어요'); }); },
  steps(id) {
    const o = S.steps.find(x => x.id === id);
    show('걸음 수 수정', F('걸음 수', 'n', o.n, 'inputmode="numeric"'), d => { const n = Math.round(number(d.n)); return n ? put('steps', o, { n }) : '걸음 수를 적어 주세요'; }, { del: remove('steps', o) });
  },
  health() {
    show('건강 기록 붙여넣기', `<button type="button" class="ghost" id="clip">클립보드에서 가져오기</button><label>붙여넣은 내용<textarea name="text" rows="6" placeholder="${HEALTH_SAMPLE}"></textarea></label><div id="plan" aria-live="polite"></div>${HEALTH_GUIDE}`,
      async d => {
        const p = healthPlan(d.text);
        if (p.errs.length) return '읽지 못한 줄을 고치거나 지워 주세요';
        if (!p.items.some(i => i.state === '저장' || i.state === '바꾸기')) return p.items.length ? '새로 저장할 기록이 없어요' : '가져올 기록이 없어요';
        const before = S; S = p.next;
        try { await save(); } catch (e) { S = before; throw e; }
        toast('건강 기록을 저장했어요');
      });
    const t = $('[name=text]', sheet);
    const draw = () => {
      const p = healthPlan(t.value);
      $('#plan', sheet).innerHTML = p.errs.map(e => `<p style="color:var(--bad)">읽지 못했어요: ${esc(e)}</p>`).join('') + (p.items.length ? `<div class="list" style="margin-top:12px">${p.items.map(i => `<div class="row"><span class="m"><b>${esc(i.name)} ${esc(i.val)}</b><span class="sub">${dayLabel(i.date)}</span></span><span class="v sub">${i.state}</span></div>`).join('')}</div>` : '') + (p.empty.length ? `<p class="sub">값이 없어 건너뜀: ${esc(p.empty.join(', '))}</p>` : '');
    };
    t.oninput = draw;
    const clip = async () => { try { const v = await navigator.clipboard.readText(); if (!t.isConnected) return; if (v) { t.value = v; draw(); } else toast('클립보드가 비어 있어요'); } catch { toast('아래 칸을 길게 눌러 붙여넣어 주세요'); } };
    $('#clip', sheet).onclick = clip;
    $('#tpl', sheet).onclick = async () => { try { await navigator.clipboard.writeText(HEALTH_TEMPLATE); toast('양식을 복사했어요'); } catch { toast('양식을 길게 눌러 복사해 주세요'); } };
  },
  me() {
    show('하루 목표 칼로리', F('목표 (kcal)', 'goal', S.kcalGoal || '', 'inputmode="numeric" maxlength="5" placeholder="비워 두면 목표 없음"') + '<div id="eer"></div>' + pick('성별', 'sex', ['여자', '남자'], S.sex === 'f' ? '여자' : S.sex === 'm' ? '남자' : '') + F('태어난 해', 'born', S.born || '', 'inputmode="numeric" maxlength="4" placeholder="예) 1998"') + '<p class="sub">성별과 나이는 하루에 필요한 칼로리와 영양소를 알려줄 때만 써요. 이 기기 밖으로 나가지 않아요.</p>',
      async d => {
        const goal = Math.round(number(d.goal)), born = Math.round(number(d.born)), y = new Date().getFullYear();
        if (goal && goal < 800) return '800kcal보다 낮은 목표는 몸에 무리가 될 수 있어 넣을 수 없어요';
        if (goal > 9999) return '목표를 다시 확인해 주세요';
        if (d.born && (born < y - 110 || born > y)) return '태어난 해를 네 자리로 적어 주세요';
        const old = [S.kcalGoal, S.sex, S.born];
        S.kcalGoal = goal; S.sex = d.sex === '여자' ? 'f' : d.sex === '남자' ? 'm' : ''; S.born = born;
        try { await save(); } catch (e) { [S.kcalGoal, S.sex, S.born] = old; throw e; }
        toast('저장했어요');
      });
    const box = $('#eer', sheet), g = $('[name=goal]', sheet), b = $('[name=born]', sheet), x = $('[name=sex]', sheet);
    const draw = () => {
      const sex = x.value === '여자' ? 'f' : x.value === '남자' ? 'm' : '', need = needs(sex, Math.round(number(b.value)))?.kcal, goal = number(g.value);
      box.innerHTML = need ? `<p class="sub">같은 나이 ${x.value}에게 하루 필요한 양은 보통 <b class="num">${kcalText(need)}</b>예요. 키와 활동량에 따라 달라요.</p>${goal === need ? '' : '<button type="button" class="link" id="use">이 값으로 넣기</button>'}${goal && goal < need * .7 ? '<p class="warn">필요한 양보다 많이 낮은 목표예요. 오래 이어갈 계획이면 의사나 영양사와 먼저 상의해 주세요.</p>' : ''}` : '<p class="sub">성별과 태어난 해를 넣으면 필요한 양을 알려드려요.</p>';
      const u = $('#use', box); if (u) u.onclick = () => { g.value = need; draw(); };
    };
    g.oninput = b.oninput = e => { e.target.value = e.target.value.replace(/\D/g, ''); draw(); };
    sheet.querySelector('form').addEventListener('picked', draw); draw();
  },
  pill(id) {
    const o = S.pills.find(p => p.id === id), on = new Map((o?.items || []).map(i => [i.k, i.a ? String(i.a) : '']));
    let iu = false;
    show(o ? '영양제 수정' : '영양제 추가', F('이름', 'name', o?.name, 'maxlength="60" placeholder="예) 아침 종합비타민"') + `<div class="lab">들어 있는 것을 모두 골라 주세요</div><div class="chips" id="ing" style="margin-top:6px">${Object.entries(NUT).filter(([, n]) => n.help).map(([k, n]) => `<button type="button" data-ing="${k}" aria-pressed="${on.has(k)}">${n.name}</button>`).join('')}</div><div id="amts"></div><div id="does" aria-live="polite"></div>`,
      d => {
        const name = d.name.trim(), items = [...on].map(([k, a]) => ({ k, a: amount(k, a) }));
        if (!items.length) return '들어 있는 영양소를 하나 이상 골라 주세요';
        return put('pills', o, { name: name || items.slice(0, 2).map(i => NUT[i.k].name).join(', '), items });
      }, { del: o && remove('pills', o) });
    const amts = $('#amts', sheet), does = $('#does', sheet), amount = (k, a) => k === 'vd' && iu ? number(a) / 40 : number(a);
    const tell = () => {
      const mine = [...on].map(([k, a]) => ({ k, a: amount(k, a) })), rest = S.pills.filter(p => p !== o).flatMap(p => p.items), need = needs(S.sex, S.born);
      does.innerHTML = mine.length ? '<h3>이런 도움을 줘요</h3>' + mine.map(({ k, a }) => {
        const n = NUT[k], all = a + sum(rest.filter(i => i.k === k), i => i.a), max = need ? need.max[k] : limits('f', 30)[k];
        return `<div class="does"><b>${n.name}</b>${need?.[k] && n.unit ? `<span class="sub num">하루 기준 ${fmt(need[k])}${n.unit}${a ? `, 이 영양제로 ${Math.round(a / need[k] * 100)}%` : ''}</span>` : ''}<p>${n.help}</p>${max && all > max ? `<p class="warn">영양제만 더해도 ${fmt(all)}${n.unit}로, 하루 상한 ${fmt(max)}${n.unit}을 넘어요. 포장지의 양을 다시 확인하고 약사나 의사와 상의해 주세요.</p>` : ''}${n.care ? `<p class="sub">${n.care}</p>` : ''}</div>`;
      }).join('') + `<p class="sub">${PILL_CARE}</p>` : '';
    };
    const rows = () => {
      const a = [...on.keys()].filter(k => NUT[k].unit);
      amts.innerHTML = a.length ? `<p class="sub" style="margin-top:16px">하루에 먹는 양에 들어 있는 함량이에요. 포장지에 적혀 있고, 모르면 비워도 돼요.</p><div class="two">${a.map(k => `<label>${NUT[k].name} (${k === 'vd' && iu ? 'IU' : NUT[k].unit})<input data-amt="${k}" inputmode="decimal" maxlength="8" autocomplete="off" value="${esc(on.get(k))}"></label>`).join('')}</div>${on.has('vd') ? `<button type="button" class="link" id="iu">비타민 D를 ${iu ? 'μg' : 'IU'}로 적기</button>` : ''}` : '';
      amts.querySelectorAll('input').forEach(i => i.oninput = () => { on.set(i.dataset.amt, i.value); tell(); });
      const u = $('#iu', amts); if (u) u.onclick = () => { const v = number(on.get('vd')); iu = !iu; if (v) on.set('vd', String(Math.round((iu ? v * 40 : v / 40) * 100) / 100)); rows(); };
      tell();
    };
    $('#ing', sheet).onclick = e => { const b = e.target.closest('[data-ing]'); if (!b) return; const k = b.dataset.ing; on.has(k) ? on.delete(k) : on.set(k, ''); b.setAttribute('aria-pressed', on.has(k)); rows(); };
    rows();
  },
  nutri() {
    const need = needs(S.sex, S.born);
    if (!need) { show('영양 살펴보기', '<p>성별과 나이에 따라 필요한 양이 달라요. 먼저 두 가지만 알려주세요.</p><button type="button" class="ghost" data-act="me">성별과 태어난 해 넣기</button>' + (S.born && ateAge() < 12 ? '<p class="sub">12세부터 볼 수 있어요.</p>' : '')); return; }
    show('영양 살펴보기', '<div id="nu" aria-live="polite"><p class="sub">계산하는 중이에요</p></div>');
    const box = $('#nu', sheet);
    loadFoods().then(db => { if (box.isConnected) box.innerHTML = nutriHtml(need, nutriStats(db), db); }, e => { console.error(e); if (box.isConnected) box.innerHTML = '<p>음식 표를 못 불러왔어요. 인터넷에 연결한 뒤 다시 열어 주세요.</p>'; });
  },
  settings() {
    show('설정', `<p class="sub">모든 기록은 이 기기 안에만 저장돼요. 홈 화면에서 앱을 지우면 기록도 사라질 수 있으니 백업해 두세요.</p><p class="sub">마지막 백업: ${S.lastBackup ? dayLabel(S.lastBackup) : '없음'}</p><button type="button" class="ghost" data-act="export">백업 파일 내보내기</button><label class="ghost" style="display:grid;place-items:center;min-height:44px;color:var(--ink);font-size:16px;position:relative">백업 파일 불러오기<input type="file" id="imp" accept=".json,application/json" style="position:absolute;inset:0;opacity:0;margin:0"></label><p class="sub">백업 파일은 암호화되지 않아요. 가계부와 사진이 들어 있으니 안전한 곳에 두세요.</p><p class="sub">칼로리 자료: 식품의약품안전처, 농촌진흥청 식품영양성분 정보(공공데이터포털)</p><p class="sub">영양소 기준: 2025 한국인 영양소 섭취기준(보건복지부). 영양제 설명: 식품의약품안전처가 인정한 기능성 내용</p><p class="sub">모아미 버전 ${VERSION}</p>`);
    $('#imp', sheet).onchange = e => e.target.files[0] && restore(e.target.files[0]);
  }
};

async function shrink(file, max = 1000) {
  const url = URL.createObjectURL(file);
  try {
    const i = new Image(); i.src = url; await i.decode();
    const k = Math.min(1, max / Math.max(i.naturalWidth, i.naturalHeight)), c = document.createElement('canvas');
    c.width = i.naturalWidth * k; c.height = i.naturalHeight * k;
    c.getContext('2d').drawImage(i, 0, 0, c.width, c.height);
    return c.toDataURL('image/jpeg', .8);
  } finally { URL.revokeObjectURL(url); }
}
// Built piece by piece: one string holding every photo could run an iPhone out of memory.
async function backup() {
  const parts = [`{"app":"olla","v":2,"state":${JSON.stringify(S)},"photos":{`]; let n = 0;
  try {
    for (const k of [...S.body, ...pics()].map(r => r.photo).filter(Boolean)) { const d = await full(k); if (d) parts.push(new Blob([`${n++ ? ',' : ''}${JSON.stringify(k)}:${JSON.stringify(d)}`])); }
    parts.push('}}');
    if (!await deliver(new File(parts, `moame-backup-${today()}.json`, { type: 'application/json' }))) return;
  } catch (e) { console.error(e); return toast('백업하지 못했어요. 다시 눌러 주세요'); }
  S.lastBackup = today(); await save(); if (sheet.open) sheet.close(); render(); toast('백업 파일을 만들었어요');
}
async function restore(file) {
  const before = S;
  clearTimeout(draftTimer); draftTimer = 0;
  try {
    const j = JSON.parse(await file.text());
    if (j.app !== 'olla' || !j.state || typeof j.state !== 'object') throw Error('format');
    const n = normalize(j.state), ph = j.photos || {};
    if (!confirm(`지금 기록을 모두 지우고 백업으로 바꿀까요?\n운동 ${n.workouts.length}, 식사 ${n.meals.length}, 가계부 ${n.tx.length}건, 사진 ${n.shots.length + n.meals.filter(m => m.photo).length}장`)) return;
    S = n;
    await write(s => { s.clear(); s.put(S, 'state'); for (const b of [...S.body, ...pics()]) { const d = Object.hasOwn(ph, b.photo) && ph[b.photo]; if (typeof d === 'string' && /^data:image\/(jpeg|png|webp);base64,/.test(d)) s.put(d, 'photo:' + b.photo); } });
    thumbs.clear(); cut.picks = []; sheet.close(); render(); toast('백업을 불러왔어요');
  } catch (e) { S = before; console.error(e); toast('모아미 백업 파일이 아니거나 읽지 못했어요'); }
}

const ACT = {
  take: async id => {
    const p = S.pills.find(x => x.id === id), t = p && tookToday(p), before = S.took; if (!p) return;
    S.took = t ? before.filter(x => x !== t) : [...before, { id: uid(), date: today(), pill: p.id, name: p.name, items: p.items }];
    render();
    try { await save(); } catch (e) { S.took = before; render(); throw e; }
  },
  tab: id => { tab = id; render(); scrollTo(0, 0); },
  day: id => { sel = id; render(); },
  month: () => { tab = 'month'; cal = sel.slice(0, 7); render(); scrollTo(0, 0); },
  open: id => { sel = id; tab = 'home'; render(); scrollTo(0, 0); },
  cal: id => { const d = parse(cal + '-01'); d.setMonth(d.getMonth() + +id); cal = iso(d).slice(0, 7); render(); },
  // id is a week start (YYYY-MM-DD) or a month (YYYY-MM); one photo per day first, then extras.
  cut: id => {
    const inR = recent(pics().filter(x => id.length > 7 ? x.date >= id && x.date <= shift(id, 6) : x.date.startsWith(id)));
    if (!pics().length) return toast('사진을 먼저 올려 주세요');
    const one = inR.filter(x => coverOf(x.date) === x), all = [...one, ...inR.filter(x => !one.includes(x))].slice(0, 4);
    cut.picks = all.sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time)).map(x => x.id);
    cut.title = id.length > 7 ? '이번 주도 나 챙김' : `${+id.slice(5)}월의 나`;
    tab = 'cut'; render(); scrollTo(0, 0);
  },
  mealcut: () => {
    const st = weekStart(today());
    cut.picks = recent(S.meals.filter(m => m.photo && m.date >= st && m.date <= today())).slice(0, 4).reverse().map(m => m.id);
    cut.title = '이번 주 나의 밥상'; tab = 'cut'; render(); scrollTo(0, 0);
  },
  color: id => { cut.color = id; render(); },
  style: id => { cut.style = id; render(); },
  flag: id => { cut[id] = !cut[id]; render(); },
  sendcut: () => send(ready),
  wk: id => { wk = id; render(); },
  metric: id => { metric = id; render(); },
  money: id => { money = id; render(); },
  mon: id => { const d = parse(mon + '-01'); d.setMonth(d.getMonth() + +id); mon = iso(d).slice(0, 7); render(); },
  async pay(id) {
    const f = S.fixed.find(x => x.id === id), paid = t => t.fixId === id && t.date.startsWith(mon), before = S.tx;
    const last = new Date(+mon.slice(0, 4), +mon.slice(5), 0).getDate();
    S.tx = before.some(paid) ? before.filter(t => !paid(t)) : [...before, { id: uid(), date: `${mon}-${pad(Math.min(f.day, last))}`, kind: 'out', amt: f.amt, cat: f.cat, memo: f.name, fixId: id }];
    try { await save(); } catch { S.tx = before; } render();
  },
  export: backup
};
document.addEventListener('click', e => { const b = e.target.closest('[data-act]'); if (b) (ACT[b.dataset.act] || FORM[b.dataset.act])(b.dataset.id); });
document.addEventListener('change', e => { if ('shot' in e.target.dataset && e.target.files[0]) { addShots([...e.target.files].slice(0, 10), sel); e.target.value = ''; }
  if ('mealshot' in e.target.dataset && e.target.files[0]) { const file = e.target.files[0]; e.target.value = ''; FORM.meal(null, { slot: e.target.dataset.mealshot, file }); } });
let titleTimer;
document.addEventListener('input', e => { if (e.target.id === 'cuttitle') { cut.title = e.target.value; ready = null; clearTimeout(titleTimer); titleTimer = setTimeout(refreshCut, 200); } });
document.addEventListener('visibilitychange', () => {
  if (document.hidden && draftTimer) flushDraft();
  if (!document.hidden && loaded) get('state').catch(console.error); // wakes a sleeping connection early
  if (document.hidden || known === today()) return;
  if (sel === known) sel = today();
  if (mon === known.slice(0, 7)) mon = today().slice(0, 7);
  known = today(); if (loaded) render();
});
(async () => {
  try { const s = await get('state'); if (s) S = normalize(s); loaded = true; render(); }
  catch (e) { console.error(e); $('#app').innerHTML = '<h1>저장소를 열지 못했어요</h1><p>앱을 완전히 닫았다 다시 열어 주세요. 사파리 개인정보 보호 모드라면 꺼 주세요.</p>'; return; }
  navigator.storage?.persist?.().catch(() => {});
  if (location.protocol === 'https:') navigator.serviceWorker?.register('sw.js').catch(console.error);
})();
