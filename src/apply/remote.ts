// 一時的な検索（読み取りのみ・ログインなし）。確認後に戻す
import { entrySearchUrl } from '../shared/entryLink.ts';
const found: string[] = [];
const u = new URL(entrySearchUrl('2027/01/24', '2027/01/31'));
for (const enc of ['%90%5F%83X%83%8A%83%93%83K%81%5B']) {
  const url = u.href.replace(/(%8B%53%89%CE|%8BS%89%CE)/i, enc);
  if (url === u.href) console.log('NOREPLACE', u.href);
  const res = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0 (onibi-cs-schedule)' } });
  const html = new TextDecoder('shift_jis').decode(await res.arrayBuffer());
  for (const [, row] of html.matchAll(/<tr style="cursor:pointer;">([\s\S]*?)<\/tr>/g)) {
    const cells = [...row.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map((m) => m[1].replace(/<[^>]+>|&nbsp;/g, '').trim());
    found.push(`${cells.slice(0, 5).join(' | ')} | https://www.dmp-ranking.com/${row.match(/location\.href='([^']+)'/)?.[1]}`);
  }
  console.log('HTTP', res.status, html.length);
}
console.log(['FOUND', ...found].join('\n'));
