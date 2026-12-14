/**
 * チェックリストのファイル（checklist.txt）から、Discord に送るメッセージを作る。
 * 「■」で始まる行は見出し（太字・チェックなし）、「・」で始まる行やそれ以外の行は項目（⬜ 付き）。空行は無視する。
 */
export function checklistMessages(text: string): string[] {
  const messages: string[] = [];
  for (const raw of text.replace(/^﻿/, '').split(/\r?\n/)) {
    const line = raw.trim();
    if (line.startsWith('■')) {
      messages.push(`**${line}**`);
      continue;
    }
    const item = line.replace(/^・/, '').trim();
    if (item) messages.push(`⬜ ${item}`);
  }
  return messages;
}
