/**
 * 会場のひな形（venues.json）から、claude.ai の大会概要アーティファクト（申請の各項目をコピーできるページ）の HTML を作る。
 * ひな形は overview.html。会場のデータを JSON にして /*DATA*\/ に埋め込む。
 */
import type { Venue, VenueFile } from './fields.ts';

export function overviewHeading(venue: Venue): string {
  return `鬼火CS in ${venue.name}（${venue.capacity}人規模）`;
}

export function overviewTitle(venue: Venue): string {
  return `${overviewHeading(venue)} 大会概要`;
}

const escapeHtml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export function overviewHtml(template: string, file: VenueFile, venueName: string, mail: string): string {
  const venue = file.venues.find((v) => v.name === venueName);
  if (!venue) throw new Error(`会場「${venueName}」のひな形がありません`);
  const { common } = file;
  const data = {
    name: `鬼火CS in ${venue.name}`,
    reception: venue.reception,
    start: venue.start,
    fee: `${common.entryFee.toLocaleString('en-US')}円`,
    cap: `${venue.capacity}名`,
    venue: venue.name,
    address: venue.address,
    tel: venue.tel,
    format: venue.formatBiko,
    schedule: venue.schedule,
    prize: venue.prize,
    details: common.details,
    bringing: common.bringing,
    organizer: common.organizer,
    mail,
    judges: common.judges.map((j) => String(j).padStart(5, '0')).join('\n'),
  };
  // 文面に </script> などがあっても script を閉じないよう < を逃がす
  const json = JSON.stringify(data).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
  return template
    .replaceAll('{{TITLE}}', escapeHtml(overviewTitle(venue)))
    .replaceAll('{{HEADING}}', escapeHtml(overviewHeading(venue)))
    .replace('/*DATA*/', () => json);
}
