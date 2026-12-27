/**
 * スガツールの大会ページを作る（サーバーの onibi-sugatool.timer が毎日 0:12 JST に実行）。
 * 1. 開催が今日〜7日後でページのない大会を、会場のテンプレートから作り、大会URL・カバー画像・運営メンバーを入れる
 * 2. 開催前のページの運営メンバーを、ジャッジのシートに合わせ直す
 * 3. 失敗・ログインの期限の接近を主催者に DM で知らせる
 *
 * 実行: node src/discord/sugatool-run.ts [--dry-run] [--test] [--only YYYY-MM-DD]
 *   --dry-run 送らずに予定を表示（画像は作る） / --test 操作テスト用（料金の対象外）で作る / --only その日の大会だけ
 * 環境変数: SUGATOOL_TOKEN, DISCORD_BOT_TOKEN, DISCORD_ORGANIZER_ID, JUDGE_SHEET_URL, SCHEDULE_DIR
 * トークン・シートの URL はログに出さない。設計は docs/superpowers/specs/2026-12-27-sugatool-auto-create-design.md
 */
import { execFile } from 'node:child_process';
import { readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import type { ScheduleEvent } from '../shared/events.ts';
import { newerSchedule, parseEvents } from './chat-plan.ts';
import { coverArgs } from './cover-args.ts';
import { Discord } from './discord.ts';
import { fetchJudgeSheet, type JudgeSheet } from './judges.ts';
import { jstDate } from './plan.ts';
import {
  createBody,
  decodeToken,
  findPage,
  findTemplate,
  judgeMemberIds,
  operatorIds,
  operatorMembersBody,
  pageUrl,
  pagesToCreate,
  SUGA_API,
  SUGA_ORG,
  type SugaEvent,
  type SugaMember,
  type SugaTemplate,
  tokenWarning,
} from './sugatool.ts';

const run = promisify(execFile);
const args = process.argv.slice(2);
const DRY_RUN = args.includes('--dry-run');
const TEST = args.includes('--test');
const ONLY = args.includes('--only') ? args[args.indexOf('--only') + 1] : null;
const STATE_DIR = process.env.SCHEDULE_DIR ?? null;
const RENEW_HELP = '入れ直し：PC のブラウザでスガツールにログインし、サーバーで `curl -fsSL https://raw.githubusercontent.com/Will-O-Wisp-CS/will-o-wisp-cs.github.io/main/src/discord/server/set-sugatool-token.sh | sudo bash` を実行して、開発者ツールの Console で `copy(localStorage.token)` を実行してコピーしたものを貼る';

/** スガツールへの要求。失敗は本文の message を付けて投げる */
async function suga<T>(method: string, path: string, token: string | null, body?: unknown): Promise<T> {
  const res = await fetch(`${SUGA_API}${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  if (!res.ok) {
    let message = text.slice(0, 200);
    try {
      message = (JSON.parse(text) as { message?: string }).message ?? message;
    } catch {}
    throw new Error(`スガツール ${method} ${path.split('?')[0]}: HTTP ${res.status} ${message}`);
  }
  return (text ? JSON.parse(text) : null) as T;
}

async function readEvents(): Promise<ScheduleEvent[]> {
  const read = (f: URL | string | null) => (f ? readFile(f, 'utf8').catch(() => null) : Promise.resolve(null));
  const text = newerSchedule(await read(new URL('../shared/events.json', import.meta.url)), await read(STATE_DIR ? join(STATE_DIR, 'events.json') : null));
  return text ? parseEvents(text) : [];
}

/** 期限のお知らせは1日1回（同じ日の取り直しでは送らない） */
async function warnedToday(today: string): Promise<boolean> {
  if (!STATE_DIR) return false;
  const file = join(STATE_DIR, 'sugatool-warned');
  if ((await readFile(file, 'utf8').catch(() => '')).trim() === today) return true;
  await writeFile(file, today);
  return false;
}

/** カバー画像（JPEG）を作ってファイルの場所を返す */
async function makeCover(e: ScheduleEvent): Promise<string> {
  const out = join(tmpdir(), `sugatool-cover-${e.date}-${Math.random().toString(36).slice(2, 8)}.jpg`);
  await run('python3', ['-I', new URL('./cover.py', import.meta.url).pathname, '--out', out, ...coverArgs(e)]);
  return out;
}

async function uploadCover(eventId: string, file: string, token: string, uid: string): Promise<void> {
  const { uploadUrl, key, contentType } = await suga<{ uploadUrl: string; key: string; contentType?: string }>('POST', `/events/${eventId}/cover-image-url`, token, {
    filename: 'cover.jpg',
    contentType: 'image/jpeg',
    userId: uid,
  });
  const put = await fetch(uploadUrl, { method: 'PUT', body: await readFile(file), headers: { 'Content-Type': contentType || 'image/jpeg' } });
  if (!put.ok) throw new Error(`カバー画像のアップロードに失敗しました: HTTP ${put.status}`);
  await suga('PUT', `/events/${eventId}`, token, { coverImageKey: key, userId: uid });
}

const label = (e: ScheduleEvent) => `${e.date} ${e.venue}`;
const names = (ids: string[], members: SugaMember[]) => ids.map((id) => members.find((m) => m.userId === id)?.displayName ?? id).join('・') || 'なし';

async function main(): Promise<void> {
  const now = new Date();
  const today = jstDate(now.getTime());
  const notes: string[] = [];
  const token = process.env.SUGATOOL_TOKEN ?? '';
  const organizerId = process.env.DISCORD_ORGANIZER_ID ?? '';
  const discord = process.env.DISCORD_BOT_TOKEN ? new Discord(process.env.DISCORD_BOT_TOKEN) : null;
  const notify = async () => {
    if (notes.length === 0) return;
    const text = `🗓️ スガツールの大会ページ\n${notes.join('\n')}`;
    console.log(text);
    if (DRY_RUN || !discord || !organizerId) return;
    await discord.dm(organizerId, text.slice(0, 1900));
  };

  // ログインのしるし
  const decoded = decodeToken(token);
  const warning = decoded ? tokenWarning(decoded.exp, now) : 'expired';
  if (!decoded || warning === 'expired') {
    notes.push(`⚠️ スガツールのログインが切れているか、入っていません。ページを作れません。\n${RENEW_HELP}`);
    await notify();
    return;
  }
  if (warning && !DRY_RUN && !(await warnedToday(today))) {
    notes.push(`⏳ スガツールのログインの期限が近いです（${decoded.exp.toLocaleString('ja-JP', { timeZone: 'Asia/Tokyo' })} まで）。\n${RENEW_HELP}`);
  }
  const { uid } = decoded;

  // 読む
  const events = (await readEvents()).filter((e) => !ONLY || e.date === ONLY);
  const pages = await suga<SugaEvent[]>('GET', `/events?orgId=${SUGA_ORG}`, null);
  const members = (await suga<{ members?: SugaMember[] }>('GET', `/orgs/${SUGA_ORG}`, null)).members ?? [];
  const templates = (await suga<{ templates?: SugaTemplate[] }>('GET', `/orgs/${SUGA_ORG}/event-templates?userId=${encodeURIComponent(uid)}`, token)).templates ?? [];
  let sheet: JudgeSheet | null = null;
  if (process.env.JUDGE_SHEET_URL) {
    try {
      sheet = await fetchJudgeSheet(process.env.JUDGE_SHEET_URL);
    } catch (error) {
      console.error(`ジャッジのシートを読めませんでした: ${(error as Error).message}`);
    }
  }
  const judgeIds = (event: ScheduleEvent) => operatorIds(event, sheet, members, []);

  // 1. 作る
  for (const e of pagesToCreate(events, pages, now)) {
    const template = findTemplate(templates, e.venue);
    if (!template) {
      notes.push(`❌ ${label(e)}：テンプレートが見つかりません（「鬼火CS in ${e.venue}」を作ってください）`);
      continue;
    }
    const { ids, missing } = judgeIds(e);
    const operators = ids.filter((id) => id !== uid);
    try {
      const cover = await makeCover(e);
      if (DRY_RUN) {
        console.log(`[確認だけ] 作る：${label(e)} / テンプレート「${template.name}」/ 運営：${names(operators, members)} / 画像：${cover}`);
      } else {
        const created = await suga<{ eventId: string }>('POST', '/events', token, createBody(template, e, uid, operators, TEST));
        await uploadCover(created.eventId, cover, token, uid);
        console.log(`作りました：${label(e)} ${pageUrl(created.eventId)}${TEST ? '（操作テスト用）' : ''}`);
      }
    } catch (error) {
      notes.push(`❌ ${label(e)}：作れませんでした（${(error as Error).message}）`);
      continue;
    }
    if (missing.length) notes.push(`👤 ${label(e)}：運営メンバーにできなかった人：${missing.join('・')}（スガツールの団体にいないか、シートの「スガツールの名前」が違います）`);
  }

  // 2. 運営メンバーの合わせ直し（ジャッジとして名前タブにいる人だけを足し引きする。それ以外の人は触らない）
  const judgeUserIds = sheet ? judgeMemberIds(sheet, members) : new Set<string>();
  for (const e of events.filter((x) => x.date >= today)) {
    const page = findPage(e, pages);
    if (!page || !sheet) continue;
    const current = (page.operatorMembers ?? []).map((m) => m.userId).filter((id) => id !== page.createdBy);
    const keep = current.filter((id) => !judgeUserIds.has(id));
    const want = operatorIds(e, sheet, members, keep).ids.filter((id) => id !== page.createdBy);
    if (want.length === current.length && want.every((id) => current.includes(id))) continue;
    if (DRY_RUN) {
      console.log(`[確認だけ] 運営を合わせ直す：${label(e)} ${names(current, members)} → ${names(want, members)}`);
      continue;
    }
    try {
      await suga('PUT', `/events/${page.eventId}`, token, { operatorMembers: operatorMembersBody(page, want, members), userId: uid });
      console.log(`運営を合わせ直しました：${label(e)} → ${names(want, members)}`);
    } catch (error) {
      notes.push(`❌ ${label(e)}：運営メンバーを直せませんでした（${(error as Error).message}）`);
    }
  }

  // 失敗はここで DM 済みなので、取り直し（systemd の Restart）はしない
  await notify();
}

main().catch(async (error) => {
  // スガツールに届かないなど。systemd が15分おきに取り直す。DM は1日1回
  const message = `スガツールの処理に失敗しました: ${(error as Error).message}`;
  console.error(message);
  process.exitCode = 1;
  const today = jstDate(Date.now());
  const file = STATE_DIR ? join(STATE_DIR, 'sugatool-failed') : null;
  if (DRY_RUN || !file || !process.env.DISCORD_BOT_TOKEN || !process.env.DISCORD_ORGANIZER_ID) return;
  if ((await readFile(file, 'utf8').catch(() => '')).trim() === today) return;
  await writeFile(file, today);
  await new Discord(process.env.DISCORD_BOT_TOKEN).dm(process.env.DISCORD_ORGANIZER_ID, `🗓️ ${message}（15分おきに取り直します）`).catch(() => {});
});
