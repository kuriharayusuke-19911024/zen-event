/**
 * 農と発酵 Zen イベント申込・受付 ― GAS（スプレッドシートに紐づけて使う）
 *
 * 使い方（くわしくは SETUP.md）
 *  1. スプレッドシートの「拡張機能 → Apps Script」にこのファイルを丸ごと貼る
 *  2. 関数「初期設定」を1回実行する（シート作成・管理パスワード発行）
 *  3. 「デプロイ → 新しいデプロイ → ウェブアプリ」
 *     次のユーザーとして実行：自分／アクセスできるユーザー：全員
 *
 * 管理パスワードは「プロジェクトの設定 → スクリプト プロパティ」の ADMIN_PASS。
 *
 * Square（カード決済）を使うとき
 *  ・関数「Square連携の準備」を1回実行して、許可を出す（5分ごとの支払い確認が動き出す）
 *  ・管理画面「会の設定」→「Square連携」に、Squareのアクセストークンを入れて保存
 *  ・カード情報・お金のやり取り・返金はすべてSquare側。このアプリは
 *    「支払いURLを作ってもらう」「支払われたかを確認する」だけ。
 */

// ───────── 定数 ─────────
var SHEETS = {
  events: ['event_id', 'is_main', 'status', 'title', 'date', 'start', 'open', 'deadline', 'venue', 'fee', 'cap', 'max_seats',
    'pays', 'cashNote', 'bank', 'qLabel', 'url', 'msg', 'tags',
    'mailFrom', 'mailSubj', 'mailBody', 'paidSubj', 'paidBody',
    'issuer', 'issuerAddr', 'invoiceNo', 'memberOn', 'memberText', 'memberURL', 'created_at', 'replyTo', 'bccTo',
    'tiers', 'requireAdult', 'contact', 'signature', 'faq', 'remindDays', 'remindSubj', 'remindBody', 'holdHours', 'end', 'notice'],
  applications: ['id', 'event_id', 'token', 'state', 'created_at', 'via', 'name', 'kana', 'zip', 'addr', 'tel', 'mail',
    'gender', 'age', 'seats', 'comps', 'member', 'join', 'source', 'sourceOther', 'question',
    'pay', 'amount', 'paid', 'paid_at', 'paid_by', 'receipt_needed', 'receipt_to', 'receipt_note', 'receipt_no', 'receipt_issued_at',
    'cat', 'maker', 'note', 'cancelled_at',
    'counts', 'price_type', 'teen_ok', 'sq_link_id', 'sq_order_id', 'sq_url', 'sq_err', 'reminded_at',
    'prefecture'],   // ※列は必ず末尾に足す（既存の順番を変えない）
  tickets: ['ticket_id', 'application_id', 'event_id', 'seat_no', 'holder', 'used_at', 'state', 'count', 'used_count'],
  mails: ['sent_at', 'application_id', 'event_id', 'kind', 'to', 'subject', 'body', 'receipt_no', 'result']
};

var PAY_LABEL = { square: 'クレジットカード等（Square）', cash: '現金', card: 'カード決済', qr: 'QRコード決済', bank: '銀行振込', free: '招待（無料）' };
var CATS = ['未分類', '一般', 'Zen関係者', '石川先生関係', '出版社関係', '生産者関係'];
var STATUSES = ['準備中', '受付中', '受付終了'];
var VIAS = ['当日受付', '電話', '店頭', 'メール', 'LINE・SNS', 'その他'];
// 申込フォームの選択肢（common.js と同じ内容にする）
var AGES = ['10代', '20代', '30代', '40代', '50代', '60代', '70代以上'];
var MEMBERS = ['会員', '非会員', 'わからない'];
var SOURCES = ['Zen店頭', 'Instagram', 'X', '出版社', '生産者から', '知人の紹介', 'その他'];
var PREFS = ['北海道', '青森県', '岩手県', '宮城県', '秋田県', '山形県', '福島県',
  '茨城県', '栃木県', '群馬県', '埼玉県', '千葉県', '東京都', '神奈川県',
  '新潟県', '富山県', '石川県', '福井県', '山梨県', '長野県', '岐阜県', '静岡県', '愛知県',
  '三重県', '滋賀県', '京都府', '大阪府', '兵庫県', '奈良県', '和歌山県',
  '鳥取県', '島根県', '岡山県', '広島県', '山口県',
  '徳島県', '香川県', '愛媛県', '高知県',
  '福岡県', '佐賀県', '長崎県', '熊本県', '大分県', '宮崎県', '鹿児島県', '沖縄県', '海外・その他'];
var BOOL_COLS = { is_main: 1, memberOn: 1, paid: 1, receipt_needed: 1, requireAdult: 1, teen_ok: 1 };
var NUM_COLS = { fee: 1, cap: 1, max_seats: 1, seats: 1, amount: 1, seat_no: 1, remindDays: 1, holdHours: 1, count: 1, used_count: 1 };
var JSON_COLS = { pays: 1, comps: 1, source: 1, tiers: 1, counts: 2 };   // 2 = オブジェクト

var SHOP = {
  name: '農と発酵 Zen',
  addr: '〒630-8115 奈良市大宮町七丁目2番地15号 ブランドール佐保川101 ／ TEL 0742-93-6611',
  invoiceNo: 'T2810848777275',
  email: 'noutohakkouzen@gmail.com'   // お客さまの返信先・控え（BCC）の送り先の初期値
};

// 料金区分。kind: adult（大人）／teen（中高生）／child（小学生以下）。pre＝前売、door＝当日
var DEFAULT_TIERS = [
  { key: 'adult', label: '18歳以上', pre: 2000, door: 2500, kind: 'adult' },
  { key: 'teen', label: '中学生以上・18歳未満', pre: 1000, door: 1250, kind: 'teen' },
  { key: 'elem', label: '小学生', pre: 0, door: 0, kind: 'child' },
  { key: 'pre', label: '未就学児', pre: 0, door: 0, kind: 'child' }
];
var DEFAULT_CONTACT = 'もやしもんイベント運営事務局\n農と発酵Zen\n奈良県奈良市大宮町七丁目2-15\nブランドール佐保川101号室\n\nメールアドレス：noutohakkouzen@gmail.com\n当日緊急連絡先：090-7489-2067（代表 藤井善徳）\n\nお問い合わせの際は、代表者様のお名前と受付番号をお知らせください。';

var DEFAULT_EVENT = {
  is_main: false, status: '準備中', title: '新しい会（タイトル未定）', date: '', start: '19:00', open: '', deadline: '',
  venue: '', fee: 2000, cap: 350, max_seats: 10, pays: ['square'],
  tiers: DEFAULT_TIERS, requireAdult: true, contact: '', signature: '', faq: '',
  remindDays: 0,
  remindSubj: '【明日開催】{会名} のご案内',
  remindBody: '{氏名} 様\n\n「{会名}」へのお申込みありがとうございます。開催が近づきましたのでご案内します。\n\n■受付番号 {申込番号}\n■日時 {日時}\n■会場 {会場}\n■ご参加 {内訳}\n\n▼入場用QRコード（当日、受付でお見せください）\n{チケット}',
  holdHours: 0,
  cashNote: 'Zen店頭（事前）または当日の受付でお支払いください。',
  bank: '', qLabel: '登壇者に聞きたいこと', url: '', msg: '', tags: '',
  mailFrom: '農と発酵 Zen',
  mailSubj: '【お申込み受付】{会名}',
  mailBody: '{氏名} 様\n\nこのたびは「{会名}」にお申込みいただき、ありがとうございます。\n以下の内容で受け付けました。\n\n■受付番号 {申込番号}\n■日時 {日時}\n■会場 {会場}\n■ご参加 {内訳}\n■参加費 合計 {金額}\n■お支払い方法 {支払方法}\n\n{支払案内}\n\n▼入場用QRコード\n{チケット}\n\n▼お申込み内容の確認（QRコードの再表示・メールの再送）\n{マイページ}\n\nお支払い後のキャンセル・返金はできませんので、ご了承ください。',
  paidSubj: '【参加確定】{会名} 入場用QRコードのお知らせ',
  paidBody: '{氏名} 様\n\n「{会名}」の参加費 {金額} のお支払いを確認しました。ありがとうございます。\nご参加が確定しました。\n\n■受付番号 {申込番号}\n■日時 {日時}\n■会場 {会場}\n■ご参加 {内訳}\n\n▼入場用QRコード（ご家族・グループで1つです。当日、受付でお見せください）\n{チケット}\n\n▼お申込み内容の確認（QRコードの再表示・メールの再送）\n{マイページ}',
  issuer: SHOP.name, issuerAddr: SHOP.addr, invoiceNo: SHOP.invoiceNo,
  memberOn: true,
  memberText: 'Zenの会員になると、イベントの先行案内やお店のお知らせをお届けします。',
  memberURL: '',
  replyTo: '', bccTo: ''   // 空欄なら SHOP.email。控えを止めるときは「なし」
};

