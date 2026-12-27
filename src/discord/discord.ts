/**
 * Discord の REST API（HTTP で投稿を作る窓口）の呼び出し。ボットは待ち受けせず、必要なときだけ要求を送る。
 * 送りすぎ（429）は retry_after だけ待って送り直す。エラーの文言にトークンは含めない。
 */
import { eventUrlIn, type ForumPost } from './plan.ts';

const API = 'https://discord.com/api/v10';
const GATEWAY = 'wss://gateway.discord.gg/?v=10&encoding=json';
/** 自動アーカイブまでの時間（分）。最長の7日 */
const AUTO_ARCHIVE_MINUTES = 10080;
/** アーカイブ済みの投稿を調べる期間。開催前の投稿は立ててから32日以内で、しまわれても毎日開き直すので、これより古いものは見ない */
const ARCHIVED_LOOKBACK_DAYS = 40;
const MAX_RETRIES = 5;
/** メッセージを送ったあとに空ける間（ミリ秒） */
const SEND_INTERVAL_MS = 500;
const GATEWAY_TIMEOUT_MS = 15_000;

type Thread = { id: string; parent_id?: string; thread_metadata?: { archive_timestamp?: string } };

/** Gateway の接続に使う部分だけの WebSocket（テストで差し替える） */
export type GatewaySocket = {
  send(data: string): void;
  close(): void;
  addEventListener(type: 'message' | 'error' | 'close', listener: (event: { data?: unknown; code?: number }) => void): void;
};

export type DiscordOptions = {
  fetch?: typeof fetch;
  webSocket?: (url: string) => GatewaySocket;
  sleep?: (ms: number) => Promise<void>;
  now?: () => Date;
};

export class Discord {
  private readonly token: string;
  private readonly fetch: typeof fetch;
  private readonly sleep: (ms: number) => Promise<void>;
  private readonly now: () => Date;
  private readonly webSocket: (url: string) => GatewaySocket;

  constructor(token: string, options: DiscordOptions = {}) {
    this.token = token;
    this.fetch = options.fetch ?? globalThis.fetch;
    this.sleep = options.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
    this.now = options.now ?? (() => new Date());
    this.webSocket = options.webSocket ?? ((url) => new WebSocket(url) as unknown as GatewaySocket);
  }

