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
 */

// ───────── 定数 ─────────
var SHEETS = {
  events: ['event_id', 'is_main', 'status', 'title', 'date', 'start', 'open', 'deadline', 'venue', 'fee', 'cap', 'max_seats',
    'pays', 'cashNote', 'bank', 'qLabel', 'url', 'msg', 'tags',
    'mailFrom', 'mailSubj', 'mailBody', 'paidSubj', 'paidBody',
    'issuer', 'issuerAddr', 'invoiceNo', 'memberOn', 'memberText', 'memberURL', 'created_at', 'replyTo', 'bccTo'],
  applications: ['id', 'event_id', 'token', 'state', 'created_at', 'via', 'name', 'kana', 'zip', 'addr', 'tel', 'mail',
    'gender', 'age', 'seats', 'comps', 'member', 'join', 'source', 'sourceOther', 'question',
    'pay', 'amount', 'paid', 'paid_at', 'paid_by', 'receipt_needed', 'receipt_to', 'receipt_note', 'receipt_no', 'receipt_issued_at',
    'cat', 'maker', 'note', 'cancelled_at'],
  tickets: ['ticket_id', 'application_id', 'event_id', 'seat_no', 'holder', 'used_at', 'state'],
  mails: ['sent_at', 'application_id', 'event_id', 'kind', 'to', 'subject', 'body', 'receipt_no', 'result']
};

var PAY_LABEL = { cash: '現金', card: 'カード決済', qr: 'QRコード決済', bank: '銀行振込', free: '招待（無料）' };
var CATS = ['未分類', '一般', 'Zen関係者', '石川先生関係', '出版社関係', '生産者関係'];
var STATUSES = ['準備中', '受付中', '受付終了'];
var VIAS = ['電話', '店頭', 'メール', 'LINE・SNS', 'その他'];
var BOOL_COLS = { is_main: 1, memberOn: 1, paid: 1, receipt_needed: 1 };
var NUM_COLS = { fee: 1, cap: 1, max_seats: 1, seats: 1, amount: 1, seat_no: 1 };
var JSON_COLS = { pays: 1, comps: 1, source: 1 };

var SHOP = {
  name: '農と発酵 Zen',
  addr: '〒630-8115 奈良市大宮町七丁目2番地15号 ブランドール佐保川101 ／ TEL 0742-93-6611',
  invoiceNo: 'T2810848777275',
  email: 'noutohakkouzen@gmail.com'   // お客さまの返信先・控え（BCC）の送り先の初期値
};