// ───────── 入口 ─────────
function doGet(e) {
  return out_({ ok: true, app: 'zen-event', time: new Date().toISOString() });
}

function doPost(e) {
  var req;
  try {
    req = JSON.parse((e && e.postData && e.postData.contents) || '{}');
  } catch (err) {
    return out_({ ok: false, error: '送信データを読めませんでした' });
  }
  try {
    ensureHeaders_();
    var fn = PUBLIC_[req.action];
    if (!fn) {
      fn = ADMIN_[req.action];
      if (!fn) return out_({ ok: false, error: '不明な操作です: ' + req.action });
      if (!checkPass_(req.pass)) return out_({ ok: false, error: 'パスワードが違います', auth: false });
    }
    return out_(fn(req));
  } catch (err) {
    return out_({ ok: false, error: String(err && err.message || err) });
  }
}

function out_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

function checkPass_(pass) {
  var p = PropertiesService.getScriptProperties().getProperty('ADMIN_PASS');
  return !!p && !!pass && String(pass) === p;
}

/** 初回に1回だけ実行：シートを作り、管理パスワードを発行してログに出す */
function 初期設定() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  Object.keys(SHEETS).forEach(function (name) {
    var sh = ss.getSheetByName(name) || ss.insertSheet(name);
    var head = SHEETS[name];
    var cur = sh.getLastColumn() ? sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0] : [];
    head.forEach(function (h) {
      if (cur.indexOf(h) < 0) { cur.push(h); }
    });
    sh.getRange(1, 1, 1, cur.length).setValues([cur]).setFontWeight('bold');
    sh.setFrozenRows(1);
    sh.getRange(1, 1, sh.getMaxRows(), cur.length).setNumberFormat('@');
  });
  var sheet1 = ss.getSheetByName('シート1') || ss.getSheetByName('Sheet1');
  if (sheet1 && ss.getSheets().length > 1 && sheet1.getLastRow() === 0) ss.deleteSheet(sheet1);

  var props = PropertiesService.getScriptProperties();
  var pass = props.getProperty('ADMIN_PASS');
  if (!pass) {
    pass = randStr_(8, 'abcdefghjkmnpqrstuvwxyz23456789');
    props.setProperty('ADMIN_PASS', pass);
  }
  if (!readAll_('events').length) {
    var ev = mergeEvent_({}, {
      title: '石川雅之先生 × 奈良の伝統生産者 トークショー', date: '2027-03-21', start: '19:00',
      qLabel: '石川先生に聞きたいこと', is_main: true
    });
    ev.event_id = 'E001';
    ev.created_at = nowIso_();
    appendRow_('events', ev);
  }
  Logger.log('準備ができました。管理パスワード： ' + pass);
  return pass;
}

// ───────── シート読み書き ─────────
/** 列が増えたときに、見出し行へ自動で追加する（初期設定をやり直さなくてよいように） */
function ensureHeaders_() {
  var cache = CacheService.getScriptCache();
  var ver = Object.keys(SHEETS).map(function (k) { return SHEETS[k].length; }).join('.');
  if (cache.get('hdr') === ver) return;
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  Object.keys(SHEETS).forEach(function (name) {
    var sh = ss.getSheetByName(name);
    if (!sh) return;
    var cur = header_(sh);
    var add = SHEETS[name].filter(function (h) { return cur.indexOf(h) < 0; });
    if (add.length) sh.getRange(1, cur.length + 1, 1, add.length).setValues([add]).setFontWeight('bold');
  });
  cache.put('hdr', ver, 21600);
}

function sheet_(name) {
  var sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(name);
  if (!sh) throw new Error('シート「' + name + '」がありません。関数「初期設定」を実行してください');
  return sh;
}

function header_(sh) {
  return sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map(String);
}

var DATE_COLS = { date: 1, deadline: 1 };
var TIME_COLS = { start: 1, open: 1, end: 1 };
function decode_(k, v) {
  if (Object.prototype.toString.call(v) === '[object Date]') {
    // シートを手で編集して日付・時刻に変わってしまった場合の救済
    if (DATE_COLS[k]) return Utilities.formatDate(v, 'Asia/Tokyo', 'yyyy-MM-dd');
    if (TIME_COLS[k]) return Utilities.formatDate(v, 'Asia/Tokyo', 'HH:mm');
    return v.toISOString();
  }
  if (k === 'requireAdult' && (v === '' || v === null)) return true;   // 列を足す前の会は「同伴必須」
  if (BOOL_COLS[k]) return v === true || String(v).toUpperCase() === 'TRUE';
  if (NUM_COLS[k]) return v === '' || v === null ? '' : Number(v);
  if (JSON_COLS[k]) { var empty = JSON_COLS[k] === 2 ? {} : []; try { return v ? JSON.parse(v) : empty; } catch (e) { return empty; } }
  return v === null || v === undefined ? '' : String(v);
}

function encode_(k, v) {
  if (BOOL_COLS[k]) return v ? 'TRUE' : 'FALSE';
  if (JSON_COLS[k]) return JSON.stringify(v || (JSON_COLS[k] === 2 ? {} : []));
  if (v === null || v === undefined) return '';
  return String(v);
}

function readAll_(name) {
  var sh = sheet_(name);
  var last = sh.getLastRow();
  if (last < 2) return [];
  var head = header_(sh);
  var vals = sh.getRange(2, 1, last - 1, head.length).getValues();
  return vals.map(function (row, i) {
    var o = { _row: i + 2 };
    head.forEach(function (h, j) { o[h] = decode_(h, row[j]); });
    if (name === 'applications' && o.prefecture === undefined) o.prefecture = '';   // 列を足す前のシート
    return o;
  });
}

function appendRow_(name, obj) {
  var sh = sheet_(name);
  var head = header_(sh);
  // 書式を「書式なしテキスト」にしてから書く（日付・電話番号・先頭が=の文字の自動変換を防ぐ）
  var r = sh.getLastRow() + 1;
  sh.getRange(r, 1, 1, head.length).setNumberFormat('@')
    .setValues([head.map(function (h) { return encode_(h, obj[h]); })]);
}

function updateRow_(name, obj) {
  var sh = sheet_(name);
  var head = header_(sh);
  sh.getRange(obj._row, 1, 1, head.length).setValues([head.map(function (h) { return encode_(h, obj[h]); })]);
}

function deleteRows_(name, pred) {
  var sh = sheet_(name);
  var rows = readAll_(name).filter(pred).map(function (o) { return o._row; }).sort(function (a, b) { return b - a; });
  rows.forEach(function (r) { sh.deleteRow(r); });
}

function withLock_(fn) {
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try { return fn(); } finally { lock.releaseLock(); }
}

// ───────── 共通 ─────────
function nowIso_() { return new Date().toISOString(); }

function randStr_(n, chars) {
  chars = chars || 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  var s = '';
  for (var i = 0; i < n; i++) s += chars.charAt(Math.floor(Math.random() * chars.length));
  return s;
}

function str_(v, max) { return String(v === undefined || v === null ? '' : v).trim().slice(0, max || 500); }

function findEvent_(id) {
  var ev = readAll_('events').filter(function (e) { return e.event_id === id; })[0];
  if (!ev) throw new Error('会が見つかりません');
  return ev;
}

function findApp_(id) {
  var a = readAll_('applications').filter(function (x) { return x.id === id; })[0];
  if (!a) throw new Error('申込が見つかりません');
  return a;
}

function activeApps_(eventId) {
  return readAll_('applications').filter(function (a) { return a.event_id === eventId && a.state !== '取消'; });
}

function usedSeats_(eventId) {
  return activeApps_(eventId).reduce(function (s, a) { return s + (Number(a.seats) || 0); }, 0);
}

function mergeEvent_(base, src) {
  var ev = {};
  SHEETS.events.forEach(function (k) {
    ev[k] = src[k] !== undefined ? src[k] : (base[k] !== undefined ? base[k] : DEFAULT_EVENT[k]);
  });
  ev.fee = Math.max(0, Math.floor(Number(ev.fee) || 0));
  ev.cap = Math.max(0, Math.floor(Number(ev.cap) || 0));
  ev.max_seats = Math.min(30, Math.max(1, Math.floor(Number(ev.max_seats) || 10)));
  ev.pays = (ev.pays || []).filter(function (p) { return PAY_LABEL[p] && p !== 'free'; });
  ev.tiers = normTiers_(ev.tiers);
  ev.requireAdult = ev.requireAdult === '' || ev.requireAdult === undefined ? true : !!ev.requireAdult;
  ev.remindDays = Math.min(14, Math.max(0, Math.floor(Number(ev.remindDays) || 0)));
  ev.holdHours = Math.min(720, Math.max(0, Math.floor(Number(ev.holdHours) || 0)));
  if (STATUSES.indexOf(ev.status) < 0) ev.status = '準備中';
  ev.is_main = !!ev.is_main;
  ev.memberOn = !!ev.memberOn;
  return ev;
}

