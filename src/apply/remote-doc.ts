/**
 * リモートCSの申請内容が書かれた Google ドキュメントを読む。
 * 読み落としたまま申請しないよう、足りない項目・知らない項目・つじつまの合わない日付は全部集めて誤りとして返す。
 */

/** 日時は画面の形（date は 'YYYY/MM/DD'、hour・minute は2桁） */
export type DateTime = { date: string; hour: string; minute: string };
export type RemoteDoc = {
  eventName: string;
  /** 'YYYY-MM-DD' */
  date: string;
  reception: DateTime;
  start: DateTime;
  team: string;
  format: string;
  style: string;
  entryFee: number;
  capacity: number;
  entryStart: DateTime;
  entryLimit: DateTime;
  entryOver: string;
  deckStart: DateTime;
  deckLimit: DateTime;
  deckLimitEdit: string;
  venue: string;
  tel: string;
  twitterId: string;
  /** リモートで使うアプリの名前（Discord）と、その参加先の URL */
  onlineApp: string;
  onlineUrl: string;
  formatBiko: string;
  schedule: string;
  prize: string;
  details: string;
  bringing: string;
  moushikomi: string;
  subEvent: string;
  organizer: string;
  staff: string;
  judges: number[];
};

const pad = (n: number) => String(n).padStart(2, '0');
const nfkc = (s: string) => s.normalize('NFKC').trim();

