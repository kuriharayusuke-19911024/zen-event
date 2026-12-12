// 共通設定と道具（申込ページ・管理画面の両方で使う）

// ★GASを公開したら、ウェブアプリのURLをここに入れる
const GAS_URL = 'https://script.google.com/macros/s/AKfycbxalMQ3e3WjAs4gr7FEGMRYArwlmq0071HNlCXQdj2FM-u8KJkER1SzR4KbJvNk4L1M/exec';

const PAY_LABEL = { cash: '現金', card: 'カード決済', qr: 'QRコード決済', bank: '銀行振込', free: '招待（無料）' };
const PAY_NOTE = {
  cash: 'Zen店頭（事前）または当日受付でお支払い',
  card: 'Zen店頭（事前）または当日受付でカード決済',
  qr: 'Zen店頭（事前）または当日受付でQRコード決済（PayPayなど）',
  bank: '事前にお振込み（振込先はメールでご案内。振込名義はお申込みのお名前で）'
};
const CATS = ['未分類', '一般', 'Zen関係者', '石川先生関係', '出版社関係', '生産者関係'];
const MAKERS = ['美吉野醸造', 'ミヅホ酢', 'マルト醤油'];
const WD = ['日', '月', '火', '水', '木', '金', '土'];

// このページの公開URL（#より前）。チケットURLの元になる
function baseUrl(page) {
  const u = location.href.split('#')[0].split('?')[0];
  const dir = u.replace(/[^/]*$/, '');
  return dir + (page || 'index.html');
}

async function api(action, data) {
  if (!GAS_URL) throw new Error('GASのURLがまだ設定されていません（common.js の GAS_URL）');
  const res = await fetch(GAS_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify(Object.assign({ action }, data || {}))
  });
  const j = await res.json();
  if (!j.ok) {
    const e = new Error(j.error || 'エラーが起きました');
    e.auth = j.auth === false;
    throw e;
  }
  return j;
}

function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
function toKata(s) { return String(s || '').replace(/[\u3041-\u3096]/g, c => String.fromCharCode(c.charCodeAt(0) + 0x60)); }
function yen(n) { return Number(n || 0).toLocaleString('ja-JP') + '円'; }
function fmtDate(d) {
  if (!d) return '日程未定';
  const [y, m, dd] = d.split('-').map(Number);
  return `${y}年${m}月${dd}日（${WD[new Date(y, m - 1, dd).getDay()]}）`;
}
function fmtDateShort(d) {
  if (!d) return '未定';
  const [, m, dd] = d.split('-').map(Number);
  return `${m}/${dd}（${WD[new Date(d + 'T00:00:00').getDay()]}）`;
}
function fmtDateTime(ev) {
  const t = [];
  if (ev.open) t.push(ev.open + '開場');
  if (ev.start) t.push(ev.start + '開演');
  return fmtDate(ev.date) + (t.length ? ' ' + t.join(' / ') : '');
}
function fmtStamp(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  return `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}
function pastDeadline(ev) {
  if (!ev.deadline) return false;
  const end = new Date(ev.deadline + 'T00:00:00+09:00');
  end.setDate(end.getDate() + 1);
  return new Date() >= end;
}

// QRコードをSVGで返す
function qrSvg(text, size) {
  const qr = qrcode(0, 'M');
  qr.addData(text);
  qr.make();
  const n = qr.getModuleCount();
  const cell = (size || 180) / (n + 8);
  let d = '';
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) {
    if (qr.isDark(r, c)) d += `M${(c + 4) * cell},${(r + 4) * cell}h${cell}v${cell}h${-cell}z`;
  }
  const s = (n + 8) * cell;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${s} ${s}" width="${size || 180}" height="${size || 180}" role="img" aria-label="QRコード"><rect width="${s}" height="${s}" fill="#fff"/><path d="${d}" fill="#000"/></svg>`;
}

// チケット券面
function ticketHtml(ev, t, opt) {
  opt = opt || {};
  const url = baseUrl('index.html') + '#t-' + t.ticket_id;
  const holder = t.holder ? esc(t.holder) + ' 様' : '同伴者（未定）様';
  return `<div class="ticket${t.used_at ? ' used' : ''}">
    <div class="tk-head"><span>入場チケット</span><span>${t.seat_no}席目／全${opt.seats || '?'}席</span></div>
    <div class="tk-title">${esc(ev.title)}</div>
    <div class="tk-date">${esc(fmtDateTime(ev))}${ev.venue ? '<br>' + esc(ev.venue) : ''}</div>
    <div class="tk-holder">${holder}</div>
    <div class="tk-qr">${qrSvg(url, 180)}</div>
    <div class="tk-id">${esc(t.ticket_id)}</div>
    ${opt.unpaid ? `<div class="tk-unpaid">お支払い前：${esc(opt.unpaid)}</div>` : ''}
    ${t.used_at ? `<div class="tk-used">入場済み ${esc(fmtStamp(t.used_at))}</div>` : ''}
    ${opt.share ? `<div class="tk-btns">
      <button type="button" class="btn sub" data-copy="${esc(url)}">リンクをコピー</button>
      <button type="button" class="btn sub" data-copy="${esc(fmtDateTime(ev) + '「' + ev.title + '」の入場チケットです。当日この画面のQRコードを受付でお見せください。\n' + url)}">共有文をコピー</button>
    </div>` : ''}
  </div>`;
}

document.addEventListener('click', async e => {
  const b = e.target.closest('[data-copy]');
  if (!b) return;
  try {
    await navigator.clipboard.writeText(b.dataset.copy);
    const t = b.textContent;
    b.textContent = 'コピーしました';
    setTimeout(() => { b.textContent = t; }, 1500);
  } catch (err) {
    prompt('コピーしてください', b.dataset.copy);
  }
});

function toast(msg, bad) {
  let el = document.getElementById('toast');
  if (!el) { el = document.createElement('div'); el.id = 'toast'; document.body.appendChild(el); }
  el.textContent = msg;
  el.className = 'show' + (bad ? ' bad' : '');
  clearTimeout(el._t);
  el._t = setTimeout(() => { el.className = ''; }, bad ? 5000 : 2500);
}
