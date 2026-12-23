import { describe, expect, it } from 'vitest';
import { htmlToText, parseDocUrl, parseRemoteDoc } from './remote-doc';
import { buildRemoteFields, mailSecretOf, pickOption } from './remote-fields';
import organizers from './remote-organizers.json';
import { parseRemoteInput, planRemote } from './remote-input';

const TITLE = 'リモート申請概要 1/24(日) 鬼火CS';
const TEXT = `必要記載事項

見本太郎
ジャッジID 9001

■大会名
リモート見本CS
■実施日
2027/1/24(日)
■受付開始時刻
0:00
■大会開始時刻
20:00
■参加形式
個人戦
■フォーマット
アドバンス
■大会方式
その他
■参加費
600円
■定員
256名
■参加表明受付期間
2027/1/17 00:00
 ～
2027/1/24 20:00
■定員を超える参加表明を
許可する
■デッキ提出
すべてのプレイヤー ※固定されています
■デッキ提出期間
2027/1/24 00:00 ～ 23:59
■デッキリスト閲覧者による提出締切変更
可
■会場名
■店舗TEL
■大会を発信するTwitterユーザーID
@example
■リモート使用アプリ
https://discord.gg/example

大会フォーマット

ガンスリンガーです。


何回でも対戦できます。
スケジュール
00:00 エントリー受付開始
20:00 開会式
賞品
・プロモーションカード
大会詳細
配信します。
持ち物
デッキ

大会申込方法
①サーバーに入る。
サブイベント等備考

主催者：見本事務所
運営スタッフ
`;

function parse(text: string, title = TITLE) {
  return parseRemoteDoc(title, text);
}
function doc(text = TEXT, title = TITLE) {
  const r = parse(text, title);
  if (!r.ok) throw new Error(r.messages.join('\n'));
  return r.doc;
}
function errors(from: string | RegExp, to: string, title = TITLE): string {
  const text = TEXT.replace(from, to);
  const r = parse(text, title);
  return r.ok ? '' : r.messages.join('\n');
}

describe('parseDocUrl', () => {
  const id = '1LPZnQWmSRwi1r9RRHWh_9vTuKcmjF6ogs11afQfAAAA';
  it('共有 URL から ID を取り出す', () => {
    expect(parseDocUrl(` https://docs.google.com/document/d/${id}/edit?tab=t.0 `)).toEqual({ ok: true, id });
    expect(parseDocUrl(`https://docs.google.com/document/u/0/d/${id}`)).toEqual({ ok: true, id });
  });
  it('ほかのサイト・ほかのタブは受け付けない', () => {
    expect(parseDocUrl(`https://example.com/document/d/${id}`).ok).toBe(false);
    expect(parseDocUrl(`https://docs.google.com/document/d/${id}/edit?tab=t.abc`).ok).toBe(false);
  });
});

describe('htmlToText', () => {
  it('段落と改行を行にし、装飾で分かれた文字をつなぐ', () => {
    const html =
      '<title>A &amp; B</title><style>p{}</style><div class="doc-content" style="x"><p><span>22:</span><span>45</span></p><p><span></span></p><p>a<br>b&#39;</p></div>';
    expect(htmlToText(html)).toEqual({ title: 'A & B', text: "22:45\n\na\nb'\n\n" });
  });
});