var PUBLIC_EVENT_KEYS = ['event_id', 'is_main', 'status', 'title', 'date', 'start', 'open', 'deadline', 'venue', 'fee', 'cap', 'max_seats',
  'pays', 'cashNote', 'bank', 'qLabel', 'url', 'memberOn', 'memberText', 'memberURL', 'requireAdult', 'faq', 'end', 'notice'];

function publicEvent_(ev) {
  var o = {};
  PUBLIC_EVENT_KEYS.forEach(function (k) { o[k] = ev[k]; });
  o.tiers = tiersOf_(ev);
  o.contact = contactOf_(ev);
  o.priceType = priceTypeNow_(ev);
  o.left = ev.cap - usedSeats_(ev.event_id);
  return o;
}

// ───────── 料金区分 ─────────
function normTiers_(list) {
  if (!list || !list.length) return [];
  var seen = {};
  return list.slice(0, 8).map(function (t, i) {
    var key = String(t.key || 'k' + i).replace(/[^a-z0-9]/gi, '').slice(0, 12) || 'k' + i;
    while (seen[key]) key += 'x';
    seen[key] = 1;
    return { key: key, label: str_(t.label, 40) || '区分' + (i + 1),
      pre: Math.max(0, Math.floor(Number(t.pre) || 0)), door: Math.max(0, Math.floor(Number(t.door === '' || t.door === undefined ? t.pre : t.door) || 0)),
      kind: ['adult', 'teen', 'child'].indexOf(t.kind) >= 0 ? t.kind : 'adult' };
  }).filter(function (t) { return t.label; });
}
function tiersOf_(ev) { return ev.tiers && ev.tiers.length ? ev.tiers : DEFAULT_TIERS; }
function contactOf_(ev) { return String(ev.contact || '').trim() || DEFAULT_CONTACT; }

/** 今日が開催日以降なら当日料金 */
function priceTypeNow_(ev) {
  if (!ev.date) return 'pre';
  var today = Utilities.formatDate(new Date(), 'Asia/Tokyo', 'yyyy-MM-dd');
  return today >= ev.date ? 'door' : 'pre';
}

/** 区分ごとの人数から、人数・金額・内訳を計算 */
function calc_(ev, counts, type) {
  var tiers = tiersOf_(ev);
  var r = { seats: 0, amount: 0, adult: 0, teen: 0, child: 0, lines: [] };
  tiers.forEach(function (t) {
    var n = Math.max(0, Math.floor(Number((counts || {})[t.key]) || 0));
    if (!n) return;
    var price = type === 'door' ? t.door : t.pre;
    r.seats += n;
    r.amount += n * price;
    r[t.kind] += n;
    r.lines.push({ key: t.key, label: t.label, n: n, price: price });
  });
  return r;
}
function breakdown_(ev, app) {
  if (app.counts && Object.keys(app.counts).length) {
    var c = calc_(ev, app.counts, app.price_type);
    return c.lines.map(function (l) { return l.label + ' ' + l.n + '名'; }).join('・') + '（計' + c.seats + '名）';
  }
  return app.seats + '名';
}

function isPastDeadline_(ev) {
  if (!ev.deadline) return false;
  var end = new Date(ev.deadline + 'T00:00:00+09:00');
  end.setDate(end.getDate() + 1);
  return new Date() >= end;
}

var WD = ['日', '月', '火', '水', '木', '金', '土'];
function fmtDate_(d) {
  if (!d) return '未定';
  var p = d.split('-');
  var dt = new Date(Number(p[0]), Number(p[1]) - 1, Number(p[2]));
  return p[0] + '年' + Number(p[1]) + '月' + Number(p[2]) + '日（' + WD[dt.getDay()] + '）';
}
function fmtDateTime_(ev) {
  var s = fmtDate_(ev.date);
  var t = [];
  if (ev.open) t.push(ev.open + '開場');
  if (ev.start) t.push(ev.start + '開演');
  if (ev.end) t.push(ev.end + '終演予定');
  return s + (t.length ? ' ' + t.join(' / ') : '');
}
function kata_(s) {
  return String(s || '').replace(/[\u3041-\u3096]/g, function (c) { return String.fromCharCode(c.charCodeAt(0) + 0x60); });
}
function yen_(n) { return Number(n || 0).toLocaleString('ja-JP') + '円'; }

// ───────── 申込の作成（Web・代理共通）─────────
function buildApp_(ev, f, opt) {
  var name = str_(f.name, 60);
  if (!name) throw new Error('氏名を入力してください');
  var type = opt.proxy && (f.price_type === 'pre' || f.price_type === 'door') ? f.price_type : priceTypeNow_(ev);
  var counts = {};
  tiersOf_(ev).forEach(function (t) {
    var n = Math.max(0, Math.min(30, Math.floor(Number((f.counts || {})[t.key]) || 0)));
    if (n) counts[t.key] = n;
  });
  if (!Object.keys(counts).length && f.seats) counts[tiersOf_(ev)[0].key] = Math.floor(Number(f.seats) || 1);   // 旧形式
  var c = calc_(ev, counts, type);
  var seats = c.seats;
  if (seats < 1) throw new Error('参加人数を入力してください');
  if (seats > ev.max_seats) throw new Error('1回のお申込みは' + ev.max_seats + '名までです');
  if (ev.requireAdult && !opt.proxy) {
    if (c.child && !c.adult) throw new Error('小学生以下のお客様は、18歳以上の保護者または責任者の同伴が必要です');
    if (c.teen && !c.adult && !f.teen_ok) throw new Error('中高生のみでのご参加は、保護者の了承が必要です');
  }
  var pay = str_(f.pay, 10);
  var allowed = opt.proxy ? Object.keys(PAY_LABEL) : ev.pays.slice();
  if (allowed.indexOf(pay) < 0) throw new Error('お支払い方法を選んでください');
  var mail = str_(f.mail, 120);
  if (!opt.proxy) {
    ['tel', 'mail'].forEach(function (k) {
      if (!str_(f[k])) throw new Error('必須の項目が入力されていません');
    });
    if (!f.agree) throw new Error('キャンセル・返金についての同意が必要です');
    // お客さまの申込のみ必須（代理入力は任意のまま）
    var miss = [];
    if (PREFS.indexOf(str_(f.prefecture, 20)) < 0) miss.push('都道府県');
    if (AGES.indexOf(str_(f.age, 10)) < 0) miss.push('年代');
    if (MEMBERS.indexOf(str_(f.member, 10)) < 0) miss.push('Zenの会員ですか');
    if (!(Array.isArray(f.source) ? f.source : []).some(function (s) { return SOURCES.indexOf(str_(s, 20)) >= 0; })) miss.push('このイベントをどこで知りましたか');
    if (miss.length) throw new Error('「' + miss.join('」「') + '」を選んでください');
  }
  var pref = str_(f.prefecture, 20);
  if (PREFS.indexOf(pref) < 0) pref = '';   // 一覧にない値は保存しない
  if (mail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(mail)) throw new Error('メールアドレスの形式が正しくありません');
  var comps = (f.comps || []).slice(0, seats - 1).map(function (c) { return str_(c, 60); }).filter(String);
  var free = pay === 'free' || c.amount === 0;
  if (pay === 'bank' && !opt.proxy && !str_(f.kana)) throw new Error('銀行振込の場合は、ふりがなを入力してください');
  var receiptNeeded = !free && !!f.receipt_needed;
  return {
    event_id: ev.event_id, token: randStr_(16, 'abcdefghijkmnpqrstuvwxyz23456789'), state: '有効', created_at: nowIso_(),
    via: opt.proxy ? '代理入力・' + (VIAS.indexOf(f.via) >= 0 ? f.via : 'その他') : '',
    name: name, kana: str_(f.kana, 60), zip: str_(f.zip, 10), addr: str_(f.addr, 200), tel: str_(f.tel, 30), mail: mail,
    gender: str_(f.gender, 10), age: str_(f.age, 10), prefecture: pref, seats: seats, comps: comps,
    member: str_(f.member, 10), join: str_(f.join, 20),
    source: (f.source || []).map(function (s) { return str_(s, 20); }).slice(0, 10), sourceOther: str_(f.sourceOther, 200),
    question: str_(f.question, 2000),
    pay: pay, amount: pay === 'free' ? 0 : c.amount,
    counts: counts, price_type: type, teen_ok: !!f.teen_ok, sq_link_id: '', sq_order_id: '', sq_url: '', sq_err: '', reminded_at: '',
    paid: free || (opt.proxy && !!f.paid && pay !== 'square'), paid_at: '', paid_by: '',
    receipt_needed: receiptNeeded, receipt_to: receiptNeeded ? str_(f.receipt_to, 80) : '',
    receipt_note: receiptNeeded ? (str_(f.receipt_note, 80) || 'イベント参加費として') : '',
    receipt_no: '', receipt_issued_at: '',
    cat: opt.proxy && CATS.indexOf(f.cat) >= 0 ? f.cat : '未分類',
    maker: opt.proxy ? str_(f.maker, 40) : '', note: opt.proxy ? str_(f.note, 500) : '', cancelled_at: ''
  };
}

