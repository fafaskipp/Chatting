// 1年分のためしのデータ（ダミー）をまとめて作る — 本番のデータ（data）には書かない
//
//   node tools/seed-year-demo.js            … data-demo フォルダに作る
//   node tools/seed-year-demo.js --fresh    … もう data-demo があるとき：古いほうは名前を変えて残し、新しく作る
//
//   そのあと：KAIGO_DEMO=1 DATA_DIR=data-demo PORT=3001 node server.js
//
// 入るもの：
//   ・過去：12か月前の1日から今日まで（8ユニット × 入所中8人、退所した人、記録・写真・予定、看護の作業とメモ、ご意見）
//   ・これから：1年先までの予定（受診・往診・面会・誕生日・季節の行事・毎週／毎月のくり返し）
//   ・報告：終わった月の月次報告と、年度の報告（--no-reports で作らない）
// ほかの指定：--dir <フォルダ>（名前に demo が入っていること） --port 3001（報告を作るあいだだけ使う）
//
// ・何万件もあるので、サーバーを通さずにデータベースへ直接書く。サーバーは止めてから動かす
// ・利用者のメモは【デモ】で始まる。名前はすべて架空
'use strict';

const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const crypto = require('crypto');
const { spawn } = require('child_process');

process.removeAllListeners('warning'); // node:sqlite の「実験中」の注意を出さない
const { openDatabase, nodeSupported } = require('../lib/sqlite-db');
const { UNIT } = require('../lib/schemas');
const { createNurseStorage } = require('../lib/nurse-storage');
const { createFeedback } = require('../lib/feedback');

const ROOT = path.join(__dirname, '..');
const args = process.argv.slice(2);
const val = (n, d) => (args.includes(n) ? args[args.indexOf(n) + 1] : d);
const DIR = path.resolve(val('--dir', process.env.DATA_DIR || path.join(ROOT, 'data-demo')));
const PORT = Number(val('--port', 3001));
const BASE = `http://127.0.0.1:${PORT}`;
const say = (s) => console.log('  ' + s);
function stop(msg) {
  console.log('\n  [!] ' + msg + '\n');
  process.exit(1);
}

// ---------- 日付 ----------
const z = (n) => String(n).padStart(2, '0');
const ymd = (d) => `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}`;
const NOW = new Date();
const TODAY = ymd(NOW);
const NOW_HM = `${z(NOW.getHours())}:${z(NOW.getMinutes())}`;
const toDate = (s) => new Date(Number(s.slice(0, 4)), Number(s.slice(5, 7)) - 1, Number(s.slice(8, 10)));
const addDays = (s, n) => {
  const d = toDate(s);
  d.setDate(d.getDate() + n);
  return ymd(d);
};
const START = ymd(new Date(NOW.getFullYear() - 1, NOW.getMonth(), 1)); // 12か月前の1日
const END = ymd(new Date(NOW.getFullYear() + 1, NOW.getMonth(), NOW.getDate())); // 1年先
const iso = (date, time) => new Date(`${date}T${time || '12:00'}:00`).toISOString();
const isPast = (date, time) => date < TODAY || (date === TODAY && time <= NOW_HM);
const diff = (a, b) => Math.round((toDate(b) - toDate(a)) / 86400000);

