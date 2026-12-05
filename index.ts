import { Hono } from "hono";
import { Bot, webhookCallback, InlineKeyboard, InputFile } from "grammy";
import { existsSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { Database } from "bun:sqlite";

const BOT_USERNAME = "viki_coach_bot";
const CHANNEL_USERNAME = "VIKICOACH1";
const GUIDE_URL =
  Bun.env.GUIDE_URL ||
  "https://github.com/vikikol/viki-coach-bot/releases/download/v1.0.0/gayd_new.pdf";
const DATA_DIR = Bun.env.DATA_DIR || join(import.meta.dir, "data");
if (!existsSync(DATA_DIR)) mkdirSync(DATA_DIR, { recursive: true });
const PDF_PATH = join(DATA_DIR, "gayd.pdf");
const db = new Database(join(DATA_DIR, "bot.sqlite"));
db.exec("CREATE TABLE IF NOT EXISTS sent (user_id INTEGER PRIMARY KEY, ts INTEGER)");

const bot = new Bot(Bun.env.BOT_TOKEN!);
bot.catch((err) => console.error("bot error", err));

// Гайд скачивается один раз и хранится на диске сервиса.
async function ensureGuide() {
  if (existsSync(PDF_PATH)) return;
  try {
    const res = await fetch(GUIDE_URL);
    if (!res.ok) throw new Error("HTTP " + res.status);
    await Bun.write(PDF_PATH, await res.arrayBuffer());
    console.log("guide downloaded", PDF_PATH);
  } catch (e) {
    console.log("guide download failed", (e as Error).message);
  }
}
await ensureGuide();

const CAPTION =
  "🫦 <b>Гайд «Сокровенные желания»</b>\n\n" +
  "Как перестать стыдиться своей сексуальности и начать говорить о ней спокойно — с собой и с партнёром.\n\n" +
  "Внутри: как вернуть желание, что делать со стыдом, как разговаривать о сексе и как не потерять себя в отношениях.\n\n" +
  "Хочешь разобраться лично — индивидуальная консультация 20 000 ₽, 50–60 минут, онлайн. Первая встреча 20 минут — бесплатно.";

async function sendGuide(chatId: number | string) {
  if (!existsSync(PDF_PATH)) {
    await bot.api.sendMessage(chatId, "Гайд скоро будет готов — загляни в канал @" + CHANNEL_USERNAME);
    return;
  }
  await bot.api.sendDocument(chatId, new InputFile(PDF_PATH, "Gayd_Sokrovennye_zhelaniya.pdf"), {
    caption: CAPTION,
    parse_mode: "HTML",
  });
}

const kb = new InlineKeyboard()
  .url("🫦 Открыть канал", `https://t.me/${CHANNEL_USERNAME}`)
  .row()
  .text("📄 Получить гайд в PDF", "guide");

bot.command("start", async (ctx) => {
  const payload = ctx.match || "";
  await ctx.reply(
    "🫦 <b>Привет! Это Виктория — секс-коуч и семейный психолог.</b>\n\n" +
      "Здесь я выдаю гайд «Сокровенные желания» и помогаю записаться на консультацию. " +
      "Первая встреча 20 минут — бесплатно, чтобы понять, подходим ли мы друг другу.",
    { parse_mode: "HTML", reply_markup: kb }
  );
  if (payload === "guide" || payload === "pdf") await sendGuide(ctx.chat!.id);
});

bot.callbackQuery("guide", async (ctx) => {
  await ctx.answerCallbackQuery();
  await sendGuide(ctx.chat!.id);
});

// Бот добавлен админом канала: публикуем и закрепляем приветствие с кнопкой на гайд.
bot.on("my_chat_member", async (ctx) => {
  const m = ctx.myChatMember;
  const chat = m.chat;
  if (!chat.username || chat.username.toLowerCase() !== CHANNEL_USERNAME.toLowerCase()) return;
  if (m.new_chat_member.status !== "administrator" && m.new_chat_member.status !== "creator") return;
  console.log("bot added to channel", chat.id);
  const welcome = new InlineKeyboard().url(
    "📄 Получить гайд «Сокровенные желания» в PDF",
    `https://t.me/${BOT_USERNAME}?start=guide`
  );
  try {
    const sent = await bot.api.sendMessage(
      chat.id,
      "🫦 <b>Добро пожаловать в «Сокровенные желания»</b>\n\nЗдесь я — секс-коуч и семейный психолог. Нажмите кнопку ниже: пришлю гайд в PDF.\n\nА если хотите разобраться в себе лично — индивидуальная консультация 20 000 ₽, 50–60 минут, онлайн. Первая встреча 20 минут — бесплатно.",
      { parse_mode: "HTML", reply_markup: welcome }
    );
    await bot.api.pinChatMessage(chat.id, sent.message_id, { disable_notification: true });
  } catch (e) {
    console.log("welcome post failed", (e as Error).message);
  }
});

// Новый подписчик канала.
bot.on("chat_member", async (ctx) => {
  const cm = ctx.chatMember;
  const chat = cm.chat;
  if (!chat.username || chat.username.toLowerCase() !== CHANNEL_USERNAME.toLowerCase()) return;
  const oldStatus = cm.old_chat_member.status;
  const newStatus = cm.new_chat_member.status;
  const joined =
    (oldStatus === "left" || oldStatus === "kicked") &&
    (newStatus === "member" || newStatus === "restricted");
  if (!joined) return;
  const user = cm.new_chat_member.user;
  const userId = user.id;
  if (db.query("SELECT 1 FROM sent WHERE user_id = ?").get(userId)) return;
  db.query("INSERT INTO sent (user_id, ts) VALUES (?, ?)").run(userId, Date.now());
  console.log("new subscriber", userId);
  try {
    await bot.api.sendDocument(userId, new InputFile(PDF_PATH, "Gayd_Sokrovennye_zhelaniya.pdf"), {
      caption: CAPTION,
      parse_mode: "HTML",
    });
    console.log("guide sent directly to", userId);
  } catch (e) {
    // Telegram не даёт писать пользователю, пока он не нажал /start: приглашаем в бота.
    console.log("direct dm blocked", userId, (e as Error).message);
    const first = user.first_name || "друг";
    const link = `https://t.me/${BOT_USERNAME}?start=guide`;
    try {
      await bot.api.sendMessage(
        chat.id,
        `🎁 <b>Новый подписчик: ${first}</b>\n\nЧтобы получить гайд, нажмите кнопку ниже — файл придёт в личку.`,
        { parse_mode: "HTML", reply_markup: new InlineKeyboard().url("📄 Получить гайд в PDF", link) }
      );
    } catch (e2) {
      console.log("announce failed", (e2 as Error).message);
    }
  }
});

const app = new Hono();
app.post("/webhook", webhookCallback(bot, "hono", { secretToken: Bun.env.WEBHOOK_SECRET! }));
app.get("/", (c) => c.text("ok"));

export default { port: Number(Bun.env.PORT || 10000), fetch: app.fetch };