var DEFAULT_EVENT = {
  is_main: false, status: '準備中', title: '新しい会（タイトル未定）', date: '', start: '19:00', open: '', deadline: '',
  venue: '', fee: 2000, cap: 60, max_seats: 4, pays: ['cash', 'card', 'qr'],
  cashNote: 'Zen店頭（事前）または当日の受付でお支払いください。',
  bank: '', qLabel: '登壇者に聞きたいこと', url: '', msg: '', tags: '',
  mailFrom: '農と発酵 Zen',
  mailSubj: '【受付完了】{会名} お申込みありがとうございます',
  mailBody: '{氏名} 様\n\nこのたびは「{会名}」にお申込みいただき、ありがとうございます。\n以下の内容で受け付けました。\n\n■申込番号 {申込番号}\n■日時 {日時}\n■会場 {会場}\n■席数 {席数}席\n■参加費 {金額}\n■お支払い方法 {支払方法}\n■お支払い状況 {支払状況}\n\n{支払案内}\n\n▼入場チケット（1席につき1枚。同伴の方にはそれぞれのURLをお送りください）\n{チケット}\n\n当日は受付でチケットのQRコードをお見せください。\nお支払い後のキャンセル・返金はできませんので、ご了承ください。',
  paidSubj: '【お支払い確認】{会名}',
  paidBody: '{氏名} 様\n\n「{会名}」の参加費 {金額} のお支払いを確認しました。ありがとうございます。\n\n■申込番号 {申込番号}\n■日時 {日時}\n■会場 {会場}\n\n▼入場チケット\n{チケット}\n\n当日は受付でチケットのQRコードをお見せください。',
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
var TIME_COLS = { start: 1, open: 1 };
function decode_(k, v) {
  if (Object.prototype.toString.call(v) === '[object Date]') {
    // シートを手で編集して日付・時刻に変わってしまった場合の救済
    if (DATE_COLS[k]) return Utilities.formatDate(v, 'Asia/Tokyo', 'yyyy-MM-dd');
    if (TIME_COLS[k]) return Utilities.formatDate(v, 'Asia/Tokyo', 'HH:mm');
    return v.toISOString();
  }
  if (BOOL_COLS[k]) return v === true || String(v).toUpperCase() === 'TRUE';
  if (NUM_COLS[k]) return v === '' || v === null ? '' : Number(v);
  if (JSON_COLS[k]) { try { return v ? JSON.parse(v) : []; } catch (e) { return []; } }
  return v === null || v === undefined ? '' : String(v);
}

function encode_(k, v) {
  if (BOOL_COLS[k]) return v ? 'TRUE' : 'FALSE';
  if (JSON_COLS[k]) return JSON.stringify(v || []);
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
  ev.max_seats = Math.min(20, Math.max(1, Math.floor(Number(ev.max_seats) || 4)));
  ev.pays = (ev.pays || []).filter(function (p) { return PAY_LABEL[p] && p !== 'free'; });
  if (STATUSES.indexOf(ev.status) < 0) ev.status = '準備中';
  ev.is_main = !!ev.is_main;
  ev.memberOn = !!ev.memberOn;
  return ev;
}

var PUBLIC_EVENT_KEYS = ['event_id', 'is_main', 'status', 'title', 'date', 'start', 'open', 'deadline', 'venue', 'fee', 'cap', 'max_seats',
  'pays', 'cashNote', 'bank', 'qLabel', 'url', 'memberOn', 'memberText', 'memberURL'];

function publicEvent_(ev) {
  var o = {};
  PUBLIC_EVENT_KEYS.forEach(function (k) { o[k] = ev[k]; });
  o.left = ev.cap - usedSeats_(ev.event_id);
  return o;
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
  var seats = Math.floor(Number(f.seats) || 1);
  if (seats < 1 || seats > ev.max_seats) throw new Error('席数は1〜' + ev.max_seats + '席で選んでください');
  var pay = str_(f.pay, 10);
  var allowed = ev.pays.slice();
  if (opt.proxy) allowed.push('free');
  if (allowed.indexOf(pay) < 0) throw new Error('お支払い方法を選んでください');
  var mail = str_(f.mail, 120);
  if (!opt.proxy) {
    ['kana', 'addr', 'tel', 'mail'].forEach(function (k) {
      if (!str_(f[k])) throw new Error('必須の項目が入力されていません');
    });
    if (!f.agree) throw new Error('キャンセル・返金についての同意が必要です');
  }
  if (mail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(mail)) throw new Error('メールアドレスの形式が正しくありません');
  var comps = (f.comps || []).slice(0, seats - 1).map(function (c) { return str_(c, 60); });
  while (comps.length < seats - 1) comps.push('');
  var free = pay === 'free';
  var receiptNeeded = !free && !!f.receipt_needed;
  return {
    event_id: ev.event_id, token: randStr_(16, 'abcdefghijkmnpqrstuvwxyz23456789'), state: '有効', created_at: nowIso_(),
    via: opt.proxy ? '代理入力・' + (VIAS.indexOf(f.via) >= 0 ? f.via : 'その他') : '',
    name: name, kana: str_(f.kana, 60), zip: str_(f.zip, 10), addr: str_(f.addr, 200), tel: str_(f.tel, 30), mail: mail,
    gender: str_(f.gender, 10), age: str_(f.age, 10), seats: seats, comps: comps,
    member: str_(f.member, 10), join: str_(f.join, 20),
    source: (f.source || []).map(function (s) { return str_(s, 20); }).slice(0, 10), sourceOther: str_(f.sourceOther, 200),
    question: str_(f.question, 2000),
    pay: pay, amount: free ? 0 : seats * ev.fee,
    paid: free || (opt.proxy && !!f.paid), paid_at: '', paid_by: '',
    receipt_needed: receiptNeeded, receipt_to: receiptNeeded ? str_(f.receipt_to, 80) : '',
    receipt_note: receiptNeeded ? (str_(f.receipt_note, 80) || 'イベント参加費として') : '',
    receipt_no: '', receipt_issued_at: '',
    cat: opt.proxy && CATS.indexOf(f.cat) >= 0 ? f.cat : '未分類',
    maker: opt.proxy ? str_(f.maker, 40) : '', note: opt.proxy ? str_(f.note, 500) : '', cancelled_at: ''
  };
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

function issueTickets_(app) {
  var used = {};
  readAll_('tickets').forEach(function (t) { used[t.ticket_id] = 1; });
  var list = [];
  for (var i = 1; i <= app.seats; i++) {
    var t = { ticket_id: newTicketId_(used), application_id: app.id, event_id: app.event_id, seat_no: i,
      holder: i === 1 ? app.name : (app.comps[i - 2] || ''), used_at: '', state: '有効' };
    appendRow_('tickets', t);
    list.push(t);
  }
  return list;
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
    if (app.seats > left) throw new Error(left > 0 ? '残り' + left + '席のため、お申込みできません' : '満席のため、お申込みできません');
    app.id = nextAppId_(ev.event_id);
    if (app.paid) { app.paid_at = nowIso_(); app.paid_by = proxy ? '代理入力' : ''; }
    if (app.paid && app.receipt_needed) { app.receipt_no = 'R-' + app.id; app.receipt_issued_at = nowIso_(); }
    appendRow_('applications', app);
    var tickets = issueTickets_(app);
    var mailed = '';
    if (app.mail && (!proxy || (req.form && req.form.sendMail))) {
      mailed = sendAppMail_(ev, app, tickets, req.baseUrl, 'apply');
    }
    return { ok: true, id: app.id, token: app.token, mailed: mailed };
  });
}

