#!/usr/bin/env python3
# 説明書（docs/manual-*.html）の写真をとる — 開発用。本番のサーバーでは使わない
#   1) デモのサーバー:  KAIGO_DEMO=1 DATA_DIR=data-demo PORT=3920 node server.js
#   2) データ:          node tools/seed-demo.js --url http://localhost:3920 （seed-nurse-demo / seed-care-demo も）
#                       node tools/manual/prep.js http://localhost:3920   （パスワード変更・お知らせ・修正履歴など）
#   3) 写真:            python3 tools/manual/capture.py http://localhost:3920   → tools/manual/shots/*.png
#   4) 説明書:          python3 tools/manual/build.py                           → docs/manual-*.html / .pdf
# 写真はパソコンの画面（幅 1280px）でとる。番号の丸と枠は、ページに一時的に描いてからとる
import asyncio
import sys
from pathlib import Path
from playwright.async_api import async_playwright

B = (sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:3920').rstrip('/')
ONLY = set(sys.argv[2].split(',')) if len(sys.argv) > 2 else None
OUT = Path(__file__).parent / 'shots'
OUT.mkdir(exist_ok=True)
PW = lambda i: f'Demo-{i}-2027'
CHROME = '/usr/bin/google-chrome'

# 番号の丸（青地に白い数字）と、青い枠
MARK_JS = r"""
(items) => {
  document.querySelectorAll('.__mk').forEach((e) => e.remove());
  const miss = [];
  for (const it of items) {
    let all = [...document.querySelectorAll(it.sel)].filter((e) => e.getClientRects().length);
    if (it.text) all = all.filter((e) => e.textContent.includes(it.text));
    const el = all[it.nth || 0];
    if (!el) { miss.push(it.sel); continue; }
    // 開いているダイアログの中の部品には、ダイアログの中に描く（外に描くと、ダイアログの下にかくれる）
    const host = el.closest('dialog[open]') || document.body;
    const r = el.getBoundingClientRect();
    const hr = host === document.body ? { left: -scrollX, top: -scrollY } : host.getBoundingClientRect();
    if (host !== document.body) host.style.overflow = 'visible';
    const x = r.left - hr.left, y = r.top - hr.top;
    if (it.box !== false) {
      const b = document.createElement('div');
      b.className = '__mk';
      b.style.cssText = `position:absolute;z-index:99998;pointer-events:none;left:${x - 5}px;top:${y - 5}px;width:${r.width + 10}px;height:${r.height + 10}px;border:3px solid #1f5fd1;border-radius:10px;box-shadow:0 0 0 2px #fff;`;
      host.appendChild(b);
    }
    if (it.n !== undefined && it.n !== null) {
      const c = document.createElement('div');
      c.className = '__mk';
      const pos = it.pos || 'tl';
      let cx = x - 16, cy = y - 16;
      if (pos === 'tr') cx = x + r.width - 22;
      if (pos === 'l') { cx = x - 46; cy = y + r.height / 2 - 19; }
      if (pos === 'r') { cx = x + r.width + 8; cy = y + r.height / 2 - 19; }
      if (pos === 'c') { cx = x + r.width / 2 - 19; cy = y + r.height / 2 - 19; }
      if (host === document.body) { cx = Math.max(2 + scrollX, cx); cy = Math.max(2 + scrollY, cy); }
      c.textContent = it.n;
      c.style.cssText = `position:absolute;z-index:99999;pointer-events:none;left:${cx}px;top:${cy}px;width:36px;height:36px;border-radius:50%;background:#1f5fd1;color:#fff;font:700 21px/36px system-ui,sans-serif;text-align:center;border:3px solid #fff;box-shadow:0 1px 4px rgba(0,0,0,.35);`;
      host.appendChild(c);
    }
  }
  return miss;
}
"""

BOX_JS = r"""
(sels) => {
  let x1 = 1e9, y1 = 1e9, x2 = -1e9, y2 = -1e9, n = 0;
  for (const s of sels) {
    for (const el of document.querySelectorAll(s)) {
      const r = el.getBoundingClientRect();
      if (!r.width || !r.height) continue;
      x1 = Math.min(x1, r.left + scrollX); y1 = Math.min(y1, r.top + scrollY);
      x2 = Math.max(x2, r.right + scrollX); y2 = Math.max(y2, r.bottom + scrollY);
      n++;
      break;
    }
  }
  return n ? [x1, y1, x2, y2] : null;
}
"""

problems = []


async def shot(p, name, marks=(), clip=None, pad=24, full=False, minw=0, maxh=900):
    """marks: [(selector, 番号 or None, {opts})]  clip: セレクタのリスト（その範囲だけとる）"""
    if ONLY and name not in ONLY:
        return
    items = []
    for m in marks:
        sel, n = m[0], m[1]
        opt = m[2] if len(m) > 2 else {}
        items.append({'sel': sel, 'n': n, **opt})
    miss = await p.evaluate(MARK_JS, items)
    if miss:
        problems.append(f'{name}: 見つからない {miss}')
    await p.wait_for_timeout(150)
    path = str(OUT / f'{name}.png')
    if clip:
        box = await p.evaluate(BOX_JS, clip + [m[0] for m in marks])
        if not box:
            problems.append(f'{name}: 範囲が見つからない {clip}')
            await p.screenshot(path=path)
        else:
            x1, y1, x2, y2 = box
            x1 -= pad; y1 -= pad; x2 += pad; y2 += pad
            if minw and x2 - x1 < minw:
                cx = (x1 + x2) / 2; x1, x2 = cx - minw / 2, cx + minw / 2
            sw = await p.evaluate('document.documentElement.scrollWidth')
            x1 = max(0, x1); y1 = max(0, y1); x2 = min(sw, x2)
            y2 = min(y2, y1 + maxh)
            await p.screenshot(path=path, clip={'x': x1, 'y': y1, 'width': x2 - x1, 'height': y2 - y1}, full_page=True)
    else:
        await p.screenshot(path=path, full_page=full)
    await p.evaluate("document.querySelectorAll('.__mk').forEach((e) => e.remove()); document.querySelectorAll('dialog').forEach((d) => (d.style.overflow = ''))")
    print('  ✓', name)


async def page_for(br, who, w=1280, h=860):
    c = await br.new_context(viewport={'width': w, 'height': h}, device_scale_factor=1.5, locale='ja-JP')
    p = await c.new_page()
    await p.goto(B + '/login.html')
    if who:
        r = await p.request.post(B + '/api/login', data={'id': who, 'password': PW(who)})
        assert r.ok, who
    # 言語はいつも日本語・ふりがななし
    await p.evaluate("localStorage.setItem('kaigo-lang','ja'); localStorage.setItem('kaigo-furigana','0')")
    return p


async def close_dialogs(p):
    for d in ['#inbox-dialog']:
        if await p.locator(f'{d}[open]').count():
            await p.click('#inbox-later')
            await p.wait_for_timeout(200)


async def unit_shots(br):
    p = await page_for(br, 'kaki')
    # ---- お知らせ（ほかの人が書いた記録） ----
    await p.goto(B + '/u/kaki/')
    await p.wait_for_timeout(2200)
    if await p.locator('#inbox-dialog[open]').count():
        await shot(p, 'u-inbox', [('#inbox-ack', 1, {'pos': 'l'}), ('#inbox-later', 2, {'pos': 'r'})], clip=['#inbox-dialog'])
        await p.click('#inbox-later')
    await p.wait_for_timeout(300)
    # ---- 画面の見かた ----
    await shot(p, 'u-screen', [
        ('#unit-name', 1), ('#btn-new', 2, {'pos': 'l'}), ('#btn-help', 3, {'pos': 'l'}),
        ('nav [data-view="date"]', 4), ('#whoami', 5), ('#view-date .quick', 6),
    ])
    # ---- 書く ① ----
    await shot(p, 'u-newbtn', [('#btn-new', 1, {'pos': 'l'})], clip=['#btn-new', '#unit-name'], pad=16)
    # 記録を書く画面は縦に長いので、画面を縦に広げて、スクロールせずに全部出してからとる
    await p.set_viewport_size({'width': 1280, 'height': 1700})
    await p.click('#btn-new')
    await p.wait_for_timeout(600)
    await shot(p, 'u-new1', [('#nform-patients', 1, {'pos': 'l'}), ('#nform-categories', 2, {'pos': 'l'})], clip=['#note-dialog h2, #note-dialog .dlg-head, #note-dialog header', '#nform-patients', '#nform-categories'], pad=52)
    # だれ・種類をえらんで、内容を書いた形
    await p.locator('#nform-patients button').first.click()
    await p.locator('#nform-categories button').first.click()
    await p.fill('#note-form [name=text]', '昼食は全部食べました。食後にお茶を2杯飲みました。')
    await p.fill('#note-form [name=author]', '介護 田中')
    await p.wait_for_timeout(300)
    await shot(p, 'u-new2', [
        ('#note-form [name=text]', 1, {'pos': 'l'}), ('#note-form [name=author]', 2, {'pos': 'l'}),
        ('#note-form label:has([name=important])', 3, {'pos': 'r'}), ('#nform-save', 4, {'pos': 'l'}),
    ], clip=['#note-form [name=text]', '#nform-save'], pad=52, maxh=1400)
    await p.click('#nform-cancel')
    await p.wait_for_timeout(300)
    await p.set_viewport_size({'width': 1280, 'height': 860})
    # ---- 日付で見る ----
    await shot(p, 'u-date', [('#view-date .quick', 1), ('#view-date label.check', 2), ('#date-more summary', 3), ('#date-list .note', 4)],
               clip=['#view-date'], pad=12, maxh=760)
    # ---- 直す・消す・修正の記録 ----
    await p.evaluate("document.querySelector('[data-hist]') && document.querySelector('[data-hist]').closest('.note').scrollIntoView({block:'center'})")
    await shot(p, 'u-edit', [('.note:has([data-hist]) [data-edit]', 1), ('.note:has([data-hist]) [data-del]', 2), ('[data-hist]', 3)],
               clip=['.note:has([data-hist])'], pad=44)
    if await p.locator('[data-hist]').count():
        await p.set_viewport_size({'width': 1280, 'height': 1400})
        await p.locator('[data-hist]').first.click()
        await p.wait_for_timeout(500)
        await shot(p, 'u-hist', [('#hist-list .hist-now', 1, {'pos': 'l'}), ('#hist-list .hist-old', 2, {'pos': 'l'})], clip=['#hist-dialog'], pad=52, maxh=1300)
        await p.click('#hist-close')
        await p.set_viewport_size({'width': 1280, 'height': 860})
    # ---- となり（夜勤のペア）のボタン ----
    await p.evaluate("document.querySelector('#neighbor').scrollIntoView({block:'center'})")
    await shot(p, 'u-nbbtn', [('#neighbor a', 1)], clip=['#neighbor'], pad=30, minw=900)
    # ---- 利用者 ----
    await p.click('nav [data-view="patient"]')
    await p.wait_for_timeout(500)
    await p.locator('#patient-buttons button').first.click()
    await p.wait_for_timeout(600)
    await shot(p, 'u-patient', [('#patient-buttons', 1), ('#patient-list', 2)], clip=['#view-patient'], pad=12, maxh=820)
    # ---- 予定 ----
    await p.click('nav [data-view="cal"]')
    await p.wait_for_timeout(600)
    await shot(p, 'u-cal', [('#cal-grid', 1), ('#view-cal [data-eadd]', 2, {'pos': 'l'})], clip=['#view-cal'], pad=12, maxh=760)
    # ---- 評価・まとめ ----
    await p.click('nav [data-view="report"]')
    await p.wait_for_timeout(700)
    await shot(p, 'u-report', [], clip=['#view-report'], pad=12, maxh=760)
    await p.click('nav [data-view="summary"]')
    await p.wait_for_timeout(700)
    await shot(p, 'u-summary', [], clip=['#view-summary'], pad=12, maxh=760)
    # ---- 管理 ----
    await p.click('nav [data-view="manage"]')
    await p.wait_for_timeout(700)
    await p.evaluate("document.querySelector('#slot-list').scrollIntoView({block:'start'})")
    await shot(p, 'u-slots', [('#slot-list > *', 1), ('[data-pleave]', 2)], clip=['#slot-list'], pad=20, maxh=700)
    await p.evaluate("document.querySelector('#pw-form').scrollIntoView({block:'center'})")
    await shot(p, 'u-pw', [('#pw-form', None)], clip=['#pw-form'], pad=20)
    # ---- ゴミ箱 ----
    await p.click('nav [data-view="trash"]')
    await p.wait_for_timeout(700)
    await shot(p, 'u-trash', [('#trash-body [data-nrestore]', 1)], clip=['#view-trash'], pad=12, maxh=700)
    # ---- ホーム ----
    await p.goto(B + '/')
    await p.wait_for_timeout(1500)
    await shot(p, 'u-home', [('.unit.own', 1), ('.unit:not(.own):not(.locked):not(.manual-tile):not(.fb-tile)', 2), ('.unit.locked', 3),
                             ('.manual-tile', 4), ('.fb-tile', 5)], clip=['#units'], pad=30)
    # ---- ペアのユニットを開いたところ・ペアに書く ----
    await p.goto(B + '/u/biwa/')
    await p.wait_for_timeout(1800)
    await close_dialogs(p)
    await shot(p, 'u-pair', [('.whoami-banner.view', 1), ('#btn-new', 2, {'pos': 'l'})])
    await p.set_viewport_size({'width': 1280, 'height': 1700})
    await p.click('#btn-new')
    await p.wait_for_timeout(600)
    await shot(p, 'u-pairnew', [('#note-form [name=author]', 1, {'pos': 'l'})], clip=['#note-form [name=text]', '#nform-save'], pad=52, maxh=1400)
    await p.click('#nform-cancel')
    await p.set_viewport_size({'width': 1280, 'height': 860})
    await p.context.close()


async def login_shots(br):
    p = await page_for(br, None)
    await p.goto(B + '/login.html')
    await p.wait_for_timeout(1200)
    await shot(p, 'login1', [('.grid .unit', 1), ('.unit.staff', 2)], clip=['main, .wrap'], pad=28)
    await p.locator('.grid .unit').nth(2).click()
    await p.wait_for_timeout(600)
    await shot(p, 'login2', [('input[type=password]', 1, {'pos': 'l'}), ('button[type=submit], .btn', 2, {'pos': 'l'})], clip=['.login-box'], pad=30)
    await p.context.close()
    # はじめのパスワードの変更（?first=1 の画面）
    p = await page_for(br, 'kaki')
    await p.goto(B + '/account.html?first=1')
    await p.wait_for_timeout(1000)
    await p.evaluate("document.getElementById('first') && (document.getElementById('first').hidden = false)")
    await shot(p, 'login-first', [('#first', 1), ('#own', 2)], clip=['#first', '#own'], pad=24)
    await p.context.close()


async def common_shots(br):
    p = await page_for(br, 'kaki')
    await p.goto(B + '/u/kaki/')
    await p.wait_for_timeout(1500)
    await close_dialogs(p)
    await shot(p, 'c-topbtns', [('#btn-help', 1), ('#btn-furi', 2), ('#btn-home', 3), ('#btn-lang', 4)], clip=['#btn-help', '#btn-lang', '#btn-new'], pad=30)
    # ❓ ガイド
    await p.click('#btn-help')
    await p.wait_for_timeout(900)
    await shot(p, 'c-guide')
    await p.keyboard.press('Escape')
    await p.goto(B + '/u/kaki/')
    await p.wait_for_timeout(800)
    await close_dialogs(p)
    # ふりがな
    await p.click('#btn-furi')
    await p.wait_for_timeout(2500)
    await shot(p, 'c-furi', [('#btn-furi', 1)], clip=['#btn-furi', '#reminder', '#view-date .quick'], pad=20, maxh=600)
    await p.click('#btn-furi')
    # ご意見ボックス
    await p.goto(B + '/feedback.html')
    await p.wait_for_timeout(1500)
    await shot(p, 'fb-list', [('#fb-stats', 1), ('#fb-kinds', 2), ('.fb-card .fb-votes', 3), ('.fb-card .fb-c', 4), ('#fb-new', 5, {'pos': 'l'}), ('#fb-print', 6)])
    await p.click('#fb-new')
    await p.wait_for_timeout(500)
    await p.click('[data-pick=hope]')
    await p.fill('#fb-title', '記録の文字を大きくしたい')
    await p.fill('#fb-body', 'メガネがなくても読めるように、文字を大きくするボタンがほしいです。')
    await shot(p, 'fb-write', [('#fb-kindpick', 1), ('#fb-title', 2), ('#fb-body', 3), ('#fb-send', 4, {'pos': 'l'})], clip=['#fb-write'], pad=6)
    await p.keyboard.press('Escape')
    # コメントがいちばん多いご意見を開く
    await p.evaluate("(() => { const cs = [...document.querySelectorAll('.fb-card')]; cs.sort((a, b) => Number(b.querySelector('.fb-c b').textContent) - Number(a.querySelector('.fb-c b').textContent)); cs[0].setAttribute('data-most', '1'); })()")
    await p.locator('.fb-card[data-most]').click()
    await p.wait_for_timeout(1000)
    await p.evaluate("document.getElementById('fb-thread').scrollTop = 99999")
    await shot(p, 'fb-detail', [('.fb-dvote .fb-votes', 1), ('.fb-steps', 2), ('.fb-chat', 3), ('#fb-ctext', 4)], clip=['#fb-detail'], pad=6)
    await p.context.close()


async def staff_unit_shots(br, who):
    """看護師・ケアマネジャー：ホームとユニットに書く"""
    p = await page_for(br, who)
    await p.goto(B + '/')
    await p.wait_for_timeout(1600)
    tag = 'n' if who == 'nurse' else 'k'
    await shot(p, f'{tag}-home', [('#who', 1), ('#nurse-link > a', 2), ('#units .unit', 3), ('.manual-tile', 4), ('.fb-tile', 5)])
    await p.evaluate("document.querySelector('#staff').scrollIntoView({block:'start'})")
    await p.wait_for_timeout(300)
    await shot(p, f'{tag}-week', [('.ufilters', 1), ('.day', 2)], clip=['#staff .week h2', '#staff .day'], pad=20, maxh=760)
    await p.goto(B + '/u/kaki/')
    await p.wait_for_timeout(1600)
    await close_dialogs(p)
    await shot(p, f'{tag}-unit', [('#btn-new', 1, {'pos': 'l'}), ('#whoami', 2), ('#view-date .quick', 3)])
    await p.set_viewport_size({'width': 1280, 'height': 1700})
    await p.click('#btn-new')
    await p.wait_for_timeout(600)
    await p.locator('#nform-patients button').first.click()
    await p.locator('#nform-categories button').nth(5).click()
    await p.fill('#note-form [name=text]', '血圧 132/80。体調は変わりありません。' if who == 'nurse' else 'ご家族と面談しました。来月の計画を説明しました。')
    await p.fill('#note-form [name=author]', '看護 佐藤' if who == 'nurse' else 'ケアマネ 鈴木')
    await shot(p, f'{tag}-new', [('#nform-patients', 1, {'pos': 'l'}), ('#nform-categories', 2, {'pos': 'l'}), ('#note-form [name=text]', 3, {'pos': 'l'})], clip=['#nform-patients', '#note-form [name=text]'], pad=52, maxh=1400)
    await shot(p, f'{tag}-new2', [('#note-form [name=author]', 1, {'pos': 'l'}), ('#note-form label:has([name=important])', 2, {'pos': 'r'}), ('#nform-save', 3, {'pos': 'l'})], clip=['#note-form [name=text]', '#nform-save'], pad=52, maxh=1400)
    await p.click('#nform-cancel')
    await p.set_viewport_size({'width': 1280, 'height': 860})
    await p.goto(B + '/account.html')
    await p.wait_for_timeout(1000)
    await shot(p, f'{tag}-account', [('#own', 1)] + ([('#admin', 2)] if who == 'care' else []), clip=['#own'] + (['#admin'] if who == 'care' else []), pad=20)
    await p.context.close()


async def pick_author(p):
    # 看護師ページは、開くたびに記入者をえらぶ窓が出る
    if await p.locator('#np-newname').count():
        await p.fill('#np-newname', '看護 佐藤')
        await p.click('[data-nameok]')
        await p.wait_for_timeout(300)


async def nurse_shots(br):
    p = await page_for(br, 'nurse')
    await p.goto(B + '/nurse.html')
    await p.wait_for_timeout(2000)
    await pick_author(p)
    # 2回目からは「今の記入者は〇〇です。あなたですか？」の窓
    await p.goto(B + '/nurse.html')
    await p.wait_for_timeout(1500)
    await shot(p, 'n-author', [('#np-pop [data-name]', 1, {'pos': 'l'}), ('#np-newname', 2, {'pos': 'l'}), ('[data-nameok]', 3, {'pos': 'l'})], clip=['#np-pop section'], pad=40)
    if await p.locator('#np-pop [data-name]').count():
        await p.locator('#np-pop [data-name]').first.click()
        await p.wait_for_timeout(300)
    await shot(p, 'n-check', [('.np-tabs', 1), ('#np-author', 2), ('.np-filter.units', 3), ('.np-task', 4), ('#np-add', 5, {'pos': 'l'})])
    await p.locator('.np-task').first.scroll_into_view_if_needed()
    await shot(p, 'n-card', [('.np-task .np-circle', 1), ('.np-task [data-edittask]', 2)], clip=['.np-task'], pad=34)
    await p.click('#np-add')
    await p.wait_for_timeout(700)
    await shot(p, 'n-add', [], clip=['#np-sheet'], pad=6, maxh=1400)
    await p.goto(B + '/nurse.html')
    await p.wait_for_timeout(1500)
    await pick_author(p)
    await p.locator('[data-edittask]').first.click()
    await p.wait_for_timeout(900)
    await shot(p, 'n-edit', [('#np-main button', 1, {'text': '今日の分をおわりにする', 'pos': 'l'}), ('#np-main button', 2, {'text': '内容や時間を直す', 'pos': 'l'}),
                             ('#np-main button', 3, {'text': 'この方に作業を追加', 'pos': 'l'}), ('#np-main button', 4, {'text': 'カメラでとる'}),
                             ('[data-end]', 5, {'pos': 'l'}), ('[data-end]', None, {'nth': 1})])
    await p.goto(B + '/nurse.html')
    await p.wait_for_timeout(1200)
    await pick_author(p)
    await p.click('[data-tab=memo]')
    await p.wait_for_timeout(1000)
    await shot(p, 'n-memo', [('.np-filter.units', 1), ('[data-more]', 2)])
    await p.click('[data-tab=history]')
    await p.wait_for_timeout(1000)
    await shot(p, 'n-history', [('.np-filter.units', 1)])
    await p.context.close()


async def care_shots(br):
    p = await page_for(br, 'care')
    await p.goto(B + '/care.html')
    await p.evaluate("localStorage.setItem('kaigo-care-tab','reports')")
    await p.goto(B + '/care.html')
    await p.wait_for_timeout(2000)
    await shot(p, 'k-tabs', [('[data-tab=reports]', 1, {'pos': 'r'}), ('[data-tab=feedback]', 2, {'pos': 'r'}), ('[data-tab=archive]', 3, {'pos': 'r'}), ('[data-tab=move]', 4, {'pos': 'r'}), ('[data-tab=deleted]', 5, {'pos': 'r'}), ('[data-tab=accounts]', 6, {'pos': 'r'}), ('[data-tab=settings]', 7, {'pos': 'r'})], clip=['.np-tabs'], pad=30, minw=330)
    await shot(p, 'k-reports', [('.cm-kinds', 1), ('.cm-when', 2), ('#cm-make, [data-make]', 3), ('a[href$="/view"]', 4), ('a[href$="/file"]', 5)])
    rid = await p.evaluate("(async()=>{const r=await (await fetch('/api/care/reports')).json(); return (r.items||r.reports||[])[0]?.id})()")
    if rid:
        q = await p.context.new_page()
        await q.goto(f'{B}/api/care/reports/{rid}/view')
        await q.wait_for_timeout(1500)
        await shot(q, 'k-reportview', [])
        await q.close()
    for tab in ['archive', 'move', 'deleted', 'settings']:
        await p.click(f'[data-tab={tab}]')
        await p.wait_for_timeout(1200)
        if tab == 'archive':
            await shot(p, 'k-archive', [('[data-person]', 1, {'pos': 'r'})])
        elif tab == 'move':
            await shot(p, 'k-move', [('[data-move], [data-mfrom]', 1)])
        elif tab == 'deleted':
            await shot(p, 'k-deleted', [('[data-sunit], .np-filter', 1)])
        else:
            await shot(p, 'k-retention', [('#cm-years', 1), ('#cm-years-save, .cm-set .btn', 2, {'pos': 'r'})], clip=['.cm-set'], pad=24, maxh=760)
            await p.evaluate("document.querySelector('.cm-pairs').scrollIntoView({block:'start'})")
            await shot(p, 'k-pairs', [('[data-pairpick]', 1), ('#cm-pairs-save', 2, {'pos': 'r'})], clip=['.cm-pairs'], pad=20, maxh=1000)
    # アカウント：りんごのパスワードをリセットして、仮のパスワードが出たところ（とったあと、デモのパスワードにもどす）
    await p.click('[data-tab=accounts]')
    await p.wait_for_timeout(1000)
    await p.click('[data-acreset=ringo]')
    await p.click('[data-acreset=ringo]')
    await p.wait_for_timeout(1200)
    await p.evaluate("document.querySelector('.cm-temp').scrollIntoView({block:'center'})")
    await shot(p, 'k-accounts', [('[data-acsave=ringo]', 1), ('[data-acreset=ringo]', 2), ('.cm-temp', 3)], clip=['.cm-acrow:has([data-acreset=ringo])', '.cm-acrow:has([data-acreset=mikan])'], pad=30, maxh=900)
    await p.request.put(B + '/api/accounts/ringo', data={'password': PW('ringo')})
    await p.click('[data-tempclose]')
    await p.click('[data-tab=archive]')
    await p.wait_for_timeout(800)
    if await p.locator('[data-person]').count():
        await p.locator('[data-person]').first.click()
        await p.wait_for_timeout(1200)
        await shot(p, 'k-person', [('[data-readmit]', 1), ('[data-trash]', 2), ('[data-sub]', 3)])
        if await p.locator('[data-back], #cm-back').count():
            await p.locator('[data-back], #cm-back').first.click()
    await p.click('[data-tab=feedback]')
    await p.wait_for_timeout(2500)
    frame = p.frame(url=lambda u: 'feedback.html' in u)
    await frame.locator('.fb-card').first.click()
    await p.wait_for_timeout(1000)
    await frame.locator('.fb-care summary').click()
    await frame.locator('[data-cst=approved]').click()
    await p.wait_for_timeout(300)
    await frame.evaluate("document.querySelector('.fb-care').scrollIntoView({block:'center'})")
    await frame.evaluate(MARK_JS, [{'sel': '.fb-care-st', 'n': 1}, {'sel': '#fb-reason', 'n': 2}, {'sel': '[data-csave]', 'n': 3}, {'sel': '[data-hide]', 'n': 4}])
    await shot(p, 'k-feedback', [])
    await p.context.close()


async def main():
    async with async_playwright() as pw:
        br = await pw.chromium.launch(executable_path=CHROME)
        print('ログイン'); await login_shots(br)
        print('共通'); await common_shots(br)
        print('ユニット'); await unit_shots(br)
        print('看護師'); await staff_unit_shots(br, 'nurse'); await nurse_shots(br)
        print('ケアマネジャー'); await staff_unit_shots(br, 'care'); await care_shots(br)
        await br.close()
    if problems:
        print('\n'.join(['', '要確認:'] + problems))


asyncio.run(main())