// ---------- 同じ結果になる乱数 ----------
let seed = 20260401;
const rand = () => {
  seed = (seed + 0x6d2b79f5) >>> 0;
  let t = seed;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const int = (a, b) => a + Math.floor(rand() * (b - a + 1));
const pick = (a) => a[Math.floor(rand() * a.length)];
const chance = (p) => rand() < p;
const newId = () => crypto.randomBytes(8).toString('hex');
const hm = (h1, h2) => `${z(int(h1, h2))}:${pick(['00', '10', '15', '20', '30', '40', '45', '50'])}`;

// ---------- 写真（小さな PNG をその場で描く。外部ライブラリなし） ----------
function png(w, h, paint) {
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const c = paint(x / w, y / h);
      const o = y * (w * 3 + 1) + 1 + x * 3;
      for (let k = 0; k < 3; k++) raw[o + k] = Math.max(0, Math.min(255, Math.round(c[k])));
    }
  }
  const chunk = (type, data) => {
    const td = Buffer.concat([Buffer.from(type), data]);
    const out = Buffer.alloc(8 + td.length);
    out.writeUInt32BE(data.length, 0);
    td.copy(out, 4);
    out.writeUInt32BE(zlib.crc32(td) >>> 0, 4 + td.length);
    return out;
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
const edge = (d, r, soft) => Math.max(0, Math.min(1, (r - d) / soft));
// きずの絵：level 0（治った）〜 8（いちばん大きい）。日がたつと小さくなるので「くらべる」で見てわかる
const cache = new Map();
function once(key, make) {
  if (!cache.has(key)) cache.set(key, make());
  return cache.get(key);
}
const woundPng = (level, v) =>
  once(`w${level}-${v}`, () => {
    const skin = [[232, 190, 160], [222, 178, 148], [238, 200, 174]][v % 3];
    const cx = 0.46 + 0.05 * (v % 3);
    return png(360, 270, (x, y) => {
      let c = mix(skin, [skin[0] - 34, skin[1] - 34, skin[2] - 32], (x - 0.3) * (x - 0.3) + y * 0.4);
      const wob = 1 + 0.07 * Math.sin(Math.atan2(y - 0.5, x - cx) * 3 + v) + 0.04 * Math.sin(Math.atan2(y - 0.5, x - cx) * 7);
      const d = Math.hypot((x - cx) * 1.3, y - 0.5) * wob;
      const r = 0.035 + level * 0.026;
      c = mix(c, [214, 122, 108], 0.75 * edge(d, r + 0.09, 0.1) * (level ? 1 : 0.35));
      if (level) c = mix(c, [168, 48, 46], 0.9 * edge(d, r, 0.03));
      if (level > 4) c = mix(c, [222, 190, 110], 0.6 * edge(d, r * 0.45, 0.04));
      if (y > 0.9 && x > 0.08 && x < 0.92) c = Math.floor(x * 50) % 5 ? [250, 250, 246] : [60, 60, 60]; // 下のものさし
      return c;
    });
  });
const SCENES = {
  meal: (x, y) => {
    const d = Math.hypot((x - 0.5) * 1.33, y - 0.52);
    if (Math.hypot((x - 0.4) * 1.33, y - 0.48) < 0.13) return [250, 250, 244];
    if (Math.hypot((x - 0.6) * 1.33, y - 0.45) < 0.1) return [214, 128, 74];
    if (Math.hypot((x - 0.56) * 1.33, y - 0.66) < 0.09) return [116, 170, 88];
    return d < 0.36 ? [240, 244, 248] : d < 0.39 ? [120, 150, 190] : [196, 158, 116];
  },
  craft: (x, y) => {
    const i = Math.floor(x * 5);
    const fx = x * 5 - i;
    const j = Math.floor(y * 4);
    const fy = y * 4 - j;
    return Math.abs(fx - 0.5) + Math.abs(fy - 0.5) < 0.38 ? [[238, 120, 130], [250, 200, 90], [120, 180, 220], [150, 200, 130]][(i + j) % 4] : [250, 246, 238];
  },
  flower: (x, y) => {
    for (const [a, b, c] of [[0.3, 0.4, [240, 150, 180]], [0.55, 0.3, [250, 190, 210]], [0.7, 0.52, [236, 130, 160]]]) {
      const t = Math.atan2(y - b, (x - a) * 1.33);
      const d = Math.hypot((x - a) * 1.33, y - b);
      if (d < 0.035) return [250, 210, 90];
      if (d < 0.1 + 0.05 * Math.cos(t * 5)) return c;
    }
    return y > 0.75 ? [130, 180, 110] : mix([190, 222, 244], [236, 244, 248], y);
  },
  room: (x, y) => {
    if (y > 0.7) return [200, 168, 130];
    if (x > 0.58 && x < 0.9 && y > 0.14 && y < 0.5) return Math.abs(x - 0.74) < 0.006 ? [250, 250, 250] : [180, 216, 240];
    if (x > 0.08 && x < 0.5 && y > 0.5) return y < 0.58 ? [250, 250, 250] : [150, 180, 210];
    return [244, 238, 226];
  },
};
const scenePng = (name) => once(`s${name}`, () => png(360, 270, SCENES[name]));
let photoCount = 0;
function writePhoto(dir, buf) {
  const file = `${newId()}.png`;
  fs.writeFileSync(path.join(dir, file), buf);
  photoCount++;
  return file;
}

// ---------- 名前（架空） ----------
const SUR = 'あべ阿部/いしだ石田/うえの上野/えんどう遠藤/おおた太田/かわむら川村/きむら木村/くどう工藤/こまつ小松/さかい酒井/しまだ島田/すぎやま杉山/せきぐち関口/たかぎ高木/ちば千葉/つちや土屋/なかがわ中川/にしむら西村/のぐち野口/はらだ原田/ひらの平野/ふくだ福田/ほんだ本田/まつもと松本/みうら三浦/むらかみ村上/もりた森田/やすだ安田/よこやま横山/わだ和田/おがわ小川/ごとう後藤/はしもと橋本/まえだ前田/あらい新井/くぼた久保田/たけうち竹内/はまだ浜田/みずの水野/おかだ岡田'
  .split('/').map((s) => s.match(/^([ぁ-ん]+)(.+)$/).slice(1));
const GIV = 'はなこ花子/きよし清/かずこ和子/しげる茂/ふみこ文子/いさむ勇/としこ敏子/みのる実/ひさこ久子/まさお正雄/ちよこ千代子/のぼる登/せつこ節子/たけし武/よしえ芳江/すすむ進/しずえ静江/おさむ修/みつこ光子/ひろし博/すみこ澄子/いちろう一郎/きみえ君江/つとむ勤/さだこ貞子'
  .split('/').map((s) => s.match(/^([ぁ-ん]+)(.+)$/).slice(1));
let nameNo = 0;
function nextName() {
  const s = SUR[nameNo % SUR.length];
  const g = GIV[(nameNo * 7 + Math.floor(nameNo / SUR.length) * 3) % GIV.length];
  nameNo++;
  return { name: `${s[1]} ${g[1]}`, kana: `${s[0]} ${g[0]}` };
}
const RES_MEMO = ['卵アレルギー', '右半身にまひあり。移乗は2人で介助', '食事はミキサー食・とろみつき', '転倒リスクが高い。夜間はセンサーマットを使用', '糖尿病（食事制限あり）', '難聴。大きな声でゆっくり話す', '認知症。夕方に落ち着かないことがある', '車いす使用。自走できる', '心不全。水分は1日1000mlまで', '昔の歌が好き。レクは積極的'];
const STAFF = ['田中', '佐藤', '鈴木', '山本', '中島', '井上', '松田', '林', '清水', '藤井', 'グエン', 'アユ'];
const NURSES = ['佐藤', '田中', '伊藤'];

// ---------- 記録の文 ----------
const bp = () => `${int(108, 148)}/${int(62, 88)}`;
const temp = () => `36.${int(1, 8)}`;
const NOTE = {
  食事: [() => `${pick(['朝食', '昼食', '夕食'])}は全量食べました。`, () => `${pick(['朝食', '昼食', '夕食'])}は${pick(['主食5割・副食7割', '主食8割・副食10割', '主食3割・副食5割'])}。${pick(['声かけでゆっくり食べられました。', '食欲が少し落ちています。', 'むせ込みはありません。'])}`, () => 'おやつのゼリーを喜んで食べました。', () => '食事中にむせ込みが2回ありました。姿勢を直し、見守りました。', () => '自分でスプーンを使って食べられました。'],
  水分: [() => `午前中の水分は${int(2, 5) * 100}mlでした。`, () => `1日の水分量は${int(7, 14) * 100}mlでした。`, () => 'お茶が進まないため、ゼリー飲料に変えて飲んでもらいました。'],
  排泄: [() => `排便が${int(1, 3)}日ぶりにありました。普通便・中等量です。`, () => 'トイレにお連れし、自分で排尿できました。', () => '夜間に失禁があり、パッドを交換しました。皮膚の発赤はありません。', () => '軟便が2回ありました。水分をすすめています。'],
  入浴: [() => '入浴しました。「気持ちよかった」と話されました。', () => '入浴を拒否されたため、清拭と着替えを行いました。', () => '機械浴で入浴しました。背中に軽い発赤があり、看護師に報告しました。', () => '入浴後、保湿剤を塗りました。'],
  '服薬・薬': [() => `${pick(['朝', '昼', '夕', '眠前'])}の薬を飲めました。`, () => '薬を口の中に残していたため、水分を足して飲みこみを確認しました。'],
  体調: [() => `体温${temp()}度、血圧${bp()}、脈拍${int(58, 88)}。安定しています。`, () => `体温37.${int(3, 9)}度。看護師に報告し、水分をすすめました。`, () => '咳と痰が多く、看護師に報告しました。', () => '両足に浮腫が見られます。足を上げて休んでもらいました。', () => `体温${temp()}度、SpO2 ${int(95, 98)}%。顔色よく過ごされています。`],
  睡眠: [() => '夜はよく眠れていました。', () => `${int(1, 3)}時ごろ目が覚め、しばらく付き添うと眠られました。`, () => '夜間に何度か居室から出てこられました。温かい飲み物をお出しし、落ち着かれました。'],
  'レク・活動': [() => '体操に参加されました。笑顔が見られました。', () => '折り紙に参加。集中して作っていました。', () => '歌の会で、昔の歌を一緒に歌われました。', () => 'テラスで日光浴をしました。', () => '塗り絵を1枚仕上げ、壁にかざりました。', () => '風船バレーに参加。声を出して楽しまれました。'],
  家族連絡: [() => `${pick(['娘さん', '息子さん', 'お孫さん', '奥様'])}が面会に来られました。`, () => 'ご家族に電話で近況をお伝えしました。', () => 'ご家族から着替えの差し入れがありました。', () => 'オンライン面会をしました。画面に手をふっておられました。'],
  ヒヤリハット: [() => '廊下でふらつき、転倒しそうになりました。職員が支えました。', () => '別の方の薬を渡しそうになりました。名前の確認で気づきました。', () => 'ベッドの柵を下げたまま離れそうになりました。すぐに戻しました。', () => '車いすのブレーキをかけ忘れ、動きそうになりました。', () => 'ベッドから一人で立ち上がろうとして、転落しそうになりました。', () => '食事の形態をまちがえて配膳しそうになりました。'],
  事故: [() => '居室で尻もちをついているところを発見。ケガはありません。看護師に報告しました。', () => '車いすへの移乗で、右腕に2cmの内出血ができました。看護師とご家族に報告しました。', () => 'トイレで転倒しました。左ひざに擦り傷あり。看護師が処置しました。', () => '夕食後の薬の飲み忘れがありました。看護師に報告し、様子を見ました。'],
};
const WEIGHT = Object.entries({ 食事: 24, 水分: 10, 排泄: 14, 入浴: 10, '服薬・薬': 7, 体調: 16, 睡眠: 9, 'レク・活動': 9, 家族連絡: 5, ヒヤリハット: 2, 事故: 0.45 });
// 冬は体調の記録、梅雨〜夏は水分、冬と夏はヒヤリが少し多い（グラフに月ごとの動きが出るように）
function category(month, risk) {
  const f = { 体調: [12, 1, 2].includes(month) ? 1.7 : 1, 水分: [6, 7, 8, 9].includes(month) ? 1.8 : 1, ヒヤリハット: ([12, 1, 2, 8].includes(month) ? 1.5 : 0.9) * risk, 事故: ([1, 2].includes(month) ? 1.5 : 0.9) * risk };
  const w = WEIGHT.map(([k, v]) => [k, v * (f[k] || 1)]);
  let r = rand() * w.reduce((s, x) => s + x[1], 0);
  for (const [k, v] of w) if ((r -= v) < 0) return k;
  return '食事';
}
const TIME_OF = { 食事: [8, 18], 睡眠: [5, 6], 入浴: [9, 15], 'レク・活動': [10, 15], 家族連絡: [10, 17] };
const SHARED = ['夜勤の申し送り：全員、落ち着いて就寝されました。', '午後にレクリエーションを行いました。', '居室の換気と手すりの消毒をしました。', 'シーツ交換を行いました。', '物品の補充をしました。おむつの残りが少なめです。', 'エアコンの点検がありました（30分ほど）。', '避難経路の確認をしました。', '申し送り：夜間の見守りを強めてください。'];
const SCENE_OF = { 食事: 'meal', 'レク・活動': 'craft', 家族連絡: 'room', 入浴: 'room' };

// ---------- 季節の行事（月, 日, 時刻, 題, メモ） ----------
const SEASON = [
  [1, 1, '10:00', '新年のあいさつ・おせち', '食堂に集まる'], [1, 7, '12:00', '七草がゆ', ''], [1, 15, '14:00', '新年会', '獅子舞の動画を見る'], [2, 3, '14:00', '節分・豆まき', '豆は小袋のまま使う（誤嚥に注意）'],
  [2, 14, '15:00', 'バレンタインのおやつ会', ''], [3, 3, '14:00', 'ひなまつり', '甘酒・ひなあられ'], [3, 11, '10:00', '避難訓練（地震）', '全員参加'], [4, 3, '13:30', 'お花見', '車いす4台。雨のときは中止'],
  [5, 5, '14:00', '端午の節句・菖蒲湯', ''], [5, 10, '14:00', '母の日のお茶会', 'カーネーションを配る'], [6, 21, '14:00', '父の日のお茶会', ''], [7, 7, '14:00', '七夕まつり', '短冊を書く'], [7, 25, '16:00', '夏まつり', '家族も参加。かき氷・盆おどり'],
  [8, 15, '10:30', 'お盆の会', ''], [9, 1, '10:00', '避難訓練（火災・夜間想定）', '消防署と合同'], [9, 21, '14:00', '敬老会', '記念写真をとる'], [10, 10, '10:30', 'ミニ運動会', '玉入れ・風船リレー'], [10, 31, '14:30', 'ハロウィンのおやつ会', ''],
  [11, 10, '13:30', '紅葉ドライブ', '2回に分けて出発'], [11, 20, '10:00', 'インフルエンザ予防接種', '問診票を前日までに集める'], [12, 24, '14:00', 'クリスマス会', '職員のハンドベル演奏'], [12, 28, '10:00', 'もちつき（見学）', '食べるのは代わりのおやつ'], [12, 30, '10:00', '大そうじ', ''],
];
const WEEKLY = [['体操の時間', '10:30', '食堂で行う'], ['歌の会', '14:00', ''], ['書道クラブ', '14:00', '準備：半紙・新聞紙'], ['訪問理美容', '09:30', '希望者は前日までに'], ['機能訓練（個別）', '11:00', ''], ['カラオケ', '15:00', '']];
const MONTHLY = [['誕生日会', '14:30', 'ケーキを用意する'], ['ユニット会議', '16:00', '議題は前日までに'], ['歯科の往診', '13:30', ''], ['体重測定', '10:00', '全員']];
const VISITS = ['内科受診', '整形外科受診', '眼科受診', '皮膚科受診', '循環器内科受診', '往診（内科）', '歯科受診', '泌尿器科受診'];

// ---------- 1ユニット分 ----------
const makePerson = (slot, room, createdAt) => ({ id: newId(), slot, ...nextName(), room, memo: `【デモ】${pick(RES_MEMO)}`, createdAt, risk: pick([0.5, 0.7, 1, 1, 1.6, 2.4]) });
const row = (p) => {
  const { risk, from, to, birth, ...x } = p;
  return x;
};

function buildUnit(cfg, idx, archive, nurseWork) {
  const dir = path.join(DIR, 'units', cfg.id);
  const uploads = path.join(dir, 'uploads');
  fs.mkdirSync(uploads, { recursive: true });
  const db = openDatabase({ file: path.join(dir, 'kaigo.db'), backupDir: path.join(dir, 'backups'), label: cfg.id, schema: UNIT, log: () => {} });
  const data = Object.assign(db.data, { patients: [], notes: [], events: [] });
  data.settings = { unitName: cfg.name, neighborUnit: '', archiveMigrated: iso(START, '09:00') };
  const span = diff(START, TODAY);

  // 入所中8人。うち1〜2人は、退所した人のあとに途中で入った人
  const people = [];
  const gone = [];
  const leavers = idx % 2 ? 1 : 2;
  for (let i = 0; i < 8; i++) {
    const roomNo = String(101 + (idx % 2) * 10 + i + Math.floor(idx / 2) * 100);
    const before = iso(addDays(START, -int(60, 900)), '10:00');
    if (i < leavers) {
      const out = addDays(START, Math.round(span * (i ? 0.62 + idx * 0.05 : 0.08 + idx * 0.1)) + int(0, 8));
      const old = makePerson(i + 1, roomNo, before);
      Object.assign(old, { from: START, to: out, dischargedAt: iso(out, '14:00') });
      gone.push(old);
      const inDay = addDays(out, int(5, 15));
      if (inDay < TODAY) people.push(Object.assign(makePerson(i + 1, roomNo, iso(inDay, '11:00')), { from: inDay }));
    } else people.push(Object.assign(makePerson(i + 1, roomNo, before), { from: START }));
  }
  const all = [...people, ...gone];
  for (const p of all) p.birth = `${z(int(1, 12))}-${z(int(1, 28))}`;

  const addNote = (o) => {
    const n = { id: newId(), date: o.date, time: o.time, patientId: o.p ? o.p.id : null, category: o.category, important: Boolean(o.important), author: o.author || pick(STAFF), text: o.text, media: o.media || [], createdBy: cfg.id, createdAt: iso(o.date, o.time), updatedAt: iso(o.date, o.time) };
    data.notes.push(n);
    return n;
  };
  const addEvent = (date, time, title, p, memo, extra) => {
    const made = date > TODAY ? addDays(TODAY, -int(0, 40)) : addDays(date, -int(3, 30));
    data.events.push({ id: newId(), date, time, title, patientId: p ? p.id : null, repeat: '', until: '', memo: memo || '', createdBy: cfg.id, createdAt: iso(made, '16:00'), updatedAt: iso(made, '16:00'), ...extra });
  };

  // 毎日の記録
  for (let day = START; day <= TODAY; day = addDays(day, 1)) {
    const here = all.filter((p) => p.from <= day && (!p.to || day <= p.to));
    const month = Number(day.slice(5, 7));
    for (let i = int(8, 12); i > 0; i--) {
      const p = pick(here);
      const cat = category(month, p.risk);
      const [a, b] = TIME_OF[cat] || [7, 20];
      const time = hm(a, b);
      if (!isPast(day, time)) continue;
      const text = pick(NOTE[cat])();
      const inc = cat === 'ヒヤリハット' || cat === '事故';
      const media = SCENE_OF[cat] && chance(0.045) ? Array.from({ length: int(1, 3) }, () => ({ file: writePhoto(uploads, scenePng(chance(0.25) ? 'flower' : SCENE_OF[cat])), type: 'image' })) : [];
      const n = addNote({ date: day, time, p, category: cat, text, important: inc || /37\.|看護師に報告/.test(text) || chance(0.03), media });
      // たまに直した記録・消した記録（ケアマネジャーの「修正・削除」の画面用）
      if (chance(0.006)) {
        const at = new Date(Date.parse(n.createdAt) + 1800000).toISOString();
        n.history = [{ at, by: cfg.id, byName: n.author, before: { date: n.date, time: n.time, patientId: n.patientId, category: n.category, important: n.important, author: n.author, text: n.text.slice(0, Math.max(6, Math.floor(n.text.length / 2))), media: [] } }];
        n.updatedAt = at;
      } else if (chance(0.004)) {
        n.deletedAt = new Date(Date.parse(n.createdAt) + 3600000).toISOString();
        n.deletedBy = cfg.name;
        if (diff(day, TODAY) > 30) Object.assign(n, { hiddenAt: iso(addDays(day, 31), '03:00'), hiddenBy: '30日経過' });
      }
    }
    if (chance(0.45) && isPast(day, '16:30')) addNote({ date: day, time: '16:30', category: 'その他', text: pick(SHARED), important: chance(0.1) });
  }

  // 予定：利用者ごと（受診・面会・誕生日・ケアプラン）。過去の受診には記録もつける
  const stopOf = (p) => p.to || END;
  for (const p of all) {
    const home = pick(VISITS);
    for (let d = addDays(p.from, int(3, 40)); d <= stopOf(p); d = addDays(d, int(28, 56))) {
      if (toDate(d).getDay() === 0) d = addDays(d, 1);
      if (d > stopOf(p)) break;
      const title = chance(0.6) ? home : pick(VISITS);
      const time = hm(9, 15);
      addEvent(d, time, title, p, pick(['保険証・お薬手帳を持っていく', '家族がつきそい', '車いすの車を予約', '', '']));
      if (d < TODAY) addNote({ date: d, time: '16:00', p, category: '受診', text: `${title.includes('往診') ? '往診がありました' : title.replace('受診', 'を受診しました')}。${pick(['薬は変更なしです。', '薬が1つ追加になりました。', '次回は1か月後です。', '血液検査をしました。結果は次回です。'])}`, important: chance(0.15) });
    }
    for (let d = addDays(p.from, int(2, 30)); d <= stopOf(p); d = addDays(d, int(18, 50))) addEvent(d, hm(10, 16), pick(['家族の面会', '家族の面会', 'オンライン面会', '家族と外出', '面会（娘さん）']), p, '');
    for (let y = Number(START.slice(0, 4)); y <= Number(END.slice(0, 4)); y++) {
      const d = `${y}-${p.birth}`;
      if (d >= p.from && d <= stopOf(p)) addEvent(d, '15:00', `${p.name.split(' ')[0]}様 誕生日`, p, 'お祝いカードを用意');
    }
    for (let d = addDays(p.from, int(20, 150)); d <= stopOf(p); d = addDays(d, 182)) addEvent(d, '14:00', 'ケアプランの見直し（担当者会議）', p, 'ケアマネジャー・看護師・家族');
  }
  // 予定：ユニット全体（季節の行事・くり返し）
  for (let y = Number(START.slice(0, 4)); y <= Number(END.slice(0, 4)); y++) {
    for (const [m, d, time, title, memo] of SEASON) {
      const day = `${y}-${z(m)}-${z(d)}`;
      if (day >= START && day <= END) addEvent(day, time, title, null, memo);
      if (day >= START && day < TODAY) addNote({ date: day, time: '16:00', category: 'レク・活動', text: `「${title}」を行いました。${pick(['みなさん笑顔で参加されました。', '写真をろうかにはりました。', '予定どおり終わりました。'])}`, media: [{ file: writePhoto(uploads, scenePng(pick(['craft', 'flower', 'meal']))), type: 'image' }] });
    }
  }
  for (let k = 0; k < 3; k++) {
    const [title, time, memo] = WEEKLY[(idx + k * 2) % WEEKLY.length];
    addEvent(addDays(START, (idx + k * 2) % 7), time, title, null, memo, { repeat: 'weekly' });
  }
  MONTHLY.forEach(([title, time, memo], k) => addEvent(`${START.slice(0, 8)}${z(4 + ((idx * 3 + k * 6) % 24))}`, time, title, null, memo, { repeat: 'monthly' }));

  // 退所した人は、記録・予定・写真ごと data/archive へ
  for (const p of gone) {
    const mine = (x) => x.patientId === p.id;
    const notes = data.notes.filter(mine);
    for (const m of notes.flatMap((n) => n.media)) fs.renameSync(path.join(uploads, m.file), path.join(archive.uploads, m.file));
    archive.data.patients.push({ ...row(p), slot: null, fromUnit: cfg.id, fromSlot: p.slot, dischargedBy: cfg.name, updatedAt: p.dischargedAt });
    archive.data.notes.push(...notes);
    archive.data.events.push(...data.events.filter(mine));
    data.notes = data.notes.filter((x) => !mine(x));
    data.events = data.events.filter((x) => !mine(x));
  }
  data.patients = people.map(row);
  data.notes.sort((a, b) => (a.createdAt < b.createdAt ? -1 : 1));
  data.version = 1;
  db.save(data);
  db.close();
  for (const p of all) nurseWork.push({ unit: cfg.id, p });
  const future = data.events.filter((e) => e.date > TODAY).length;
  say(`✓ ${cfg.name}：入所中 ${people.length}人・退所 ${gone.length}人・記録 ${data.notes.length}件・予定 ${data.events.length}件（これから ${future}件＋くり返し ${3 + MONTHLY.length}件）`);
  return { notes: data.notes.length, events: data.events.length, gone: gone.length };
}

// ---------- 看護（作業・実施・メモ・写真） ----------
const SLOT_TIME = { asa: [8, 9], hiru: [12, 13], yu: [17, 18], neru: [20, 21] };
const WOUNDS = [['仙骨部の褥瘡　洗浄 → 軟膏 → ガーゼ', 'asa', 40, 90, 8], ['右足のきず　洗浄 → ワセリン → 絆創膏', 'hiru', 14, 35, 5], ['左かかとの発赤　保護フィルム', 'asa', 12, 30, 3], ['右ひじの表皮剥離　テープで保護', 'yu', 10, 28, 5], ['背部の湿疹　軟膏を塗る', 'yu', 14, 40, 4], ['左ひざの擦り傷　消毒 → ガーゼ', 'hiru', 8, 20, 4]];
const STANDING = [['薬', '点眼（両目）', 'time', '08:30'], ['薬', '眠前薬の確認', 'neru', ''], ['処置', '湿布（腰）', 'yu', ''], ['処置', '両足の保湿剤', 'hiru', ''], ['薬', '血圧の薬（朝食後）', 'asa', ''], ['その他', '血糖測定', 'time', '07:30'], ['その他', '血圧測定', 'asa', '']];
const SHORT = [['薬', '抗生剤（朝食後）', 'asa', '1w'], ['薬', '抗生剤の点眼', 'time', '3d', '14:00'], ['排便', '排便がなければ看護師に連絡', 'yu', 'today'], ['排便', '下剤のあとの排便確認', 'asa', '3d'], ['その他', '体温を朝・夕に確認', 'yu', '3d'], ['その他', '水分量の確認', 'yu', '1w'], ['その他', '採血（空腹時）', 'asa', 'today']];
const MEMO = {
  転倒: ['居室で尻もち。外傷なし。バイタル変化なし。', 'トイレで転倒。頭部の打撲なし。24時間は様子を見る。', '車いすからずり落ち。痛みの訴えなし。'],
  皮膚: ['背部に発赤2cm。体位変換の回数を増やす。', '両足に乾燥あり。保湿剤を開始。', '右腕に内出血3cm。広がりなし。', 'かかとの発赤は消えた。クッションは続ける。'],
  体調: ['37.4℃。水分をすすめる。夕方に再検温。', '咳あり。SpO2 96%。明日の往診で相談。', '食事量が落ちている。体重を週1回はかる。', '血圧が高め（158/90）。安静後に再測定し138/80。'],
  お風呂: ['入浴前の血圧が高く、清拭に変更。', '入浴後、両足に保湿剤を塗布。', '創部はフィルムで保護して入浴可。'],
  その他: ['家族より、次の受診に同行したいと連絡あり。', '薬の飲みこみが悪い。粉砕を薬局に相談。', '主治医より、今の薬を続けると返事あり。', 'ケアプランの会議で、昼の離床時間を長くすることに決定。'],
};

function buildNurse(work) {
  const st = createNurseStorage({ dataDir: DIR, localDate: () => TODAY, log: () => {} });
  const { data } = st;
  let done = 0;
  const people = work.length;
  const addDone = (t, last) => {
    for (let d = t.startDate; d <= last; d = addDays(d, 1)) {
      const [a, b] = SLOT_TIME[t.slot] || [];
      const time = t.slot === 'time' ? `${t.time.slice(0, 3)}${z(Math.min(59, Number(t.time.slice(3)) + int(0, 20)))}` : `${z(int(a, b))}:${z(int(0, 59))}`;
      if (!isPast(d, time) || chance(d === TODAY ? 0.15 : 0.03)) continue;
      st.addDone({ taskId: t.id, date: d, doneAt: `${d} ${time}`, author: pick(NURSES), account: 'nurse' });
      done++;
    }
  };
  const photo = (level, v, date) => ({ file: writePhoto(st.uploadDir, woundPng(level, v)), at: `${date} ${z(int(9, 11))}:${z(int(0, 59))}`, author: pick(NURSES) });
  const addTask = (w, o) => {
    const by = pick(NURSES);
    const t = { id: newId(), unit: w.unit, patientId: w.p.id, category: o.category, text: o.text, slot: o.slot, time: o.time || '', repeat: o.repeat || 'daily', startDate: o.start, photos: o.photos || [], createdAt: `${o.start} 07:${z(int(10, 25))}`, createdBy: by };
    if (o.repeat && o.repeat !== 'daily') t.untilDate = addDays(o.start, { today: 0, '3d': 2, '1w': 6 }[o.repeat]);
    let last = w.p.to || TODAY;
    if (t.untilDate && t.untilDate < last) {
      last = t.untilDate;
      Object.assign(t, { endedAt: `${last} 23:59`, endReason: 'period', endedBy: '自動（期間終了）' });
    } else if (o.end && o.end < last) {
      last = o.end;
      Object.assign(t, { endedAt: `${last} 18:${z(int(0, 59))}`, endReason: o.reason || 'healed', endedBy: pick(NURSES) });
    } else if (w.p.to) Object.assign(t, { endedAt: `${last} 14:00`, endReason: 'discharged', endedBy: '自動（退所）' });
    data.tasks.push(t);
    addDone(t, last);
  };

  for (const w of work) {
    const { p } = w;
    const last = p.to || TODAY;
    const rest = diff(p.from, last);
    if (rest < 10) continue;
    // ずっと続く作業（半分の人）
    if (chance(0.5)) {
      const [category, text, slot, time] = pick(STANDING);
      addTask(w, { category, text, slot, time, start: addDays(p.from, int(0, Math.min(60, rest - 5))) });
    }
    if (chance(0.3)) {
      const [category, text, slot, time] = pick(STANDING);
      const s = int(0, Math.floor(rest / 2));
      addTask(w, { category, text, slot, time, start: addDays(p.from, s), end: addDays(p.from, s + int(20, 120)), reason: 'stopped' });
    }
    // きずの処置：写真が何日もたまって、だんだん小さくなる
    for (let d = addDays(p.from, int(5, 120)); d < last; d = addDays(d, int(70, 190))) {
      const [text, slot, a, b, level] = pick(WOUNDS);
      const len = int(a, b);
      const v = int(0, 2);
      const photos = [];
      for (let k = 0; k <= len; k += int(3, 6)) {
        const day = addDays(d, k);
        if (day > last || !isPast(day, '12:00')) break;
        const lv = Math.max(0, Math.min(8, Math.round(level * (1 - k / len) + (chance(0.15) ? 1 : 0))));
        for (let c = chance(0.3) ? 2 : 1; c > 0; c--) photos.push(photo(lv, v, day));
      }
      addTask(w, { category: '処置', text, slot, start: d, end: addDays(d, len), photos });
    }
    // 短い作業
    for (let d = addDays(p.from, int(2, 40)); d <= last; d = addDays(d, int(20, 60))) {
      const [category, text, slot, repeat, time] = pick(SHORT);
      addTask(w, { category, text, slot, repeat, time, start: d });
    }
    // メモ
    for (let d = addDays(p.from, int(0, 14)); d <= last; d = addDays(d, int(7, 24))) {
      const time = `${z(int(9, 17))}:${z(int(0, 59))}`;
      if (!isPast(d, time)) break;
      const type = pick(['転倒', '皮膚', '皮膚', '体調', '体調', 'お風呂', 'その他']);
      const photos = type === '皮膚' && chance(0.5) ? Array.from({ length: int(1, 4) }, () => photo(int(1, 3), int(0, 2), d)) : [];
      data.memos.push({ id: newId(), unit: w.unit, patientId: p.id, type, text: pick(MEMO[type]), photos, createdAt: `${d} ${time}`, author: pick(NURSES) });
    }
  }
  data.tasks.sort((a, b) => (a.createdAt < b.createdAt ? -1 : 1));
  data.memos.sort((a, b) => (a.createdAt < b.createdAt ? -1 : 1));
  st.save();
  st.close();
  const open = data.tasks.filter((t) => !t.endedAt).length;
  say(`✓ 看護：${people}人・作業 ${data.tasks.length}件（いま続いているもの ${open}件）・実施 ${done}回・メモ ${data.memos.length}件`);
}

// ---------- ご意見ボックス ----------
const OPINIONS = [
  ['wish', '写真をまとめて入れたい', '1枚ずつ選ぶのは時間がかかります。', 'done', '一度に何枚も選べるようになりました'], ['problem', '夜に画面がまぶしい', '夜勤のとき、画面が明るすぎます。', 'doing', ''], ['hope', '予定の色分けがほしい', '受診と行事を色で分けたいです。', 'review', ''],
  ['problem', 'ログアウトしてしまう', '昼休みのあと、もう一度ログインが必要です。', 'done', '時間を長くしました'], ['wish', '入浴の表を印刷したい', '1週間分を紙で出したいです。', 'approved', ''], ['hope', '文字をもっと大きく', '小さくて読みにくいところがあります。', 'done', '文字の大きさを選べるようにしました'],
  ['wish', '音声で入力したい', '手がぬれているときに便利だと思います。', 'review', ''], ['problem', 'ひらがなの名前で探せない', '名前の読みで探せると助かります。', 'done', '読みでも探せます'], ['hope', '朝の申し送りだけ見たい', '重要な記録だけを集めた画面がほしいです。', 'doing', ''],
  ['wish', '他の施設にもメールで送りたい', '記録をメールで送る機能がほしいです。', 'rejected', '個人情報を守るため、施設の外へは送れません'], ['hope', 'ふりがなを全部につけてほしい', '外国人スタッフが読みやすくなります。', 'approved', ''], ['problem', '写真の向きが横になる', 'タブレットでとると横向きになることがあります。', 'new', ''],
  ['wish', '予定を来年分まで入れたい', '年間行事を先に入れておきたいです。', 'new', ''], ['hope', '看護師のメモをユニットでも見たい', '処置の変わったところがわかると安心です。', 'new', ''],
];
const COMMENTS = ['うちのユニットでも同じです。', '賛成です。', 'あると助かります。', '急ぎではないですが、ほしいです。', '夜勤のときに特に困ります。', 'どうやって使うのか、説明もほしいです。'];
function buildFeedback(units) {
  createFeedback({ dataDir: DIR, log: () => {} }); // 表を作る
  const { DatabaseSync } = require('node:sqlite');
  const db = new DatabaseSync(path.join(DIR, 'feedback', 'feedback.db'));
  const span = diff(START, TODAY) - 4;
  db.exec('BEGIN');
  OPINIONS.forEach(([kind, title, body, status, reason], i) => {
    const day = addDays(START, 2 + Math.round((span * i) / OPINIONS.length));
    const after = (n) => iso(addDays(day, Math.min(n, Math.max(0, diff(day, TODAY) - 1))), hm(9, 17));
    const from = i % 6 === 5 ? { id: 'nurse', role: 'nurse', unit: '' } : { id: units[(i * 3) % units.length].id, role: 'unit', unit: units[(i * 3) % units.length].id };
    const id = newId();
    const at = iso(day, '08:40');
    const changed = status === 'new' ? null : after(14);
    let latest = changed || at;
    const voters = [...units.map((u) => u.id), 'nurse'].filter((a) => a !== from.id && chance(0.6));
    for (const a of voters) db.prepare('INSERT INTO votes VALUES (?, ?, ?, ?)').run(id, a, chance(status === 'rejected' ? 0.35 : 0.9) ? 1 : -1, after(3));
    for (let k = int(0, 4); k > 0; k--) {
      const u = pick(units).id;
      const t = after(int(1, 12));
      if (t > latest) latest = t;
      db.prepare('INSERT INTO comments (id, item_id, account, role, unit, text, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)').run(newId(), id, u, 'unit', u, pick(COMMENTS), t);
    }
    db.prepare('INSERT INTO items (id, kind, title, body, account, role, unit, created_at, activity_at, status, status_reason, status_at, status_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .run(id, kind, title, body, from.id, from.role, from.unit, at, latest, status, reason, changed, changed ? 'care' : null);
  });
  db.exec('COMMIT');
  db.close();
  say(`✓ ご意見：${OPINIONS.length}件`);
}

// ---------- 報告（ためし用のサーバーを一時的に動かして作る） ----------
const started = () => fetch(`${BASE}/api/started`, { signal: AbortSignal.timeout(1500) }).then(() => true, () => false);
async function buildReports() {
  say('月次報告を作っています（PDF なので、数分かかることがあります）…');
  const server = spawn(process.execPath, ['server.js'], { cwd: ROOT, stdio: 'ignore', env: { ...process.env, KAIGO_DEMO: '1', DATA_DIR: DIR, PORT: String(PORT) } });
  const bye = () => server.kill();
  process.on('exit', bye);
  process.on('SIGINT', () => process.exit(1));
  try {
    for (let i = 0; !(await started()); i++) {
      if (i > 60 || server.exitCode !== null) throw new Error('ためし用のサーバーが起動しません');
      await new Promise((r) => setTimeout(r, 500));
    }
    const login = await fetch(`${BASE}/api/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: 'care', password: 'care' }) });
    if (!login.ok) throw new Error('care でログインできません');
    const Cookie = login.headers.get('set-cookie').split(';')[0];
    const make = async (kind, period) => {
      const r = await fetch(`${BASE}/api/care/reports`, { method: 'POST', headers: { 'Content-Type': 'application/json', Cookie }, body: JSON.stringify({ kind, period }) });
      const x = await r.json();
      if (!r.ok) throw new Error(`${period}: ${x.error}`);
      say(`✓ ${kind === 'month' ? '月次報告' : '年度報告'} ${period}（${x.status === 'ok' ? 'PDF' : 'HTML のみ'}）`);
    };
    const years = new Set();
    for (let d = toDate(START); ymd(d).slice(0, 7) < TODAY.slice(0, 7); d.setMonth(d.getMonth() + 1)) {
      await make('month', ymd(d).slice(0, 7));
      years.add(d.getMonth() >= 3 ? d.getFullYear() : d.getFullYear() - 1);
    }
    for (const y of years) await make('year', String(y));
  } finally {
    const closed = new Promise((r) => (server.exitCode !== null ? r() : server.once('exit', r)));
    bye();
    await closed;
  }
}

(async () => {
  if (!nodeSupported()) stop('Node.js 22.13 ke atas diperlukan.');
  if (!/demo/i.test(path.basename(DIR))) stop(`Nama folder harus mengandung "demo" supaya data asli tidak tersentuh: ${DIR}`);
  if (await started()) stop(`Port ${PORT} sedang dipakai. Hentikan dulu server demo (Ctrl+C), lalu jalankan lagi. Atau pakai --port lain.`);
  if (fs.existsSync(DIR) && fs.readdirSync(DIR).length) {
    if (!args.includes('--fresh')) stop(`Folder ${path.basename(DIR)} sudah ada isinya. Pakai --fresh: folder lama diganti nama (tidak dihapus), lalu dibuat yang baru.`);
    const old = `${DIR}-lama-${TODAY}-${NOW_HM.replace(':', '')}${z(NOW.getSeconds())}`;
    fs.renameSync(DIR, old);
    say(`Folder lama disimpan sebagai ${path.basename(old)}.`);
  }
  const units = JSON.parse(fs.readFileSync(process.env.UNITS_FILE || path.join(ROOT, 'units.json'), 'utf8'));
  say(`${START} 〜 ${TODAY} の記録と、${END} までの予定を作ります。`);

  const adir = path.join(DIR, 'archive');
  const archive = { uploads: path.join(adir, 'uploads') };
  fs.mkdirSync(archive.uploads, { recursive: true });
  const adb = openDatabase({ file: path.join(adir, 'kaigo.db'), backupDir: path.join(adir, 'backups'), label: 'archive', schema: UNIT, log: () => {} });
  archive.data = adb.data;
  const work = [];
  const sum = { notes: 0, events: 0, gone: 0 };
  units.forEach((u, i) => {
    const r = buildUnit(u, i, archive, work);
    for (const k of Object.keys(sum)) sum[k] += r[k];
  });
  adb.save(adb.data);
  adb.close();
  say(`✓ 退所した人：${sum.gone}人・記録 ${archive.data.notes.length}件`);
  buildNurse(work);
  buildFeedback(units);
  if (!args.includes('--no-reports')) await buildReports();
  const dir = path.relative(process.cwd(), DIR) || DIR;
  console.log(`
  Selesai: ${(sum.notes + archive.data.notes.length).toLocaleString('en-US')} catatan, ${(sum.events + archive.data.events.length).toLocaleString('en-US')} agenda, ${photoCount.toLocaleString('en-US')} foto.
  Jalankan server demo:
    Linux:    KAIGO_DEMO=1 DATA_DIR=${dir} PORT=${PORT} node server.js
    Windows:  set KAIGO_DEMO=1&& set DATA_DIR=${dir}&& set PORT=${PORT}&& node server.js
  Buka http://localhost:${PORT} — login: ID dan password sama (care, nurse, ${units.map((u) => u.id).join(', ')}).
`);
})().catch((err) => {
  console.error('\n  [!] ' + err.message + '\n');
  process.exit(1);
});
