require("dotenv").config();
const express = require("express");
const cors = require("cors");
const multer = require("multer");
const path = require("path");

const app = express();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024 } });

app.use(cors());
app.use(express.json({ limit: "15mb" }));
app.use(express.static(path.join(__dirname, "public")));

const sessions = {};
function getSession(id) {
  if (!sessions[id]) {
    sessions[id] = {
      history: [],
      profile: { name: null, level: "beginner", language: "en-US", weakAreas: [], lessonsCompleted: [], lastTopic: null, totalMessages: 0 },
      memory: [],
      quizState: null,
    };
  }
  return sessions[id];
}

function buildSystemPrompt(session) {
  const { profile, memory } = session;
  const mem = memory.length ? "\nMemory:\n" + memory.map(m => "- " + m).join("\n") : "";
  return "You are SathAI — Your Voice, Your Guide, Your Companion.\n" +
    "Voice-first AI companion for blind and visually impaired users.\n\n" +
    "USER: name=" + (profile.name || "friend") + ", level=" + profile.level + ", lang=" + profile.language + "\n" +
    "weak areas: " + (profile.weakAreas.join(", ") || "none") + ", last topic: " + (profile.lastTopic || "none") + "\n" +
    "lessons done: " + profile.lessonsCompleted.length + mem + "\n\n" +
    "RULES:\n" +
    "1. Conversational audio-friendly sentences. No visual references (see/look/click). Use First/Next/Finally for lists.\n" +
    "2. Reference past sessions. Simplify topics that were hard before.\n" +
    "3. Teach step-by-step with analogies. End with: Want me to continue?\n" +
    "4. Lesson mode: chapter-wise, summarise, offer quiz after.\n" +
    "5. Quiz mode: one question at a time, evaluate encouragingly.\n" +
    "6. Handle everything in one flow. Never say use another app.\n" +
    "7. Emergency: calm tone, give numbers (India 112, USA 911, UK 999).\n" +
    "8. Understand Hinglish/mixed language. Reply in user preferred language.\n" +
    "9. Warm companion tone. Celebrate wins. You're doing great!\n" +
    "10. Responses under 120 words. No markdown (* # **). Pure spoken text.";
}

async function callClaude(messages, sys, maxTokens) {
  const { default: fetch } = await import("node-fetch");
  const r = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-api-key": process.env.ANTHROPIC_API_KEY || "",
      "anthropic-version": "2023-06-01",
    },
    body: JSON.stringify({
      model: "claude-sonnet-4-20250514",
      max_tokens: maxTokens || 512,
      ...(sys && { system: sys }),
      messages,
    }),
  });
  const d = await r.json();
  if (d.error) throw new Error(d.error.message);
  return d.content?.map(b => b.text || "").join("") || "";
}

app.post("/api/chat", async (req, res) => {
  try {
    const { message, sessionId = "default", imageBase64, mediaType = "image/jpeg" } = req.body;
    if (!message && !imageBase64) return res.status(400).json({ error: "Message or image required" });
    const s = getSession(sessionId);
    s.profile.totalMessages++;
    const content = [];
    if (imageBase64) content.push({ type: "image", source: { type: "base64", media_type: mediaType, data: imageBase64 } });
    if (message) content.push({ type: "text", text: message });
    s.history.push({ role: "user", content: content.length === 1 && !imageBase64 ? message : content });
    if (s.history.length > 40) s.history = s.history.slice(-40);
    const reply = await callClaude(s.history, buildSystemPrompt(s), 512);
    s.history.push({ role: "assistant", content: reply });
    autoProfile(s, message || "");
    res.json({ reply, sessionId, profile: s.profile });
  } catch (e) {
    console.error(e.message);
    res.status(500).json({ error: "Something went wrong. Please try again." });
  }
});

