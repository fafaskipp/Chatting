// ケアマネジャーのページのためしのデータ（ダミー）を入れる — 本番のデータとは別のサーバーで使う
//   1) ためし用のサーバーを、別のフォルダ・別のポートで起動する
//        Windows:  set DATA_DIR=data-demo&& set PORT=3001&& node server.js
//        Linux:    DATA_DIR=data-demo PORT=3001 node server.js
//   2) 利用者を入れる：      node tools/seed-demo.js --url http://localhost:3001
//   3) 看護のデータ：        node tools/seed-nurse-demo.js --url http://localhost:3001
//   4) ケアマネのデータ：    node tools/seed-care-demo.js --url http://localhost:3001
//        [--passwords momo=abcd,nurse=xxxx,care=yyyy]
// 入るもの：退所した方 4人（記録・予定・写真・動画・看護のメモと作業）、うち1人はゴミ箱、
//           前の月と今月の月次報告
// ・まちがえて本番（ポート 3000）に入れないよう、3000 には --force がないと入れない
// ・文の先頭に【デモ】がつくので、本物と見分けられる
'use strict';

const zlib = require('zlib');
const args = process.argv.slice(2);
const val = (n, d) => (args.includes(n) ? args[args.indexOf(n) + 1] : d);
const FORCE = args.includes('--force');
const BASE = val('--url', 'http://localhost:3001').replace(/\/$/, '');
const PASSWORDS = Object.fromEntries(val('--passwords', '').split(',').filter(Boolean).map((x) => x.split('=')));
const jar = {};

