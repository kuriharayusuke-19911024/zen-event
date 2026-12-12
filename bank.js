// 振込明細（ネットバンキングのCSV）の取り込みと、申込との照合
// 明細はブラウザの中だけで読み取り、外へは送らない（送るのは「支払い確認する申込番号」だけ）

const BANK = { table: [], header: [], startRow: 0, cols: { date: -1, name: -1, amount: -1 }, rows: [] };

// ── 文字の正規化（半角カナ→全角、ひらがな→カタカナ、小さい字→大きい字、空白・記号を除く）
function normKana(s) {
  s = String(s || '').normalize('NFKC');
  s = toKata(s);
  s = s.replace(/[ァィゥェォッャュョヮヵヶ]/g, c => ({ ァ: 'ア', ィ: 'イ', ゥ: 'ウ', ェ: 'エ', ォ: 'オ', ッ: 'ツ', ャ: 'ヤ', ュ: 'ユ', ョ: 'ヨ', ヮ: 'ワ', ヵ: 'カ', ヶ: 'ケ' })[c]);
  s = s.replace(/[ヂ]/g, 'ジ').replace(/[ヅ]/g, 'ズ');
  return s.replace(/[\s　ー\-‐－―・.,、。()（）「」]/g, '').toUpperCase();
}
function parseAmount(s) {
  const n = Number(String(s || '').normalize('NFKC').replace(/[,円¥\\\s+]/g, ''));
  return isFinite(n) ? n : 0;
}

// ── CSV読み込み（UTF-8 / Shift_JIS 自動判定、カンマ・タブ区切り）
async function readBankFile(file) {
  const buf = await file.arrayBuffer();
  let text;
  try { text = new TextDecoder('utf-8', { fatal: true }).decode(buf); } catch (e) { text = new TextDecoder('shift_jis').decode(buf); }
  return parseCsv(text.replace(/^﻿/, ''));
}
function parseCsv(text) {
  const first = text.split(/\r?\n/).slice(0, 10).join('\n');
  const delim = (first.match(/\t/g) || []).length > (first.match(/,/g) || []).length ? '\t' : ',';
  const rows = []; let row = [], cell = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c;
    } else if (c === '"') q = true;
    else if (c === delim) { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(cell); rows.push(row); row = []; cell = '';
    } else cell += c;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  return rows.filter(r => r.some(x => String(x).trim() !== ''));
}

// ── 見出し行と列を推測
function guessColumns(table) {
  const KEY = {
    date: /日付|取引日|年月日|勘定日|日時/,
    amount: /入金|預入|預り|預け入|お預|受入/,
    name: /摘要|内容|依頼人|振込人|取引名|お取引|備考|メモ|明細|名義/
  };
  let start = 0, header = [];
  for (let i = 0; i < Math.min(table.length, 15); i++) {
    const r = table[i].map(String);
    if (r.some(x => KEY.amount.test(x) || /金額/.test(x)) && r.some(x => KEY.name.test(x) || KEY.date.test(x))) { start = i + 1; header = r; break; }
  }
  const find = re => header.findIndex(h => re.test(h) && !/出金|引出|払出|お支払/.test(h));
  const cols = { date: find(KEY.date), name: find(KEY.name), amount: find(KEY.amount) };
  if (cols.amount < 0) cols.amount = header.findIndex(h => /金額/.test(h));
  if (!header.length) header = (table[0] || []).map((_, i) => `列${i + 1}`);
  return { start, header, cols };
}

