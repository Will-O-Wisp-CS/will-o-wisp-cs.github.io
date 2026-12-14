"""
鬼火CS の月の開催スケジュール画像（1200×1500、X の縦長投稿用）を作る。
使い方: python poster.py <month.ts で作った schedule.csv> <出力先.png>
曜日の四角の色はサイトのマーカーと同じ（土＝青 / 日＝赤 / 祝日・平日＝黄。祝日優先）。祝日は src/schedule/calendar.ts で判定する。
フォントは Windows 標準の Bahnschrift（数字）と Noto Sans JP（日本語）。
"""
import csv, json, re, subprocess, sys
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont, ImageFilter

HERE = Path(__file__).resolve().parent
REPO = HERE.parents[2]
KEY_VISUAL = HERE / 'key-visual.jpg'
BAHN = 'C:/Windows/Fonts/bahnschrift.ttf'
NOTO = 'C:/Windows/Fonts/NotoSansJP-VF.ttf'
RED = (214, 32, 32); YEL = (246, 196, 0); BLUE = (28, 96, 214)
WHITE = (255, 255, 255); MUTED = (196, 180, 176); PANEL = (20, 12, 12); CARD = (40, 22, 22); CARD2 = (31, 17, 17); INK = (20, 12, 12)
BADGE = {'saturday': (BLUE, WHITE), 'sunday': (RED, WHITE), 'holiday': (YEL, INK), 'weekday': (YEL, INK)}

def num(size, wd=77.5, wt=700):
    f = ImageFont.truetype(BAHN, size); f.set_variation_by_axes([wt, wd]); return f
def jp(size, w='Black'):
    f = ImageFont.truetype(NOTO, size); f.set_variation_by_name(w); return f
def ramp(h, top, bottom, power=1.0):
    g = Image.new('L', (1200, h))
    for y in range(h): g.paste(int(top + (bottom - top) * (y / (h - 1)) ** power), (0, y, 1200, y + 1))
    return g

def day_kinds(isos):
    """サイトと同じ calendar.ts で 'holiday' | 'sunday' | 'saturday' | 'weekday' を求める"""
    url = (REPO / 'src/schedule/calendar.ts').as_uri()
    code = f"import {{ dayKind }} from '{url}'; console.log(JSON.stringify({json.dumps(isos)}.map(dayKind)));"
    res = subprocess.run(['node', '--input-type=module', '-e', code], capture_output=True, text=True, check=True)
    return json.loads(res.stdout.strip().splitlines()[-1])

def load(csv_path):
    rows = []
    with open(csv_path, encoding='utf-8-sig') as f:
        for r in csv.DictReader(f):
            m = re.match(r'(\d+)/(\d+)/(\d+)\((.)\)', r['開催日'])
            rows.append({'iso': f'{m[1]}-{m[2]}-{m[3]}', 'date': f'{int(m[2])}/{int(m[3])}', 'wd': m[4],
                         'venue': r['開催地'], 'recv': r['受付'].split('〜')[0]})
    if not rows: sys.exit('CSV に大会がありません')
    for r, k in zip(rows, day_kinds([r['iso'] for r in rows])): r['kind'] = k
    return rows

def render(rows, dst):
    month = str(int(rows[0]['iso'][5:7]))
    out = Image.new('RGB', (1200, 1500), PANEL)
    kv = Image.open(KEY_VISUAL).convert('RGB')
    kv = kv.resize((1200, round(kv.height * 1200 / kv.width)), Image.LANCZOS).crop((0, 0, 1200, 560))
    kv.paste(Image.new('RGB', (1200, 300), PANEL), (0, 260), ramp(300, 0, 255, 1.3))
    out.paste(kv, (0, 0))

    txt = Image.new('RGBA', out.size, (0, 0, 0, 0)); d = ImageDraw.Draw(txt)
    def text(xy, s, font, fill=WHITE, anchor='ls'):
        d.text(xy, s, font=font, fill=fill, anchor=anchor)
        return d.textbbox(xy, s, font=font, anchor=anchor)

    # 見出し「12月 鬼火CS 開催スケジュール」
    b = text((50, 500), month, num(150))
    b = text((b[2] + 8, 500), '月', jp(72))
    text((b[2] + 28, 470), '鬼火CS', jp(40), YEL)
    text((b[2] + 28, 500), '開催スケジュール', jp(30))

    # 一覧。件数に合わせて行の高さを決める
    top, bottom = 540, 1464
    h = (bottom - top) // len(rows)
    fd, fl, ft = num(min(52, h - 10)), jp(22, 'Bold'), num(min(44, h - 16))
    # 「受付」と時刻の左端を全行でそろえる
    tw = max(d.textbbox((0, 0), r['recv'] + '~', font=ft, anchor='ls')[2] for r in rows)
    tx = 1124 - tw
    lx = tx - 10 - d.textbbox((0, 0), '受付', font=fl, anchor='ls')[2]
    shade = -1
    for i, r in enumerate(rows):
        y = top + i * h; mid = y + h / 2
        new_day = i == 0 or rows[i - 1]['iso'] != r['iso']
        if new_day: shade += 1
        d.rectangle((50, y + 3, 1150, y + h - 3), fill=CARD if shade % 2 == 0 else CARD2)
        if new_day:
            text((76, mid + 18), r['date'], fd)
            col, fg = BADGE[r['kind']]
            s = min(44, h - 12)
            d.rectangle((196, mid - s / 2, 196 + s, mid + s / 2), fill=col)
            text((196 + s / 2, mid), r['wd'], jp(int(s * 0.62)), fg, anchor='mm')
        # 開催地が長いときは「受付」にかからない大きさまで縮める
        size = 30 if h >= 56 else 26
        while size > 16 and d.textbbox((276, mid), r['venue'], font=jp(size), anchor='lm')[2] > lx - 24: size -= 1
        text((276, mid), r['venue'], jp(size), anchor='lm')
        text((tx, mid + 15), r['recv'] + '~', ft)
        text((lx, mid + 12), '受付', fl, MUTED)

    a = txt.split()[3]
    sh = Image.new('RGBA', out.size, (0, 0, 0, 0)); sh.putalpha(a.filter(ImageFilter.GaussianBlur(6)).point(lambda v: v * 0.55))
    Path(dst).parent.mkdir(parents=True, exist_ok=True)
    Image.alpha_composite(Image.alpha_composite(out.convert('RGBA'), sh), txt).convert('RGB').save(dst)
    print(f'{month}月: {len(rows)}件 → {dst}')

if __name__ == '__main__':
    sys.stdout.reconfigure(encoding='utf-8')
    if len(sys.argv) != 3: sys.exit('使い方: python poster.py <CSV> <出力先.png>')
    render(load(sys.argv[1]), sys.argv[2])
