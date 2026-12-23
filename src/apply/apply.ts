/**
 * dmp-ranking.com の店舗管理画面で「公認CSサポート○月開催申請」を出す（Node 専用。Playwright でブラウザを操作）。
 * 入力は GitHub Actions の Run workflow（環境変数 INPUT_*）、ログイン情報は Secrets（DMP_*）。
 * 確認だけ（INPUT_DRY_RUN が false 以外）のときは入力まで行い、〔更新保存〕も〔上記内容で申請する〕も押さない。
 * 実行: npm run apply（.github/workflows/apply.yml）
 */
import { readFile } from 'node:fs/promises';
import type { Page } from 'playwright';
import { buildFields, shiftVenue, type FormValues, type VenueFile } from './fields.ts';
import { parseApplyInput, slotLabel } from './input.ts';
import { errorMessage, report, runRequests } from './session.ts';
import { summaryMarkdown } from './summary.ts';

/** INPUT_A1_VENUE → a1_venue */
function workflowInputs(): Record<string, string> {
  return Object.fromEntries(
    Object.entries(process.env)
      .filter(([k, v]) => k.startsWith('INPUT_') && v !== undefined)
      .map(([k, v]) => [k.slice('INPUT_'.length).toLowerCase(), v as string]),
  );
}

async function fillDetail(page: Page, values: FormValues): Promise<void> {
  for (const [name, value] of Object.entries(values.texts)) await page.fill(`[name="${name}"]`, value);
  for (const [name, value] of Object.entries(values.selects)) await page.selectOption(`select[name="${name}"]`, value);
  await page.evaluate((hidden) => {
    for (const [name, value] of Object.entries(hidden)) {
      const input = document.querySelector<HTMLInputElement>(`input[name="${name}"]`);
      if (input) input.value = value;
    }
  }, values.hidden);
  const present = await page.$$eval('select[name="JudgeList"] option', (os) => os.map((o) => (o as HTMLOptionElement).value));
  const missing = values.judges.map(String).filter((j) => !present.includes(j));
  if (missing.length > 0) {
    await page.selectOption('select[name="JudgeMoto"]', missing);
    await page.evaluate('JudgeAdd()');
  }
}

async function main(): Promise<void> {
  const venues = JSON.parse(await readFile(new URL('./venues.json', import.meta.url), 'utf8')) as VenueFile;
  const input = parseApplyInput(workflowInputs(), venues.venues.map((v) => v.name));
  if (!input.ok) {
    for (const m of input.messages) console.error(m);
    process.exit(1);
  }
  const { year, month, dryRun, requests } = input.value;
  // 受付開始をずらすと日をまたぐ枠は、ログインする前に止める（どの枠も申請しない）
  const shiftErrors = requests.flatMap((r) => {
    if (!r.reception) return [];
    const venue = venues.venues.find((v) => v.name === r.venue);
    const moved = venue ? shiftVenue(venue, r.reception) : { ok: true as const };
    return moved.ok ? [] : [`${slotLabel(r.slot)}: ${moved.message}`];
  });
  if (shiftErrors.length > 0) {
    for (const m of shiftErrors) console.error(m);
    process.exit(1);
  }
  const mail = process.env.DMP_CONTACT_MAIL ?? '';
  if (requests.length > 0 && !mail) {
    console.error('Secrets の DMP_CONTACT_MAIL がありません');
    process.exit(1);
  }

  const outcome = await runRequests(requests, {
    year,
    month,
    dryRun,
    kind: '',
    fill: (page, r) => fillDetail(page, buildFields(venues, r.venue, r.date, mail, r.reception)),
  });
  await report(summaryMarkdown(year, month, dryRun, outcome.slots));
  if (!outcome.ok) process.exit(1);
}

main().catch((e) => {
  console.error(errorMessage(e));
  process.exit(1);
});
