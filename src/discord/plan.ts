/**
 * Discord のフォーラムに立てる投稿の判定と文面（純粋関数）。
 * 判定は JST の今日を基準にする。投稿済みかどうかは最初のメッセージの大会詳細ページの URL で見る。
 */
import { formatEventDate, type ScheduleEvent } from '../shared/events.ts';

/** フォーラムの投稿1つ。url は最初のメッセージから取り出した大会詳細ページの URL（ボット以外の投稿などは null） */
export type ForumPost = { id: string; archived: boolean; url: string | null };

const JST_OFFSET_MS = 9 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
/** 受付は開始の20分前から */
const RECEPTION_BEFORE_START_MIN = 20;
/** 集合は受付開始の10分前 */
const GATHER_BEFORE_RECEPTION_MIN = 10;
/** 会場ごとの集合（受付開始の何分前か）。ここにない会場は GATHER_BEFORE_RECEPTION_MIN */
const GATHER_BEFORE_RECEPTION_BY_VENUE: Record<string, number> = { TSUTAYAレイクタウン: 30 };

/** JST の日付 'YYYY-MM-DD' */
export function jstDate(time: number): string {
  return new Date(time + JST_OFFSET_MS).toISOString().slice(0, 10);
}

const byDateAndStart = (a: ScheduleEvent, b: ScheduleEvent) => (a.date + a.start).localeCompare(b.date + b.start);

/** 投稿は開催日の何日前の何時（JST）に立てるか（2026-12-27 主催者指定: 1週間前の 20:00） */
const POST_DAYS_BEFORE = 7;
export const POST_HOUR_JST = 20;

/** JST の時（0〜23） */
export const jstHour = (now: Date): number => new Date(now.getTime() + JST_OFFSET_MS).getUTCHours();

/**
 * 投稿の対象。開催日が今日から POST_DAYS_BEFORE 日後までの大会（JST 20:00 前は1日少なく）。
 * 20:00 を逃しても（サーバー停止など）次に動いたときに拾い、1週間を切ってから載った大会もすぐ立てる。
 */
export function targetEvents(events: ScheduleEvent[], now: Date): ScheduleEvent[] {
  const today = jstDate(now.getTime());
  const days = jstHour(now) >= POST_HOUR_JST ? POST_DAYS_BEFORE : POST_DAYS_BEFORE - 1;
  const last = jstDate(now.getTime() + days * DAY_MS);
  return events.filter((e) => e.date >= today && e.date <= last).sort(byDateAndStart);
}

/** 年（'2027'）→ フォーラムの ID。src/discord/forums.json（2026-12-27 主催者指定: 2027年の大会は別のフォーラム） */
export type ForumsByYear = Record<string, string>;

/** forums.json を読む。年と ID が数字の行だけ使い、壊れていれば空 */
export function parseForums(text: string): ForumsByYear {
  try {
    const raw = JSON.parse(text) as unknown;
    if (!raw || typeof raw !== 'object') return {};
    return Object.fromEntries(Object.entries(raw).filter(([y, id]) => /^\d{4}$/.test(y) && typeof id === 'string' && /^\d+$/.test(id)));
  } catch {
    return {};
  }
}

/** 大会を立てるフォーラム。開催日の年に対応がなければ設定のフォーラム */
export const forumFor = (e: ScheduleEvent, defaultForum: string, byYear: ForumsByYear): string => byYear[e.date.slice(0, 4)] ?? defaultForum;

/** 立て済みの確認・開き直し・リマインドで見るフォーラム（設定のものと対応表のもの） */
export const allForums = (defaultForum: string, byYear: ForumsByYear): string[] => [...new Set([defaultForum, ...Object.values(byYear)])];

/** 対象の大会のうち、まだ投稿のないもの */
export function postsToCreate(events: ScheduleEvent[], posts: ForumPost[], now: Date): ScheduleEvent[] {
  const posted = new Set(posts.map((p) => p.url).filter((u): u is string => u !== null));
  return targetEvents(events, now).filter((e) => !posted.has(e.url));
}

/** しまわれた投稿のうち、開催日が今日以降の大会の投稿の id */
export function postsToReopen(events: ScheduleEvent[], posts: ForumPost[], now: Date): string[] {
  const today = jstDate(now.getTime());
  const upcoming = new Set(events.filter((e) => e.date >= today).map((e) => e.url));
  return posts.filter((p) => p.archived && p.url !== null && upcoming.has(p.url)).map((p) => p.id);
}

/** '13:00' の n 分前（0:00 をまたいだら前日の時刻） */
function minutesBefore(time: string, minutes: number): string {
  const [h, m] = time.split(':').map(Number);
  const total = (((h * 60 + m - minutes) % 1440) + 1440) % 1440;
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
}

const receptionTime = (e: ScheduleEvent) => minutesBefore(e.start, RECEPTION_BEFORE_START_MIN);
/** 集合時刻（受付開始の10分前。会場によって変わる） */
export const gatherTime = (e: ScheduleEvent): string =>
  minutesBefore(receptionTime(e), GATHER_BEFORE_RECEPTION_BY_VENUE[e.venue] ?? GATHER_BEFORE_RECEPTION_MIN);

/** 投稿のタイトル '12/20(日) 集合 12:30 梅田'（全部鬼火CSなので大会名は付けない） */
export function postTitle(e: ScheduleEvent): string {
  return `${formatEventDate(e.date)} 集合 ${gatherTime(e)} ${e.venue}`;
}

/** 投稿の最初のメッセージ（大会の情報） */
/** 最初のメッセージ。sugatoolUrl を渡すとスガツールの行を足す（null は未作成。organizerId があれば主催者を呼ぶ） */
export function starterMessage(e: ScheduleEvent, sugatoolUrl?: string | null, organizerId?: string): string {
  const sugatool = sugatoolUrl === undefined ? [] : [`スガツール: ${sugatoolUrl ?? `未作成${organizerId ? ` <@${organizerId}>` : ''}`}`];
  return [
    `📅 ${formatEventDate(e.date)} ${e.venue}`,
    `集合 ${gatherTime(e)} / 受付 ${receptionTime(e)}〜${e.start} / 開始 ${e.start}`,
    `定員 ${e.capacity}人`,
    `大会詳細: ${e.url}`,
    ...sugatool,
    '終わった項目に ✅ のスタンプを押してください',
  ].join('\n');
}

/** 本文中の大会詳細ページの URL（最初の1つ） */
export function eventUrlIn(text: string): string | null {
  return text.match(/https:\/\/www\.dmp-ranking\.com\/event\.asp\?\S+/)?.[0] ?? null;
}
