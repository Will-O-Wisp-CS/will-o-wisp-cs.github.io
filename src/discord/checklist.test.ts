import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { checklistMessages } from './checklist';

describe('checklistMessages', () => {
  it('■ は太字の見出し、・ は ⬜ 付きの項目になる', () => {
    expect(checklistMessages('■受付\n・デッキリスト締切時刻の変更\n')).toEqual(['**■受付**', '⬜ デッキリスト締切時刻の変更']);
  });

  it('・ のない行も項目、空行は無視する', () => {
    expect(checklistMessages('ツイート\n\n')).toEqual(['⬜ ツイート']);
  });

  it('CRLF・BOM・前後の空白を無視する', () => {
    expect(checklistMessages('﻿■大会中\r\n ・抽選の実施 \r\n')).toEqual(['**■大会中**', '⬜ 抽選の実施']);
  });

  it('同梱の checklist.txt は見出し3つ・項目7つ', () => {
    const text = readFileSync(new URL('./checklist.txt', import.meta.url), 'utf8');
    const messages = checklistMessages(text);
    expect(messages.filter((m) => m.startsWith('**■'))).toHaveLength(3);
    expect(messages.filter((m) => m.startsWith('⬜ '))).toHaveLength(7);
  });
});