/** 0円の申込（招待・無料の子どもだけ等）は支払い済み扱い */
function isFreeApp_(app) { return app.pay === 'free' || Number(app.amount) === 0;
}

function nextAppId_(eventId) {
  var max = 0;
  readAll_('applications').forEach(function (a) {
    if (a.event_id === eventId) { var n = Number(String(a.id).split('-').pop()); if (n > max) max = n; }
  });
  return eventId + '-' + ('00' + (max + 1)).slice(-3);
}

function newTicketId_(used) {
  for (var i = 0; i < 50; i++) {
    var id = 'T-' + randStr_(6);
    if (!used[id]) { used[id] = 1; return id; }
  }
  throw new Error('チケット番号を作れませんでした');
}

/** QRは申込ごとに1つ（家族・グループで1枚）。count＝人数、used_count＝入場済み人数 */
function issueTickets_(app) {
  var used = {};
  readAll_('tickets').forEach(function (t) { used[t.ticket_id] = 1; });
  var t = { ticket_id: newTicketId_(used), application_id: app.id, event_id: app.event_id, seat_no: 1,
    holder: app.name, used_at: '', state: '有効', count: app.seats, used_count: 0 };
  appendRow_('tickets', t);
  return [t];
}
function tCount_(t) { return Number(t.count) || 1; }
function tUsed_(t) { return t.used_count === '' || t.used_count === undefined ? (t.used_at ? tCount_(t) : 0) : Number(t.used_count) || 0; }
function ticketsOfApp_(id) {
  return readAll_('tickets').filter(function (t) { return t.application_id === id && t.state !== '取消'; });
}

function createApp_(req, proxy) {
  return withLock_(function () {
    var ev = findEvent_(req.eventId);
    if (!proxy) {
      if (ev.status !== '受付中') throw new Error('この会は現在受付していません');
      if (isPastDeadline_(ev)) throw new Error('申込締切を過ぎています');
    }
    var app = buildApp_(ev, req.form || {}, { proxy: proxy });
    var left = ev.cap - usedSeats_(ev.event_id);
    if (app.seats > left) throw new Error(left > 0 ? '残り' + left + '名のため、お申込みできません' : '定員に達したため、お申込みできません');
    app.id = nextAppId_(ev.event_id);
    if (isFreeApp_(app)) app.paid = true;
    if (app.paid) { app.paid_at = nowIso_(); app.paid_by = proxy ? '代理入力' : (app.amount ? '' : '0円'); }
    if (app.paid && app.receipt_needed && app.amount) { app.receipt_no = 'R-' + app.id; app.receipt_issued_at = nowIso_(); }
    if (!app.paid && app.pay === 'square') sqMakeLink_(ev, app, req.baseUrl, false);
    appendRow_('applications', app);
    var tickets = issueTickets_(app);
    if (proxy && req.form && req.form.enterNow && app.paid) {
      tickets[0].used_count = tickets[0].count;
      tickets[0].used_at = nowIso_();
      var tr = readAll_('tickets').filter(function (x) { return x.ticket_id === tickets[0].ticket_id; })[0];
      tr.used_count = tickets[0].used_count; tr.used_at = tickets[0].used_at;
      updateRow_('tickets', tr);
    }
    var mailed = '';
    if (app.mail && (!proxy || (req.form && req.form.sendMail))) {
      mailed = sendAppMail_(ev, app, tickets, req.baseUrl, app.paid && app.pay !== 'free' && proxy ? 'paid' : 'apply');
    }
    return { ok: true, id: app.id, token: app.token, mailed: mailed, sq_url: app.sq_url, sq_err: app.sq_err ? true : false };
  });
}

// ───────── メール ─────────
function ticketUrl_(base, tid) { return (base || '') + '#t-' + tid; }
function myPageUrl_(base, app) { return (base || '') + '#done-' + app.id + '-' + app.token; }

function fill_(tpl, ev, app, tickets, base) {
  var payGuide = '';
  var holdQr = !app.paid && app.pay === 'square';
  if (!app.paid && app.pay === 'square') {
    payGuide = app.sq_url
      ? '【お支払い】下のURLから、参加費 ' + yen_(app.amount) + ' をお支払いください（クレジットカード・Apple Payなど。決済はSquareの画面で行います）。\n' + app.sq_url + '\nお支払いが確認できましたら、入場用QRコードをメールでお送りします。'
      : '【お支払い】お支払い用のURLは、準備ができしだい別のメールでお送りします。';
  } else if (!app.paid) {
    if (app.pay === 'bank') payGuide = '【お振込先】' + (ev.bank || '追ってご案内します') + '\n【お振込金額】' + yen_(app.amount) +
      '\n【振込名義】「' + kata_(app.kana) + '」（お申込み時のお名前）でお振込みください。\n※ご家族など別のお名前で振り込まれる場合は、お手数ですがメールでお知らせください。\n※複数のお申込みをまとめて振り込まず、1件ずつお振込みください。\nお振込みを確認しましたら、受付完了のメールをお送りします。';
    else payGuide = '【お支払いについて】' + (ev.cashNote || '');
  }
  var map = {
    '{氏名}': app.name, '{会名}': ev.title, '{日時}': fmtDateTime_(ev), '{会場}': ev.venue || '追ってご案内します',
    '{席数}': String(app.seats), '{金額}': app.pay === 'free' ? '招待（無料）' : yen_(app.amount),
    '{内訳}': breakdown_(ev, app), '{人数}': String(app.seats), '{マイページ}': myPageUrl_(base, app),
    '{支払URL}': app.sq_url || '',
    '{申込番号}': app.id, '{支払方法}': PAY_LABEL[app.pay] || app.pay,
    '{支払状況}': app.paid ? 'お支払い済み' : '未払い',
    '{支払案内}': payGuide,
    '{チケット}': holdQr ? '（お支払いの確認後に、メールでお送りします）' : tickets.map(function (t) {
      if (t.count !== '' && t.count !== undefined) return ticketUrl_(base, t.ticket_id) + '\n（' + (t.holder || app.name) + ' 様ほか 計' + tCount_(t) + '名様分）';
      return '・' + (t.holder || '同伴者（未定）') + ' 様（' + t.seat_no + '席目）\n  ' + ticketUrl_(base, t.ticket_id);
    }).join('\n')
  };
  return String(tpl || '').replace(/\{[^}]+\}/g, function (k) { return map[k] !== undefined ? map[k] : k; });
}

function mailFooter_(ev, app) {
  var s = '';
  if (ev.memberOn && (app.join === '会員登録したい' || app.join === '詳しい案内がほしい')) {
    s += '\n\n────────────\nZen会員のご案内\n' + (ev.memberText || '') + '\n' + (ev.memberURL ? '会員登録：' + ev.memberURL : '詳しいご案内は追ってお送りします。');
  }
  if (String(ev.notice || '').trim()) s += '\n\n────────────\n【当日のお知らせ】\n' + String(ev.notice).trim();
  s += '\n\n────────────\n【お問い合わせ先】\n' + contactOf_(ev);
  s += '\n────────────\n' + (String(ev.signature || '').trim() || (ev.issuer || SHOP.name) + '\n' + (ev.issuerAddr || ''));
  return s;
}

