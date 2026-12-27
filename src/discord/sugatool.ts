/**
 * スガツール（マッチングサイト）の大会ページの自動作成：判定と送る中身（純粋関数）。
 * 通信は sugatool-run.ts。設計は docs/superpowers/specs/2026-12-27-sugatool-auto-create-design.md
 */
import type { ScheduleEvent } from '../shared/events.ts';
import { findAssignment, type JudgeSheet } from './judges.ts';
import { jstDate } from './plan.ts';

export const SUGA_ORG = 'will_o_wisp_cs';
export const SUGA_API = 'https://boi0m28318.execute-api.ap-northeast-1.amazonaws.com/v1/prod';

export type SugaEvent = {
  eventId: string;
  name: string;
  eventDate: string;
  eventUrl?: string | null;
  operatorMembers?: { userId: string; name: string }[];
  createdBy?: string;
};
export type SugaTemplate = { templateId: string; name: string; settings: Record<string, unknown>; entryFieldConfig: unknown };
export type SugaMember = { userId: string; displayName?: string; handleName?: string };

const DAY_MS = 24 * 60 * 60 * 1000;
/** 名前の比較用（全角半角・空白の違いを無視） */
const norm = (s: string | undefined | null) => (s ?? '').normalize('NFKC').replace(/\s/g, '');

/** ログインのしるし `<base64url の JSON {uid, exp}>.<署名>` を読む。読めなければ null */
export function decodeToken(token: string): { uid: string; exp: Date } | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  try {
    const data = JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8')) as { uid?: unknown; exp?: unknown };
    if (typeof data.uid !== 'string' || typeof data.exp !== 'number') return null;
    return { uid: data.uid, exp: new Date(data.exp * 1000) };
  } catch {
    return null;
  }
}

/** 期限のお知らせ：過ぎた / 1日以内 / 14日以内 / まだ */
export function tokenWarning(exp: Date, now: Date): 'expired' | 'day' | 'twoWeeks' | null {
  const left = exp.getTime() - now.getTime();
  if (left <= 0) return 'expired';
  if (left <= DAY_MS) return 'day';
  if (left <= 14 * DAY_MS) return 'twoWeeks';
  return null;
}

/** その大会のページ。大会詳細の URL が同じか、URL なしで大会名（鬼火CS in 会場）と開催日が同じもの */
export function findPage(event: ScheduleEvent, pages: SugaEvent[]): SugaEvent | null {
  return (
    pages.find((p) => p.eventUrl === event.url) ??
    pages.find((p) => p.eventDate === event.date && norm(p.name) === norm(`鬼火CS in ${event.venue}`)) ??
    null
  );
}

/** 開催が今日〜7日後（JST）で、ページのない大会（日付順） */
export function pagesToCreate(events: ScheduleEvent[], pages: SugaEvent[], now: Date): ScheduleEvent[] {
  const today = jstDate(now.getTime());
  const last = jstDate(now.getTime() + 7 * DAY_MS);
  return events
    .filter((e) => e.date >= today && e.date <= last && !findPage(e, pages))
    .sort((a, b) => a.date.localeCompare(b.date) || a.start.localeCompare(b.start));
}

/** 名前に会場名を含むテンプレート。ちょうど1件のときだけ */
export function findTemplate(templates: SugaTemplate[], venue: string): SugaTemplate | null {
  const hits = templates.filter((t) => norm(t.name).includes(norm(venue)));
  return hits.length === 1 ? hits[0] : null;
}

/** シートの名前の人を団体メンバーから探す（「スガツールの名前」があればそれで。表示名、なければハンドルネームで比べる） */
function findMember(name: string, sheet: JudgeSheet, members: SugaMember[]): SugaMember | undefined {
  const target = norm(sheet.sugatoolNames.get(name) ?? name);
  return members.find((m) => norm(m.displayName) === target) ?? members.find((m) => norm(m.handleName) === target);
}

/** 「名前」タブのジャッジのうち団体にいる人。運営の合わせ直しで足し引きするのはこの人たちだけ（ほかの運営は触らない） */
export function judgeMemberIds(sheet: JudgeSheet, members: SugaMember[]): Set<string> {
  return new Set([...sheet.ids.keys()].flatMap((name) => findMember(name, sheet, members)?.userId ?? []));
}

/** 運営メンバー：keep（テンプレートの人など）＋シートの担当。団体にいない担当は missing */
export function operatorIds(event: ScheduleEvent, sheet: JudgeSheet | null, members: SugaMember[], keep: string[]): { ids: string[]; missing: string[] } {
  const ids = [...new Set(keep)];
  const missing: string[] = [];
  const assignment = sheet ? findAssignment(sheet, event) : null;
  if (!sheet || !assignment) return { ids, missing };
  for (const name of [assignment.hj, ...assignment.fj].filter(Boolean)) {
    const member = findMember(name, sheet, members);
    if (!member) missing.push(name);
    else if (!ids.includes(member.userId)) ids.push(member.userId);
  }
  return { ids, missing };
}

/** POST /events の本文：テンプレートの値＋開催日・大会詳細・運営（作成者は入れない）。test は操作テスト用（料金の対象外） */
export function createBody(template: SugaTemplate, event: ScheduleEvent, uid: string, operatorMemberIds: string[], test: boolean): Record<string, unknown> {
  return {
    ...template.settings,
    visibility: test ? 'limited' : template.settings.visibility,
    isTest: test,
    entryFieldConfig: template.entryFieldConfig,
    orgId: SUGA_ORG,
    userId: uid,
    eventDate: event.date,
    eventUrl: event.url,
    operatorMemberIds,
  };
}

/** 運営メンバーを直す PUT /events/{id} の operatorMembers（画面の設定と同じく作成者を含む全員の {userId, name}）。ids は作成者を除いた運営 */
export function operatorMembersBody(page: SugaEvent, ids: string[], members: SugaMember[]): { userId: string; name: string }[] {
  const nameOf = (id: string) => {
    const m = members.find((x) => x.userId === id);
    return m?.displayName ?? m?.handleName ?? page.operatorMembers?.find((x) => x.userId === id)?.name ?? '';
  };
  const all = [...(page.createdBy ? [page.createdBy] : []), ...ids.filter((id) => id !== page.createdBy)];
  return all.map((userId) => ({ userId, name: nameOf(userId) }));
}

export const pageUrl = (eventId: string) => `https://sugatool.nojigikucs.com/events/${eventId}`;

/** 団体のイベント一覧（認証不要）。読めなければ null（スレッドには「未作成」と出さず、行ごと省く） */
export async function fetchSugaPages(fetchFn: typeof fetch = fetch): Promise<SugaEvent[] | null> {
  try {
    const res = await fetchFn(`${SUGA_API}/events?orgId=${SUGA_ORG}`);
    if (!res.ok) return null;
    const data = (await res.json()) as unknown;
    return Array.isArray(data) ? (data as SugaEvent[]) : null;
  } catch {
    return null;
  }
}
