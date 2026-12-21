/**
 * 大会概要アーティファクトの HTML を書き出す（Node 専用）。「大会概要を更新」スキル（.claude/skills/venue-overview）から使う。
 * node src/apply/export-overview.ts <会場名> <担当者メールアドレス> <出力先.html>
 * メールアドレスはリポジトリに置かないため引数で渡す。
 */
import { readFile, writeFile } from 'node:fs/promises';
import type { VenueFile } from './fields.ts';
import { overviewHtml, overviewTitle } from './overview.ts';

const [venueName, mail, out] = process.argv.slice(2);
if (!venueName || !mail || !out) {
  console.error('使い方: node src/apply/export-overview.ts <会場名> <担当者メールアドレス> <出力先.html>');
  process.exit(1);
}
const file = JSON.parse(await readFile(new URL('./venues.json', import.meta.url), 'utf8')) as VenueFile;
const template = await readFile(new URL('./overview.html', import.meta.url), 'utf8');
await writeFile(out, overviewHtml(template, file, venueName, mail));
console.log(`${overviewTitle(file.venues.find((v) => v.name === venueName)!)} → ${out}`);