// ───────── メール ─────────
function ticketUrl_(base, tid) { return (base || '') + '#t-' + tid; }

function fill_(tpl, ev, app, tickets, base) {
  var payGuide = '';
  if (!app.paid) {
    if (app.pay === 'bank') payGuide = '【お振込先】' + (ev.bank || '追ってご案内します') + '\n【お振込金額】' + yen_(app.amount) +
      '\n【振込名義】「' + kata_(app.kana) + '」（お申込み時のお名前）でお振込みください。\n※ご家族など別のお名前で振り込まれる場合は、お手数ですがメールでお知らせください。\n※複数のお申込みをまとめて振り込まず、1件ずつお振込みください。\nお振込みを確認しましたら、受付完了のメールをお送りします。';
    else payGuide = '【お支払いについて】' + (ev.cashNote || '');
  }
  var map = {
    '{氏名}': app.name, '{会名}': ev.title, '{日時}': fmtDateTime_(ev), '{会場}': ev.venue || '追ってご案内します',
    '{席数}': String(app.seats), '{金額}': app.pay === 'free' ? '招待（無料）' : yen_(app.amount),
    '{申込番号}': app.id, '{支払方法}': PAY_LABEL[app.pay] || app.pay,
    '{支払状況}': app.paid ? 'お支払い済み' : '未払い',
    '{支払案内}': payGuide,
    '{チケット}': tickets.map(function (t) {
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
  s += '\n\n────────────\n' + (ev.issuer || SHOP.name) + '\n' + (ev.issuerAddr || '');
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
    '.amt{font-size:28px;border:2px solid #333;padding:12px;text-align:center;margin:24px 0}table{width:100%;border-collapse:collapse}td{padding:6px;border-bottom:1px solid #ccc}.r{text-align:right}</style></head><body>' +
    '<h1>領収書</h1><p class="r">No. ' + esc(app.receipt_no) + '<br>' + ds + '</p>' +
    '<p style="font-size:20px">' + esc(to) + '</p>' +
    '<div class="amt">金額　' + esc(yen_(app.amount)) + '（税込）</div>' +
    '<table><tr><td>但し</td><td>' + esc(app.receipt_note || 'イベント参加費として') + '</td></tr>' +
    '<tr><td>内訳</td><td>' + esc(ev.title) + '　参加費 ' + esc(yen_(ev.fee)) + ' × ' + app.seats + '席</td></tr>' +
    '<tr><td>内消費税等（10%）</td><td>' + esc(yen_(tax)) + '</td></tr></table>' +
    '<p>上記の金額を正に領収いたしました。</p>' +
    '<p class="r">' + esc(ev.issuer) + '<br>' + esc(ev.issuerAddr) + '<br>登録番号 ' + esc(ev.invoiceNo) + '</p></body></html>';
}

/** 返信先・控えのアドレス。空欄は SHOP.email、「なし」は送らない */
function mailAddr_(v) {
  v = String(v || '').trim();
  if (v === 'なし' || v === '-') return '';
  if (!v) return SHOP.email;
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v) ? v : SHOP.email;
}

/** kind: apply（申込時）／paid（支払い確認時）／resend（状態に応じて） */
function sendAppMail_(ev, app, tickets, base, kind) {
  if (!app.mail) return '';
  var usePaid = kind === 'paid' || (kind === 'resend' && app.paid && app.pay !== 'free');
  var subject = fill_(usePaid ? ev.paidSubj : ev.mailSubj, ev, app, tickets, base);
  var body = fill_(usePaid ? ev.paidBody : ev.mailBody, ev, app, tickets, base) + mailFooter_(ev, app);
  var opts = { name: ev.mailFrom || SHOP.name };
  var rt = mailAddr_(ev.replyTo), bc = mailAddr_(ev.bccTo);
  if (rt) opts.replyTo = rt;
  if (bc && bc !== app.mail) opts.bcc = bc;
  var withReceipt = app.paid && app.receipt_needed && app.receipt_no && (usePaid || kind === 'apply');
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
  if (req.pay && ev.pays.indexOf(req.pay) >= 0) a.pay = req.pay;
  a.paid = true;
  a.paid_at = nowIso_();
  a.paid_by = str_(req.by, 20) || '管理画面';
  if (a.receipt_needed && !a.receipt_no) { a.receipt_no = 'R-' + a.id; a.receipt_issued_at = nowIso_(); }
  updateRow_('applications', a);
  var mailed = '';
  if (req.sendMail !== false && a.mail) {
    var tickets = readAll_('tickets').filter(function (t) { return t.application_id === a.id && t.state !== '取消'; });
    mailed = sendAppMail_(ev, a, tickets, req.baseUrl, 'paid');
  }
  return { ok: true, mailed: mailed };
}

var PUBLIC_ = {
  events: function () {
    var evs = readAll_('events').map(publicEvent_);
    return { ok: true, events: evs };
  },
  apply: function (req) { return createApp_(req, false); },
  application: function (req) {
    var a = findApp_(str_(req.id));
    if (!req.token || a.token !== req.token) throw new Error('申込が見つかりません');
    var ev = findEvent_(a.event_id);
    var tickets = readAll_('tickets').filter(function (t) { return t.application_id === a.id && t.state !== '取消'; });
    return { ok: true, event: publicEvent_(ev), app: { id: a.id, name: a.name, seats: a.seats, pay: a.pay, amount: a.amount,
      paid: a.paid, mail: a.mail, join: a.join, state: a.state, kana: a.kana },
      tickets: tickets.map(publicTicket_) };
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
    return { ok: true, event: publicEvent_(ev), ticket: o };
  }
};

function publicTicket_(t) {
  return { ticket_id: t.ticket_id, seat_no: t.seat_no, holder: t.holder, used_at: t.used_at };
}

// ───────── 管理API ─────────
var ADMIN_ = {
  login: function () { return { ok: true }; },

  load: function () {
    return { ok: true, events: readAll_('events'), apps: readAll_('applications'), tickets: readAll_('tickets'),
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

  /** 入場受付。payNow=true なら未払いを支払い済みにしてから入場 */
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
      var info = { ticket_id: tid, name: a.name, holder: t.holder, seat_no: t.seat_no, seats: a.seats, app_id: a.id,
        paid: a.paid, amount: a.amount, pay: a.pay, event_title: ev.title, used_at: t.used_at };
      if (t.state === '取消' || a.state === '取消') return { ok: true, result: 'cancelled', info: info };
      if (t.event_id !== req.eventId) return { ok: true, result: 'otherevent', info: info };
      if (t.used_at) return { ok: true, result: 'used', info: info };
      if (!a.paid && !req.payNow && !req.force) return { ok: true, result: 'unpaid', info: info };
      if (!a.paid && req.payNow) {
        a.paid = true;
        a.paid_at = nowIso_();
        a.paid_by = '当日受付';
        if (req.pay && ev.pays.indexOf(req.pay) >= 0) a.pay = req.pay;
        if (a.receipt_needed && !a.receipt_no) { a.receipt_no = 'R-' + a.id; a.receipt_issued_at = nowIso_(); }
        updateRow_('applications', a);
        info.paid = true;
        if (a.mail && a.receipt_needed) {
          var ts = readAll_('tickets').filter(function (x) { return x.application_id === a.id && x.state !== '取消'; });
          sendAppMail_(ev, a, ts, req.baseUrl, 'paid');
        }
      }
      t.used_at = nowIso_();
      updateRow_('tickets', t);
      info.used_at = t.used_at;
      return { ok: true, result: 'ok', info: info };
    });
  },

  undoCheckin: function (req) {
    return withLock_(function () {
      var t = readAll_('tickets').filter(function (x) { return x.ticket_id === req.ticketId; })[0];
      if (!t) throw new Error('チケットが見つかりません');
      t.used_at = '';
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
