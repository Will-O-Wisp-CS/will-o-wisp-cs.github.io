"""スガツールの大会ページのカバー画像（1200×675 PNG）を作る。

使い方: python3 cover.py --out cover.png --date 12/27 --weekday 日 --kind sun --reception 12:00 --title "鬼火CS in フルコンプ千葉店"
--out が .jpg なら JPEG で書く。引数は cover-args.ts の coverArgs が作る。背景はキービジュアル、下を暗くして左下に日付・曜日・受付・大会名を置く。
"""
import argparse
import os

from PIL import Image, ImageDraw, ImageFont

W, H = 1200, 675
HERE = os.path.dirname(os.path.abspath(__file__))
KEY_VISUAL = os.path.join(HERE, 'key-visual.jpg')
FONT = '/usr/share/fonts/opentype/noto/NotoSansCJK-Bold.ttc'
JP = 0  # ttc の中の Noto Sans CJK JP
# 曜日の四角の色（サイトのマーカー・スケジュール画像と同じ）
BOX = {'sat': ((30, 91, 216), 'white'), 'sun': ((217, 38, 44), 'white'), 'holiday': ((242, 194, 0), (30, 30, 30)), 'weekday': ((242, 194, 0), (30, 30, 30))}


def font(size):
    return ImageFont.truetype(FONT, size, index=JP)


def narrow_text(im, xy, text, size, squeeze=0.8):
    """数字を横に縮めて描く（今のサムネの細い数字フォントに近づける）。左下 xy に置き、右端の x を返す"""
    f = font(size)
    l, t, r, b = f.getbbox(text, anchor='ls')
    layer = Image.new('L', (r - l, b - t), 0)
    ImageDraw.Draw(layer).text((-l, -t), text, font=f, fill=255, anchor='ls')
    layer = layer.resize((round(layer.width * squeeze), layer.height), Image.LANCZOS)
    x, y = xy
    im.paste(Image.new('RGB', layer.size, 'white'), (x + round(l * squeeze), y + t), layer)
    return x + round(l * squeeze) + layer.width


def background():
    kv = Image.open(KEY_VISUAL).convert('RGB')
    kv = kv.resize((W, round(kv.height * W / kv.width)), Image.LANCZOS).crop((0, 0, W, H))
    # 上 300px から下へ、黒を 0 → 0.9 まで重ねる
    shade = Image.new('L', (W, H), 0)
    d = ImageDraw.Draw(shade)
    for y in range(300, H):
        d.line([(0, y), (W, y)], fill=round(230 * (y - 300) / (H - 300)))
    return Image.composite(Image.new('RGB', (W, H), 'black'), kv, shade)


def draw(args):
    im = background()
    d = ImageDraw.Draw(im)
    x, base = 52, 537
    # 日付
    x = narrow_text(im, (x, base), args.date, 118) + 22
    # 曜日の四角
    fill, ink = BOX[args.kind]
    d.rectangle([x, base - 52, x + 54, base], fill=fill)
    d.text((x + 27, base - 26), args.weekday, font=font(34), fill=ink, anchor='mm')
    x += 54 + 30
    # 受付
    f_small = font(26)
    d.text((x, base - 2), '受付', font=f_small, fill='white', anchor='ls')
    x = d.textbbox((x, base), '受付', font=f_small, anchor='ls')[2] + 8
    narrow_text(im, (x, base), f'{args.reception}~', 62)
    # 大会名
    d.text((52, 624), args.title, font=font(50), fill='white', anchor='ls')
    # .jpg なら JPEG（品質 85。スガツールの画面がアップロード前にするのと同じ）
    if args.out.lower().endswith(('.jpg', '.jpeg')):
        im.save(args.out, 'JPEG', quality=85)
    else:
        im.save(args.out, 'PNG')


def main():
    p = argparse.ArgumentParser()
    for name in ('out', 'date', 'weekday', 'kind', 'reception', 'title'):
        p.add_argument(f'--{name}', required=True)
    args = p.parse_args()
    if args.kind not in BOX:
        p.error(f'kind は {"/".join(BOX)} のどれか')
    draw(args)


if __name__ == '__main__':
    main()