/** ドキュメントの URL → ID。先頭以外のタブを指す URL は読み違えるので受け付けない */
export function parseDocUrl(text: string): { ok: true; id: string } | { ok: false; message: string } {
  const t = text.trim();
  const id = t.match(/^https:\/\/docs\.google\.com\/document\/(?:u\/\d+\/)?d\/([\w-]{20,})(?:[/?#]|$)/)?.[1];
  if (!id) return { ok: false, message: 'Google ドキュメントの URL ではありません' };
  const tab = t.match(/[?&#]tab=([^&#]+)/)?.[1];
  if (tab && tab !== 't.0') return { ok: false, message: '先頭以外のタブの URL は読めません' };
  return { ok: true, id };
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };

function decode(s: string): string {
  return s.replace(/&(?:#x([0-9a-f]+)|#(\d+)|(\w+));/gi, (all, hex?: string, dec?: string, name?: string) => {
    if (hex) return String.fromCodePoint(parseInt(hex, 16));
    if (dec) return String.fromCodePoint(Number(dec));
    return ENTITIES[name ?? ''] ?? all;
  });
}

/** 閲覧用ページ（mobilebasic）の HTML → 題名と本文。段落と改行を1行ずつにする */
export function htmlToText(html: string): { title: string; text: string } {
  const title = decode(html.match(/<title>([\s\S]*?)<\/title>/i)?.[1] ?? '').trim();
  const start = html.indexOf('class="doc-content"');
  const body = html.slice(start < 0 ? 0 : html.indexOf('>', start) + 1);
  const text = decode(
    body
      .replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, '')
      .replace(/<li\b[^>]*>/gi, '・')
      .replace(/<br\s*\/?>|<\/(?:p|div|li|h\d|tr)>/gi, '\n')
      .replace(/<[^>]*>/g, ''),
  );
  return { title, text: text.replaceAll('\u00a0', ' ') };
}

const WEEKDAYS = '日月火水木金土';
const LABELS = [
  '大会名',
  '実施日',
  '受付開始時刻',
  '大会開始時刻',
  '参加形式',
  'フォーマット',
  '大会方式',
  '参加費',
  '定員',
  '参加表明受付期間',
  '定員を超える参加表明を',
  'デッキ提出',
  'デッキ提出期間',
  'デッキリスト閲覧者による提出締切変更',
  '会場名',
  '店舗TEL',
  '大会を発信するTwitterユーザーID',
  'リモート使用アプリ',
];
/** 会場のないリモートCSでは空欄でよい項目 */
const OPTIONAL_LABELS = ['会場名', '店舗TEL'];
const SECTIONS = ['大会フォーマット', 'スケジュール', '賞品', '大会詳細', '持ち物', '大会申込方法', 'サブイベント等備考', '主催者', '運営スタッフ'];
const OPTIONAL_SECTIONS = ['サブイベント等備考', '運営スタッフ'];

/** 行の並び → 前後の空行を除き、続く空行を1行にまとめた文面 */
const block = (lines: string[]) =>
  lines
    .map((l) => l.trimEnd())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

/** 見出しだけの行か、主催者・運営スタッフの「見出し：値」の行なら、見出しの後ろの値（なければ ''）。違えば null */
function sectionValue(line: string, name: string): string | null {
  const t = line.trim().replace(/^■\s*/, '');
  if (t === name) return '';
  if (name !== '主催者' && name !== '運営スタッフ') return null;
  return t.startsWith(name) && /^\s*[：:]/.test(t.slice(name.length)) ? t.slice(name.length).replace(/^\s*[：:]\s*/, '') : null;
}

function validDate(y: number, m: number, d: number): boolean {
  const at = new Date(Date.UTC(y, m - 1, d));
  return at.getUTCFullYear() === y && at.getUTCMonth() === m - 1 && at.getUTCDate() === d;
}

/** 「リモート使用アプリ」の値を画面の2つの欄（名前と URL）に分ける。URL だけなら Discord の招待リンクのときだけ名前を補う */
function splitRemoteApp(text: string): { app: string; url: string } | null {
  const urls = text.match(/https?:\/\/\S+/g) ?? [];
  if (urls.length !== 1) return null;
  const name = text.replace(urls[0], '').trim();
  if (name.includes('\n')) return null;
  const app = name || (/^https:\/\/(?:www\.)?discord\.(?:gg|com)\//.test(urls[0]) ? 'Discord' : '');
  return app ? { app, url: urls[0] } : null;
}

export function parseRemoteDoc(title: string, text: string): { ok: true; doc: RemoteDoc } | { ok: false; messages: string[] } {
  const messages: string[] = [];
  const lines = text.split('\n');

  // 後半の文面。見出しは決まった順に1回ずつ現れるはず
  const sections = new Map<string, string>();
  const found: { name: string; at: number; value: string }[] = [];
  for (const name of SECTIONS) {
    const hits = lines.flatMap((line, at) => {
      const value = sectionValue(line, name);
      return value === null ? [] : [{ name, at, value }];
    });
    if (hits.length === 0) messages.push(`「${name}」の見出しがありません`);
    else if (hits.length > 1) messages.push(`「${name}」の見出しが${hits.length}つあります`);
    else found.push(hits[0]);
  }
  if (found.some((f, i) => i > 0 && f.at < found[i - 1].at)) messages.push('見出しの順番がいつもと違います');
  found.forEach((f, i) => sections.set(f.name, block([f.value, ...lines.slice(f.at + 1, found[i + 1]?.at)])));
  for (const { name } of found) {
    if (!sections.get(name) && !OPTIONAL_SECTIONS.includes(name)) messages.push(`「${name}」が空です`);
  }

  // 前半の「■項目名」
  const head = lines.slice(0, Math.min(...found.map((f) => f.at), lines.length));
  const values = new Map<string, string>();
  const preamble: string[] = [];
  let current: { name: string; lines: string[] } | null = null;
  const close = () => {
    if (current) values.set(current.name, block(current.lines));
  };
  for (const line of head) {
    const name = line.trim().match(/^■\s*(.+)$/)?.[1].trim();
    if (name === undefined) {
      (current?.lines ?? preamble).push(line);
      continue;
    }
    close();
    if (!LABELS.includes(name)) messages.push(`知らない項目「■${name}」があります`);
    if (values.has(name)) messages.push(`「■${name}」が2つあります`);
    current = { name, lines: [] };
  }
  close();
  const value = (name: string): string => values.get(name) ?? '';
  for (const name of LABELS) {
    if (!values.has(name)) messages.push(`「■${name}」がありません`);
    else if (!value(name) && !OPTIONAL_LABELS.includes(name)) messages.push(`「■${name}」が空です`);
  }

  const judges = [...nfkc(preamble.join('\n')).matchAll(/ジャッジID\s*:?\s*(\d+)/g)].map((m) => Number(m[1]));
  if (judges.length === 0) messages.push('先頭に「ジャッジID 番号」がありません');

  // 日付と時刻。空の項目は上で誤りにしたので、値があるのに読めないときだけ誤りを足す
  let date = '';
  const dm = nfkc(value('実施日')).match(/^(\d{4})\/(\d{1,2})\/(\d{1,2})\s*\(([日月火水木金土])[^)]*\)$/);
  if (dm && validDate(Number(dm[1]), Number(dm[2]), Number(dm[3]))) {
    const [y, m, d] = dm.slice(1, 4).map(Number);
    date = `${y}-${pad(m)}-${pad(d)}`;
    const weekday = WEEKDAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
    if (weekday !== dm[4]) messages.push(`実施日 ${y}/${m}/${d} は${weekday}曜日ですが、（${dm[4]}）と書かれています`);
    const inTitle = nfkc(title).match(/(\d{1,2})\/(\d{1,2})/);
    if (inTitle && (Number(inTitle[1]) !== m || Number(inTitle[2]) !== d)) {
      messages.push(`題名の日付 ${inTitle[0]} と実施日 ${m}/${d} が違います`);
    }
  } else if (value('実施日')) {
    messages.push(`実施日を読めません: ${value('実施日')}`);
  }

  const online = splitRemoteApp(value('リモート使用アプリ'));
  if (!online && value('リモート使用アプリ')) messages.push(`リモート使用アプリの名前と URL を読めません: ${value('リモート使用アプリ')}`);

  const none: DateTime = { date: '', hour: '', minute: '' };
  const time = (label: string): DateTime => {
    const m = nfkc(value(label)).match(/^(\d{1,2}):(\d{2})$/);
    if (m && Number(m[1]) < 24 && Number(m[2]) < 60) return { date: date.replaceAll('-', '/'), hour: pad(Number(m[1])), minute: m[2] };
    if (value(label)) messages.push(`${label}を読めません: ${value(label)}`);
    return none;
  };
  /** '2027/1/17 00:00 ～ 2027/1/24 20:00'。終わりの日付を省いたら始まりと同じ日 */
  const period = (label: string): [DateTime, DateTime] => {
    const m = nfkc(value(label))
      .replace(/\s+/g, ' ')
      .match(/^(\d{4})\/(\d{1,2})\/(\d{1,2}) (\d{1,2}):(\d{2}) ?[~〜-] ?(?:(\d{4})\/(\d{1,2})\/(\d{1,2}) )?(\d{1,2}):(\d{2})$/);
    const n = m?.map(Number) ?? [];
    const from = n.slice(1, 4);
    const to = m?.[6] ? n.slice(6, 9) : from;
    if (!m || !validDate(from[0], from[1], from[2]) || !validDate(to[0], to[1], to[2]) || n[4] > 23 || n[5] > 59 || n[9] > 23 || n[10] > 59) {
      if (value(label)) messages.push(`${label}を読めません: ${value(label).replace(/\s+/g, ' ')}`);
      return [none, none];
    }
    const at = (d: number[], h: number, min: number): DateTime => ({ date: `${d[0]}/${pad(d[1])}/${pad(d[2])}`, hour: pad(h), minute: pad(min) });
    const result: [DateTime, DateTime] = [at(from, n[4], n[5]), at(to, n[9], n[10])];
    const [a, b] = result.map((t) => `${t.date} ${t.hour}:${t.minute}`);
    if (b <= a) messages.push(`${label}の終わりが始まりより前です`);
    // 前に使ったドキュメントの日付を直し忘れていると、締切が開催日とずれる
    if (date && result[1].date !== date.replaceAll('-', '/')) messages.push(`${label}の終わり（${result[1].date}）が実施日と違います`);
    return result;
  };
  const amount = (label: string, unit: string): number => {
    const m = nfkc(value(label)).replaceAll(',', '').match(new RegExp(`^(\\d+)\\s*(?:${unit})?$`));
    if (!m && value(label)) messages.push(`${label}を読めません: ${value(label)}`);
    return Number(m?.[1] ?? 0);
  };

  const reception = time('受付開始時刻');
  const start = time('大会開始時刻');
  const [entryStart, entryLimit] = period('参加表明受付期間');
  const [deckStart, deckLimit] = period('デッキ提出期間');
  const deck = value('デッキ提出');
  // 画面では「すべてのプレイヤー」に固定されていて選べない
  if (deck && !deck.startsWith('すべてのプレイヤー')) messages.push(`デッキ提出が「すべてのプレイヤー」ではありません: ${deck}`);

  const doc: RemoteDoc = {
    eventName: value('大会名'),
    date,
    reception,
    start,
    team: value('参加形式'),
    format: value('フォーマット'),
    style: value('大会方式'),
    entryFee: amount('参加費', '円'),
    capacity: amount('定員', '名|人'),
    entryStart,
    entryLimit,
    entryOver: value('定員を超える参加表明を'),
    deckStart,
    deckLimit,
    deckLimitEdit: value('デッキリスト閲覧者による提出締切変更'),
    venue: value('会場名'),
    tel: value('店舗TEL'),
    twitterId: value('大会を発信するTwitterユーザーID'),
    onlineApp: online?.app ?? '',
    onlineUrl: online?.url ?? '',
    formatBiko: sections.get('大会フォーマット') ?? '',
    schedule: sections.get('スケジュール') ?? '',
    prize: sections.get('賞品') ?? '',
    details: sections.get('大会詳細') ?? '',
    bringing: sections.get('持ち物') ?? '',
    moushikomi: sections.get('大会申込方法') ?? '',
    subEvent: sections.get('サブイベント等備考') ?? '',
    organizer: sections.get('主催者') ?? '',
    staff: sections.get('運営スタッフ') ?? '',
    judges,
  };
  return messages.length > 0 ? { ok: false, messages } : { ok: true, doc };
}
