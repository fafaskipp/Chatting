// デモサーバーを、説明書の写真用に整える（パスワード変更・お知らせ・修正履歴・ゴミ箱）
const B = process.argv[2] || 'http://localhost:3920';
const ck = {};
async function login(id, pw) {
  const r = await fetch(B + '/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id, password: pw }) });
  if (!r.ok) throw new Error('login ' + id + ' ' + r.status);
  ck[id] = r.headers.get('set-cookie').split(';')[0];
}
async function api(id, path, method = 'GET', body) {
  const r = await fetch(B + path, { method, headers: { Cookie: ck[id], 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(path + ' ' + JSON.stringify(d));
  return d;
}
const PW = (id) => 'Demo-' + id + '-2027';
(async () => {
  const ids = ['momo', 'ume', 'kaki', 'biwa', 'nashi', 'yuzu', 'mikan', 'ringo', 'nurse', 'care'];
  for (const id of ids) {
    try { await login(id, id); await api(id, '/api/me/password', 'PUT', { current: id, next: PW(id) }); } catch {}
    await login(id, PW(id));
  }
  const pts = await api('kaki', '/u/kaki/api/patients');
  const p = (pts.items || pts)[0];
  const z = (n) => String(n).padStart(2, '0');
  const d = new Date(); const today = `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}`;
  await api('nurse', '/u/kaki/api/notes', 'POST', { date: today, time: '11:20', patientId: p.id, category: '服薬・薬', important: true, author: '看護 佐藤', text: '昼食後の薬が変わりました。新しい袋は薬箱の上の段です。' });
  await api('biwa', '/u/kaki/api/notes', 'POST', { date: today, time: '03:10', patientId: p.id, category: '睡眠', important: false, author: '', text: '夜中に一度起きて、トイレに行きました。そのあとはよく眠っています。' });
  const notes = await api('kaki', '/u/kaki/api/notes');
  const list = notes.items || notes;
  const mine = list.filter((n) => !n.createdBy || n.createdBy === 'kaki');
  const a = mine[0];
  await api('kaki', '/u/kaki/api/notes/' + a.id, 'PUT', { ...a, text: a.text + '（家族にも電話で伝えました）' });
  const b = mine[mine.length - 1];
  await api('kaki', '/u/kaki/api/notes/' + b.id, 'DELETE');
  console.log('prepared; passwords', PW('ID'));
})().catch((e) => { console.error(e); process.exit(1); });
