const express = require("express");
const cors = require("cors");
const fs = require("fs");
const path = require("path");
const TelegramBot = require("node-telegram-bot-api");

const app = express();
const PORT = process.env.PORT || 8080;
const BOT_TOKEN = process.env.BOT_TOKEN;
const ADMIN_ID = Number(process.env.ADMIN_ID || "8818602284");

const ALLOWED_ORIGINS = [
  "https://aung123phyoe456urhfnf-debug.github.io",
  "https://game-shop-production-0a060038.up.railway.app",
];

app.use(
  cors({
    origin(origin, cb) {
      if (!origin || ALLOWED_ORIGINS.includes(origin)) return cb(null, true);
      return cb(new Error("CORS not allowed"));
    },
    methods: ["GET", "POST", "OPTIONS"],
    allowedHeaders: ["Content-Type"],
  })
);
app.use(express.json());

// Uses the Railway volume when one is attached, so keys survive redeploys.
const LICENSES_FILE = path.join(process.env.RAILWAY_VOLUME_MOUNT_PATH || __dirname, "licenses.json");

function readLicenses() {
  try {
    if (!fs.existsSync(LICENSES_FILE)) {
      fs.writeFileSync(LICENSES_FILE, "{}", "utf8");
    }
    return JSON.parse(fs.readFileSync(LICENSES_FILE, "utf8"));
  } catch {
    return {};
  }
}

function writeLicenses(data) {
  fs.writeFileSync(LICENSES_FILE, JSON.stringify(data, null, 2), "utf8");
}

app.get("/", (_req, res) => {
  res.json({ ok: true, service: "game-shop" });
});

app.post("/api/verify", (req, res) => {
  const key = String(req.body?.key || "").trim();
  if (!key) {
    return res.status(400).json({ valid: false, reason: "Key ထည့်ပါ။" });
  }

  const licenses = readLicenses();
  const record = licenses[key];
  if (!record || !record.expiresAt) {
    return res.json({ valid: false, reason: "Key မမှန်ပါ။" });
  }

  if (record.status === "revoked") {
    return res.json({ valid: false, reason: "Key ပိတ်ထားပါသည်။" });
  }

  const expTime = new Date(record.expiresAt).getTime();
  if (Number.isNaN(expTime) || Date.now() > expTime) {
    return res.json({ valid: false, reason: "၁၀ ရက် သက်တမ်းကုန်ပါပြီ။" });
  }

  return res.json({
    valid: true,
    expiresAt: record.expiresAt,
  });
});

const server = app.listen(PORT, "0.0.0.0", () => {
  console.log(`game-shop HTTP server listening on ${PORT}`);
});

// Telegram bot (runs only when BOT_TOKEN is set)
let bot;
if (BOT_TOKEN) {
  bot = new TelegramBot(BOT_TOKEN, { polling: true });

  function isAdmin(msg) {
    return msg.from?.id === ADMIN_ID;
  }

  function makeKey() {
    return "AUNG-" + Math.random().toString(36).substring(2, 8).toUpperCase();
  }

  function checkLicense(key, userId) {
    const db = readLicenses();
    const item = db[key];
    if (!item) return { ok: false, reason: "Key မမှန်ပါ။" };
    if (item.status === "revoked") return { ok: false, reason: "Key ပိတ်ထားပါသည်။" };
    if (item.ownerId && item.ownerId !== userId) {
      return { ok: false, reason: "ဒီ Key က တခြား Account နဲ့ ချိတ်ထားပါသည်။" };
    }
    const now = Date.now();
    if (now > item.expiresAt) {
      item.status = "expired";
      writeLicenses(db);
      return { ok: false, reason: "၁ လ သက်တမ်းကုန်သွားပါပြီ။ Renew လုပ်ပါ။" };
    }
    return { ok: true, item };
  }

  bot.onText(/^\/issue(?:\s+(\d+))?$/, (msg, match) => {
    if (!isAdmin(msg)) return;
    const days = Number(match?.[1] || 30);
    const db = readLicenses();
    const key = makeKey();
    const expiresAt = Date.now() + days * 24 * 60 * 60 * 1000;

    db[key] = {
      key,
      ownerId: null,
      status: "active",
      expiresAt,
      createdAt: Date.now(),
    };
    writeLicenses(db);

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
    const db = readLicenses();
    if (!db[key]) return bot.sendMessage(msg.chat.id, "Key မတွေ့ပါ။");

    const base = Math.max(Date.now(), db[key].expiresAt || Date.now());
    db[key].expiresAt = base + days * 24 * 60 * 60 * 1000;
    db[key].status = "active";
    writeLicenses(db);

    bot.sendMessage(
      msg.chat.id,
      `Renew ပြီးပါပြီ: \`${key}\` -> ${new Date(db[key].expiresAt).toISOString().slice(0, 10)}`,
      { parse_mode: "Markdown" }
    );
  });

  bot.onText(/^\/revoke\s+(\S+)$/, (msg, match) => {
    if (!isAdmin(msg)) return;
    const key = match[1].trim();
    const db = readLicenses();
    if (!db[key]) return bot.sendMessage(msg.chat.id, "Key မတွေ့ပါ။");
    db[key].status = "revoked";
    writeLicenses(db);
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

    const db = readLicenses();
    if (!db[key].ownerId) {
      db[key].ownerId = userId;
      writeLicenses(db);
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
}

// Railway sends SIGTERM when it replaces a deployment: stop cleanly.
process.on("SIGTERM", async () => {
  setTimeout(() => process.exit(0), 5000).unref();
  if (bot) await bot.stopPolling().catch(() => {});
  server.close(() => process.exit(0));
});
