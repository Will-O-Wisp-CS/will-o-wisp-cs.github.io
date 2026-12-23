/**
 * Google ドキュメントの内容で「公認CSサポート○月開催申請【リモートデュエマ】」を出す（Node 専用）。
 * 入力は GitHub Actions の Run workflow。ドキュメントの URL がログに出ないよう、環境変数ではなく実行イベントのファイルから読む。
 * 実行: npm run apply-remote（.github/workflows/apply-remote.yml）
 */
import { readFile } from 'node:fs/promises';
import type { Page } from 'playwright';
import { slotLabel, type SlotKey } from './input.ts';
import { htmlToText, parseRemoteDoc, type RemoteDoc } from './remote-doc.ts';
import { buildRemoteFields, pickOption, type RemoteFields } from './remote-fields.ts';
import { parseRemoteInput, planRemote } from './remote-input.ts';
import { errorMessage, report, runRequests } from './session.ts';
import { summaryMarkdown } from './summary.ts';

const KIND = '【リモートデュエマ】';

function stop(messages: string[]): never {
  for (const m of messages) console.error(m);
  process.exit(1);
}

async function readDoc(id: string): Promise<{ ok: true; doc: RemoteDoc } | { ok: false; messages: string[] }> {
  const res = await fetch(`https://docs.google.com/document/d/${id}/mobilebasic`, { signal: AbortSignal.timeout(30_000) });
  if (res.status === 404) return { ok: false, messages: ['ドキュメントがありません（URL を確かめてください）'] };
  if (res.status === 401 || res.status === 403 || new URL(res.url).hostname === 'accounts.google.com') {
    return { ok: false, messages: ['ドキュメントが非公開です（共有設定を「リンクを知っている全員が閲覧可」にしてもらってください）'] };
  }
  if (!res.ok) return { ok: false, messages: [`ドキュメントを読めませんでした（HTTP ${res.status}）`] };
  const { title, text } = htmlToText(await res.text());
  return parseRemoteDoc(title, text);
}

/** 画面の項目一覧（name と見出し）。入力欄の値は個人情報を含みうるので出さない */
async function logFields(page: Page): Promise<void> {
  const rows = await page.$$eval('input[name], select[name], textarea[name]', (els) =>
    els.map((el) => {
      const type = el instanceof HTMLInputElement ? el.type : el.tagName.toLowerCase();
      const label = (el.closest('tr')?.cells[0]?.textContent ?? '').replace(/\s+/g, ' ').trim().slice(0, 30);
      const name = el.getAttribute('name') ?? '';
      const options =
        el instanceof HTMLSelectElement && el.options.length <= 12 && !name.startsWith('Judge')
          ? ` [${[...el.options].map((o) => `${o.value}=${o.text.trim()}`).join(', ')}]`
          : '';
      return `${name} (${type}) ${label}${options}`;
    }),
  );
  console.log(['画面の項目:', ...rows].join('\n  '));
}

/** 詳細画面に入れる。入れられない項目は全部集めて最後に投げる（保存へは進まない） */
export async function fillRemote(page: Page, fields: RemoteFields): Promise<void> {
  await logFields(page);
  const problems: string[] = [];
  const optionsOf = (name: string) =>
    page.$$eval(`select[name="${name}"] option`, (os) => os.map((o) => ({ value: (o as HTMLOptionElement).value, label: o.textContent ?? '' })));

  for (const [name, value] of Object.entries(fields.texts)) {
    const input = page.locator(`input[name="${name}"], textarea[name="${name}"]`).first();
    if ((await input.count()) > 0 && (await input.isVisible())) await input.fill(value);
    // 会場名など、リモートの画面になくても空欄なら構わない
    else if (value) problems.push(`入力欄 ${name} がありません`);
  }
  for (const [name, value] of Object.entries(fields.selects)) {
    if ((await optionsOf(name)).some((o) => o.value === value)) await page.selectOption(`select[name="${name}"]`, value);
    else problems.push(`${name} で「${value}」を選べません`);
  }
  for (const [name, wanted] of Object.entries(fields.choices)) {
    const value = pickOption(await optionsOf(name), wanted);
    if (value !== null) await page.selectOption(`select[name="${name}"]`, value);
    else problems.push(`${name} で「${wanted}」を選べません`);
  }
  for (const [label, value] of Object.entries(fields.labeled)) {
    // 見出しと同じ行（入れ子の表なら一番内側の行）の入力欄。1つに決まるときだけ入れる
    const row = page.locator('tr', { hasText: label }).filter({ hasNot: page.locator('tr') });
    const input = row.locator('input[type="text"]:visible, input[type="url"]:visible, input:not([type]):visible, textarea:visible');
    const count = await input.count();
    if (count === 1) await input.fill(value);
    else problems.push(`「${label}」の入力欄が${count === 0 ? '見つかりません' : `${count}つあり決められません`}`);
  }

  const listed = (await optionsOf('JudgeList')).map((o) => o.value);
  const judges = fields.judges.map(String).filter((j) => !listed.includes(j));
  if (judges.length > 0) {
    const selectable = (await optionsOf('JudgeMoto')).map((o) => o.value);
    const unknown = judges.filter((j) => !selectable.includes(j));
    if (unknown.length > 0) {
      problems.push(`ジャッジ ${unknown.join(', ')} を画面で選べません`);
    } else {
      await page.selectOption('select[name="JudgeMoto"]', judges);
      await page.evaluate('JudgeAdd()');
      const added = (await optionsOf('JudgeList')).map((o) => o.value);
      if (judges.some((j) => !added.includes(j))) problems.push(`ジャッジ ${judges.join(', ')} を追加できませんでした`);
    }
  }
  if (problems.length > 0) throw new Error(problems.join(' / '));
}

async function main(): Promise<void> {
  if (!process.env.GITHUB_EVENT_PATH) stop(['GitHub Actions の「リモートCSを申請」から実行してください']);
  const event = JSON.parse(await readFile(process.env.GITHUB_EVENT_PATH, 'utf8')) as { inputs?: Record<string, unknown> };
  const input = parseRemoteInput(event.inputs ?? {});
  if (!input.ok) stop(input.messages);
  const mail = process.env.DMP_CONTACT_MAIL ?? '';
  if (!mail) stop(['Secrets の DMP_CONTACT_MAIL がありません']);

  // 1つでも読めない・誤りのあるドキュメントがあれば、ログインせずにどれも申請しない
  const docs = new Map<SlotKey, RemoteDoc>();
  const messages: string[] = [];
  for (const { slot, id } of input.docs) {
    const result = await readDoc(id);
    if (result.ok) docs.set(slot, result.doc);
    else messages.push(...result.messages.map((m) => `${slotLabel(slot)}: ${m}`));
  }
  if (messages.length > 0) stop(messages);
  const plan = planRemote([...docs].map(([slot, doc]) => ({ slot, doc })));
  if (!plan.ok) stop(plan.messages);

  const { year, month, requests } = plan;
  const outcome = await runRequests(requests, {
    year,
    month,
    dryRun: input.dryRun,
    kind: KIND,
    fill: async (page, request) => {
      const doc = docs.get(request.slot);
      if (!doc) throw new Error('ドキュメントの内容がありません');
      await fillRemote(page, buildRemoteFields(doc, mail));
    },
  });
  await report(summaryMarkdown(year, month, input.dryRun, outcome.slots, KIND));
  if (!outcome.ok) process.exit(1);
}

main().catch((e) => {
  console.error(errorMessage(e));
  process.exit(1);
});
