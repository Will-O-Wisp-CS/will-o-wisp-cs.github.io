/** 「リモートCSを申請」の入力（a1_url 〜 c2_url）と、読んだドキュメントの組み合わせを確かめる */
import { SLOT_KEYS, slotAccount, slotLabel, type SlotKey, type SlotRequest } from './input.ts';
import { parseDocUrl, type RemoteDoc } from './remote-doc.ts';

export function parseRemoteInput(
  raw: Record<string, unknown>,
): { ok: true; dryRun: boolean; docs: { slot: SlotKey; id: string }[] } | { ok: false; messages: string[] } {
  const messages: string[] = [];
  const docs: { slot: SlotKey; id: string }[] = [];
  for (const slot of SLOT_KEYS) {
    const text = String(raw[`${slot}_url`] ?? '').trim();
    if (!text) continue;
    const url = parseDocUrl(text);
    if (!url.ok) {
      messages.push(`${slotLabel(slot)}: ${url.message}`);
      continue;
    }
    const same = docs.find((d) => d.id === url.id);
    if (same) messages.push(`${slotLabel(slot)}: ${slotLabel(same.slot)} と同じ URL です`);
    docs.push({ slot, id: url.id });
  }
  if (docs.length === 0 && messages.length === 0) messages.push('ドキュメントの URL を1つ以上入れてください');
  if (messages.length > 0) return { ok: false, messages };
  return { ok: true, dryRun: String(raw.dry_run ?? '').trim() !== 'false', docs };
}

const when = (t: { date: string; hour: string; minute: string }) => `${t.date.slice(5)} ${t.hour}:${t.minute}`;

export function planRemote(
  docs: { slot: SlotKey; doc: RemoteDoc }[],
): { ok: true; year: number; month: number; requests: SlotRequest[] } | { ok: false; messages: string[] } {
  const messages: string[] = [];
  const months = new Set(docs.map((d) => d.doc.date.slice(0, 7)));
  if (months.size !== 1) messages.push(`開催月がそろっていません: ${[...months].join(' / ')}`);
  docs.forEach(({ slot, doc }, i) => {
    const same = docs.slice(0, i).find((d) => d.doc.date === doc.date);
    if (same) messages.push(`${slotLabel(slot)}: ${slotLabel(same.slot)} と同じ日付です（${doc.date}）`);
  });
  if (messages.length > 0) return { ok: false, messages };
  const [year, month] = [...months][0].split('-').map(Number);
  const requests = docs.map(({ slot, doc }) => ({
    slot,
    account: slotAccount(slot),
    // 状態表の「会場」の欄。期間も並べて、ドキュメントを正しく読めたか見比べられるようにする
    venue: `${doc.eventName}（参加表明 ${when(doc.entryStart)}～${when(doc.entryLimit)}）`.replace(/[|\n]/g, ' '),
    date: doc.date,
    reception: null,
  }));
  return { ok: true, year, month, requests };
}
