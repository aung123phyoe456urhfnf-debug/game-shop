const express = require("express");
const cors = require("cors");
const fs = require("fs");
const path = require("path");

const app = express();
const PORT = process.env.PORT || 8080;
const BOT_TOKEN = process.env.BOT_TOKEN;
const ADMIN_ID = process.env.ADMIN_ID || "8818602284";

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

const LICENSES_FILE = path.join(__dirname, "licenses.json");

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

  const expTime = new Date(record.expiresAt).getTime();
  if (Number.isNaN(expTime) || Date.now() > expTime) {
    return res.json({ valid: false, reason: "၁၀ ရက် သက်တမ်းကုန်ပါပြီ။" });
  }

  return res.json({
    valid: true,
    expiresAt: record.expiresAt,
  });
});

app.listen(PORT, "0.0.0.0", () => {
  console.log(`game-shop HTTP server listening on ${PORT}`);
});

// Telegram bot polling (BOT_TOKEN ရှိမှ အလုပ်လုပ်မယ်)
if (BOT_TOKEN) {
  let offset = 0;

  async function tg(method, body) {
    const res = await fetch(`https://api.telegram.org/bot${BOT_TOKEN}/${method}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    return res.json();
  }

  function makeKey() {
    const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    let code = "";
    for (let i = 0; i < 6; i++) {
      code += chars[Math.floor(Math.random() * chars.length)];
    }
    return `AUNG-${code}`;
  }

  async function poll() {
    while (true) {
      try {
        const data = await tg("getUpdates", { timeout: 25, offset });
        if (data.ok && Array.isArray(data.result)) {
          for (const upd of data.result) {
            offset = upd.update_id + 1;
            const msg = upd.message;
            if (!msg?.text) continue;

            const chatId = String(msg.chat.id);
            const text = msg.text.
