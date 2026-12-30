import fs from "fs";
import TelegramBot from "node-telegram-bot-api";

const BOT_TOKEN = process.env.BOT_TOKEN;
const ADMIN_ID = Number(process.env.ADMIN_ID);
const DB_PATH = "./licenses.json";

const bot = new TelegramBot(BOT_TOKEN, { polling: true });

function loadDB() {
  if (!fs.existsSync(DB_PATH)) return {};
  return JSON.parse(fs.readFileSync(DB_PATH, "utf8"));
}

function saveDB(data) {
  fs.writeFileSync(DB_PATH, JSON.stringify(data, null, 2));
}

function isAdmin(msg) {
  return msg.from?.id === ADMIN_ID;
}

function makeKey() {
  return "AUNG-" + Math.random().toString(36).substring(2, 8).toUpperCase();
}

function checkLicense(key, userId) {
  const db = loadDB();
  const item = db[key];
  if (!item) return { ok: false, reason: "Key မမှန်ပါ။" };
  if (item.status === "revoked") return { ok: false, reason: "Key ပိတ်ထားပါသည်။" };
  if (item.ownerId && item.ownerId !== userId) {
    return { ok: false, reason: "ဒီ Key က တခြား Account နဲ့ ချိတ်ထားပါသည်။" };
  }
  const now = Date.now();
  if (now > item.expiresAt) {
    item.status = "expired";
    saveDB(db);
    return { ok: false, reason: "၁ လ သက်တမ်းကုန်သွားပါပြီ။ Renew လုပ်ပါ။" };
  }
  return { ok: true, item };
}

bot.onText(/^\/issue(?:\s+(\d+))?$/, (msg, match) => {
  if (!isAdmin(msg)) return;
  const days = Number(match?.[1] || 30);
  const db = loadDB();
  const key = makeKey();
  const expiresAt = Date.now() + days * 24 * 60 * 60 * 1000;

  db[key] = {
    key,
    ownerId: null,
    status: "active",
    expiresAt,
    createdAt: Date.now(),
  };
  saveDB(db);

  bot.sendMessage(
    msg.chat.id,
    `Key ထုတ်ပြီးပါပြီ\nKey: \`${key}\`\nရက်: ${days} ရက်\nကုန်မယ့်ရက်: ${new Date(expiresAt).toISOString().slice(0, 10)}`,
    { parse_mode: "Markdown" }
  );
});

bot.onText(/^\/renew\s+(\S+)(?:\s+(\d+))?$/, (msg, match) => {
  if (!isAdmin(msg)) return;
  const key = match[1].trim();
  const days = Number(match[2] || 30);
  const db = loadDB();
  if (!db[key]) return bot.sendMessage(msg.chat.id, "Key မတွေ့ပါ။");

  const base = Math.max(Date.now(), db[key].expiresAt || Date.now());
  db[key].expiresAt = base + days * 24 * 60 * 60 * 1000;
  db[key].status = "active";
  saveDB(db);

  bot.sendMessage(
    msg.chat.id,
    `Renew ပြီးပါပြီ: \`${key}\` -> ${new Date(db[key].expiresAt).toISOString().slice(0, 10)}`,
    { parse_mode: "Markdown" }
  );
});

bot.onText(/^\/revoke\s+(\S+)$/, (msg, match) => {
  if (!isAdmin(msg)) return;
  const key = match[1].trim();
  const db = loadDB();
  if (!db[key]) return bot.sendMessage(msg.chat.id, "Key မတွေ့ပါ။");
  db[key].status = "revoked";
  saveDB(db);
  bot.sendMessage(msg.chat.id, `ပိတ်လိုက်ပါပြီ: \`${key}\``, { parse_mode: "Markdown" });
});

bot.onText(/^\/make\s+(\S+)\s*\|\s*(.+)$/s, (msg, match) => {
  const key = match[1].trim();
  const brief = match[2].trim();
  const userId = msg.from.id;

  const check = checkLicense(key, userId);
  if (!check.ok) {
    return bot.sendMessage(msg.chat.id, `❌ ${check.reason}`);
  }

  const db = loadDB();
  if (!db[key].ownerId) {
    db[key].ownerId = userId;
    saveDB(db);
  }

  const expDate = new Date(db[key].expiresAt).toISOString().slice(0, 10);
  bot.sendMessage(
    msg.chat.id,
    `✅ Request လက်ခံရရှိပါပြီ။ (Expiry: ${expDate})\nPreview/Render ပြီးရင် ပြန်ပို့ပေးပါမယ်။`
  );

  if (ADMIN_ID) {
    bot.sendMessage(
      ADMIN_ID,
      `🎬 New Motion Job\nUser: @${msg.from.username || userId} (${userId})\nKey: \`${key}\` (exp: ${expDate})\nBrief: ${brief}`,
      { parse_mode: "Markdown" }
    );
  }
});
