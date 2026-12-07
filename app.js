// 画面の動き：ページの切りかえ・入力・検査の表示・送信
import { PAGES, FORM_ACTION } from './questions.js';
import { validatePage, buildPayload } from './logic.js';

const STORE = 'zero-apply-v1';
const DONE_MSG = 'お申し込みありがとうございます。内容を確認して、Instagram の DM でご連絡します。';
const SEND_ERR = '送信できませんでした。通信の状態を確かめて、もう一度押してください。';
const DRY = new URLSearchParams(location.search).has('dry'); // 確認用：送らずに完了画面まで進む

const sheet = document.getElementById('sheet');
const progress = document.getElementById('progress');

let state = load();
let sending = false;

function load() {
  try {
    const s = JSON.parse(sessionStorage.getItem(STORE));
    if (s && typeof s.page === 'number' && s.answers) return s;
  } catch (e) { /* 読めなければ最初から */ }
  return { page: 0, answers: {} };
}
function save() {
  try { sessionStorage.setItem(STORE, JSON.stringify(state)); } catch (e) { /* 保存できなくても続ける */ }
}

// 小さな DOM づくり（文字は textContent で入れる）
function h(tag, attrs = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === false || v == null) continue;
    if (k === 'class') el.className = v;
    else if (k === 'text') el.textContent = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const kid of kids.flat()) if (kid != null) el.append(kid);
  return el;
}

// ---------- 1ページ目（説明） ----------
function renderIntro(page) {
  const m = page.title.match(/^【(.+?)】\s*(.*)$/);
  const intro = h('div', { class: 'intro' });
  let list = null;
  for (const raw of page.intro.split('\n')) {
    const line = raw.trim();
    if (!line) { list = null; continue; }
    const head = line.match(/^【(.+)】$/);
    if (head) { list = null; intro.append(h('h3', { text: head[1] })); continue; }
    if (line.startsWith('・')) {
      if (!list) { list = h('ul'); intro.append(list); }
      list.append(h('li', { text: line.slice(1) }));
      continue;
    }
    list = null;
    intro.append(h('p', { class: line.startsWith('※') ? 'note' : null, text: line }));
  }
  return [
    m ? h('p', { class: 'pill', text: m[1] }) : null,
    h('h1', { class: 'title', text: m ? m[2] : page.title }),
    intro,
    h('div', { class: 'actions' },
      h('button', { class: 'btn', type: 'button', onclick: () => go(1), text: '申し込みを始める' })),
  ];
}

// ---------- 質問 ----------
function setAnswer(q, value, box) {
  state.answers[q.entry] = value;
  save();
  if (box.classList.contains('has-err')) showErr(q, box, '');
}
function showErr(q, box, msg) {
  box.classList.toggle('has-err', !!msg);
  box.querySelector('.q__err').textContent = msg;
}
function titleNodes(q) {
  return [h('span', { text: q.title }), q.required ? h('span', { class: 'q__req', 'aria-hidden': 'true', text: '＊' }) : null];
}

function renderQuestion(q) {
  const id = `q-${q.entry}`;
  const errId = `err-${q.entry}`;
  const helpId = `help-${q.entry}`;
  const value = state.answers[q.entry];
  const isAgree = q.type === 'radio' && q.choices.length === 1;
  const isGroup = q.type === 'radio' || q.type === 'check';
  const help = q.help && !isAgree ? h('p', { class: 'q__help', id: helpId, text: q.help }) : null;
  const err = h('p', { class: 'q__err', id: errId, 'aria-live': 'polite' });
  const described = [help ? helpId : null, errId].filter(Boolean).join(' ');

  if (!isGroup) {
    const box = h('div', { class: 'q', 'data-entry': q.entry });
    let ctrl;
    if (q.type === 'list') {
      ctrl = h('select', { class: 'field' + (value ? '' : ' is-empty'), id, 'aria-required': q.required ? 'true' : null, 'aria-describedby': described },
        h('option', { value: '', text: '選択してください' }),
        q.choices.map((c) => h('option', { value: c, text: c, selected: value === c })));
      ctrl.addEventListener('change', () => { ctrl.classList.toggle('is-empty', !ctrl.value); setAnswer(q, ctrl.value, box); });
    } else {
      const tag = q.type === 'para' ? 'textarea' : 'input';
      const isUser = /ユーザーネーム/.test(q.title);
      ctrl = h(tag, {
        class: 'field', id, type: tag === 'input' ? 'text' : null,
        'aria-required': q.required ? 'true' : null, 'aria-describedby': described,
        autocomplete: 'off', autocapitalize: isUser ? 'off' : null, spellcheck: isUser ? 'false' : null,
        rows: tag === 'textarea' ? 4 : null,
      });
      ctrl.value = value || '';
      ctrl.addEventListener('input', () => setAnswer(q, ctrl.value, box));
    }
    box.append(...[h('label', { class: 'q__title', for: id }, titleNodes(q)), help, ctrl, err].filter(Boolean));
    return box;
  }

  // 丸・チェック・同意
  const box = h('fieldset', { class: 'q', 'data-entry': q.entry, 'aria-describedby': described });
  box.append(h('legend', { class: 'q__title' }, titleNodes(q)));
  if (isAgree) box.append(h('p', { class: 'agree__text', text: q.help }));
  else if (help) box.append(help); // null は入れない（append は null を文字にしてしまう）
  const multi = q.type === 'check';
  const chosen = new Set(Array.isArray(value) ? value : value ? [value] : []);
  const inputs = [];
  const wrap = h('div', { class: 'choices' });
  const syncMax = () => {
    if (!q.max) return;
    const full = inputs.filter((i) => i.checked).length >= q.max;
    for (const i of inputs) i.disabled = full && !i.checked;
  };
  q.choices.forEach((c, n) => {
    const input = h('input', { type: multi ? 'checkbox' : 'radio', name: id, id: `${id}-${n}`, value: c, checked: chosen.has(c) });
    input.addEventListener('change', () => {
      const picked = inputs.filter((i) => i.checked).map((i) => i.value);
      setAnswer(q, multi ? picked : picked[0] || '', box);
      syncMax();
    });
    inputs.push(input);
    wrap.append(h('label', { class: 'choice' + (multi ? '' : ' choice--radio'), for: input.id },
      input, h('span', { class: 'choice__mark', 'aria-hidden': 'true' }), h('span', { class: 'choice__text', text: c })));
  });
  syncMax();
  box.append(wrap, err);
  return box;
}