// 小さな動画（2秒・ためし用）
const VIDEO = Buffer.from('AAAAIGZ0eXBpc29tAAACAGlzb21pc28yYXZjMW1wNDEAAAQEbW9vdgAAAGxtdmhkAAAAAAAAAAAAAAAAAAAD6AAAB9AAAQAAAQAAAAAAAAAAAAAAAAEAAAAAAAAAAAAAAAAAAAABAAAAAAAAAAAAAAAAAABAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAgAAAy50cmFrAAAAXHRraGQAAAADAAAAAAAAAAAAAAABAAAAAAAAB9AAAAAAAAAAAAAAAAAAAAAAAAEAAAAAAAAAAAAAAAAAAAABAAAAAAAAAAAAAAAAAABAAAAAAKAAAAB4AAAAAAAkZWR0cwAAABxlbHN0AAAAAAAAAAEAAAfQAAAIAAABAAAAAAKmbWRpYQAAACBtZGhkAAAAAAAAAAAAAAAAAAAoAAAAUABVxAAAAAAALWhkbHIAAAAAAAAAAHZpZGUAAAAAAAAAAAAAAABWaWRlb0hhbmRsZXIAAAACUW1pbmYAAAAUdm1oZAAAAAEAAAAAAAAAAAAAACRkaW5mAAAAHGRyZWYAAAAAAAAAAQAAAAx1cmwgAAAAAQAAAhFzdGJsAAAAwXN0c2QAAAAAAAAAAQAAALFhdmMxAAAAAAAAAAEAAAAAAAAAAAAAAAAAAAAAAKAAeABIAAAASAAAAAAAAAABFUxhdmM2MC4zMS4xMDIgbGlieDI2NAAAAAAAAAAAAAAAGP//AAAAN2F2Y0MBZAAM/+EAGmdkAAyscgRChH5cBEAAAAMAQAAABQPFCmEYAQAGaOhDssiw/fj4AAAAABBwYXNwAAAAAQAAAAEAAAAUYnRydAAAAAAAAF+gAABfoAAAABhzdHRzAAAAAAAAAAEAAAAUAAAEAAAAABRzdHNzAAAAAAAAAAEAAAABAAAAiGN0dHMAAAAAAAAADwAAAAEAAAgAAAAAAQAAHAAAAAABAAAMAAAAAAIAAAAAAAAAAgAABAAAAAABAAAYAAAAAAEAAAgAAAAAAQAAAAAAAAACAAAEAAAAAAEAABgAAAAAAQAACAAAAAABAAAAAAAAAAIAAAQAAAAAAQAAEAAAAAACAAAEAAAAABxzdHNjAAAAAAAAAAEAAAABAAAAFAAAAAEAAABkc3RzegAAAAAAAAAAAAAAFAAABy8AAAKpAAABIAAAAKIAAACZAAAAgQAAAGMAAAIDAAABCAAAAHAAAACnAAAAiAAAAaYAAADBAAAAYAAAAHwAAACfAAAA/wAAANoAAABsAAAAFHN0Y28AAAAAAAAAAQAABDQAAABidWR0YQAAAFptZXRhAAAAAAAAACFoZGxyAAAAAAAAAABtZGlyYXBwbAAAAAAAAAAAAAAAAC1pbHN0AAAAJal0b28AAAAdZGF0YQAAAAEAAAAATGF2ZjYwLjE2LjEwMAAAAAhmcmVlAAAX8G1kYXQAAAK9BgX//7ncRem95tlIt5Ys2CDZI+7veDI2NCAtIGNvcmUgMTY0IHIzMTA4IDMxZTE5ZjkgLSBILjI2NC9NUEVHLTQgQVZDIGNvZGVjIC0gQ29weWxlZnQgMjAwMy0yMDIzIC0gaHR0cDovL3d3dy52aWRlb2xhbi5vcmcveDI2NC5odG1sIC0gb3B0aW9uczogY2FiYWM9MSByZWY9MTYgZGVibG9jaz0xOjA6MCBhbmFseXNlPTB4MzoweDEzMyBtZT11bWggc3VibWU9MTAgcHN5PTEgcHN5X3JkPTEuMDA6MC4wMCBtaXhlZF9yZWY9MSBtZV9yYW5nZT0yNCBjaHJvbWFfbWU9MSB0cmVsbGlzPTIgOHg4ZGN0PTEgY3FtPTAgZGVhZHpvbmU9MjEsMTEgZmFzdF9wc2tpcD0xIGNocm9tYV9xcF9vZmZzZXQ9LTIgdGhyZWFkcz0zIGxvb2thaGVhZF90aHJlYWRzPTEgc2xpY2VkX3RocmVhZHM9MCBucj0wIGRlY2ltYXRlPTEgaW50ZXJsYWNlZD0wIGJsdXJheV9jb21wYXQ9MCBzdGl0Y2hhYmxlPTEgY29uc3RyYWluZWRfaW50cmE9MCBiZnJhbWVzPTggYl9weXJhbWlkPTIgYl9hZGFwdD0yIGJfYmlhcz0wIGRpcmVjdD0zIHdlaWdodGI9MSBvcGVuX2dvcD0wIHdlaWdodHA9MiBrZXlpbnQ9MjUwIGtleWludF9taW49MTAgc2NlbmVjdXQ9NDAgaW50cmFfcmVmcmVzaD0wIHJjX2xvb2thaGVhZD02MCByYz1jcmYgbWJ0cmVlPTEgY3JmPTQwLjAgcWNvbXA9MC42MCBxcG1pbj0wIHFwbWF4PTY5IHFwc3RlcD00IGlwX3JhdGlvPTEuNDAgYXE9MToxLjAwAIAAAARqZYiBAAa/1CfPQFQ8rtIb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', 'base64');

// ---------- 写真（外部ライブラリなしで PNG を作る） ----------
const CRC = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return (buf) => {
    let c = 0xffffffff;
    for (const b of buf) c = t[(c ^ b) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
})();
function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(CRC(td));
  return Buffer.concat([len, td, crc]);
}
function makePng(w, h, [r, g, b]) {
  const rows = [];
  for (let y = 0; y < h; y++) {
    const row = Buffer.alloc(1 + w * 3);
    for (let x = 0; x < w; x++) {
      const f = 0.5 + 0.5 * (x / w) * (1 - (y / h) * 0.4);
      row[1 + x * 3] = Math.min(255, r * f);
      row[2 + x * 3] = Math.min(255, g * f);
      row[3 + x * 3] = Math.min(255, b * f);
    }
    rows.push(row);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(Buffer.concat(rows))), chunk('IEND', Buffer.alloc(0))]);
}

