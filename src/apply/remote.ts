/**
 * Google ドキュメントの内容で「公認CSサポート○月開催申請【リモートデュエマ】」を出す（Node 専用）。
 * 入力は GitHub Actions の Run workflow。ドキュメントの URL がログに出ないよう、環境変数ではなく実行イベントのファイルから読む。
 * 実行: npm run apply-remote（.github/workflows/apply-remote.yml）
 */
import { readFile } from 'node:fs/promises';
import type { Page } from 'playwright';
import { slotLabel, type SlotKey } from './input.ts';
import { htmlToText, parseRemoteDoc, type RemoteDoc } from './remote-doc.ts';
import { buildRemoteFields, mailSecretOf, pickOption, type Organizer, type RemoteFields } from './remote-fields.ts';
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

/** 画面の項目一覧（name・直前の見出し・初めから値があるか）。値そのものは個人情報を含みうるので出さない */
async function logFields(page: Page): Promise<void> {
  const rows = await page.evaluate(() => {
    const result: string[] = [];
    let label = '';
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (node instanceof Text) {
        const parent = node.parentElement;
        const text = (node.textContent ?? '').replace(/\s+/g, ' ').trim();
        if (text.length > 1 && parent && !parent.closest('script, style, select, textarea') && parent.getClientRects().length > 0) label = text.slice(0, 30);
      } else if (node instanceof HTMLInputElement || node instanceof HTMLSelectElement || node instanceof HTMLTextAreaElement) {
        if (!node.name || node.type === 'hidden' || node.name.startsWith('Filename')) continue;
        const options =
          node instanceof HTMLSelectElement && node.options.length <= 12 && !node.name.startsWith('Judge')
            ? ` [${[...node.options].map((o) => `${o.value}=${o.text.trim()}`).join(', ')}]`
            : '';
        const state = `${node.getClientRects().length > 0 ? '' : ' 非表示'}${node.value ? ' 初期値あり' : ''}`;
        result.push(`${node.name}: ${label}${state}${options}`);
      }
    }
    return result;
  });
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

  const organizers = JSON.parse(await readFile(new URL('./remote-organizers.json', import.meta.url), 'utf8')) as Organizer[];

  // 1つでも読めない・誤りのあるドキュメントがあれば、ログインせずにどれも申請しない
  const docs = new Map<SlotKey, RemoteDoc>();
  const messages: string[] = [];
  for (const { slot, id } of input.docs) {
    const result = await readDoc(id);
    if (result.ok) docs.set(slot, result.doc);
    else messages.push(...result.messages.map((m) => `${slotLabel(slot)}: ${m}`));
  }
  if (messages.length > 0) stop(messages);
  const missing = new Set([...docs.values()].map((d) => mailSecretOf(d, organizers)).filter((name) => !process.env[name]));
  if (missing.size > 0) stop([...missing].map((name) => `Secrets の ${name} がありません`));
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
      await fillRemote(page, buildRemoteFields(doc, process.env[mailSecretOf(doc, organizers)] ?? '', organizers));
    },
  });
  await report(summaryMarkdown(year, month, input.dryRun, outcome.slots, KIND));
  if (!outcome.ok) process.exit(1);
}

main().catch((e) => {
  console.error(errorMessage(e));
  process.exit(1);
});
