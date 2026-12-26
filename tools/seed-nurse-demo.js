// 看護師ページのためしのデータ（ダミー）を入れる — 本番のデータとは別のサーバーで使う
//   1) ためし用のサーバーを、別のフォルダ・別のポートで起動する
//        Windows:  set KAIGO_DEMO=1&& set DATA_DIR=data-demo&& set PORT=3001&& node server.js
//        Linux:    KAIGO_DEMO=1 DATA_DIR=data-demo PORT=3001 node server.js
//   2) 利用者を入れる：  node tools/seed-demo.js --url http://localhost:3001
//   3) 看護のデータ：    node tools/seed-nurse-demo.js --url http://localhost:3001 [--password nurse]
// ・まちがえて本番（ポート 3000）に入れないよう、3000 には --force がないと入れない
// ・作業がもうあるときも、まちがい防止のためやめる（--force で追加）
// ・文の先頭に【デモ】がつくので、本物と見分けられる
'use strict';

const args = process.argv.slice(2);
const val = (n, d) => (args.includes(n) ? args[args.indexOf(n) + 1] : d);
const FORCE = args.includes('--force');
const BASE = val('--url', 'http://localhost:3001').replace(/\/$/, '');
const PASSWORD = val('--password', 'nurse');
let cookie = '';

async function call(method, path, body) {
  const res = await fetch(BASE + path, {
    method,
    headers: { 'Content-Type': 'application/json', Cookie: cookie },
    body: body ? JSON.stringify(body) : undefined,
  });
  const set = res.headers.get('set-cookie');
  if (set) cookie = set.split(';')[0];
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`${method} ${path}: ${data.error || res.status}`);
  return data;
}

function rng(seed) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}

const TASKS = [
  ['処置', '【デモ】仙骨部の褥瘡　洗浄 → ゲーベン塗布 → ガーゼ', 'asa', 'daily'],
  ['処置', '【デモ】右足のきず　洗浄 → ワセリン → 絆創膏', 'hiru', '1w'],
  ['薬', '【デモ】点眼（両目）ヒアレイン', 'time', 'daily', '08:30'],
  ['薬', '【デモ】抗生剤　朝食後', 'asa', '3d'],
  ['排便', '【デモ】排便がなければ看護師に連絡', 'yu', 'today'],
  ['その他', '【デモ】体重測定', 'hiru', 'today'],
  ['薬', '【デモ】眠前薬の確認', 'neru', 'daily'],
  ['処置', '【デモ】湿布（腰）ロキソニンテープ', 'yu', 'daily'],
];
const MEMOS = [
  ['転倒', '【デモ】居室で尻もち。外傷なし。バイタル変化なし。'],
  ['皮膚', '【デモ】背部に発赤 2cm。体位変換の回数を増やす。'],
  ['体調', '【デモ】37.4℃。水分をすすめる。夕方に再検温。'],
  ['お風呂', '【デモ】入浴後、両下肢に乾燥あり。保湿剤を塗布。'],
  ['その他', '【デモ】家族より、来週の受診に同行したいと連絡あり。'],
];

(async () => {
  if (/:3000$/.test(BASE) && !FORCE) {
    console.log('  [!] Port 3000 biasanya server asli. Jalankan server demo di port lain (lihat komentar di atas), atau pakai --force.');
    process.exit(1);
  }
  await call('POST', '/api/login', { id: 'nurse', password: PASSWORD });
  const board = await call('GET', '/api/nurse/board');
  if (board.tasks.length && !FORCE) {
    console.log('  Sudah ada data tugas. Dibatalkan supaya tidak tercampur (pakai --force untuk tetap menambah).');
    process.exit(1);
  }
  if (!board.residents.length) {
    console.log('  Belum ada penghuni. Jalankan dulu: node tools/seed-demo.js --url ' + BASE);
    process.exit(1);
  }
  const r = rng(11);
  const pick = (a) => a[Math.floor(r() * a.length)];
  const authors = ['佐藤', '田中', '伊藤'];
  let tasks = 0;
  let memos = 0;
  for (const [i, p] of board.residents.entries()) {
    if (i % 3 === 0) {
      for (let k = 0; k < 1 + Math.floor(r() * 2); k++) {
        const [category, text, slot, repeat, time] = pick(TASKS);
        const t = await call('POST', '/api/nurse/tasks', { unit: p.unit, patientId: p.patientId, category, text, slot, time: time || '', repeat, author: pick(authors) });
        tasks++;
        if (r() < 0.4) await call('POST', `/api/nurse/tasks/${t.id}/done`, { author: pick(authors) });
        if (r() < 0.2) await call('POST', `/api/nurse/tasks/${t.id}/end`, { reason: pick(['healed', 'stopped']), author: pick(authors) });
      }
    }
    if (i % 4 === 1) {
      for (let k = 0; k < 1 + Math.floor(r() * 3); k++) {
        const [type, text] = pick(MEMOS);
        await call('POST', '/api/nurse/memos', { unit: p.unit, patientId: p.patientId, type, text, author: pick(authors) });
        memos++;
      }
    }
  }
  console.log(`  Selesai: ${tasks} tugas dan ${memos} memo demo (teks diawali 【デモ】).`);
})().catch((err) => {
  console.error('  [!]', err.message);
  process.exit(1);
});
