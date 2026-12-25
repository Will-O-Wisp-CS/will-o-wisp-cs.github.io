/**
 * ボットに指定のメッセージへ返信させる（Node 専用。手動実行のみ）。
 * 入力: INPUT_MESSAGE_ID（返信先のメッセージ ID）、INPUT_TEXT（送る文）、INPUT_CHANNEL_ID（空欄ならサーバーのテキストチャンネルから探す）。
 * 実行: npm run discord-say（.github/workflows/discord-say.yml）
 */
import { Discord } from './discord.ts';

async function main(): Promise<void> {
  const token = process.env.DISCORD_BOT_TOKEN;
  const guildId = process.env.DISCORD_GUILD_ID;
  const messageId = (process.env.INPUT_MESSAGE_ID ?? '').normalize('NFKC').trim();
  const text = (process.env.INPUT_TEXT ?? '').trim();
  const missing = [!token && 'DISCORD_BOT_TOKEN', !guildId && 'DISCORD_GUILD_ID', !messageId && '返信先のメッセージ ID', !text && '送る文'].filter(Boolean);
  if (missing.length > 0) throw new Error(`入力・設定がありません: ${missing.join(', ')}`);
  if (!/^\d+$/.test(messageId)) throw new Error(`メッセージ ID は数字だけです: ${messageId}`);

  const discord = new Discord(token!);
  const channelId = (process.env.INPUT_CHANNEL_ID ?? '').normalize('NFKC').trim() || (await discord.findMessageChannel(guildId!, messageId));
  if (!channelId) throw new Error('そのメッセージが見つかりませんでした（ボットが見られるテキストチャンネルにあるか確認してください）');
  await discord.reply(channelId, messageId, text);
  console.log(`返信しました（チャンネル ${channelId}）: ${text}`);
}

main().catch((e: unknown) => {
  console.error(e instanceof Error ? e.message : String(e));
  process.exit(1);
});
