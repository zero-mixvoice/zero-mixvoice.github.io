// 答えの検査と、Google フォームに送る中身づくり（画面の動きとは分けてある。tests/ で確かめる）
import { PAGE_HISTORY } from './questions.js';

export const REQUIRED_MSG = 'この質問は回答必須です';
export const MAX_MSG = '2つまで選んでください';

function isEmpty(v) {
  if (Array.isArray(v)) return v.length === 0;
  return v == null || String(v).trim() === '';
}

// page の必須・数の決まりを見て、まちがいのある質問だけ { entry: 文 } で返す
export function validatePage(page, answers) {
  const errs = {};
  for (const q of page.questions) {
    const v = answers[q.entry];
    if (q.required && isEmpty(v)) {
      errs[q.entry] = REQUIRED_MSG;
    } else if (q.max && Array.isArray(v) && v.length > q.max) {
      errs[q.entry] = MAX_MSG;
    }
  }
  return errs;
}

// answers から Google フォームの formResponse に送る中身を作る
export function buildPayload(answers) {
  const p = new URLSearchParams();
  for (const [entry, v] of Object.entries(answers)) {
    if (Array.isArray(v)) {
      for (const one of v) p.append(`entry.${entry}`, one);
    } else if (!isEmpty(v)) {
      p.append(`entry.${entry}`, String(v).trim());
    }
  }
  p.append('fvv', '1');
  p.append('pageHistory', PAGE_HISTORY);
  return p;
}
