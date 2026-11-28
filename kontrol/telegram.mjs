// Sends one Telegram message to the metyu chat. Used by workflows for alarms (security guard, health check).
// Needs METYU_TG_TOKEN and METYU_TG_CHAT (repository secrets). Without them it does nothing and exits 0,
// so forks and pull requests from outside never fail because of it. Never prints the token.
// Usage: node kontrol/telegram.mjs "message"        (or pipe the message on stdin)
import fs from 'node:fs';

export async function sendTelegram(text) {
  const token = process.env.METYU_TG_TOKEN, chat = process.env.METYU_TG_CHAT;
  if (!token || !chat || !text) return false;
  try {
    const r = await fetch('https://api.telegram.org/bot' + token + '/sendMessage', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: chat, text: String(text).slice(0, 3900), disable_web_page_preview: true }),
      signal: AbortSignal.timeout(15000),
    });
    const j = await r.json().catch(() => ({}));
    if (!j.ok) console.log('Telegram mesajı gönderilemedi: ' + (j.description || 'HTTP ' + r.status));
    return !!j.ok;
  } catch (e) { console.log('Telegram mesajı gönderilemedi: ' + e.name); return false; }
}

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split(/[\\/]/).pop())) {
  let text = process.argv.slice(2).join(' ');
  if (!text && !process.stdin.isTTY) { try { text = fs.readFileSync(0, 'utf8'); } catch (e) { /* no stdin */ } }
  if (!process.env.METYU_TG_TOKEN || !process.env.METYU_TG_CHAT) console.log('Telegram ayarlı değil (METYU_TG_TOKEN / METYU_TG_CHAT); mesaj atlanıyor.');
  else if (await sendTelegram(text)) console.log('Telegram mesajı gönderildi.');
}