describe('parseRemoteDoc', () => {
  it('項目と文面をそのまま読む', () => {
    expect(doc()).toEqual({
      eventName: 'リモート見本CS',
      date: '2027-01-24',
      reception: { date: '2027/01/24', hour: '00', minute: '00' },
      start: { date: '2027/01/24', hour: '20', minute: '00' },
      team: '個人戦',
      format: 'アドバンス',
      style: 'その他',
      entryFee: 600,
      capacity: 256,
      entryStart: { date: '2027/01/17', hour: '00', minute: '00' },
      entryLimit: { date: '2027/01/24', hour: '20', minute: '00' },
      entryOver: '許可する',
      deckStart: { date: '2027/01/24', hour: '00', minute: '00' },
      deckLimit: { date: '2027/01/24', hour: '23', minute: '59' },
      deckLimitEdit: '可',
      venue: '',
      tel: '',
      twitterId: '@example',
      onlineApp: 'Discord',
      onlineUrl: 'https://discord.gg/example',
      formatBiko: 'ガンスリンガーです。\n\n何回でも対戦できます。',
      schedule: '00:00 エントリー受付開始\n20:00 開会式',
      prize: '・プロモーションカード',
      details: '配信します。',
      bringing: 'デッキ',
      moushikomi: '①サーバーに入る。',
      subEvent: '',
      organizer: '見本事務所',
      staff: '',
      judges: [9001],
    });
  });

  it('全角の数字・記号も読む', () => {
    const d = doc(TEXT.replace('2027/1/24(日)\n', '２０２７／１／２４（日）\n').replace('\n20:00\n■参加', '\n２０：００\n■参加').replace('600円', '1,200円'));
    expect([d.date, d.start.hour, d.entryFee]).toEqual(['2027-01-24', '20', 1200]);
  });

  it('曜日・題名の日付が実施日と合わなければ止める', () => {
    expect(errors('2027/1/24(日)', '2027/1/24(月)')).toContain('日曜日ですが');
    expect(errors('', '', '申請概要 1/25(月)')).toContain('題名の日付 1/25');
  });

  it('存在しない日付は止める', () => {
    expect(errors('2027/1/24(日)', '2027/2/30(日)')).toContain('実施日を読めません');
  });

  it('締切の日付の直し忘れは止める', () => {
    expect(errors('2027/1/24 20:00', '2027/1/20 20:00')).toContain('参加表明受付期間の終わり（2027/01/20）が実施日と違います');
    expect(errors('2027/1/17 00:00', '2027/1/25 00:00')).toContain('終わりが始まりより前');
  });

  it('知らない項目・足りない項目・空の項目は止める', () => {
    expect(errors('■会場名', '■配信URL\nhttps://example.com\n■会場名')).toContain('知らない項目「■配信URL」');
    expect(errors('■定員\n256名\n', '')).toContain('「■定員」がありません');
    expect(errors('256名\n', '')).toContain('「■定員」が空です');
    expect(errors('賞品\n', '')).toContain('「賞品」の見出しがありません');
    expect(errors('ジャッジID 9001', '')).toContain('ジャッジID');
  });

  it('アプリの名前と URL を分け、名前が分からなければ止める', () => {
    const d = doc(TEXT.replace('https://discord.gg/example', 'Zoom\nhttps://example.com/a'));
    expect([d.onlineApp, d.onlineUrl]).toEqual(['Zoom', 'https://example.com/a']);
    expect(errors('https://discord.gg/example', 'https://example.com/a')).toContain('リモート使用アプリの名前と URL');
    expect(errors('https://discord.gg/example', 'Discord')).toContain('リモート使用アプリの名前と URL');
  });

  it('文面の中に見出しと同じ行があれば止める', () => {
    expect(errors('配信します。', '賞品\n配信します。')).toContain('「賞品」の見出しが2つ');
  });
});

describe('buildRemoteFields', () => {
  it('画面の値にする', () => {
    const f = buildRemoteFields(doc(), 'a@example.com');
    expect(f.texts).toMatchObject({ EventName: 'リモート見本CS', EventDate: '2027/01/24', EntryStart: '2027/01/17', Mail: 'a@example.com', Organizer: '見本事務所' });
    expect(f.selects).toMatchObject({ ReceptionHour: '00', EntryLimitHour: '20', DeckLimitMinute: '59' });
    expect(f.choices).toMatchObject({ EventDendo: 'アドバンス', EventFormat: 'その他', DeckLimitEdit: '可' });
    expect(f.judges).toEqual([9001]);
  });

  it('会場名・店舗TEL が空欄なら、画面に初めから入っている店舗の情報を消さない', () => {
    const empty = buildRemoteFields(doc(), '').texts;
    expect('Venue' in empty || 'Tel' in empty).toBe(false);
    const filled = buildRemoteFields({ ...doc(), venue: '見本店', tel: '03-0000-0000' }, '').texts;
    expect(filled).toMatchObject({ Venue: '見本店', Tel: '03-0000-0000' });
  });
});