// ---------- ページ ----------
function render() {
  const i = state.page;
  const page = PAGES[i];
  const last = PAGES.length - 1;
  sheet.replaceChildren();
  progress.hidden = i === 0;
  if (i === 0) {
    sheet.append(...renderIntro(page).filter(Boolean));
    return;
  }
  document.getElementById('progress-fill').style.width = `${(i / last) * 100}%`;
  document.getElementById('progress-title').textContent = page.title;
  document.getElementById('progress-count').textContent = `${i} / ${last}`;

  sheet.append(h('h2', { class: 'section', text: page.title }));
  if (page.intro) sheet.append(h('p', { class: 'section-intro', text: page.intro }));
  for (const q of page.questions) sheet.append(renderQuestion(q));

  const isLast = i === last;
  const btn = h('button', {
    class: 'btn' + (isLast ? ' btn--send' : ''), type: 'button',
    text: isLast ? 'この内容で申し込む' : '次に進む',
  });
  const sendErr = h('p', { class: 'send-err', 'aria-live': 'polite' });
  btn.addEventListener('click', () => (isLast ? send(btn, sendErr) : next()));
  sheet.append(h('div', { class: 'actions' }, btn,
    h('button', { class: 'back', type: 'button', onclick: () => go(i - 1), text: '前のページに戻る' }), sendErr));
}

function scrollToSheet() {
  const top = sheet.getBoundingClientRect().top + window.scrollY - (progress.hidden ? 0 : progress.offsetHeight);
  window.scrollTo({ top: Math.max(0, top - 8) });
}
function go(i) {
  state.page = Math.max(0, Math.min(PAGES.length - 1, i));
  save();
  render();
  scrollToSheet();
  sheet.focus({ preventScroll: true });
}
function checkPage() {
  const page = PAGES[state.page];
  const errs = validatePage(page, state.answers);
  let first = null;
  for (const q of page.questions) {
    const box = sheet.querySelector(`[data-entry="${q.entry}"]`);
    showErr(q, box, errs[q.entry] || '');
    if (errs[q.entry] && !first) first = box;
  }
  if (first) {
    const top = first.getBoundingClientRect().top + window.scrollY - progress.offsetHeight - 16;
    window.scrollTo({ top });
    const f = first.querySelector('input, select, textarea');
    if (f) f.focus({ preventScroll: true });
    return false;
  }
  return true;
}
function next() {
  if (checkPage()) go(state.page + 1);
}

async function send(btn, sendErr) {
  if (sending || !checkPage()) return;
  sending = true;
  btn.disabled = true;
  btn.textContent = '送信しています…';
  sendErr.textContent = '';
  const body = buildPayload(state.answers);
  try {
    if (DRY) window.__lastPayload = body.toString();
    else await fetch(FORM_ACTION, { method: 'POST', mode: 'no-cors', body });
    try { sessionStorage.removeItem(STORE); } catch (e) { /* なにもしない */ }
    renderDone();
  } catch (e) {
    sending = false;
    btn.disabled = false;
    btn.textContent = 'この内容で申し込む';
    sendErr.textContent = SEND_ERR;
  }
}

function renderDone() {
  progress.hidden = true;
  sheet.replaceChildren(h('section', { class: 'done' },
    h('div', { class: 'done__mark', 'aria-hidden': 'true' }),
    h('h2', { text: 'お申し込みを受け付けました' }),
    h('p', { text: DONE_MSG }),
    h('div', { class: 'actions' },
      h('a', { class: 'btn', href: 'https://www.instagram.com/zero_mixvoice/', text: 'Instagram に戻る' }))));
  scrollToSheet();
}

render();
