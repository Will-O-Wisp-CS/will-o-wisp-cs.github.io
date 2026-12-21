import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { VenueFile } from './fields';
import { overviewHtml, overviewTitle } from './overview';
import venues from './venues.json';

const template = readFileSync(new URL('./overview.html', import.meta.url), 'utf8');
const file = venues as VenueFile;
const MAIL = 'test@example.com';

describe('overviewTitle', () => {
  it('会場名と定員から見出しを作る', () => {
    expect(overviewTitle(file.venues[0])).toBe('鬼火CS in 竜星の嵐新宿店（80人規模） 大会概要');
  });
});

describe('overviewHtml', () => {
  it('会場のひな形の値を埋め込む', () => {
    const html = overviewHtml(template, file, '竜星の嵐新宿店', MAIL);
    expect(html).toContain('<title>鬼火CS in 竜星の嵐新宿店（80人規模） 大会概要</title>');
    expect(html).toContain('"name":"鬼火CS in 竜星の嵐新宿店"');
    expect(html).toContain('"fee":"1,500円"');
    expect(html).toContain('"cap":"80名"');
    expect(html).toContain('"judges":"06012"');
    expect(html).toContain(`"mail":"${MAIL}"`);
    expect(html).not.toContain('/*DATA*/');
    expect(html).not.toContain('{{TITLE}}');
  });

  it('文面に </script> があっても script を閉じない', () => {
    const broken: VenueFile = { ...file, venues: [{ ...file.venues[0], prize: '1位</script><b>' }] };
    const html = overviewHtml(template, broken, '竜星の嵐新宿店', MAIL);
    expect(html.match(/<\/script>/g)).toHaveLength(template.match(/<\/script>/g)!.length);
    expect(html).toContain('1位\\u003c/script>\\u003cb>');
  });

  it('知らない会場名はエラー', () => {
    expect(() => overviewHtml(template, file, '存在しない店', MAIL)).toThrow('存在しない店');
  });
});

describe('overview.html', () => {
  it('デッキ提出の締切は開催日の 23:59（自動申請と同じ）', () => {
    expect(template).toContain('23 * 60 + 59');
    expect(template).not.toContain('start + 400');
  });
});