function receiptHtml_(ev, app) {
  var to = app.receipt_to || app.name;
  if (!/(様|御中)$/.test(to)) to += ' 様';
  var tax = Math.floor(app.amount * 10 / 110);
  var d = new Date(app.receipt_issued_at || nowIso_());
  var ds = Utilities.formatDate(d, 'Asia/Tokyo', 'yyyy年M月d日');
  function esc(s) { return String(s || '').replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  return '<html><head><meta charset="utf-8"><style>body{font-family:sans-serif;padding:40px;color:#222}h1{text-align:center;letter-spacing:.5em;border-bottom:3px double #333;padding-bottom:8px}' +
    '.amt{font-size:28px;border:2px solid #333;padding:12px;text-align:center;margin:24px 0}table{width:100%;border-collapse:collapse}td{padding:6px;border-bottom:1px solid #ccc}.r{text-align:right}table.iss{width:auto}table.iss td{border:none;padding:1px 0}</style></head><body>' +
    '<h1>領収書</h1><p class="r">No. ' + esc(app.receipt_no) + '<br>' + ds + '</p>' +
    '<p style="font-size:20px">' + esc(to) + '</p>' +
    '<div class="amt">金額　' + esc(yen_(app.amount)) + '（税込）</div>' +
    '<table><tr><td>但し</td><td>' + esc(app.receipt_note || 'イベント参加費として') + '</td></tr>' +
    '<tr><td>内訳</td><td>' + esc(ev.title) + '　参加費' + receiptLines_(ev, app).map(esc).join('<br>') + '</td></tr>' +
    '<tr><td>内消費税等（10%）</td><td>' + esc(yen_(tax)) + '</td></tr></table>' +
    '<p>上記の金額を正に領収いたしました。</p>' +
    issuerBlock_(ev, esc) + '</body></html>';
}

/**
 * 発行者の住所・連絡先を行に分ける。
 * 「〒630-8115 奈良市… ／ TEL 0742-93-6611」→ ['〒630-8115', '奈良市…', 'TEL 0742-93-6611']
 * 電話番号が見つからないときは、今まで通り1行のまま返す。
 */
function issuerLines_(addr) {
  var s = String(addr || '').replace(/\r?\n/g, ' ').trim();
  if (!s) return [];
  var m = s.match(/((?:TEL|Tel|tel|ＴＥＬ|電話番号|電話|☎)[\s　]*[:：.]?[\s　]*)?(?<![\d\-‐－−ー〒])(0\d{1,4}[-‐－−ー]\d{1,4}[-‐－−ー]\d{3,4}|0\d{9,10})(?![\d\-‐－−ー])/);
  if (!m) return [s];
  var sep = /[\s　]*[／\/｜|,，、・]?[\s　]*$/;
  var head = s.slice(0, m.index).replace(sep, '');
  var tail = s.slice(m.index + m[0].length).replace(/^[\s　]*[／\/｜|,，、・]?[\s　]*/, '');
  var lines = [];
  if (head) {
    var z = head.match(/^(〒[\s　]*\d{3}[-‐－−ー]?\d{4})[\s　]+(.+)$/);
    if (z) lines.push(z[1], z[2]); else lines.push(head);
  }
  lines.push(m[0].trim());
  if (tail) lines.push(tail);
  return lines;
}

/** 領収書いちばん下の発行者ブロック（右揃え。GASのPDF変換でも効くよう align 属性＋インライン style を併用） */
function issuerBlock_(ev, esc) {
  // wrap=true は、とても長い行（独自の文言など）だけ。ページからはみ出さないよう折り返しを許す
  var cell = function (html, style, wrap) {
    return '<tr><td align="right"' + (wrap ? '' : ' nowrap') + ' style="text-align:right;white-space:' + (wrap ? 'normal' : 'nowrap') +
      ';border:none;padding:1px 0;line-height:1.7;' + (style || '') + '">' + html + '</td></tr>';
  };
  var rows = '';
  if (ev.issuer) rows += cell(esc(ev.issuer), 'font-size:16px;font-weight:bold;padding-bottom:4px', String(ev.issuer).length > 40);
  issuerLines_(ev.issuerAddr).forEach(function (l) { rows += cell(esc(l), 'font-size:13px', l.length > 48); });
  if (ev.invoiceNo) rows += cell('登録番号 ' + esc(ev.invoiceNo), 'font-size:13px');
  return '<div align="right" class="issuer" style="text-align:right;margin-top:36px">' +
    '<table align="right" class="iss" cellpadding="0" cellspacing="0" style="width:auto;border-collapse:collapse;margin-left:auto">' + rows + '</table></div>' +
    '<div style="clear:both"></div>';
}

function receiptLines_(ev, app) {
  if (app.counts && Object.keys(app.counts).length) {
    return calc_(ev, app.counts, app.price_type).lines.filter(function (l) { return l.price; })
      .map(function (l) { return '　' + l.label + ' ' + yen_(l.price) + ' × ' + l.n + '名'; });
  }
  return ['　' + yen_(ev.fee) + ' × ' + app.seats + '席'];
}

/** 返信先・控えのアドレス。空欄は SHOP.email、「なし」は送らない */
function mailAddr_(v) {
  v = String(v || '').trim();
  if (v === 'なし' || v === '-') return '';
  if (!v) return SHOP.email;
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v) ? v : SHOP.email;
}

/** kind: apply（申込時）／paid（支払い確認時）／resend（状態に応じて）／remind（開催前）／cancel（未払い取消） */
function sendAppMail_(ev, app, tickets, base, kind) {
  if (!app.mail) return '';
  var usePaid = kind === 'paid' || (kind === 'resend' && app.paid && app.pay !== 'free');
  var subjT = usePaid ? ev.paidSubj : ev.mailSubj, bodyT = usePaid ? ev.paidBody : ev.mailBody;
  if (kind === 'remind') { subjT = ev.remindSubj || DEFAULT_EVENT.remindSubj; bodyT = ev.remindBody || DEFAULT_EVENT.remindBody; }
  if (kind === 'cancel') {
    subjT = '【お申込み取消】{会名}';
    bodyT = '{氏名} 様\n\n「{会名}」のお申込み（受付番号 {申込番号}）は、期限までにお支払いが確認できなかったため、取り消しとなりました。\nご参加をご希望の場合は、お手数ですがもう一度お申込みください。\n行き違いでお支払い済みの場合は、お問い合わせ先までご連絡ください。';
  }
  var subject = fill_(subjT, ev, app, tickets, base);
  var body = fill_(bodyT, ev, app, tickets, base) + mailFooter_(ev, app);
  var opts = { name: ev.mailFrom || SHOP.name };
  var rt = mailAddr_(ev.replyTo), bc = mailAddr_(ev.bccTo);
  if (rt) opts.replyTo = rt;
  if (bc && bc !== app.mail) opts.bcc = bc;
  var withReceipt = app.paid && app.receipt_needed && app.receipt_no && (usePaid || kind === 'apply') && kind !== 'remind' && kind !== 'cancel';
  if (withReceipt) {
    var pdf = Utilities.newBlob(receiptHtml_(ev, app), 'text/html', 'receipt.html').getAs('application/pdf').setName('領収書_' + app.id + '.pdf');
    opts.attachments = [pdf];
  }
  var result = 'OK';
  try {
    MailApp.sendEmail(app.mail, subject, body, opts);
  } catch (e) {
    result = '送信失敗: ' + (e && e.message || e);
  }
  appendRow_('mails', { sent_at: nowIso_(), application_id: app.id, event_id: ev.event_id, kind: kind, to: app.mail,
    subject: subject, body: body, receipt_no: withReceipt ? app.receipt_no : '', result: result });
  return result;
}

// ───────── 公開API（お客さま用）─────────
function confirmPayOne_(req) {
  var a = findApp_(req.id);
  if (a.state === '取消') throw new Error('取り消された申込です');
  if (a.paid) return { ok: true, already: true };
  var ev = findEvent_(a.event_id);
  if (req.pay && (ev.pays.indexOf(req.pay) >= 0 || PAY_LABEL[req.pay])) a.pay = req.pay;
  a.paid = true;
  a.paid_at = nowIso_();
  a.paid_by = str_(req.by, 20) || '管理画面';
  if (a.receipt_needed && !a.receipt_no) { a.receipt_no = 'R-' + a.id; a.receipt_issued_at = nowIso_(); }
  updateRow_('applications', a);
  var mailed = '';
  if (req.sendMail !== false && a.mail) {
    mailed = sendAppMail_(ev, a, ticketsOfApp_(a.id), req.baseUrl || baseOf_(), 'paid');
  }
  return { ok: true, mailed: mailed };
}