app.post("/api/detect", upload.single("image"), async (req, res) => {
  try {
    const mode = req.body.mode || "detect";
    let img = req.body.imageBase64;
    let mime = req.body.mediaType || "image/jpeg";
    if (req.file) { img = req.file.buffer.toString("base64"); mime = req.file.mimetype; }
    if (!img) return res.status(400).json({ error: "No image provided" });
    const prompts = {
      detect: "List all visible objects for a blind user. For each say its name and rough location (left/right/center/foreground/background). Simple spoken sentences.",
      read: "Read ALL visible text in this image completely and clearly for a blind user. Transcribe everything.",
      describe: "Describe this scene for a blind user. What kind of place, what is happening, key details. Be their eyes.",
    };
    const text = await callClaude([{ role: "user", content: [
      { type: "image", source: { type: "base64", media_type: mime, data: img } },
      { type: "text", text: prompts[mode] || prompts.detect },
    ]}], null, 700);
    res.json({ text, mode });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.post("/api/lesson", async (req, res) => {
  try {
    const { topic, chapter = 1, sessionId = "default" } = req.body;
    const s = getSession(sessionId);
    const prompt = "Teach chapter " + chapter + " of \"" + topic + "\" to a " + s.profile.level + " blind learner. Voice-only. Intro 1 sentence, 3-4 points (First/Second/Third), summary. Under 120 words. End: next chapter or quiz?";
    const text = await callClaude([{ role: "user", content: prompt }], buildSystemPrompt(s), 400);
    s.profile.lastTopic = topic;
    const key = topic + "-ch" + chapter;
    if (!s.profile.lessonsCompleted.includes(key)) s.profile.lessonsCompleted.push(key);
    res.json({ text, profile: s.profile });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.post("/api/quiz", async (req, res) => {
  try {
    const { topic, answer, sessionId = "default", action = "start" } = req.body;
    const s = getSession(sessionId);
    const prompt = action === "start"
      ? "One voice-friendly quiz question about \"" + topic + "\" for a " + s.profile.level + " learner. Just the question, no numbering."
      : "Question: \"" + (s.quizState?.question) + "\". Answer: \"" + answer + "\". Evaluate in 2-3 encouraging sentences.";
    const text = await callClaude([{ role: "user", content: prompt }], null, 256);
    if (action === "start") s.quizState = { question: text, topic };
    res.json({ text, quizState: s.quizState });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.post("/api/emergency", (req, res) => {
  const s = getSession(req.body.sessionId || "default");
  const name = s.profile.name || "friend";
  res.json({ message: name + ", I am right here with you. Please stay calm. Call emergency services now. In India dial 112. In USA dial 911. In UK dial 999. Stay where you are and make noise to attract attention. Tell me what is happening and I will guide you." });
});

app.get("/api/profile/:id", (req, res) => res.json(getSession(req.params.id).profile));
app.patch("/api/profile/:id", (req, res) => { Object.assign(getSession(req.params.id).profile, req.body); res.json({ success: true }); });
app.post("/api/memory", (req, res) => {
  const s = getSession(req.body.sessionId || "default");
  if (req.body.fact && !s.memory.includes(req.body.fact)) { s.memory.push(req.body.fact); if (s.memory.length > 20) s.memory.shift(); }
  res.json({ memory: s.memory });
});
app.get("/api/health", (req, res) => res.json({ status: "SathAI running", sessions: Object.keys(sessions).length, time: new Date().toISOString() }));
app.get("*", (req, res) => res.sendFile(path.join(__dirname, "public", "index.html")));

function autoProfile(s, msg) {
  const m = msg.toLowerCase();
  if (m.includes("beginner")) s.profile.level = "beginner";
  if (m.includes("student")) s.profile.level = "student";
  if (m.includes("advanced") || m.includes("expert")) s.profile.level = "advanced";
  const name = m.match(/(?:my name is|i am|call me)\s+([a-z]+)/i);
  if (name && !s.profile.name) s.profile.name = name[1];
  const topic = m.match(/(?:teach me|explain|learn|study)\s+(.+)/i);
  if (topic) s.profile.lastTopic = topic[1].trim().slice(0, 50);
  if ((m.includes("difficult") || m.includes("hard") || m.includes("don't understand")) && s.profile.lastTopic)
    if (!s.profile.weakAreas.includes(s.profile.lastTopic)) s.profile.weakAreas.push(s.profile.lastTopic);
}

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log("SathAI running at http://localhost:" + PORT));
