// 使い方ガイド（public/tours/*.js）が指している部品が、画面のファイルにまだあるかを調べる
//   node tools/check-tours.js
// 画面のボタンの名前（id・class・data-…）を変えたら、これを動かして、ガイドも直す
// ・ID（#…）、class（.…）、data-属性（[data-…]）が、HTML か JS のどこかに書いてあるかを見る（だいたいのチェック）
// ・ユニットの画面の文章（tour.u.* / tour.h.*）は node tools/check-lang.js で調べる
'use strict';

const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const pub = path.join(root, 'public');

const PAGES = {
  'unit.js': ['index.html', 'app.js'],
  'home.js': ['launcher.html', 'launcher.js', 'home-common.js'],
  'nurse.js': ['nurse.html', 'nurse.js'],
  'care.js': ['care.html', 'care.js'],
  'feedback.js': ['feedback.html', 'feedback.js'],
};

let problems = 0;
let count = 0;
for (const [tour, files] of Object.entries(PAGES)) {
  const src = fs.readFileSync(path.join(pub, 'tours', tour), 'utf8');
  const page = files.map((f) => fs.readFileSync(path.join(pub, f), 'utf8')).join('\n');
  // ガイドの中のセレクタ（'...' の中で、# . [ のどれかをふくむもの）
  const sels = new Set();
  for (const m of src.matchAll(/(?:el:\s*|first\(|querySelector(?:All)?\()\s*'([^']+)'/g)) sels.add(m[1]);
  for (const sel of sels) {
    count++;
    const missing = [];
    for (const m of sel.matchAll(/#([\w-]+)/g)) if (!new RegExp(`id=["']${m[1]}["']|['"\`]#${m[1]}\\b|getElementById\\(['"]${m[1]}`).test(page)) missing.push('#' + m[1]);
    for (const m of sel.matchAll(/(?:^|[\s>:(,])(?:[a-z0-9]*)\.([\w-]+)/gi)) if (!new RegExp(`(?<![\\w-])${m[1]}(?![\\w-])`).test(page)) missing.push('.' + m[1]);
    for (const m of sel.matchAll(/\[(data-[\w-]+)/g)) if (!page.includes(m[1])) missing.push(`[${m[1]}]`);
    if (missing.length) {
      problems++;
      console.log(`  ✗ ${tour}: ${sel}  → 見つからない：${missing.join(' ')}`);
    }
  }
}
if (problems) {
  console.log(`\n  ${problems} 件のガイドの手順が、画面にない部品を指しています。tours/ の中を直してください。`);
  process.exit(1);
}
console.log(`✓ 問題なし（ガイドの部品 ${count} 件）`);