var PUBLIC_ = {
  events: function () {
    var evs = readAll_('events').map(publicEvent_);
    return { ok: true, events: evs };
  },
  apply: function (req) {
    if (/^https:\/\//.test(String(req.baseUrl || ''))) PropertiesService.getScriptProperties().setProperty('SITE_BASE', String(req.baseUrl).slice(0, 300));
    return createApp_(req, false);
  },
  application: function (req) {
    var a = mine_(req);
    var ev = findEvent_(a.event_id);
    return { ok: true, event: publicEvent_(ev), app: publicApp_(ev, a),
      tickets: a.paid || a.pay !== 'square' ? ticketsOfApp_(a.id).map(publicTicket_) : [] };
  },
  /** 完了画面から「お支払いを確認」：Squareにすぐ問い合わせる */
  checkPay: function (req) {
    var a = mine_(req);
    if (!a.paid && a.pay === 'square' && a.sq_order_id && a.state !== '取消') {
      var cache = CacheService.getScriptCache(), key = 'chk-' + a.id;
      if (!cache.get(key)) { cache.put(key, '1', 8); sqSync_([a], req.baseUrl); }
    }
    return PUBLIC_.application(req);
  },
  /** お客さま自身で案内メールを再送（1時間に3回まで） */
  resendMine: function (req) {
    var a = mine_(req);
    if (a.state === '取消') throw new Error('このお申込みは取り消されています');
    if (!a.mail) throw new Error('メールアドレスが登録されていません');
    if (!throttle_('rs-' + a.id, 3, 3600)) throw new Error('再送は1時間に3回までです。少し時間をおいてお試しください');
    var ev = findEvent_(a.event_id);
    var r = sendAppMail_(ev, a, ticketsOfApp_(a.id), req.baseUrl, 'resend');
    if (r !== 'OK') throw new Error('メールを送れませんでした。お問い合わせ先までご連絡ください');
    return { ok: true, mail: a.mail.replace(/^(.).*(@.*)$/, '$1***$2') };
  },
  /** メールアドレスと電話番号で、申込内容のURLをメールで送り直す（他人には何も表示しない） */
  findMine: function (req) {
    var mail = str_(req.mail, 120).toLowerCase(), tel = String(req.tel || '').replace(/\D/g, '');
    if (!mail || tel.length < 4) throw new Error('メールアドレスと電話番号を入力してください');
    if (!throttle_('fm-' + mail, 3, 3600)) throw new Error('1時間に3回までです。少し時間をおいてお試しください');
    var hits = readAll_('applications').filter(function (a) {
      return a.state !== '取消' && String(a.mail).toLowerCase() === mail && String(a.tel).replace(/\D/g, '').slice(-4) === tel.slice(-4);
    });
    hits.slice(0, 5).forEach(function (a) {
      sendAppMail_(findEvent_(a.event_id), a, ticketsOfApp_(a.id), req.baseUrl, 'resend');
    });
    return { ok: true };
  },
  ticket: function (req) {
    var t = readAll_('tickets').filter(function (x) { return x.ticket_id === str_(req.ticketId).toUpperCase(); })[0];
    if (!t || t.state === '取消') throw new Error('チケットが見つかりません');
    var a = findApp_(t.application_id);
    var ev = findEvent_(t.event_id);
    var o = publicTicket_(t);
    o.seats = a.seats;
    o.paid = a.paid;
    o.amount = a.amount;
    o.pay = a.pay;
    o.breakdown = breakdown_(ev, a);
    return { ok: true, event: publicEvent_(ev), ticket: o };
  }
};

function mine_(req) {
  var a = findApp_(str_(req.id));
  if (!req.token || a.token !== req.token) throw new Error('申込が見つかりません');
  return a;
}
function publicApp_(ev, a) {
  return { id: a.id, name: a.name, seats: a.seats, pay: a.pay, amount: a.amount, paid: a.paid, mail: a.mail, join: a.join,
    state: a.state, kana: a.kana, breakdown: breakdown_(ev, a), price_type: a.price_type,
    sq_url: !a.paid && a.pay === 'square' && a.state !== '取消' ? a.sq_url : '' };
}
function publicTicket_(t) {
  return { ticket_id: t.ticket_id, seat_no: t.seat_no, holder: t.holder, used_at: t.used_at,
    count: t.count === '' || t.count === undefined ? '' : tCount_(t), used_count: tUsed_(t) };
}
function throttle_(key, max, sec) {
  var cache = CacheService.getScriptCache();
  var n = Number(cache.get(key) || 0);
  if (n >= max) return false;
  cache.put(key, String(n + 1), sec);
  return true;
}
function baseOf_() { return PropertiesService.getScriptProperties().getProperty('SITE_BASE') || ''; }

// ───────── 管理API ─────────
var ADMIN_ = {
  login: function () { return { ok: true }; },

  load: function () {
    return { ok: true, events: readAll_('events').map(function (e) { e.tiers = tiersOf_(e); e.contactText = contactOf_(e); return e; }),
      apps: readAll_('applications'), tickets: readAll_('tickets'), square: sqStatus_(),
      mailDefault: { mailSubj: DEFAULT_EVENT.mailSubj, mailBody: DEFAULT_EVENT.mailBody, paidSubj: DEFAULT_EVENT.paidSubj, paidBody: DEFAULT_EVENT.paidBody,
        remindSubj: DEFAULT_EVENT.remindSubj, remindBody: DEFAULT_EVENT.remindBody },
      mails: readAll_('mails').map(function (m) { return { sent_at: m.sent_at, application_id: m.application_id, kind: m.kind,
        to: m.to, subject: m.subject, body: m.body, receipt_no: m.receipt_no, result: m.result }; }) };
  },

  saveEvent: function (req) {
    return withLock_(function () {
      var cur = findEvent_(req.event.event_id);
      var ev = mergeEvent_(cur, req.event);
      if (!str_(ev.title)) throw new Error('タイトルを入れてください');
      if (!ev.pays.length) throw new Error('お支払い方法を1つ以上選んでください');
      ev._row = cur._row;
      ev.event_id = cur.event_id;
      ev.is_main = cur.is_main;
      ev.created_at = cur.created_at;
      updateRow_('events', ev);
      return { ok: true };
    });
  },

  createEvent: function (req) {
    return withLock_(function () {
      var evs = readAll_('events');
      var base = evs.filter(function (e) { return e.event_id === req.fromId; })[0] || {};
      var max = 0;
      evs.forEach(function (e) { var n = Number(String(e.event_id).replace(/\D/g, '')); if (n > max) max = n; });
      var ev = mergeEvent_(base, { title: DEFAULT_EVENT.title, date: '', open: '', deadline: '', url: '', msg: '',
        qLabel: DEFAULT_EVENT.qLabel, status: '準備中', is_main: evs.length === 0 });
      ev.event_id = 'E' + ('00' + (max + 1)).slice(-3);
      ev.created_at = nowIso_();
      appendRow_('events', ev);
      return { ok: true, event_id: ev.event_id };
    });
  },

  setMain: function (req) {
    return withLock_(function () {
      findEvent_(req.eventId);
      readAll_('events').forEach(function (e) {
        var m = e.event_id === req.eventId;
        if (e.is_main !== m) { e.is_main = m; updateRow_('events', e); }
      });
      return { ok: true };
    });
  },

  deleteEvent: function (req) {
    return withLock_(function () {
      var evs = readAll_('events');
      if (evs.length <= 1) throw new Error('会が1つしかないため削除できません');
      var ev = findEvent_(req.eventId);
      deleteRows_('tickets', function (t) { return t.event_id === ev.event_id; });
      deleteRows_('applications', function (a) { return a.event_id === ev.event_id; });
      deleteRows_('events', function (e) { return e.event_id === ev.event_id; });
      if (ev.is_main) {
        var first = readAll_('events')[0];
        first.is_main = true;
        updateRow_('events', first);
      }
      return { ok: true };
    });
  },

  proxyApply: function (req) { return createApp_(req, true); },

  updateApp: function (req) {
    return withLock_(function () {
      var a = findApp_(req.id);
      var f = req.fields || {};
      if (f.cat !== undefined) { if (CATS.indexOf(f.cat) < 0) throw new Error('区分が正しくありません'); a.cat = f.cat; }
      if (f.maker !== undefined) a.maker = str_(f.maker, 40);
      if (f.note !== undefined) a.note = str_(f.note, 500);
      if (f.comps !== undefined) {
        a.comps = (f.comps || []).slice(0, a.seats - 1).map(function (c) { return str_(c, 60); });
        readAll_('tickets').forEach(function (t) {
          if (t.application_id === a.id && t.seat_no > 1) {
            var h = a.comps[t.seat_no - 2] || '';
            if (t.holder !== h) { t.holder = h; updateRow_('tickets', t); }
          }
        });
      }
      updateRow_('applications', a);
      return { ok: true };
    });
  },

  confirmPay: function (req) {
    return withLock_(function () { return confirmPayOne_(req); });
  },

  /** 振込明細の照合結果をまとめて支払い確認（1回10件まで） */
  confirmPayMany: function (req) {
    var ids = (req.ids || []).slice(0, 10);
    return withLock_(function () {
      var results = ids.map(function (id) {
        try {
          var r = confirmPayOne_({ id: id, pay: req.pay, by: req.by, baseUrl: req.baseUrl, sendMail: req.sendMail });
          return { id: id, ok: true, already: !!r.already, mailed: r.mailed || '' };
        } catch (e) {
          return { id: id, ok: false, error: String(e && e.message || e) };
        }
      });
      return { ok: true, results: results };
    });
  },

  cancelApp: function (req) {
    return withLock_(function () {
      var a = findApp_(req.id);
      if (a.state === '取消') return { ok: true };
      a.state = '取消';
      a.cancelled_at = nowIso_();
      updateRow_('applications', a);
      readAll_('tickets').forEach(function (t) {
        if (t.application_id === a.id && t.state !== '取消') { t.state = '取消'; updateRow_('tickets', t); }
      });
      return { ok: true };
    });
  },

  resendMail: function (req) {
    var a = findApp_(req.id);
    if (!a.mail) throw new Error('メールアドレスが登録されていません');
    var ev = findEvent_(a.event_id);
    var tickets = readAll_('tickets').filter(function (t) { return t.application_id === a.id && t.state !== '取消'; });
    return { ok: true, mailed: sendAppMail_(ev, a, tickets, req.baseUrl, 'resend') };
  },

  /** テストなどの申込を完全に削除（QRも消える。元に戻せない） */
  deleteApp: function (req) {
    return withLock_(function () {
      var a = findApp_(req.id);
      if (a.paid && a.pay === 'square' && !req.force) throw new Error('Squareで支払い済みの申込です。返金はSquareの管理画面で行い、ここでは「取消」を使ってください');
      deleteRows_('tickets', function (t) { return t.application_id === a.id; });
      deleteRows_('applications', function (x) { return x.id === a.id; });
      return { ok: true };
    });
  },

  /** Squareの支払い状況を今すぐ確認（未払いの申込すべて、または1件） */
  sqCheck: function (req) {
    var list = readAll_('applications').filter(function (a) {
      return !a.paid && a.pay === 'square' && a.sq_order_id && a.state !== '取消' && (!req.id || a.id === req.id) && (!req.eventId || a.event_id === req.eventId);
    });
    var n = sqSync_(list, req.baseUrl);
    return { ok: true, checked: list.length, paid: n };
  },
  /** 決済URLを作り直してメールで送る */
  sqRelink: function (req) {
    return withLock_(function () {
      var a = findApp_(req.id);
      if (a.paid) throw new Error('支払い済みです');
      if (a.state === '取消') throw new Error('取り消された申込です');
      var ev = findEvent_(a.event_id);
      a.pay = 'square';
      sqMakeLink_(ev, a, req.baseUrl, true);
      updateRow_('applications', a);
      if (a.sq_err) throw new Error('決済URLを作れませんでした：' + a.sq_err);
      var mailed = req.sendMail === false || !a.mail ? '' : sendAppMail_(ev, a, ticketsOfApp_(a.id), req.baseUrl, 'resend');
      return { ok: true, sq_url: a.sq_url, mailed: mailed };
    });
  },
  saveSquare: function (req) {
    var props = PropertiesService.getScriptProperties();
    if (req.clear) {
      props.deleteProperty('SQUARE_TOKEN'); props.deleteProperty('SQUARE_LOCATION'); props.deleteProperty('SQUARE_LOCATION_NAME');
      return { ok: true, square: sqStatus_() };
    }
    var token = String(req.token || '').trim();
    var env = req.env === 'sandbox' ? 'sandbox' : 'production';
    if (!/^[A-Za-z0-9_\-]{20,}$/.test(token)) throw new Error('アクセストークンの形が正しくありません（コピーし直してください）');
    var r = sqFetch_('get', '/v2/locations', null, token, env);
    var locs = (r.locations || []).filter(function (l) { return l.status === 'ACTIVE'; });
    if (!locs.length) throw new Error('Squareに有効な店舗（ロケーション）が見つかりませんでした');
    var loc = locs.filter(function (l) { return l.id === req.locationId; })[0] || locs[0];
    props.setProperties({ SQUARE_TOKEN: token, SQUARE_ENV: env, SQUARE_LOCATION: loc.id, SQUARE_LOCATION_NAME: loc.name || loc.id });
    var trig = ensureTrigger_();
    return { ok: true, square: sqStatus_(), locations: locs.map(function (l) { return { id: l.id, name: l.name }; }), trigger: trig };
  },

  /** 入場受付。n＝今回入場する人数（省略で残り全員）。payNow=true なら未払いを支払い済みにしてから入場 */
  checkin: function (req) {
    return withLock_(function () {
      var raw = String(req.code || '').toUpperCase();
      var m = raw.match(/T-?([A-Z0-9]{6})\s*$/) || raw.match(/^([A-Z0-9]{6})$/);
      if (!m) return { ok: true, result: 'notfound' };
      var tid = 'T-' + m[1];
      var t = readAll_('tickets').filter(function (x) { return x.ticket_id === tid; })[0];
      if (!t) return { ok: true, result: 'notfound', ticket_id: tid };
      var a = findApp_(t.application_id);
      var ev = findEvent_(t.event_id);
      var cnt = tCount_(t), usedN = tUsed_(t);
      var info = { ticket_id: tid, name: a.name, holder: t.holder, seat_no: t.seat_no, seats: a.seats, app_id: a.id,
        paid: a.paid, amount: a.amount, pay: a.pay, event_title: ev.title, used_at: t.used_at,
        count: cnt, used_count: usedN, group: t.count !== '' && t.count !== undefined, breakdown: breakdown_(ev, a), mail: a.mail, tel: a.tel };
      if (t.state === '取消' || a.state === '取消') return { ok: true, result: 'cancelled', info: info };
      if (t.event_id !== req.eventId) return { ok: true, result: 'otherevent', info: info };
      if (usedN >= cnt) return { ok: true, result: 'used', info: info };
      if (!req.n && cnt - usedN > 1 && info.group && !req.payNow && !req.force && a.paid) return { ok: true, result: 'ready', info: info };
      if (!a.paid && !req.payNow && !req.force) return { ok: true, result: 'unpaid', info: info };
      if (!a.paid && req.payNow) {
        a.paid = true;
        a.paid_at = nowIso_();
        a.paid_by = '当日受付';
        if (req.pay && PAY_LABEL[req.pay]) a.pay = req.pay;
        if (a.receipt_needed && !a.receipt_no) { a.receipt_no = 'R-' + a.id; a.receipt_issued_at = nowIso_(); }
        updateRow_('applications', a);
        info.paid = true;
        if (a.mail && a.receipt_needed) {
          var ts = readAll_('tickets').filter(function (x) { return x.application_id === a.id && x.state !== '取消'; });
          sendAppMail_(ev, a, ts, req.baseUrl, 'paid');
        }
      }
      var n = Math.max(1, Math.min(cnt - usedN, Math.floor(Number(req.n) || (cnt - usedN))));
      t.used_count = usedN + n;
      if (!t.used_at) t.used_at = nowIso_();
      if (t.count === '' || t.count === undefined) t.used_count = '';   // 旧形式（1席1枚）
      updateRow_('tickets', t);
      info.used_at = t.used_at;
      info.used_count = usedN + n;
      info.entered = n;
      return { ok: true, result: 'ok', info: info };
    });
  },

  undoCheckin: function (req) {
    return withLock_(function () {
      var t = readAll_('tickets').filter(function (x) { return x.ticket_id === req.ticketId; })[0];
      if (!t) throw new Error('チケットが見つかりません');
      t.used_at = '';
      if (t.used_count !== '' && t.used_count !== undefined) t.used_count = 0;
      updateRow_('tickets', t);
      return { ok: true };
    });
  },

  testMail: function (req) {
    var to = Session.getEffectiveUser().getEmail();
    var ev = req.eventId ? findEvent_(req.eventId) : {};
    var opts = { name: ev.mailFrom || SHOP.name };
    var rt = mailAddr_(ev.replyTo), bc = mailAddr_(ev.bccTo);
    if (rt) opts.replyTo = rt;
    if (bc) opts.bcc = bc;
    MailApp.sendEmail(to, '【テスト】Zen イベント申込アプリ', 'メール送信のテストです。このメールが届いていれば設定は完了です。\n返信先：' + (rt || 'なし') + '\n控え（BCC）：' + (bc || 'なし'), opts);
    return { ok: true, to: to, bcc: bc };
  }
};


// ───────── Square（カード決済）─────────
// このアプリはカード情報を扱わない。Squareに「この金額の支払いURL」を作ってもらい、支払われたかを確認するだけ。
var SQ_VERSION = '2024-10-17';

function sqStatus_() {
  var p = PropertiesService.getScriptProperties().getProperties();
  return { connected: !!p.SQUARE_TOKEN, env: p.SQUARE_ENV || 'production', location: p.SQUARE_LOCATION_NAME || '',
    lastSync: p.SQUARE_LAST_SYNC || '', lastError: p.SQUARE_LAST_ERROR || '' };
}

function sqFetch_(method, path, body, token, env) {
  var p = PropertiesService.getScriptProperties();
  token = token || p.getProperty('SQUARE_TOKEN');
  env = env || p.getProperty('SQUARE_ENV') || 'production';
  if (!token) throw new Error('Squareがまだつながっていません（管理画面の「会の設定」→「Square連携」）');
  var host = env === 'sandbox' ? 'https://connect.squareupsandbox.com' : 'https://connect.squareup.com';
  var opt = { method: method, muteHttpExceptions: true, contentType: 'application/json',
    headers: { Authorization: 'Bearer ' + token, 'Square-Version': SQ_VERSION } };
  if (body) opt.payload = JSON.stringify(body);
  var res = UrlFetchApp.fetch(host + path, opt);
  var code = res.getResponseCode();
  var j = {};
  try { j = JSON.parse(res.getContentText() || '{}'); } catch (e) {}
  if (code >= 300) {
    var er = (j.errors && j.errors[0]) || {};
    if (code === 401) throw new Error('Squareのアクセストークンが正しくないか、期限切れです');
    throw new Error('Square ' + code + ' ' + (er.detail || er.code || ''));
  }
  return j;
}

/** 申込の金額ちょうどの支払いURLを作る。失敗しても申込は残し、sq_err に理由を入れる */
function sqMakeLink_(ev, app, base, fresh) {
  app.sq_err = '';
  try {
    var loc = PropertiesService.getScriptProperties().getProperty('SQUARE_LOCATION');
    var c = calc_(ev, app.counts, app.price_type);
    var lines = c.lines.filter(function (l) { return l.price > 0; }).map(function (l) {
      return { name: (ev.title + ' ' + l.label + (app.price_type === 'door' ? '（当日）' : '（前売）')).slice(0, 120),
        quantity: String(l.n), base_price_money: { amount: l.price, currency: 'JPY' } };
    });
    if (!lines.length) lines = [{ name: (ev.title + ' 参加費').slice(0, 120), quantity: '1', base_price_money: { amount: Number(app.amount), currency: 'JPY' } }];
    var body = {
      idempotency_key: (app.id + '-' + app.token + (fresh ? '-' + Date.now() : '')).slice(0, 190),
      description: ev.title + ' 受付番号 ' + app.id,
      order: { location_id: loc, reference_id: app.id, line_items: lines },
      checkout_options: { redirect_url: myPageUrl_(base || baseOf_(), app), ask_for_shipping_address: false },
      payment_note: '受付番号 ' + app.id + ' ' + app.name
    };
    if (app.mail) body.pre_populated_data = { buyer_email: app.mail };
    var r = sqFetch_('post', '/v2/online-checkout/payment-links', body);
    var pl = r.payment_link || {};
    if (!pl.url || !pl.order_id) throw new Error('支払いURLが返ってきませんでした');
    app.sq_link_id = pl.id || '';
    app.sq_order_id = pl.order_id;
    app.sq_url = pl.url;
  } catch (e) {
    app.sq_err = String(e && e.message || e).slice(0, 200);
  }
}

function sqOrderPaid_(o) {
  if (!o) return false;
  if (o.state === 'COMPLETED') return true;
  if (o.state === 'CANCELED') return false;
  var tenders = o.tenders || [];
  var due = o.net_amount_due_money ? Number(o.net_amount_due_money.amount) : null;
  return tenders.length > 0 && (due === null || due === 0);
}

/** 未払いの申込について、Squareで支払われたかを確認して、支払い済みにする。戻り値＝支払い済みにした件数 */
function sqSync_(apps, base) {
  apps = (apps || []).filter(function (a) { return a.sq_order_id; });
  if (!apps.length) return 0;
  var props = PropertiesService.getScriptProperties();
  var loc = props.getProperty('SQUARE_LOCATION');
  var paidIds = [];
  try {
    for (var i = 0; i < apps.length; i += 100) {
      var chunk = apps.slice(i, i + 100);
      var r = sqFetch_('post', '/v2/orders/batch-retrieve', { location_id: loc, order_ids: chunk.map(function (a) { return a.sq_order_id; }) });
      var byId = {};
      (r.orders || []).forEach(function (o) { byId[o.id] = o; });
      chunk.forEach(function (a) { if (sqOrderPaid_(byId[a.sq_order_id])) paidIds.push(a.id); });
    }
    props.setProperty('SQUARE_LAST_SYNC', nowIso_());
    props.deleteProperty('SQUARE_LAST_ERROR');
  } catch (e) {
    props.setProperty('SQUARE_LAST_ERROR', nowIso_() + ' ' + String(e && e.message || e).slice(0, 200));
    throw e;
  }
  var n = 0;
  if (paidIds.length) {
    withLock_(function () {
      paidIds.forEach(function (id) {
        var r = confirmPayOne_({ id: id, pay: 'square', by: 'Square', baseUrl: base || baseOf_() });
        if (!r.already) n++;
      });
    });
  }
  return n;
}

/** 5分ごとに動く：Squareの支払い確認・未払いの自動取消・開催前のリマインド */
function 定期処理() {
  ensureHeaders_();
  var base = baseOf_();
  var apps = readAll_('applications').filter(function (a) { return a.state !== '取消'; });
  var props = PropertiesService.getScriptProperties();
  if (props.getProperty('SQUARE_TOKEN')) {
    try { sqSync_(apps.filter(function (a) { return !a.paid && a.pay === 'square'; }), base); } catch (e) { Logger.log(e); }
  }
  var evs = {};
  readAll_('events').forEach(function (e) { evs[e.event_id] = mergeEvent_(e, {}); });
  var now = new Date();
  var today = Utilities.formatDate(now, 'Asia/Tokyo', 'yyyy-MM-dd');
  var hour = Number(Utilities.formatDate(now, 'Asia/Tokyo', 'H'));
  readAll_('applications').forEach(function (a) {
    var ev = evs[a.event_id];
    if (!ev || a.state === '取消') return;
    // 未払いの自動取消（設定した時間を過ぎたもの。Squareの支払いのみ）
    if (ev.holdHours && !a.paid && a.pay === 'square' && now - new Date(a.created_at) > ev.holdHours * 3600000) {
      withLock_(function () {
        var cur = findApp_(a.id);
        if (cur.paid || cur.state === '取消') return;
        cur.state = '取消'; cur.cancelled_at = nowIso_();
        updateRow_('applications', cur);
        ticketsOfApp_(cur.id).forEach(function (t) { t.state = '取消'; updateRow_('tickets', t); });
        sendAppMail_(ev, cur, [], base, 'cancel');
      });
      return;
    }
    // 開催前のリマインド（開催日のN日前、朝9時以降に1回だけ）
    if (ev.remindDays && a.paid && !a.reminded_at && ev.date && hour >= 9) {
      var d = new Date(ev.date + 'T00:00:00+09:00');
      d.setDate(d.getDate() - ev.remindDays);
      var day = Utilities.formatDate(d, 'Asia/Tokyo', 'yyyy-MM-dd');
      if (today >= day && today <= ev.date) {
        withLock_(function () {
          var cur = findApp_(a.id);
          if (cur.reminded_at || cur.state === '取消') return;
          cur.reminded_at = nowIso_();
          updateRow_('applications', cur);
          sendAppMail_(ev, cur, ticketsOfApp_(cur.id), base, 'remind');
        });
      }
    }
  });
}

function ensureTrigger_() {
  try {
    var has = ScriptApp.getProjectTriggers().some(function (t) { return t.getHandlerFunction() === '定期処理'; });
    if (!has) ScriptApp.newTrigger('定期処理').timeBased().everyMinutes(5).create();
    return 'OK';
  } catch (e) {
    return '自動確認の設定ができませんでした。Apps Scriptで関数「Square連携の準備」を1回実行してください';
  }
}

/** コードを貼り替えたあと1回だけ実行：外部接続と自動実行の許可を出し、5分ごとの確認を動かす */
function Square連携の準備() {
  ensureHeaders_();
  var r = ensureTrigger_();
  UrlFetchApp.getRequest('https://connect.squareup.com/v2/locations');   // 外部接続の許可を出すため（実際には送らない）
  Logger.log('準備ができました。5分ごとの自動確認：' + r + '。次に管理画面の「会の設定」→「Square連携」でアクセストークンを保存してください。');
  return r;
}