// ---------- API ----------
async function login(id) {
  const res = await fetch(BASE + '/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id, password: PASSWORDS[id] || id }) });
  if (!res.ok) throw new Error(`${id} でログインできません（パスワードを変えたときは --passwords ${id}=パスワード）`);
  jar[id] = (res.headers.get('set-cookie') || '').split(';')[0];
}
async function call(who, method, path, body) {
  const res = await fetch(BASE + path, { method, headers: { Cookie: jar[who], ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`${method} ${path}: ${data.error || res.status}`);
  return data;
}
async function upload(who, path, buf, name) {
  const res = await fetch(BASE + path, { method: 'POST', headers: { 'x-filename': name, Cookie: jar[who] }, body: buf });
  const data = await res.json();
  if (!res.ok) throw new Error('upload: ' + (data.error || res.status));
  return { file: data.file, type: data.type };
}

// ---------- 日付 ----------
const z = (n) => String(n).padStart(2, '0');
const ymd = (d) => `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}`;
const today = new Date();
const thisMonth = `${today.getFullYear()}-${z(today.getMonth() + 1)}`;
const prevDate = new Date(today.getFullYear(), today.getMonth() - 1, 1);
const prevMonth = `${prevDate.getFullYear()}-${z(prevDate.getMonth() + 1)}`;
// 前の月の15日から、今日までのあいだに広げる
function spread(i, n) {
  const start = new Date(prevDate.getFullYear(), prevDate.getMonth(), 15).getTime();
  const end = today.getTime() - 3600000;
  return ymd(new Date(start + ((end - start) * i) / Math.max(1, n - 1)));
}

const PEOPLE = [
  { name: '【デモ】大野 さくら', kana: 'おおの さくら', room: '201', memo: '【デモ】糖尿病（食事制限あり）', photos: 3, video: true, nurse: true },
  { name: '【デモ】石井 勇', kana: 'いしい いさむ', room: '305', memo: '【デモ】右半身にまひ。移乗は2人で介助', photos: 2, video: false, nurse: true },
  { name: '【デモ】前田 トメ', kana: 'まえだ とめ', room: '112', memo: '', photos: 1, video: true, nurse: false },
  { name: '【デモ】岡本 正', kana: 'おかもと ただし', room: '408', memo: '【デモ】難聴。大きな声でゆっくり話す', photos: 0, video: false, nurse: true, trash: true },
];
const NOTES = [
  ['食事', '【デモ】朝食は全量食べました。'],
  ['体調', '【デモ】体温36.8度、血圧130/78。安定しています。'],
  ['排泄', '【デモ】夜間に失禁があり、パッドを交換しました。皮膚の発赤なし。'],
  ['ヒヤリ・事故', '【デモ】廊下でふらつきがあり、転倒しそうになりました（ヒヤリハット）。'],
  ['家族連絡', '【デモ】娘さんが面会に来られ、退所後の生活について話されました。'],
  ['入浴', '【デモ】入浴しました。背中に軽い発赤があり、看護師に報告しました。'],
  ['睡眠', '【デモ】夜はよく眠れていました。'],
  ['受診', '【デモ】内科を受診しました。薬は変更なしです。'],
];
const COLORS = [[230, 150, 120], [120, 170, 230], [140, 200, 140], [220, 190, 110]];

(async () => {
  if (/:3000$/.test(BASE) && !FORCE) {
    console.log('\n  [!] ポート 3000 は本番のサーバーです。ためしのデータは別のサーバー（例：--url http://localhost:3001）に入れてください。\n      それでも入れるときは --force をつけます。\n');
    process.exit(1);
  }
  await login('care');
  await login('nurse');
  const units = await call('care', 'GET', '/api/care/residents');
  const list = units.units.filter((u) => u.free.length);
  if (!list.length) throw new Error('空いている枠がありません');
  const archive = await call('care', 'GET', '/api/care/archive');
  if (archive.people.some((p) => p.name.startsWith('【デモ】')) && !FORCE) {
    console.log('  もう【デモ】の退所者があります。追加するときは --force をつけてください。');
    process.exit(0);
  }

  let n = 0;
  for (const [i, who] of PEOPLE.entries()) {
    const u = list[i % list.length];
    await login(u.id);
    const p = await call(u.id, 'POST', `/u/${u.id}/api/patients`, { name: who.name, kana: who.kana, room: who.room, memo: who.memo });
    // 写真・動画
    const media = [];
    for (let k = 0; k < who.photos; k++) media.push(await upload(u.id, `/u/${u.id}/api/upload`, makePng(320, 220, COLORS[(i + k) % COLORS.length]), `demo${k}.png`));
    if (who.video) media.push(await upload(u.id, `/u/${u.id}/api/upload`, VIDEO, 'demo.mp4'));
    // 記録（前の月の中ごろから今日まで）
    const count = 8 + i * 2;
    for (let k = 0; k < count; k++) {
      const [category, text] = NOTES[(k + i) % NOTES.length];
      await call(u.id, 'POST', `/u/${u.id}/api/notes`, {
        date: spread(k, count),
        time: `${z(8 + ((k * 3) % 12))}:${k % 2 ? '30' : '00'}`,
        patientId: p.id,
        category,
        text,
        important: category === 'ヒヤリ・事故' || k % 5 === 0,
        author: ['田中', '佐藤', '鈴木'][k % 3],
        media: k < media.length ? [media[k]] : [],
      });
      n++;
    }
    await call(u.id, 'POST', `/u/${u.id}/api/events`, { date: spread(count - 3, count), time: '10:00', title: '【デモ】整形外科受診', patientId: p.id, alsoNote: false });
    // 看護のメモ・作業
    if (who.nurse) {
      const ph = await upload('nurse', '/api/nurse/upload', makePng(300, 200, [200, 120, 140]), 'nurse.png');
      await call('nurse', 'POST', '/api/nurse/memos', { unit: u.id, patientId: p.id, type: '皮膚', text: '【デモ】仙骨部に発赤（2cm）。体位変換を2時間ごとに。', author: '看護 山本', photos: [ph] });
      await call('nurse', 'POST', '/api/nurse/memos', { unit: u.id, patientId: p.id, type: 'その他', text: '【デモ】ご家族に退所後の服薬について説明しました。', author: '看護 山本' });
      await call('nurse', 'POST', '/api/nurse/tasks', { unit: u.id, patientId: p.id, category: '処置', text: '【デモ】仙骨部　洗浄 → 保護フィルム', slot: 'asa', repeat: 'daily', author: '看護 山本' });
    }
    // 退所
    await call(u.id, 'POST', `/u/${u.id}/api/patients/${p.id}/discharge`, {});
    if (who.trash) await call('care', 'POST', `/api/care/archive/${p.id}/trash`, {});
    console.log(`  ✓ ${u.name}：${who.name}（記録 ${count}件・写真 ${who.photos}枚${who.video ? '・動画1本' : ''}）→ 退所${who.trash ? ' → ゴミ箱' : ''}`);
  }

  // 月次報告（前の月・今月）
  for (const period of [prevMonth, thisMonth]) {
    const r = await call('care', 'POST', '/api/care/reports', { kind: 'month', period });
    console.log(`  ✓ 月次報告 ${period}（${r.status === 'ok' ? 'PDF' : r.status === 'html_only' ? 'HTMLのみ：PDF用のブラウザが見つかりません' : '失敗'}）`);
  }
  console.log(`\n  完了：退所者 ${PEOPLE.length}人・記録 ${n}件。ケアマネジャー（care）でログインして「🗂 ケアマネジャーのページ」を開いてください。\n`);
})().catch((err) => {
  console.error('\n  [!] ' + err.message + '\n');
  process.exit(1);
});