// ── 照合
function appIdKeys(id) { const d = id.replace(/-/g, ''); return [d, d.replace(/^E/, '')]; }
function matchBank(ev) {
  const apps = DB.apps.filter(a => a.event_id === ev.event_id && a.state !== '取消' && a.pay !== 'free');
  const used = new Set();
  const { date, name, amount } = BANK.cols;
  BANK.rows = BANK.table.slice(BANK.startRow).map((r, i) => {
    const amt = amount >= 0 ? parseAmount(r[amount]) : 0;
    const raw = name >= 0 ? String(r[name] || '') : r.join(' ');
    return { i, date: date >= 0 ? String(r[date] || '') : '', raw, amt, norm: normKana(raw) };
  }).filter(x => x.amt > 0);

  for (const row of BANK.rows) {
    let cands = apps.filter(a => appIdKeys(a.id).some(k => k.length >= 6 && row.norm.includes(k)));
    let how = '番号';
    if (!cands.length) {
      cands = apps.filter(a => { const k = normKana(a.kana); return k.length >= 2 && row.norm.includes(k); });
      how = '名前';
    }
    row.appId = ''; row.check = false;
    if (!cands.length) { row.status = '該当なし'; row.cls = 'gray'; continue; }
    const sameAmt = cands.filter(a => Number(a.amount) === row.amt);
    const pick = sameAmt.length === 1 ? sameAmt[0] : cands.length === 1 ? cands[0] : null;
    if (!pick) { row.status = `要確認（同じ名前が${cands.length}件）`; row.cls = 'warn'; continue; }
    row.appId = pick.id;
    if (pick.paid) { row.status = '支払済み（対象外）'; row.cls = 'gray'; continue; }
    if (used.has(pick.id)) { row.status = '要確認（同じ申込に2回目の入金）'; row.cls = 'warn'; continue; }
    if (Number(pick.amount) !== row.amt) { row.status = `要確認（金額が違う：申込 ${yen(pick.amount)}）`; row.cls = 'warn'; continue; }
    row.status = `一致（${how}・金額）`; row.cls = 'ok'; row.check = true; used.add(pick.id);
  }
}

// ── 画面
function openBankImport(ev) {
  const box = document.getElementById('detail');
  box.innerHTML = `<div class="card" style="max-width:1000px">
    <div style="display:flex;justify-content:space-between;align-items:center"><h2 style="margin:0">振込明細を取り込む（${esc(ev.title)}）</h2><button class="btn gray small" id="bkClose">閉じる</button></div>
    <p class="note">ネットバンキングからダウンロードした入出金明細のCSVを選んでください。明細はこの端末の中だけで読み取り、外部には送りません。<br>
    名義（カタカナ）・申込番号と金額で、未払いの申込と自動で照らし合わせます。最後に「支払い確認」を押すまで、何も変わりません。</p>
    <input type="file" id="bkFile" accept=".csv,.txt,text/csv">
    <div id="bkBody"></div></div>`;
  box.classList.remove('hidden');
  box.onclick = e => { if (e.target === box) box.classList.add('hidden'); };
  document.getElementById('bkClose').onclick = () => box.classList.add('hidden');
  document.getElementById('bkFile').onchange = async e => {
    const f = e.target.files[0]; if (!f) return;
    try {
      BANK.table = await readBankFile(f);
      const g = guessColumns(BANK.table);
      BANK.header = g.header; BANK.startRow = g.start; BANK.cols = g.cols;
      renderBank(ev);
    } catch (err) { toast('読み込めませんでした：' + err.message, true); }
  };
}

