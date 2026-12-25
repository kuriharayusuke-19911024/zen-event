// 共通設定と道具（申込ページ・管理画面の両方で使う）

// ★GASを公開したら、ウェブアプリのURLをここに入れる
const GAS_URL = 'https://script.google.com/macros/s/AKfycbxalMQ3e3WjAs4gr7FEGMRYArwlmq0071HNlCXQdj2FM-u8KJkER1SzR4KbJvNk4L1M/exec';

const PAY_LABEL = { square: 'クレジットカード等（Square）', cash: '現金', card: 'カード決済', qr: 'QRコード決済', bank: '銀行振込', free: '招待（無料）' };
const PAY_NOTE = {
  square: 'お申込み後すぐに、お支払い用のURLをお送りします（クレジットカード・Apple Payなど）',
  cash: 'Zen店頭（事前）または当日受付でお支払い',
  card: 'Zen店頭（事前）または当日受付でカード決済',
  qr: 'Zen店頭（事前）または当日受付でQRコード決済（PayPayなど）',
  bank: '事前にお振込み（振込先はメールでご案内。振込名義はお申込みのお名前で）'
};
const CATS = ['未分類', '一般', 'Zen関係者', '石川先生関係', '出版社関係', '生産者関係'];
const MAKERS = ['美吉野醸造', 'ミヅホ酢', 'マルト醤油'];
// 申込フォームの選択肢（gas/Code.gs の AGES / MEMBERS / SOURCES / PREFS と同じ内容にする）
const AGES = ['10代', '20代', '30代', '40代', '50代', '60代', '70代以上'];
const MEMBERS = ['会員', '非会員', 'わからない'];
const SOURCES = ['Zen店頭', 'Instagram', 'X', '出版社', '生産者から', '知人の紹介', 'その他'];
const PREFS = ['北海道', '青森県', '岩手県', '宮城県', '秋田県', '山形県', '福島県',
  '茨城県', '栃木県', '群馬県', '埼玉県', '千葉県', '東京都', '神奈川県',
  '新潟県', '富山県', '石川県', '福井県', '山梨県', '長野県', '岐阜県', '静岡県', '愛知県',
  '三重県', '滋賀県', '京都府', '大阪府', '兵庫県', '奈良県', '和歌山県',
  '鳥取県', '島根県', '岡山県', '広島県', '山口県',
  '徳島県', '香川県', '愛媛県', '高知県',
  '福岡県', '佐賀県', '長崎県', '熊本県', '大分県', '宮崎県', '鹿児島県', '沖縄県', '海外・その他'];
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
  if (ev.end) t.push(ev.end + '終演予定');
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

// 料金区分
function priceOf(t, type) { return type === 'door' ? t.door : t.pre; }
function calcCounts(tiers, counts, type) {
  const r = { seats: 0, amount: 0, adult: 0, teen: 0, child: 0, lines: [] };
  (tiers || []).forEach(t => {
    const n = Number((counts || {})[t.key]) || 0;
    if (!n) return;
    const p = priceOf(t, type);
    r.seats += n; r.amount += n * p; r[t.kind] = (r[t.kind] || 0) + n;
    r.lines.push({ key: t.key, label: t.label, n, price: p });
  });
  return r;
}
function countsText(tiers, counts, type) {
  const c = calcCounts(tiers, counts, type);
  return c.lines.map(l => `${l.label} ${l.n}名`).join('・') + `（計${c.seats}名）`;
}
function ageRuleError(ev, c, teenOk) {
  if (!ev.requireAdult) return '';
  if (c.child && !c.adult) return '小学生以下のお客様は、18歳以上の保護者または責任者の同伴が必要です。';
  if (c.teen && !c.adult && !teenOk) return '中高生のみでご参加の場合は、「保護者の了承を得ています」にチェックしてください。';
  return '';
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
  const group = t.count !== '' && t.count !== undefined && t.count !== null;
  const full = group ? t.used_count >= t.count : !!t.used_at;
  return `<div class="ticket${full ? ' used' : ''}">
    <div class="tk-head"><span>入場用QRコード</span><span>${group ? `計${t.count}名様` : `${t.seat_no}席目／全${opt.seats || '?'}席`}</span></div>
    <div class="tk-title">${esc(ev.title)}</div>
    <div class="tk-date">${esc(fmtDateTime(ev))}${ev.venue ? '<br>' + esc(ev.venue) : ''}</div>
    <div class="tk-holder">${holder}${group && opt.breakdown ? `<div class="note">${esc(opt.breakdown)}</div>` : ''}</div>
    <div class="tk-qr">${qrSvg(url, 180)}</div>
    <div class="tk-id">${esc(t.ticket_id)}</div>
    ${opt.unpaid ? `<div class="tk-unpaid">お支払い前：${esc(opt.unpaid)}</div>` : ''}
    ${t.used_at ? (full ? `<div class="tk-used">${group ? `入場済み ${t.used_count}名` : '入場済み'} ${esc(fmtStamp(t.used_at))}</div>` : `<div class="tk-unpaid">入場 ${t.used_count}／${t.count}名（${esc(fmtStamp(t.used_at))}〜）</div>`) : ''}
    ${opt.share ? `<div class="tk-btns">
      <button type="button" class="btn sub" data-copy="${esc(url)}">リンクをコピー</button>
      <button type="button" class="btn sub" data-copy="${esc(fmtDateTime(ev) + '「' + ev.title + '」の入場用QRコードです。当日この画面のQRコードを受付でお見せください。\n' + url)}">共有文をコピー</button>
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