describe('主催者の情報', () => {
  it('登録のある主催者なら、主催者名・住所・電話番号を入れる', () => {
    const f = buildRemoteFields({ ...doc(), organizer: 'かどげブイ！' }, '', organizers);
    expect(f.texts).toMatchObject({ Venue: 'かどげブイ！', Jusho: '新宿区新宿1-25-14 第二関根ビル5F', Tel: '03-6233-9402' });
    expect(f.selects.Pref).toBe('13');
  });

  it('担当者メールは主催者ごとの Secret、登録がなければ会場のCSと同じ Secret', () => {
    expect(mailSecretOf({ ...doc(), organizer: 'かどげブイ！' }, organizers)).toBe('DMP_KADOGE_MAIL');
    expect(mailSecretOf(doc(), organizers)).toBe('DMP_CONTACT_MAIL');
  });

  it('登録のない主催者なら、画面の値を残す', () => {
    const f = buildRemoteFields(doc(), '', organizers);
    expect('Venue' in f.texts || 'Jusho' in f.texts || 'Tel' in f.texts || 'Pref' in f.selects).toBe(false);
  });
});

describe('pickOption', () => {
  const o = (...labels: string[]) => labels.map((label, i) => ({ value: String(i), label }));
  it('完全一致を優先し、なければ1つだけの前方一致', () => {
    expect(pickOption(o('不可', '可', '可能'), '可')).toBe('1');
    expect(pickOption(o('オリジナル', 'アドバンス（AD）'), 'アドバンス')).toBe('1');
  });
  it('決められなければ null', () => {
    expect(pickOption(o('不可'), '可')).toBeNull();
    expect(pickOption(o('その他A', 'その他B'), 'その他')).toBeNull();
    expect(pickOption(o('', 'x'), '')).toBeNull();
  });
});

describe('parseRemoteInput / planRemote', () => {
  const url = (c: string) => `https://docs.google.com/document/d/${c.repeat(44)}/edit`;
  it('確認だけは false と書いたときだけ外れる（真偽値でも文字列でも）', () => {
    expect(parseRemoteInput({ a1_url: url('a') })).toMatchObject({ ok: true, dryRun: true });
    expect(parseRemoteInput({ a1_url: url('a'), dry_run: false })).toMatchObject({ dryRun: false });
    expect(parseRemoteInput({ a1_url: url('a'), dry_run: 'false' })).toMatchObject({ dryRun: false });
  });
  it('URL なし・同じ URL・URL でない文字は止める', () => {
    expect(parseRemoteInput({}).ok).toBe(false);
    expect(parseRemoteInput({ a1_url: url('a'), b1_url: url('a') }).ok).toBe(false);
    expect(parseRemoteInput({ a1_url: 'あ' }).ok).toBe(false);
  });
  it('月と日付の重なりを確かめ、開催月を決める', () => {
    const d = doc();
    expect(planRemote([{ slot: 'b1', doc: d }])).toMatchObject({ ok: true, year: 2027, month: 1, requests: [{ slot: 'b1', account: 'B', date: '2027-01-24' }] });
    expect(planRemote([{ slot: 'a1', doc: d }, { slot: 'b1', doc: d }]).ok).toBe(false);
    expect(planRemote([{ slot: 'a1', doc: d }, { slot: 'a2', doc: { ...d, date: '2027-02-01' } }]).ok).toBe(false);
  });
});