function renderBank(ev) {
  matchBank(ev);
  const unpaid = DB.apps.filter(a => a.event_id === ev.event_id && a.state !== '取消' && !a.paid && a.pay !== 'free');
  const sel = (k, label) => `<label style="font-size:13px">${label}<br><select data-col="${k}" style="width:auto"><option value="-1">（なし）</option>${BANK.header.map((h, i) => `<option value="${i}"${BANK.cols[k] === i ? ' selected' : ''}>${esc(h || '列' + (i + 1))}</option>`).join('')}</select></label>`;
  const cnt = c => BANK.rows.filter(r => r.cls === c).length;
  document.getElementById('bkBody').innerHTML = `
    <div class="filters" style="margin-top:12px">${sel('date', '日付の列')}${sel('name', '名義・摘要の列')}${sel('amount', '入金額の列')}
      <label style="font-size:13px">見出しの行<br><input type="number" id="bkStart" min="0" value="${BANK.startRow}" style="width:70px"></label></div>
    <p><span class="tag ok">一致 ${cnt('ok')}件</span><span class="tag warn">要確認 ${cnt('warn')}件</span><span class="tag gray">該当なし・対象外 ${cnt('gray')}件</span>　未払いの申込：${unpaid.length}件</p>
    <div class="tablewrap"><table class="list">
      <tr><th>✓</th><th>日付</th><th>明細の名義・摘要</th><th>入金額</th><th>照合結果</th><th>どの申込の支払いか</th></tr>
      ${BANK.rows.map((r, k) => `<tr>
        <td><input type="checkbox" data-bk-check="${k}"${r.check ? ' checked' : ''}${r.cls === 'gray' && r.appId ? ' disabled' : ''}></td>
        <td>${esc(r.date)}</td><td>${esc(r.raw)}</td><td>${yen(r.amt)}</td>
        <td><span class="tag ${r.cls}">${esc(r.status)}</span></td>
        <td><select data-bk-app="${k}"><option value="">選ばない</option>${unpaid.map(a => `<option value="${a.id}"${r.appId === a.id ? ' selected' : ''}>${esc(a.id)} ${esc(a.name)}（${esc(toKata(a.kana))}）${yen(a.amount)}</option>`).join('')}
          ${r.appId && !unpaid.find(a => a.id === r.appId) ? `<option value="${r.appId}" selected disabled>${esc(r.appId)}（支払済み）</option>` : ''}</select></td></tr>`).join('') || '<tr><td colspan="6" class="note">入金の行が見つかりません。列の選び方を確認してください。</td></tr>'}
    </table></div>
    <div class="chips" style="margin-top:10px"><label><input type="checkbox" id="bkMail" checked>お支払い確認メールを送る（領収書希望の方はPDF付き）</label></div>
    <div id="bkMsg"></div>
    <button class="btn ok big" id="bkGo">チェックした申込を支払い確認する</button>`;
  document.querySelectorAll('[data-col]').forEach(s => s.onchange = () => { BANK.cols[s.dataset.col] = Number(s.value); renderBank(ev); });
  document.getElementById('bkStart').onchange = e => { BANK.startRow = Math.max(0, Number(e.target.value) || 0); renderBank(ev); };
  document.querySelectorAll('[data-bk-app]').forEach(s => s.onchange = () => {
    const r = BANK.rows[s.dataset.bkApp]; r.appId = s.value;
    document.querySelector(`[data-bk-check="${s.dataset.bkApp}"]`).checked = !!s.value;
  });
  document.getElementById('bkGo').onclick = () => bankConfirm(ev);
}

async function bankConfirm(ev) {
  const ids = [];
  document.querySelectorAll('[data-bk-check]').forEach(c => {
    if (!c.checked || c.disabled) return;
    const id = document.querySelector(`[data-bk-app="${c.dataset.bkCheck}"]`).value;
    if (id && !ids.includes(id)) ids.push(id);
  });
  const msg = document.getElementById('bkMsg');
  if (!ids.length) { msg.innerHTML = '<div class="alert bad">支払い確認する申込が選ばれていません</div>'; return; }
  const sendMail = document.getElementById('bkMail').checked;
  if (!confirm(`${ids.length}件を「支払い済み（銀行振込）」にします。${sendMail ? 'お支払い確認メールも送ります。' : ''}\nよろしいですか？`)) return;
  const btn = document.getElementById('bkGo'); btn.disabled = true;
  const done = [], fail = [];
  for (let i = 0; i < ids.length; i += 10) {
    msg.innerHTML = `<div class="alert info">処理中… ${i}/${ids.length}件</div>`;
    try {
      const r = await adm('confirmPayMany', { ids: ids.slice(i, i + 10), pay: 'bank', by: '振込明細', sendMail });
      r.results.forEach(x => (x.ok ? done : fail).push(x));
    } catch (e) { ids.slice(i, i + 10).forEach(id => fail.push({ id, error: e.message })); }
  }
  await reload();
  const mailNg = done.filter(x => x.mailed && x.mailed !== 'OK');
  openBankImport(ev);
  document.getElementById('bkBody').innerHTML = `<div class="alert ok">${done.length}件を支払い済みにしました。</div>` +
    (mailNg.length ? `<div class="alert warn">メールを送れなかった申込：${mailNg.map(x => esc(x.id)).join('、')}</div>` : '') +
    (fail.length ? `<div class="alert bad">できなかった申込：${fail.map(x => esc(x.id) + '（' + esc(x.error) + '）').join('、')}</div>` : '') +
    '<p class="note">続けて別の明細を取り込む場合は、ファイルを選び直してください。</p>';
}
