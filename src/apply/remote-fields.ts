/** ドキュメントの内容から、リモートCSの詳細画面に入れる値を作る。name は会場のCSの画面（fields.ts）と同じ */
import type { RemoteDoc } from './remote-doc.ts';

export type RemoteFields = {
  texts: Record<string, string>;
  /** 時・分など、値で選ぶ select */
  selects: Record<string, string>;
  /** 表示名で選ぶ select（アドバンス、その他 など） */
  choices: Record<string, string>;
  judges: number[];
};

/**
 * 主催者名・主催者住所・店舗TEL の欄に入れる情報（remote-organizers.json）。organizer = ドキュメントの「主催者」。
 * mailSecret = 担当者メールアドレスを入れた Secret の名前（公開リポジトリなのでアドレスは書かない）
 */
export type Organizer = { organizer: string; name: string; pref: number; address: string; tel: string; mailSecret: string };

/** 担当者メールアドレスを読む Secret の名前。登録のない主催者は会場のCSと同じ */
export function mailSecretOf(doc: RemoteDoc, organizers: Organizer[]): string {
  return organizers.find((o) => o.organizer === doc.organizer)?.mailSecret ?? 'DMP_CONTACT_MAIL';
}

export function buildRemoteFields(doc: RemoteDoc, mail: string, organizers: Organizer[] = []): RemoteFields {
  const info = organizers.find((o) => o.organizer === doc.organizer);
  const name = doc.venue || info?.name;
  const tel = doc.tel || info?.tel;
  return {
    texts: {
      EventName: doc.eventName,
      EventDate: doc.date.replaceAll('-', '/'),
      EntryFee: String(doc.entryFee),
      Capacity: String(doc.capacity),
      EntryStart: doc.entryStart.date,
      EntryLimit: doc.entryLimit.date,
      DeckStart: doc.deckStart.date,
      DeckLimit: doc.deckLimit.date,
      // 画面では「主催者名」「店舗TEL」で、店舗の情報が初めから入っている。ドキュメントにも登録にもなければ消さずに残す
      ...(name ? { Venue: name } : {}),
      ...(tel ? { Tel: tel } : {}),
      ...(info ? { Jusho: info.address } : {}),
      TwitterID: doc.twitterId,
      OnlineApp: doc.onlineApp,
      OnlineURL: doc.onlineUrl,
      FormatBikoInput: doc.formatBiko,
      ScheduleInput: doc.schedule,
      PrizeInput: doc.prize,
      DetailsInput: doc.details,
      BringingInput: doc.bringing,
      MoushikomiInput: doc.moushikomi,
      SubEventInput: doc.subEvent,
      Organizer: doc.organizer,
      StuffInput: doc.staff,
      Mail: mail,
      HeadJudge: '',
      NotesInput: '',
    },
    selects: {
      ...(info ? { Pref: String(info.pref) } : {}),
      ReceptionHour: doc.reception.hour,
      ReceptionMinute: doc.reception.minute,
      EventStartHour: doc.start.hour,
      EventStartMinute: doc.start.minute,
      EntryStartHour: doc.entryStart.hour,
      EntryStartMinute: doc.entryStart.minute,
      EntryLimitHour: doc.entryLimit.hour,
      EntryLimitMinute: doc.entryLimit.minute,
      DeckStartHour: doc.deckStart.hour,
      DeckStartMinute: doc.deckStart.minute,
      DeckLimitHour: doc.deckLimit.hour,
      DeckLimitMinute: doc.deckLimit.minute,
    },
    choices: {
      EventTeam: doc.team,
      EventDendo: doc.format,
      EventFormat: doc.style,
      EntryOver: doc.entryOver,
      DeckLimitEdit: doc.deckLimitEdit,
    },
    judges: [...doc.judges],
  };
}

/** 表示名に合う選択肢の value。完全一致、なければ前方一致が1つだけのとき。決められなければ null */
export function pickOption(options: { value: string; label: string }[], wanted: string): string | null {
  const norm = (s: string) => s.normalize('NFKC').replace(/\s+/g, '');
  const w = norm(wanted);
  if (!w) return null;
  const exact = options.filter((o) => norm(o.label) === w);
  const hits = exact.length > 0 ? exact : options.filter((o) => norm(o.label).startsWith(w));
  return hits.length === 1 ? hits[0].value : null;
}
