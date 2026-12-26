// パスワードを忘れたとき（とくにケアマネジャー）に、サーバーのパソコンで直す
//   node tools/reset-password.js            … アカウントの一覧を出す
//   node tools/reset-password.js care       … care のパスワードを、仮のパスワード（6けたの数字）にする
//   node tools/reset-password.js care abcd  … care のパスワードを「abcd」にする
//   node tools/reset-password.js --ask      … 画面で聞きながら直す（reset-password.bat から使う）
// どれも、次のログインで本人が新しいパスワードを決めるまで、ほかの画面は開けない
// サーバーは動かしたままで大丈夫です（次のログインから新しいパスワードになります）。
const fs = require('fs');
const path = require('path');
const { hashPassword, MIN_PASSWORD } = require('../lib/auth');
const { openDatabase, nodeSupported } = require('../lib/sqlite-db');
const { SYSTEM } = require('../lib/schemas');

if (!nodeSupported()) {
  console.log(`✗ Node.js ${process.versions.node} は古すぎます。22.13 以上を入れてください。`);
  process.exit(1);
}
const dataDir = process.env.DATA_DIR || path.join(__dirname, '..', 'data');
const file = path.join(dataDir, 'system.db');
if (!fs.existsSync(file)) {
  console.log(`✗ ${file} がありません。先にサーバーを1回起動してください。`);
  process.exit(1);
}
const database = openDatabase({ file, backupDir: path.join(dataDir, 'backups'), backupPrefix: 'system', label: 'login', schema: SYSTEM });
const accounts = database.data.accounts || [];
const sessions = database.data.sessions || {};
const crypto = require('crypto');
const temp = () => String(100000 + crypto.randomInt(900000));
const list = () => {
  console.log('アカウント（ID：名前）');
  for (const a of accounts) console.log(`  ${a.id.padEnd(8)} ${a.name}${a.mustChange ? '  （はじめ・仮のパスワードのまま）' : ''}`);
};

function reset(a, next) {
  Object.assign(a, hashPassword(next), { mustChange: true });
  // その人のログインを、全部の端末で切る
  for (const k of Object.keys(sessions)) if (sessions[k].id === a.id) delete sessions[k];
  database.save({ accounts, sessions });
  database.close();
  console.log('');
  console.log(`✓ ${a.id}（${a.name}）のパスワードを、仮のパスワードにしました。`);
  console.log('');
  console.log(`      仮のパスワード：  ${next}`);
  console.log('');
  console.log('  この仮のパスワードでログインすると、すぐに新しいパスワードを決める画面が出ます。');
  console.log('  紙に書いて置かないでください。');
}

async function ask() {
  // 入力を1行ずつ順番に受け取る（貼りつけ・まとめて入力されても、取りこぼさない）
  const rl = require('readline').createInterface({ input: process.stdin, output: process.stdout });
  const lines = [];
  let waiting = null;
  rl.on('line', (x) => (waiting ? (waiting(x.trim()), (waiting = null)) : lines.push(x.trim())));
  rl.on('close', () => waiting && waiting(''));
  const q = (t) => {
    process.stdout.write(t);
    return lines.length ? Promise.resolve(lines.shift()) : new Promise((r) => (waiting = r));
  };
  console.log('');
  console.log('=== パスワードを忘れたとき（介護日記） ===');
  console.log('');
  list();
  console.log('');
  const id = await q('リセットするアカウントの ID を入れて Enter（やめるときは そのまま Enter）： ');
  const a = accounts.find((x) => x.id === id);
  if (!id) {
    console.log('やめました。');
  } else if (!a) {
    console.log(`✗ ID「${id}」はありません。もう一度 reset-password.bat をダブルクリックしてください。`);
  } else {
    const ok = await q(`${a.id}（${a.name}）のパスワードをリセットします。よければ y を入れて Enter： `);
    if (/^y(es)?$/i.test(ok)) {
      rl.close();
      return reset(a, temp());
    }
    console.log('やめました。');
  }
  rl.close();
  database.close();
}

const [id, pw] = process.argv.slice(2);
if (id === '--ask') {
  ask();
} else if (!id) {
  list();
  console.log('\n使い方: node tools/reset-password.js <ID> [新しいパスワード]（パスワードを書かないと、仮のパスワードを作ります）');
  database.close();
} else {
  const a = accounts.find((x) => x.id === id);
  if (!a) {
    console.log(`✗ ID「${id}」はありません。使えるID: ${accounts.map((x) => x.id).join(', ')}`);
    process.exit(1);
  }
  const next = pw || temp();
  if (next.length < MIN_PASSWORD) {
    console.log(`✗ パスワードは ${MIN_PASSWORD} 文字以上にしてください。`);
    process.exit(1);
  }
  reset(a, next);
}
