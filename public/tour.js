'use strict';
// 使い方ガイド（❓）— 画面の本物のボタンを光らせて、1つずつ説明する。外のライブラリなし・ネットなし
// ・「やってみる」の手順：光っているボタンを本人が押すと、次へ進む（ほかの場所は押せない）
// ・「見るだけ」の手順：説明を読んで「次へ」。光っているボタンも押せない（まちがえて保存しないため）
// ・ボタンがない手順（利用者がいない・権限がない など）は、自動でとばす
// ・データは何も保存しない。保存ボタンは「見るだけ」にして、最後は「やめる」で閉じる
//
// ガイドの書き方（tours/*.js）：
//   KaigoTour.define('名前', [
//     { el: 'CSSセレクタ' または () => 要素, text: '説明', title: '見出し（なくてもよい）',
//       tap: true（本人に押してもらう）, wait: 3000（出てくるまで待つミリ秒）, when: () => 条件 },
//     ...
//   ]);
//   KaigoTour.setup({ context: () => '今のガイドの名前', tr: (s) => 訳す関数, labels: {...} });
(function () {
  const tours = {};
  let opts = { context: () => '', tr: (s) => s, labels: {} };
  const L = (k) => {
    const d = { next: '次へ', back: '戻る', end: '終わる', skip: 'とばす', tapHere: '👆 光っているところを押してください', done: 'おつかれさまでした！', none: 'この画面のガイドはありません', help: '使い方ガイド' };
    const v = opts.labels[k];
    return opts.tr(v !== undefined ? v : d[k]);
  };
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const hasPopover = typeof HTMLElement !== 'undefined' && 'showPopover' in HTMLElement.prototype;

  let run = null; // { name, steps, i, el, history: [] }
  let root = null;
  let raf = 0;

  function visible(el) {
    if (!el || !el.isConnected) return false;
    if (el.closest('[hidden]')) return false;
    const r = el.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) return false;
    const st = getComputedStyle(el);
    return st.visibility !== 'hidden' && st.display !== 'none';
  }
  function find(step) {
    try {
      if (step.when && !step.when()) return null;
      const el = typeof step.el === 'function' ? step.el() : step.el ? document.querySelector(step.el) : null;
      return step.el ? (visible(el) ? el : null) : 'none';
    } catch {
      return null;
    }
  }

  // ---------- 画面の部品（暗い幕・光る枠・説明の箱） ----------
  function build() {
    root = document.createElement('div');
    root.className = 'kt-root';
    if (hasPopover) root.setAttribute('popover', 'manual');
    root.innerHTML = `<div class="kt-block" data-b="t"></div><div class="kt-block" data-b="l"></div><div class="kt-block" data-b="r"></div><div class="kt-block" data-b="b"></div>
      <div class="kt-hole"></div><div class="kt-cover"></div>
      <div class="kt-box" role="dialog" aria-live="polite"><div class="kt-head"><span class="kt-count"></span><button type="button" class="kt-x" data-kt="end" aria-label="${esc(L('end'))}">✕</button></div>
        <div class="kt-title"></div><div class="kt-text"></div><div class="kt-do"></div>
        <div class="kt-btns"><button type="button" class="kt-btn sub" data-kt="back"></button><button type="button" class="kt-btn" data-kt="next"></button></div></div>`;
    root.addEventListener('click', (e) => {
      const b = e.target.closest('[data-kt]');
      if (b) {
        e.preventDefault();
        const k = b.dataset.kt;
        if (k === 'next') return next();
        if (k === 'back') return back();
        if (k === 'end' || k === 'finish') return end();
        if (k === 'skip') return next(true);
      }
      // 幕を押したとき：箱をゆらして「ここを押して」を知らせる
      if (e.target.classList.contains('kt-block') || e.target.classList.contains('kt-cover')) {
        const box = root.querySelector('.kt-box');
        box.classList.remove('kt-shake');
        void box.offsetWidth;
        box.classList.add('kt-shake');
      }
    });
  }
  // いちばん上に出す。入力画面（<dialog>）が開いているときは、その中に入れる
  // （開いた <dialog> の外は押せなくなるため。中に入れると、ガイドも押せる）
  function mount() {
    if (!root) build();
    const dialogs = document.querySelectorAll('dialog[open]');
    const host = dialogs.length ? dialogs[dialogs.length - 1] : document.body;
    if (root.parentNode !== host) host.appendChild(root);
    if (hasPopover) {
      try {
        if (root.matches(':popover-open')) root.hidePopover();
        root.showPopover();
      } catch {}
    }
    root.hidden = false;
  }
  function unmount() {
    cancelAnimationFrame(raf);
    if (!root) return;
    if (hasPopover) {
      try {
        root.hidePopover();
      } catch {}
    }
    root.hidden = true;
    root.remove();
  }

  // 光る枠と、まわりの「押せない幕」の位置
  function place() {
    if (!run || !root) return;
    const step = run.steps[run.i];
    // 画面が書きかわって、光らせていた部品が入れかわったときは、さがしなおす
    if (run.el && run.el !== 'none' && !run.el.isConnected) {
      const again = find(step);
      if (again) run.el = again;
    }
    const el = run.el;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const pad = 6;
    let r = el && el !== 'none' ? el.getBoundingClientRect() : null;
    if (r && !el.isConnected) r = null;
    const hole = root.querySelector('.kt-hole');
    const cover = root.querySelector('.kt-cover');
    const B = (k) => root.querySelector(`[data-b="${k}"]`);
    if (r) {
      const x = Math.max(0, r.left - pad);
      const y = Math.max(0, r.top - pad);
      const w = Math.min(vw, r.right + pad) - x;
      const h = Math.min(vh, r.bottom + pad) - y;
      Object.assign(hole.style, { display: 'block', left: x + 'px', top: y + 'px', width: w + 'px', height: h + 'px' });
      Object.assign(B('t').style, { left: 0, top: 0, width: vw + 'px', height: y + 'px' });
      Object.assign(B('b').style, { left: 0, top: y + h + 'px', width: vw + 'px', height: Math.max(0, vh - y - h) + 'px' });
      Object.assign(B('l').style, { left: 0, top: y + 'px', width: x + 'px', height: h + 'px' });
      Object.assign(B('r').style, { left: x + w + 'px', top: y + 'px', width: Math.max(0, vw - x - w) + 'px', height: h + 'px' });
      // 「見るだけ」の手順では、光っているところも押せない
      Object.assign(cover.style, step.tap ? { display: 'none' } : { display: 'block', left: x + 'px', top: y + 'px', width: w + 'px', height: h + 'px' });
      root.classList.remove('kt-nohole');
    } else {
      hole.style.display = 'none';
      Object.assign(B('t').style, { left: 0, top: 0, width: vw + 'px', height: vh + 'px' });
      ['l', 'r', 'b'].forEach((k) => Object.assign(B(k).style, { width: 0, height: 0 }));
      cover.style.display = 'none';
      root.classList.add('kt-nohole');
    }
    // 説明の箱：光っているところの下か上。スマホは横いっぱい
    const box = root.querySelector('.kt-box');
    const bw = Math.min(460, vw - 20);
    box.style.width = bw + 'px';
    const bh = box.offsetHeight;
    let left = r ? Math.min(Math.max(10, r.left + r.width / 2 - bw / 2), vw - bw - 10) : (vw - bw) / 2;
    let top;
    if (!r) top = Math.max(10, (vh - bh) / 2);
    else if (r.bottom + pad + 12 + bh <= vh - 8) top = r.bottom + pad + 12;
    else if (r.top - pad - 12 - bh >= 8) top = r.top - pad - 12 - bh;
    else top = r.top + r.height / 2 < vh / 2 ? vh - bh - 10 : 10; // 大きい部品：反対がわの端
    box.style.left = left + 'px';
    box.style.top = Math.max(8, top) + 'px';
  }
  function loop() {
    // 入れていた入力画面が閉じた／新しく開いたときは、入れなおす
    const dialogs = document.querySelectorAll('dialog[open]');
    const want = dialogs.length ? dialogs[dialogs.length - 1] : document.body;
    if (root && root.parentNode !== want) mount();
    place();
    raf = requestAnimationFrame(loop);
  }

  // ---------- 手順を進める ----------
  async function waitFor(step) {
    const until = Date.now() + (step.wait != null ? step.wait : 1200);
    for (;;) {
      const el = find(step);
      if (el) return el;
      if (Date.now() > until) return null;
      await new Promise((r) => setTimeout(r, 120));
    }
  }
  let seq = 0;
  let pending = false; // 次の部品をさがしている間は、「次へ」を重ねて押しても1回だけ
  async function show(i, dir = 1) {
    const my = ++seq;
    if (!run) return;
    pending = true;
    try {
      await showInner(i, dir, my);
    } finally {
      if (my === seq) pending = false;
    }
  }
  async function showInner(i, dir, my) {
    // ないボタンの手順は、とばす
    while (i >= 0 && i < run.steps.length) {
      const el = await waitFor(run.steps[i]);
      if (my !== seq || !run) return;
      if (el) {
        run.el = el;
        break;
      }
      i += dir;
    }
    if (i < 0) i = run.history.length ? run.history[run.history.length - 1] : 0;
    if (i >= run.steps.length) return finish();
    if (dir > 0 && run.i !== i && run.i >= 0) run.history.push(run.i);
    run.i = i;
    const step = run.steps[i];
    if (run.el !== 'none') {
      try {
        run.el.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' });
      } catch {
        run.el.scrollIntoView();
      }
    }
    mount();
    const box = root.querySelector('.kt-box');
    const total = run.steps.length;
    root.querySelector('.kt-count').textContent = `${i + 1} / ${total}`;
    root.querySelector('.kt-title').textContent = step.title ? opts.tr(step.title) : '';
    root.querySelector('.kt-title').hidden = !step.title;
    root.querySelector('.kt-text').textContent = opts.tr(step.text);
    root.querySelector('.kt-do').innerHTML = step.tap ? `<b>${esc(L('tapHere'))}</b> <button type="button" class="kt-skip" data-kt="skip">${esc(L('skip'))} ›</button>` : '';
    const nb = root.querySelector('[data-kt="next"]');
    nb.hidden = Boolean(step.tap);
    nb.textContent = i === total - 1 ? L('end') : L('next') + ' ›';
    const bb = root.querySelector('[data-kt="back"]');
    bb.textContent = '‹ ' + L('back');
    bb.hidden = !run.history.length || step.noBack;
    root.classList.toggle('kt-tap', Boolean(step.tap));
    box.classList.remove('kt-shake');
    cancelAnimationFrame(raf);
    loop();
    if (step.tap) nb.blur();
    else nb.focus({ preventScroll: true });
  }
  function next(skipped) {
    if (!run || pending) return;
    const step = run.steps[run.i];
    // 「やってみる」をとばしたときは、代わりに押す（画面を先へ進めるため）。保存はしない手順だけ
    if (skipped && step.tap && run.el && run.el.click && !step.noAutoTap) {
      tapped = true;
      run.el.click();
      setTimeout(() => show(run ? run.i + 1 : 0), 350);
      return;
    }
    show(run.i + 1);
  }
  function back() {
    if (!run || pending || !run.history.length) return;
    const prev = run.history.pop();
    show(prev, -1).then(() => {
      if (run && run.history[run.history.length - 1] === run.i) run.history.pop();
    });
  }
  function finish() {
    const name = run ? run.name : '';
    end();
    toastDone(name);
  }
  function toastDone() {
    const t = document.createElement('div');
    t.className = 'kt-toast';
    t.textContent = '🎉 ' + L('done');
    document.body.appendChild(t);
    setTimeout(() => t.remove(), 2200);
  }
  function end() {
    seq++;
    run = null;
    unmount();
    document.removeEventListener('click', onTap, true);
    document.removeEventListener('keydown', onKey, true);
    window.removeEventListener('resize', place);
  }

  // 「やってみる」：光っているボタンが押されたら、アプリの動きのあとで次へ
  let tapped = false;
  function onTap(e) {
    if (!run) return;
    const step = run.steps[run.i];
    if (!step || !step.tap || !run.el || run.el === 'none') return;
    if (root && root.contains(e.target)) return;
    if (!run.el.contains(e.target)) return;
    if (tapped) return;
    tapped = true;
    setTimeout(() => {
      tapped = false;
      if (run && run.steps[run.i] === step) show(run.i + 1);
    }, step.after || 350);
  }
  function onKey(e) {
    if (!run) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      end();
    } else if ((e.key === 'ArrowRight' || e.key === 'Enter') && !run.steps[run.i].tap && root && root.contains(document.activeElement)) {
      e.preventDefault();
      next();
    } else if (e.key === 'ArrowLeft') back();
  }

  // ---------- 外から使う ----------
  function start(name) {
    if (run) end();
    name = name || opts.context();
    const steps = typeof tours[name] === 'function' ? tours[name]() : tours[name];
    if (!steps || !steps.length) {
      run = { name, steps: [{ text: L('none') }], i: -1, el: 'none', history: [] };
    } else {
      run = { name, steps, i: -1, el: null, history: [] };
    }
    tapped = false;
    document.addEventListener('click', onTap, true);
    document.addEventListener('keydown', onKey, true);
    window.addEventListener('resize', place);
    show(0);
  }
  function setup(o) {
    opts = Object.assign(opts, o);
  }
  function define(name, steps) {
    tours[name] = steps;
  }
  // ❓ ボタン：data-tour-help をつけたボタンを押すと、今の画面のガイド
  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-tour-help]');
    if (!b) return;
    e.preventDefault();
    e.stopPropagation();
    start(b.dataset.tourHelp || '');
  });

  window.KaigoTour = { define, setup, start, end, get running() { return run ? run.name : ''; }, list: () => Object.keys(tours), steps: (n) => (typeof tours[n] === 'function' ? tours[n]() : tours[n]) || [] };
})();
