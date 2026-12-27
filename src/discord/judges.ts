/**
 * ジャッジの割り当て（Google スプレッドシート。リンクを知っている全員が閲覧可）の読み取りと、メンションの文面。
 * タブ: 割り当て（開催日・会場・HJ・FJ…）／名前（名前・Discord ID）／会場（会場・集合場所）
 * シートの URL は秘密なので、エラーの文に含めない。
 */
import { formatEventDate, type ScheduleEvent } from '../shared/events.ts';
import { gatherTime } from './plan.ts';

/** date は 'YYYY-MM-DD'（年あり）か 'MM-DD'（年なし） */
export type Assignment = { date: string; venue: string; hj: string; fj: string[] };
/** sugatoolNames：「名前」タブの3列目（スガツールの団体での名前。空欄なら入れない＝名前と同じ） */
export type JudgeSheet = { assignments: Assignment[]; ids: Map<string, string>; places: Map<string, string>; sugatoolNames: Map<string, string> };
/** 送る文面と、通知する Discord ID */
export type Notice = { content: string; userIds: string[] };

const TABS = { assignments: '割り当て', names: '名前', places: '会場' } as const;

/** CSV を行とセルに分ける（引用符・カンマ・改行・二重引用符に対応） */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  const src = text.replace(/^\uFEFF/, '');
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (quoted) {
      if (c === '"' && src[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') {
      row.push(cell);
      cell = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && src[i + 1] === '\n') i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else cell += c;
  }
  if (cell !== '' || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
}

/** シートの URL から、タブを CSV で書き出す URL を作る */
export function sheetCsvUrl(sheetUrl: string, tab: string): string {
  const id = /\/spreadsheets\/d\/([A-Za-z0-9_-]+)/.exec(sheetUrl)?.[1];
  if (!id) throw new Error('ジャッジのスプレッドシートの URL の形が違います');
  return `https://docs.google.com/spreadsheets/d/${id}/gviz/tq?tqx=out:csv&sheet=${encodeURIComponent(tab)}`;
}

const clean = (s: string | undefined) => (s ?? '').normalize('NFKC').trim();

/** '2026/12/26'・'12/26'・全角 → 'YYYY-MM-DD' か 'MM-DD'。読めなければ '' */
function normalizeDate(raw: string): string {
  const s = clean(raw).replace(/[/.年月]/g, '-').replace(/日$/, '');
  const full = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(s);
  if (full) return `${full[1]}-${full[2].padStart(2, '0')}-${full[3].padStart(2, '0')}`;
  const short = /^(\d{1,2})-(\d{1,2})$/.exec(s);
  return short ? `${short[1].padStart(2, '0')}-${short[2].padStart(2, '0')}` : '';
}

/** Discord のユーザー ID（17〜20桁ほどの数字）。数字の列にすると 1.23E+17 のように丸められるので、それは使わない */
const DISCORD_ID = /^\d{15,21}$/;

/**
 * 1行目を見出しとして、2列の表を Map にする。見出しの1列目が firstHeader でなければ失敗する
 * （タブ名がちがうと、Google は黙って最初のタブを返すため）
 */
function pairs(csv: string, tab: string, firstHeader: string): Map<string, string> {
  const rows = parseCsv(csv);
  if (clean(rows[0]?.[0]) !== firstHeader) throw new Error(`タブ「${tab}」が見つかりません（1行目の1列目は「${firstHeader}」）`);
  const map = new Map<string, string>();
  for (const [key, value] of rows.slice(1)) {
    if (clean(key) && clean(value)) map.set(clean(key), clean(value));
  }
  return map;
}

export function parseJudgeSheet(tabs: { assignments: string; names: string; places: string }): JudgeSheet {
  const [header = [], ...rows] = parseCsv(tabs.assignments);
  const col = (name: string) => header.findIndex((h) => clean(h).toUpperCase() === name);
  const dateCol = col('開催日');
  const venueCol = col('会場');
  const hjCol = col('HJ');
  if (dateCol < 0 || venueCol < 0 || hjCol < 0) throw new Error(`タブ「${TABS.assignments}」が見つかりません（見出しは 開催日・会場・HJ・FJ…）`);
  const fjCols = header.flatMap((h, i) => (clean(h).toUpperCase().startsWith('FJ') ? [i] : []));
  const assignments = rows
    .map((r) => ({
      date: normalizeDate(r[dateCol] ?? ''),
      venue: clean(r[venueCol]),
      hj: clean(r[hjCol]),
      fj: fjCols.map((i) => clean(r[i])).filter(Boolean),
    }))
    .filter((a) => a.date && a.venue);
  const ids = pairs(tabs.names, TABS.names, '名前');
  for (const [name, id] of ids) if (!DISCORD_ID.test(id)) ids.delete(name);
  const sugatoolNames = new Map<string, string>();
  for (const [name, , suga] of parseCsv(tabs.names).slice(1)) if (clean(name) && clean(suga)) sugatoolNames.set(clean(name), clean(suga));
  return { assignments, ids, places: pairs(tabs.places, TABS.places, '会場'), sugatoolNames };
}

/** 3つのタブを読む。失敗したら URL を含めずに投げる */
export async function fetchJudgeSheet(sheetUrl: string, fetchFn: typeof fetch = fetch): Promise<JudgeSheet> {
  const read = async (tab: string) => {
    const res = await fetchFn(sheetCsvUrl(sheetUrl, tab));
    if (!res.ok) throw new Error(`ジャッジのスプレッドシート（${tab}）を読めませんでした: ${res.status}`);
    return res.text();
  };
  const [assignments, names, places] = await Promise.all([read(TABS.assignments), read(TABS.names), read(TABS.places)]);
  return parseJudgeSheet({ assignments, names, places });
}

/** 大会（開催日・会場）の割り当て。年のない日付は大会の年とみなす */
export function findAssignment(sheet: JudgeSheet, e: ScheduleEvent): Assignment | null {
  return sheet.assignments.find((a) => (a.date.length === 5 ? a.date === e.date.slice(5) : a.date === e.date) && a.venue === clean(e.venue)) ?? null;
}

function judgeLines(sheet: JudgeSheet, a: Assignment): { line: string; userIds: string[] } {
  const userIds: string[] = [];
  const who = (name: string) => {
    const id = sheet.ids.get(name);
    if (!id) return name;
    if (!userIds.includes(id)) userIds.push(id);
    return `<@${id}>`;
  };
  const hj = a.hj ? who(a.hj) : '未定';
  const fj = a.fj.length > 0 ? a.fj.map(who).join(' ') : 'なし';
  return { line: `HJ：${hj}　FJ：${fj}`, userIds };
}

const place = (sheet: JudgeSheet, e: ScheduleEvent) => [e.venue, sheet.places.get(clean(e.venue))].filter(Boolean).join(' ');

/** ④ スレッドを立てたときのジャッジへの連絡 */
export function judgeNotice(sheet: JudgeSheet | null, e: ScheduleEvent, organizerId: string): Notice {
  if (!sheet) return { content: `⚠️ ジャッジの情報を読めませんでした <@${organizerId}>`, userIds: [organizerId] };
  const a = findAssignment(sheet, e);
  if (!a || (!a.hj && a.fj.length === 0)) {
    return { content: `📣 ジャッジ未定です <@${organizerId}>\n集合：${formatEventDate(e.date)} ${gatherTime(e)} ${place(sheet, e)}`, userIds: [organizerId] };
  }
  const { line, userIds } = judgeLines(sheet, a);
  return {
    content: ['📣 ジャッジ担当', line, `集合：${formatEventDate(e.date)} ${gatherTime(e)} ${place(sheet, e)}`, 'よろしくお願いします！'].join('\n'),
    userIds,
  };
}

/** ⑤ 前日のリマインド */
export function reminderNotice(sheet: JudgeSheet, e: ScheduleEvent, organizerId: string): Notice {
  const a = findAssignment(sheet, e);
  if (!a || (!a.hj && a.fj.length === 0)) {
    return { content: `⏰ 明日の鬼火CS、ジャッジ未定です <@${organizerId}>\n集合：${gatherTime(e)} ${place(sheet, e)}`, userIds: [organizerId] };
  }
  const { line, userIds } = judgeLines(sheet, a);
  return { content: ['⏰ 明日の鬼火CS、よろしくお願いします！', line, `集合：${gatherTime(e)} ${place(sheet, e)}`].join('\n'), userIds };
}