  /** 要求を送る。404 で allowNotFound なら null */
  private async request<T>(method: string, path: string, body?: unknown, allowNotFound = false): Promise<T | null> {
    for (let attempt = 0; ; attempt++) {
      const response = await this.fetch(`${API}${path}`, {
        method,
        headers: { Authorization: `Bot ${this.token}`, 'Content-Type': 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      if (response.status === 429 && attempt < MAX_RETRIES) {
        const { retry_after } = (await response.json()) as { retry_after?: number };
        await this.sleep(Math.ceil((retry_after ?? 1) * 1000));
        continue;
      }
      if (response.status === 404 && allowNotFound) return null;
      const text = await response.text();
      if (!response.ok) throw new Error(`Discord API ${method} ${path}: ${response.status} ${text}`.split(this.token).join('***'));
      return (text ? JSON.parse(text) : {}) as T;
    }
  }

  /** Gateway（常時つながる窓口）に一度つないで識別し、すぐ切る。ボットは一度でも接続していないとメッセージを送れないため */
  async identify(): Promise<void> {
    await new Promise<void>((resolve) => {
      const socket = this.webSocket(GATEWAY);
      let finished = false;
      const finish = (warning?: string) => {
        if (finished) return;
        finished = true;
        clearTimeout(timer);
        if (warning) console.warn(`Gateway: ${warning}（投稿はそのまま続けます）`);
        socket.close();
        resolve();
      };
      const timer = setTimeout(() => finish('15秒以内に接続できませんでした'), GATEWAY_TIMEOUT_MS);
      socket.addEventListener('message', (event) => {
        const payload = JSON.parse(String(event.data)) as { op: number; t?: string };
        if (payload.op === 10) {
          socket.send(
            JSON.stringify({
              op: 2,
              d: { token: this.token, intents: 0, properties: { os: 'linux', browser: 'will-o-wisp-cs', device: 'will-o-wisp-cs' } },
            }),
          );
        } else if (payload.t === 'READY') {
          finish();
        }
      });
      socket.addEventListener('error', () => finish('接続でエラーが起きました'));
      // 4004 はトークン違い。READY の前に切られたら待たずに終える
      socket.addEventListener('close', (event) =>
        finish(event.code === 4004 ? 'トークンが違います（DISCORD_BOT_TOKEN を確認してください）' : `接続が切られました（${event.code}）`),
      );
    });
  }

  /** フォーラムの投稿（進行中＋さかのぼり期間内のアーカイブ済み）。最初のメッセージから大会詳細の URL を取り出す */
  async listPosts(guildId: string, forumId: string): Promise<ForumPost[]> {
    const active = (await this.request<{ threads: Thread[] }>('GET', `/guilds/${guildId}/threads/active`))!.threads.filter(
      (t) => t.parent_id === forumId,
    );
    const archived: Thread[] = [];
    const cutoff = this.now().getTime() - ARCHIVED_LOOKBACK_DAYS * 24 * 60 * 60 * 1000;
    let before: string | undefined;
    for (;;) {
      const query = `limit=100${before ? `&before=${encodeURIComponent(before)}` : ''}`;
      const page = (await this.request<{ threads: Thread[]; has_more: boolean }>('GET', `/channels/${forumId}/threads/archived/public?${query}`))!;
      const recent = page.threads.filter((t) => Date.parse(t.thread_metadata?.archive_timestamp ?? '') >= cutoff);
      archived.push(...recent);
      if (!page.has_more || recent.length < page.threads.length || page.threads.length === 0) break;
      before = page.threads[page.threads.length - 1].thread_metadata?.archive_timestamp;
      if (!before) break;
    }
    const posts: ForumPost[] = [];
    for (const [threads, isArchived] of [
      [active, false],
      [archived, true],
    ] as const) {
      for (const t of threads) {
        const message = await this.request<{ content?: string }>('GET', `/channels/${t.id}/messages/${t.id}`, undefined, true);
        posts.push({ id: t.id, archived: isArchived, url: message ? eventUrlIn(message.content ?? '') : null });
      }
    }
    return posts;
  }

  /** フォーラムに投稿を立て、スレッド ID を返す */
  async createPost(forumId: string, title: string, content: string, userIds?: string[]): Promise<string> {
    const thread = await this.request<{ id: string }>('POST', `/channels/${forumId}/threads`, {
      name: title,
      auto_archive_duration: AUTO_ARCHIVE_MINUTES,
      message: userIds ? { content, allowed_mentions: { parse: [], users: userIds } } : { content },
    });
    return thread!.id;
  }

  /** 投稿の中にメッセージを送る。userIds を渡すと、その人だけに通知する */
  async send(threadId: string, content: string, userIds?: string[]): Promise<void> {
    const body = userIds ? { content, allowed_mentions: { parse: [], users: userIds } } : { content };
    await this.request('POST', `/channels/${threadId}/messages`, body);
    await this.sleep(SEND_INTERVAL_MS);
  }

  /** その人に DM を送る（通知はその人だけ） */
  async dm(userId: string, content: string): Promise<void> {
    const channel = await this.request<{ id: string }>('POST', '/users/@me/channels', { recipient_id: userId });
    await this.send(channel!.id, content, [userId]);
  }

  /** チャンネル（スレッド）の直近のメッセージ（新しい順） */
  async recentMessages(channelId: string, limit: number): Promise<{ authorId: string; content: string }[]> {
    const messages = (await this.request<{ author: { id: string }; content: string }[]>('GET', `/channels/${channelId}/messages?limit=${limit}`))!;
    return messages.map((m) => ({ authorId: m.author.id, content: m.content }));
  }

  /** しまわれた投稿を開き直す */
  async reopen(threadId: string): Promise<void> {
    await this.request('PATCH', `/channels/${threadId}`, { archived: false, auto_archive_duration: AUTO_ARCHIVE_MINUTES });
  }

  /** メッセージ ID から、そのメッセージがあるテキストチャンネル（通常・アナウンス）を探す。見つからなければ null */
  async findMessageChannel(guildId: string, messageId: string): Promise<string | null> {
    const channels = (await this.request<{ id: string; type: number }[]>('GET', `/guilds/${guildId}/channels`))!;
    for (const channel of channels.filter((c) => c.type === 0 || c.type === 5)) {
      const message = await this.request('GET', `/channels/${channel.id}/messages/${messageId}`, undefined, true).catch(() => null);
      if (message) return channel.id;
    }
    return null;
  }

  /** メッセージに返信する */
  async reply(channelId: string, messageId: string, content: string): Promise<void> {
    await this.request('POST', `/channels/${channelId}/messages`, { content, message_reference: { message_id: messageId } });
  }
}
