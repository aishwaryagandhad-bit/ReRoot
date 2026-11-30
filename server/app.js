import bcrypt from "bcryptjs";
import express from "express";
import helmet from "helmet";
import session from "express-session";
import multer from "multer";
import { randomBytes, randomUUID } from "node:crypto";
import { mkdir, unlink, writeFile } from "node:fs/promises";
import { existsSync, mkdirSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { openDatabase } from "./database.js";
import { SQLiteSessionStore } from "./sqliteSessionStore.js";

const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const CATEGORY_IDS = new Set([
  "pottery", "traditional-cooking", "agriculture", "weaving", "handicrafts",
  "cultural-practices", "folklore", "other",
]);
const LANGUAGES = new Set(["en", "kn", "hi"]);
const SECTION_FIELDS = [
  "materials", "tools", "preparation", "steps", "tips", "mistakes", "safety", "regionalVariations",
];
const QUESTIONS = {
  en: {
    materials: "What materials are needed, and how do you choose them?",
    tools: "Which tools do you use, and how are they prepared?",
    preparation: "What preparation should happen before starting?",
    steps: "Could you describe the technique step by step?",
    tips: "What practical tips make this work well?",
    mistakes: "What common mistakes should a learner watch for?",
    safety: "Are there safety precautions learners should follow?",
    regionalVariations: "How does this practice vary across regions or families?",
  },
  kn: {
    materials: "ಯಾವ ವಸ್ತುಗಳು ಬೇಕಾಗುತ್ತವೆ, ಅವುಗಳನ್ನು ಹೇಗೆ ಆಯ್ಕೆಮಾಡುತ್ತೀರಿ?",
    tools: "ಯಾವ ಉಪಕರಣಗಳನ್ನು ಬಳಸುತ್ತೀರಿ, ಅವುಗಳನ್ನು ಹೇಗೆ ಸಿದ್ಧಪಡಿಸುತ್ತೀರಿ?",
    preparation: "ಪ್ರಾರಂಭಿಸುವ ಮೊದಲು ಯಾವ ಸಿದ್ಧತೆ ಮಾಡಬೇಕು?",
    steps: "ಈ ತಂತ್ರವನ್ನು ಹಂತ ಹಂತವಾಗಿ ವಿವರಿಸಬಹುದೇ?",
    tips: "ಇದು ಚೆನ್ನಾಗಿ ಆಗಲು ಯಾವ ಪ್ರಾಯೋಗಿಕ ಸಲಹೆಗಳು ಸಹಾಯ ಮಾಡುತ್ತವೆ?",
    mistakes: "ಕಲಿಯುವವರು ಯಾವ ಸಾಮಾನ್ಯ ತಪ್ಪುಗಳನ್ನು ಗಮನಿಸಬೇಕು?",
    safety: "ಕಲಿಯುವವರು ಪಾಲಿಸಬೇಕಾದ ಸುರಕ್ಷತಾ ಮುನ್ನೆಚ್ಚರಿಕೆಗಳಿವೆಯೇ?",
    regionalVariations: "ಪ್ರದೇಶಗಳು ಅಥವಾ ಕುಟುಂಬಗಳ ನಡುವೆ ಈ ಪದ್ಧತಿ ಹೇಗೆ ಬದಲಾಗುತ್ತದೆ?",
  },
  hi: {
    materials: "कौन-सी सामग्री चाहिए और आप उसे कैसे चुनते हैं?",
    tools: "आप कौन-से औज़ार इस्तेमाल करते हैं और उन्हें कैसे तैयार करते हैं?",
    preparation: "शुरू करने से पहले क्या तैयारी करनी चाहिए?",
    steps: "क्या आप इस तकनीक को चरण-दर-चरण बता सकते हैं?",
    tips: "इसे अच्छी तरह करने के लिए कौन-से व्यावहारिक सुझाव मदद करते हैं?",
    mistakes: "सीखने वालों को किन आम गलतियों से बचना चाहिए?",
    safety: "क्या सीखने वालों को कोई सुरक्षा सावधानी रखनी चाहिए?",
    regionalVariations: "अलग-अलग क्षेत्रों या परिवारों में यह परंपरा कैसे बदलती है?",
  },
};

class HttpError extends Error {
  constructor(status, code) {
    super(code);
    this.status = status;
    this.code = code;
  }
}

function route(handler) {
  return (req, res, next) => Promise.resolve(handler(req, res, next)).catch(next);
}

function fail(status, code) {
  throw new HttpError(status, code);
}

function normalizeText(value, maxLength) {
  if (typeof value !== "string") return "";
  return value.trim().slice(0, maxLength);
}

function normalizeIdentifier(input) {
  const raw = typeof input === "string" ? input : input?.value;
  if (typeof raw !== "string" || raw.trim().length === 0) fail(400, "INVALID_IDENTIFIER");
  const value = raw.trim();
  if (value.includes("@")) {
    const email = value.toLowerCase();
    if (email.length > 254 || !/^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+$/.test(email) || email.includes("..")) {
      fail(400, "INVALID_IDENTIFIER");
    }
    return { type: "email", value: email };
  }

  const digits = value.replace(/[\s\-().]/g, "");
  if (!/^\+?\d+$/.test(digits)) fail(400, "INVALID_IDENTIFIER");
  const indian = digits.match(/^(?:\+91|91|0)?([6-9]\d{9})$/);
  if (indian) return { type: "phone", value: `+91${indian[1]}` };
  if (/^\+[1-9]\d{7,14}$/.test(digits)) return { type: "phone", value: digits };
  fail(400, "INVALID_IDENTIFIER");
}

function validateName(input) {
  const name = normalizeText(input, 81);
  if (name.length < 2 || name.length > 80 || !/^[\p{L}\p{M}][\p{L}\p{M}\s.'’\-]*$/u.test(name)) {
    fail(400, "INVALID_NAME");
  }
  return name;
}

function validatePassword(password, { allowEmpty = false } = {}) {
  if (typeof password !== "string" || (!allowEmpty && password.length === 0)) fail(400, "INVALID_PASSWORD");
  if (Buffer.byteLength(password, "utf8") > 72 || (!allowEmpty && password.length < 8)) fail(400, "INVALID_PASSWORD");
  return password;
}

function safeUser(row) {
  return {
    id: row.id,
    name: row.full_name,
    role: row.role,
    identifier: { type: row.identifier_type, value: row.identifier_value },
  };
}

function requireAuth(req, res, next) {
  if (!req.session?.user) {
    res.status(401).json({ error: { code: "AUTH_REQUIRED" } });
    return;
  }
  next();
}

function requireRole(role) {
  return (req, res, next) => {
    if (!req.session?.user) {
      res.status(401).json({ error: { code: "AUTH_REQUIRED" } });
      return;
    }
    if (req.session.user.role !== role) {
      res.status(403).json({ error: { code: "FORBIDDEN" } });
      return;
    }
    next();
  };
}

function sessionAction(req, action) {
  return new Promise((resolvePromise, reject) => {
    req.session[action]((error) => (error ? reject(error) : resolvePromise()));
  });
}

function sectionData(row) {
  return Object.fromEntries(SECTION_FIELDS.map((field) => [
    field,
    (field === "regionalVariations" ? row.regional_variations : row[field]) || "",
  ]));
}

function completeness(data) {
  const missing = SECTION_FIELDS.filter((field) => !normalizeText(data[field], 10000));
  return { missing, percent: Math.round(((SECTION_FIELDS.length - missing.length) / SECTION_FIELDS.length) * 100) };
}

function mediaFor(db, relation, id) {
  return db.prepare(`
    SELECT id, kind, filename, mime_type AS mimeType, byte_size AS byteSize
    FROM media WHERE ${relation} = ? ORDER BY created_at
  `).all(id).map((item) => ({ ...item, url: `/media/${item.filename}` }));
}

function detectMedia(file, expectedKind) {
  const bytes = file.buffer;
  if (expectedKind === "image") {
    if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return { mime: "image/jpeg", extension: ".jpg" };
    if (bytes.length >= 8 && bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) return { mime: "image/png", extension: ".png" };
    if (bytes.length >= 12 && bytes.toString("ascii", 0, 4) === "RIFF" && bytes.toString("ascii", 8, 12) === "WEBP") return { mime: "image/webp", extension: ".webp" };
    fail(400, "UNSUPPORTED_IMAGE");
  }
  if (bytes.length >= 4 && bytes.subarray(0, 4).equals(Buffer.from([0x1a, 0x45, 0xdf, 0xa3]))) return { mime: "audio/webm", extension: ".webm" };
  if (bytes.length >= 4 && bytes.toString("ascii", 0, 4) === "OggS") return { mime: "audio/ogg", extension: ".ogg" };
  if (bytes.length >= 12 && bytes.toString("ascii", 0, 4) === "RIFF" && bytes.toString("ascii", 8, 12) === "WAVE") return { mime: "audio/wav", extension: ".wav" };
  if (bytes.length >= 8 && bytes.toString("ascii", 4, 8) === "ftyp") return { mime: "audio/mp4", extension: ".m4a" };
  if (bytes.length >= 3 && bytes.toString("ascii", 0, 3) === "ID3") return { mime: "audio/mpeg", extension: ".mp3" };
  fail(400, "UNSUPPORTED_AUDIO");
}

async function saveMedia(db, file, kind, ownerId, relation, relatedId, uploadDir) {
  const detected = detectMedia(file, kind);
  const maxBytes = kind === "image" ? 5 * 1024 * 1024 : 20 * 1024 * 1024;
  if (file.size > maxBytes) fail(413, "FILE_TOO_LARGE");
  const filename = `${randomUUID()}${detected.extension}`;
  await writeFile(join(uploadDir, filename), file.buffer, { flag: "wx" });
  try {
    const id = randomUUID();
    const relationColumn = relation === "contribution" ? "contribution_id" : "story_id";
    db.prepare(`
      INSERT INTO media (id, owner_id, ${relationColumn}, kind, filename, mime_type, byte_size, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(id, ownerId, relatedId, kind, filename, detected.mime, file.size, new Date().toISOString());
    return { id, kind, filename, mimeType: detected.mime, byteSize: file.size, url: `/media/${filename}` };
  } catch (error) {
    await unlink(join(uploadDir, filename)).catch(() => {});
    throw error;
  }
}

async function removeMediaFiles(db, uploadDir, condition, value) {
  const files = db.prepare(`SELECT filename FROM media WHERE ${condition} = ?`).all(value);
  for (const file of files) {
    await unlink(join(uploadDir, file.filename)).catch((error) => {
      if (error.code !== "ENOENT") throw error;
    });
  }
}

function moduleRow(db, moduleId) {
  return db.prepare(`
    SELECT m.*, u.full_name AS contributor_name
    FROM learning_modules m JOIN users u ON u.id = m.contributor_id
    WHERE m.id = ?
  `).get(moduleId);
}

function serializeModule(db, row, learnerId = null) {
  const { missing, percent } = completeness(sectionData(row));
  const bookmark = learnerId
    ? Boolean(db.prepare("SELECT 1 FROM bookmarks WHERE learner_id = ? AND module_id = ?").get(learnerId, row.id))
    : false;
  const progress = learnerId
    ? db.prepare("SELECT completed FROM learning_progress WHERE learner_id = ? AND module_id = ?").get(learnerId, row.id)
    : null;
  return {
    id: row.id,
    contributionId: row.contribution_id,
    title: row.title,
    description: row.description,
    category: row.category,
    language: row.language,
    transcript: row.transcript,
    ...sectionData(row),
    completeness: percent,
    missingFields: missing,
    contributor: { id: row.contributor_id, name: row.contributor_name },
    media: mediaFor(db, "contribution_id", row.contribution_id),
    bookmarked: bookmark,
    completed: Boolean(progress?.completed),
    createdAt: row.created_at,
  };
}

function serializeContribution(db, row) {
  return {
    id: row.id,
    title: row.title,
    description: row.description,
    category: row.category,
    language: row.language,
    transcript: row.transcript,
    ...sectionData(row),
    status: row.status,
    completeness: completeness(sectionData(row)).percent,
    missingFields: completeness(sectionData(row)).missing,
    media: mediaFor(db, "contribution_id", row.id),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    publishedAt: row.published_at,
  };
}

function allowedCategory(value) {
  if (!CATEGORY_IDS.has(value)) fail(400, "INVALID_CATEGORY");
  return value;
}

function allowedLanguage(value) {
  if (!LANGUAGES.has(value)) fail(400, "INVALID_LANGUAGE");
  return value;
}

function applyContributionInput(existing, body) {
  const result = {
    title: existing?.title ?? "",
    description: existing?.description ?? "",
    category: existing?.category ?? "other",
    language: existing?.language ?? "en",
    transcript: existing?.transcript ?? "",
    ...sectionData(existing || {}),
  };
  if (!body || typeof body !== "object" || Array.isArray(body)) fail(400, "INVALID_BODY");
  if (Object.hasOwn(body, "title")) result.title = normalizeText(body.title, 120);
  if (Object.hasOwn(body, "description")) result.description = normalizeText(body.description, 1200);
  if (Object.hasOwn(body, "category")) result.category = allowedCategory(body.category);
  if (Object.hasOwn(body, "language")) result.language = allowedLanguage(body.language);
  if (Object.hasOwn(body, "transcript")) result.transcript = normalizeText(body.transcript, 20000);
  for (const field of SECTION_FIELDS) {
    if (Object.hasOwn(body, field)) result[field] = normalizeText(body[field], 10000);
  }
  if (result.title.length < 2) fail(400, "INVALID_TITLE");
  return result;
}

function publicStory(db, row, currentUserId) {
  const media = mediaFor(db, "story_id", row.id);
  const comments = db.prepare(`
    SELECT c.id, c.body, c.created_at AS createdAt, u.id AS authorId, u.full_name AS authorName
    FROM story_comments c JOIN users u ON u.id = c.author_id
    WHERE c.story_id = ? ORDER BY c.created_at ASC LIMIT 100
  `).all(row.id);
  return {
    id: row.id,
    text: row.text,
    learned: row.learned,
    difficulties: row.difficulties,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    author: { id: row.author_id, name: row.author_name },
    module: row.module_id ? { id: row.module_id, title: row.module_title, contributor: row.contributor_name } : null,
    media,
    likes: row.like_count,
    liked: Boolean(db.prepare("SELECT 1 FROM story_likes WHERE story_id = ? AND user_id = ?").get(row.id, currentUserId)),
    comments,
  };
}

export function createApplication(options = {}) {
  const database = openDatabase(options.databasePath);
  const { db, sessionSecret } = database;
  const uploadDir = resolve(options.uploadDir || process.env.UPLOADS_DIR || "uploads");
  mkdirSyncForUploads(uploadDir);
  const app = express();
  app.disable("x-powered-by");
  app.set("trust proxy", process.env.TRUST_PROXY === "true" ? 1 : false);
  app.use(helmet({ contentSecurityPolicy: false, crossOriginEmbedderPolicy: false }));
  app.use(express.json({ limit: "1mb" }));
  app.use(session({
    name: "reroot.sid",
    secret: sessionSecret,
    store: new SQLiteSessionStore(db),
    resave: false,
    saveUninitialized: false,
    cookie: {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.COOKIE_SECURE === "true",
      maxAge: SESSION_TTL_MS,
      path: "/",
    },
  }));
  const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 20 * 1024 * 1024, files: 4, fields: 16, fieldSize: 64 * 1024 },
  });
  const dummyPasswordHash = bcrypt.hashSync(randomBytes(24).toString("hex"), 12);

  app.get("/api/health", (req, res) => res.json({ ok: true }));

  app.get("/api/auth/session", (req, res) => {
    res.json({ user: req.session?.user || null });
  });

  app.post("/api/auth/register", route(async (req, res) => {
    const name = validateName(req.body?.name);
    const identifier = normalizeIdentifier(req.body?.identifier);
    const password = validatePassword(req.body?.password);
    const role = req.body?.role;
    if (!["contributor", "learner"].includes(role)) fail(400, "INVALID_ROLE");
    if (req.body?.consent !== true) fail(400, "CONSENT_REQUIRED");

    const id = randomUUID();
    const now = new Date().toISOString();
    const passwordHash = await bcrypt.hash(password, 12);
    try {
      db.prepare(`
        INSERT INTO users (id, full_name, identifier_type, identifier_value, password_hash, role, registration_consent_at, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `).run(id, name, identifier.type, identifier.value, passwordHash, role, now, now);
    } catch (error) {
      if (error.errcode === 2067 || error.errcode === 1555 || /UNIQUE constraint failed/.test(error.message)) {
        fail(409, "ACCOUNT_EXISTS");
      }
      throw error;
    }

    const row = db.prepare("SELECT * FROM users WHERE id = ?").get(id);
    await sessionAction(req, "regenerate");
    req.session.user = safeUser(row);
    await sessionAction(req, "save");
    res.status(201).json({ user: safeUser(row) });
  }));

  app.post("/api/auth/login", route(async (req, res) => {
    const identifier = normalizeIdentifier(req.body?.identifier);
    const password = validatePassword(req.body?.password);
    const row = db.prepare("SELECT * FROM users WHERE identifier_value = ?").get(identifier.value);
    const matches = await bcrypt.compare(password, row?.password_hash || dummyPasswordHash);
    if (!row || !matches) fail(401, "INVALID_CREDENTIALS");

    await sessionAction(req, "regenerate");
    req.session.user = safeUser(row);
    await sessionAction(req, "save");
    res.json({ user: safeUser(row) });
  }));

  app.get("/api/auth/me", (req, res) => {
    if (!req.session?.user) {
      res.status(401).json({ error: { code: "AUTH_REQUIRED" } });
      return;
    }
    res.json({ user: req.session.user });
  });

  app.post("/api/auth/logout", requireAuth, route(async (req, res) => {
    await sessionAction(req, "destroy");
    res.clearCookie("reroot.sid", { httpOnly: true, sameSite: "lax", secure: process.env.COOKIE_SECURE === "true", path: "/" });
    res.status(204).end();
  }));

  app.use("/api", requireAuth);
  app.get("/api/dashboard", (req, res) => res.json({ user: req.session.user }));

  app.post("/api/contributions", requireRole("contributor"), (req, res) => {
    const now = new Date().toISOString();
    const data = applyContributionInput(null, req.body);
    const id = randomUUID();
    const { regionalVariations, ...fields } = data;
    db.prepare(`
      INSERT INTO contributions (id, author_id, title, description, category, language, transcript, materials, tools,
        preparation, steps, tips, mistakes, safety, regional_variations, created_at, updated_at)
      VALUES (@id, @author_id, @title, @description, @category, @language, @transcript, @materials, @tools,
        @preparation, @steps, @tips, @mistakes, @safety, @regional_variations, @created_at, @updated_at)
    `).run({
      id, author_id: req.session.user.id, ...fields, regional_variations: regionalVariations,
      created_at: now, updated_at: now,
    });
    res.status(201).json({ contribution: serializeContribution(db, db.prepare("SELECT * FROM contributions WHERE id = ?").get(id)) });
  });

  app.get("/api/contributions/mine", requireRole("contributor"), (req, res) => {
    const rows = db.prepare("SELECT * FROM contributions WHERE author_id = ? ORDER BY updated_at DESC").all(req.session.user.id);
    res.json({ contributions: rows.map((row) => serializeContribution(db, row)) });
  });

  app.get("/api/contributions/:id", requireRole("contributor"), (req, res) => {
    const row = db.prepare("SELECT * FROM contributions WHERE id = ? AND author_id = ?").get(req.params.id, req.session.user.id);
    if (!row) fail(404, "NOT_FOUND");
    res.json({ contribution: serializeContribution(db, row) });
  });

  app.patch("/api/contributions/:id", requireRole("contributor"), (req, res) => {
    const existing = db.prepare("SELECT * FROM contributions WHERE id = ? AND author_id = ?").get(req.params.id, req.session.user.id);
    if (!existing) fail(404, "NOT_FOUND");
    const data = applyContributionInput({
      ...existing,
      regionalVariations: existing.regional_variations,
    }, req.body);
    const now = new Date().toISOString();
    db.prepare(`
      UPDATE contributions SET title = ?, description = ?, category = ?, language = ?, transcript = ?,
        materials = ?, tools = ?, preparation = ?, steps = ?, tips = ?, mistakes = ?, safety = ?,
        regional_variations = ?, updated_at = ? WHERE id = ?
    `).run(data.title, data.description, data.category, data.language, data.transcript, data.materials, data.tools,
      data.preparation, data.steps, data.tips, data.mistakes, data.safety, data.regionalVariations, now, existing.id);
    const module = db.prepare("SELECT id FROM learning_modules WHERE contribution_id = ?").get(existing.id);
    if (module) {
      const current = db.prepare("SELECT * FROM learning_modules WHERE id = ?").get(module.id);
      const score = completeness(data);
      db.prepare(`
        UPDATE learning_modules SET title = ?, description = ?, category = ?, language = ?, transcript = ?,
          materials = ?, tools = ?, preparation = ?, steps = ?, tips = ?, mistakes = ?, safety = ?,
          regional_variations = ?, completeness = ?, missing_fields = ?, updated_at = ? WHERE id = ?
      `).run(data.title, data.description, data.category, data.language, data.transcript, data.materials, data.tools,
        data.preparation, data.steps, data.tips, data.mistakes, data.safety, data.regionalVariations,
        score.percent, JSON.stringify(score.missing), now, current.id);
    }
    res.json({ contribution: serializeContribution(db, db.prepare("SELECT * FROM contributions WHERE id = ?").get(existing.id)) });
  });

  app.delete("/api/contributions/:id", requireRole("contributor"), route(async (req, res) => {
    const row = db.prepare("SELECT id FROM contributions WHERE id = ? AND author_id = ?").get(req.params.id, req.session.user.id);
    if (!row) fail(404, "NOT_FOUND");
    await removeMediaFiles(db, uploadDir, "contribution_id", row.id);
    db.prepare("DELETE FROM contributions WHERE id = ?").run(row.id);
    res.status(204).end();
  }));

  app.post("/api/contributions/:id/interview/questions", requireRole("contributor"), route(async (req, res) => {
    const row = db.prepare("SELECT * FROM contributions WHERE id = ? AND author_id = ?").get(req.params.id, req.session.user.id);
    if (!row) fail(404, "NOT_FOUND");
    const sections = sectionData(row);
    const missing = completeness(sections).missing;
    const language = LANGUAGES.has(req.body?.language) ? req.body.language : row.language;
    const questions = missing.map((field) => ({ field, question: QUESTIONS[language][field] }));
    const useAI = req.body?.useAI === true;
    if (!useAI || process.env.AI_PROVIDER !== "openai" || !process.env.OPENAI_API_KEY) {
      res.json({ source: "rule-based", questions });
      return;
    }

    const prompt = {
      title: row.title,
      category: row.category,
      description: row.description,
      transcript: row.transcript,
      sections: Object.fromEntries(SECTION_FIELDS.map((field) => [field, sections[field]])),
      missingFields: missing,
    };
    const response = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: { Authorization: `Bearer ${process.env.OPENAI_API_KEY}`, "Content-Type": "application/json" },
      signal: AbortSignal.timeout(15000),
      body: JSON.stringify({
        model: process.env.OPENAI_MODEL || "gpt-4o-mini",
        temperature: 0.2,
        max_tokens: 700,
        messages: [
          { role: "system", content: "Return only a JSON array of {\"field\":\"allowed field\",\"question\":\"one neutral question\"}. Ask only for missing firsthand information. Never supply or invent traditional knowledge, facts, advice, or answers. Use the requested language." },
          { role: "user", content: JSON.stringify({ ...prompt, allowedFields: missing, language }) },
        ],
      }),
    });
    if (!response.ok) fail(502, "AI_UNAVAILABLE");
    const result = await response.json();
    let proposed;
    try {
      proposed = JSON.parse(result.choices?.[0]?.message?.content || "[]");
    } catch {
      fail(502, "AI_INVALID_RESPONSE");
    }
    if (!Array.isArray(proposed)) fail(502, "AI_INVALID_RESPONSE");
    const safeQuestions = proposed
      .filter((item) => missing.includes(item?.field) && typeof item.question === "string")
      .map((item) => ({ field: item.field, question: normalizeText(item.question, 400) }))
      .filter((item) => item.question)
      .slice(0, SECTION_FIELDS.length);
    res.json({ source: "openai", questions: safeQuestions });
  }));

  app.post("/api/contributions/:id/publish", requireRole("contributor"), (req, res) => {
    if (req.body?.consent !== true) fail(400, "PUBLISH_CONSENT_REQUIRED");
    const row = db.prepare("SELECT * FROM contributions WHERE id = ? AND author_id = ?").get(req.params.id, req.session.user.id);
    if (!row) fail(404, "NOT_FOUND");
    const now = new Date().toISOString();
    const data = {
      ...row,
      regionalVariations: row.regional_variations,
    };
    const score = completeness(data);
    const existing = db.prepare("SELECT id FROM learning_modules WHERE contribution_id = ?").get(row.id);
    const id = existing?.id || randomUUID();
    const values = {
      id, contribution_id: row.id, contributor_id: req.session.user.id, title: row.title, description: row.description,
      category: row.category, language: row.language, transcript: row.transcript, materials: row.materials,
      tools: row.tools, preparation: row.preparation, steps: row.steps, tips: row.tips, mistakes: row.mistakes,
      safety: row.safety, regional_variations: row.regional_variations, completeness: score.percent,
      missing_fields: JSON.stringify(score.missing), created_at: now, updated_at: now,
    };
    db.prepare(`
      INSERT INTO learning_modules (id, contribution_id, contributor_id, title, description, category, language,
        transcript, materials, tools, preparation, steps, tips, mistakes, safety, regional_variations,
        completeness, missing_fields, created_at, updated_at)
      VALUES (@id, @contribution_id, @contributor_id, @title, @description, @category, @language,
        @transcript, @materials, @tools, @preparation, @steps, @tips, @mistakes, @safety, @regional_variations,
        @completeness, @missing_fields, @created_at, @updated_at)
      ON CONFLICT(contribution_id) DO UPDATE SET title = excluded.title, description = excluded.description,
        category = excluded.category, language = excluded.language, transcript = excluded.transcript,
        materials = excluded.materials, tools = excluded.tools, preparation = excluded.preparation, steps = excluded.steps,
        tips = excluded.tips, mistakes = excluded.mistakes, safety = excluded.safety,
        regional_variations = excluded.regional_variations, completeness = excluded.completeness,
        missing_fields = excluded.missing_fields, updated_at = excluded.updated_at
    `).run(values);
    db.prepare("UPDATE contributions SET status = 'published', publish_consent_at = ?, published_at = ?, updated_at = ? WHERE id = ?")
      .run(now, now, now, row.id);
    res.status(201).json({ module: serializeModule(db, moduleRow(db, id)) });
  });

  app.post("/api/contributions/:id/media", requireRole("contributor"), upload.single("file"), route(async (req, res) => {
    const contribution = db.prepare("SELECT id FROM contributions WHERE id = ? AND author_id = ?").get(req.params.id, req.session.user.id);
    if (!contribution) fail(404, "NOT_FOUND");
    if (!req.file || !["image", "audio"].includes(req.body?.kind)) fail(400, "INVALID_MEDIA");
    const media = await saveMedia(db, req.file, req.body.kind, req.session.user.id, "contribution", contribution.id, uploadDir);
    res.status(201).json({ media });
  }));

  app.delete("/api/contributions/:id/media/:mediaId", requireRole("contributor"), route(async (req, res) => {
    const media = db.prepare(`
      SELECT filename FROM media WHERE id = ? AND contribution_id = ? AND owner_id = ?
    `).get(req.params.mediaId, req.params.id, req.session.user.id);
    if (!media) fail(404, "NOT_FOUND");
    await unlink(join(uploadDir, media.filename)).catch((error) => {
      if (error.code !== "ENOENT") throw error;
    });
    db.prepare("DELETE FROM media WHERE id = ?").run(req.params.mediaId);
    res.status(204).end();
  }));

  app.get("/api/modules", requireRole("learner"), (req, res) => {
    const query = normalizeText(req.query.q, 120).toLowerCase();
    const category = CATEGORY_IDS.has(req.query.category) ? req.query.category : "";
    const rows = db.prepare(`
      SELECT m.*, u.full_name AS contributor_name
      FROM learning_modules m JOIN users u ON u.id = m.contributor_id
      WHERE (? = '' OR m.category = ?)
        AND (? = '' OR lower(m.title || ' ' || m.description || ' ' || m.transcript || ' ' || u.full_name) LIKE ?)
      ORDER BY m.created_at DESC LIMIT 100
    `).all(category, category, query, `%${query}%`);
    res.json({ modules: rows.map((row) => serializeModule(db, row, req.session.user.id)) });
  });

  app.get("/api/modules/:id", requireRole("learner"), (req, res) => {
    const row = moduleRow(db, req.params.id);
    if (!row) fail(404, "NOT_FOUND");
    res.json({ module: serializeModule(db, row, req.session.user.id) });
  });

  app.get("/api/contributors/:id", requireAuth, (req, res) => {
    const contributor = db.prepare("SELECT id, full_name FROM users WHERE id = ? AND role = 'contributor'").get(req.params.id);
    if (!contributor) fail(404, "NOT_FOUND");
    const modules = db.prepare("SELECT id, title, category, language FROM learning_modules WHERE contributor_id = ? ORDER BY created_at DESC")
      .all(contributor.id);
    res.json({ contributor: { id: contributor.id, name: contributor.full_name, modules } });
  });

  app.put("/api/modules/:id/bookmark", requireRole("learner"), (req, res) => {
    if (!db.prepare("SELECT id FROM learning_modules WHERE id = ?").get(req.params.id)) fail(404, "NOT_FOUND");
    db.prepare("INSERT OR IGNORE INTO bookmarks (learner_id, module_id, created_at) VALUES (?, ?, ?)")
      .run(req.session.user.id, req.params.id, new Date().toISOString());
    res.status(204).end();
  });

  app.delete("/api/modules/:id/bookmark", requireRole("learner"), (req, res) => {
    db.prepare("DELETE FROM bookmarks WHERE learner_id = ? AND module_id = ?").run(req.session.user.id, req.params.id);
    res.status(204).end();
  });

  app.get("/api/learning/saved", requireRole("learner"), (req, res) => {
    const rows = db.prepare(`
      SELECT m.*, u.full_name AS contributor_name FROM bookmarks b
      JOIN learning_modules m ON m.id = b.module_id JOIN users u ON u.id = m.contributor_id
      WHERE b.learner_id = ? ORDER BY b.created_at DESC
    `).all(req.session.user.id);
    res.json({ modules: rows.map((row) => serializeModule(db, row, req.session.user.id)) });
  });

  app.put("/api/modules/:id/progress", requireRole("learner"), (req, res) => {
    if (!db.prepare("SELECT id FROM learning_modules WHERE id = ?").get(req.params.id)) fail(404, "NOT_FOUND");
    if (typeof req.body?.completed !== "boolean") fail(400, "INVALID_PROGRESS");
    db.prepare(`
      INSERT INTO learning_progress (learner_id, module_id, completed, updated_at) VALUES (?, ?, ?, ?)
      ON CONFLICT(learner_id, module_id) DO UPDATE SET completed = excluded.completed, updated_at = excluded.updated_at
    `).run(req.session.user.id, req.params.id, req.body.completed ? 1 : 0, new Date().toISOString());
    res.json({ completed: req.body.completed });
  });

  app.get("/api/learning/progress", requireRole("learner"), (req, res) => {
    const rows = db.prepare(`
      SELECT m.*, u.full_name AS contributor_name, p.completed
      FROM learning_progress p JOIN learning_modules m ON m.id = p.module_id
      JOIN users u ON u.id = m.contributor_id WHERE p.learner_id = ? ORDER BY p.updated_at DESC
    `).all(req.session.user.id);
    res.json({ modules: rows.map((row) => serializeModule(db, row, req.session.user.id)) });
  });

  app.get("/api/stories", requireAuth, (req, res) => {
    const isContributor = req.session.user.role === "contributor";
    const rows = db.prepare(`
      SELECT s.*, author.full_name AS author_name, m.title AS module_title, contributor.full_name AS contributor_name,
        (SELECT COUNT(*) FROM story_likes l WHERE l.story_id = s.id) AS like_count
      FROM stories s JOIN users author ON author.id = s.author_id
      LEFT JOIN learning_modules m ON m.id = s.module_id
      LEFT JOIN users contributor ON contributor.id = m.contributor_id
      WHERE (? = 0 OR m.contributor_id = ?)
      ORDER BY s.created_at DESC LIMIT 100
    `).all(isContributor ? 1 : 0, req.session.user.id);
    res.json({ stories: rows.map((row) => publicStory(db, row, req.session.user.id)) });
  });

  app.post("/api/stories", requireRole("learner"), upload.fields([
    { name: "image", maxCount: 3 },
    { name: "audio", maxCount: 1 },
  ]), route(async (req, res) => {
    const moduleId = normalizeText(req.body?.moduleId, 64);
    const module = db.prepare("SELECT id FROM learning_modules WHERE id = ?").get(moduleId);
    if (!module) fail(400, "INVALID_MODULE");
    if (req.body?.consent !== "true") fail(400, "STORY_CONSENT_REQUIRED");
    const text = normalizeText(req.body?.text, 2000);
    const learned = normalizeText(req.body?.learned, 2000);
    const difficulties = normalizeText(req.body?.difficulties, 2000);
    const files = [...(req.files?.image || []), ...(req.files?.audio || [])];
    if (!text && !learned && !difficulties && !files.some((file) => file.fieldname === "audio")) fail(400, "STORY_CONTENT_REQUIRED");
    const id = randomUUID();
    const now = new Date().toISOString();
    db.prepare("INSERT INTO stories (id, author_id, module_id, text, learned, difficulties, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
      .run(id, req.session.user.id, moduleId, text, learned, difficulties, now, now);
    const saved = [];
    try {
      for (const file of files) {
        const kind = file.fieldname === "image" ? "image" : "audio";
        saved.push(await saveMedia(db, file, kind, req.session.user.id, "story", id, uploadDir));
      }
    } catch (error) {
      await removeMediaFiles(db, uploadDir, "story_id", id).catch(() => {});
      db.prepare("DELETE FROM stories WHERE id = ?").run(id);
      throw error;
    }
    const row = db.prepare(`
      SELECT s.*, author.full_name AS author_name, m.title AS module_title, contributor.full_name AS contributor_name,
        (SELECT COUNT(*) FROM story_likes l WHERE l.story_id = s.id) AS like_count
      FROM stories s JOIN users author ON author.id = s.author_id
      LEFT JOIN learning_modules m ON m.id = s.module_id LEFT JOIN users contributor ON contributor.id = m.contributor_id
      WHERE s.id = ?
    `).get(id);
    res.status(201).json({ story: publicStory(db, row, req.session.user.id) });
  }));

  app.patch("/api/stories/:id", requireRole("learner"), (req, res) => {
    const story = db.prepare("SELECT id FROM stories WHERE id = ? AND author_id = ?").get(req.params.id, req.session.user.id);
    if (!story) fail(404, "NOT_FOUND");
    const text = normalizeText(req.body?.text, 2000);
    const learned = normalizeText(req.body?.learned, 2000);
    const difficulties = normalizeText(req.body?.difficulties, 2000);
    if (!text && !learned && !difficulties) fail(400, "STORY_CONTENT_REQUIRED");
    db.prepare("UPDATE stories SET text = ?, learned = ?, difficulties = ?, updated_at = ? WHERE id = ?")
      .run(text, learned, difficulties, new Date().toISOString(), story.id);
    res.json({ ok: true });
  });

  app.delete("/api/stories/:id", requireRole("learner"), route(async (req, res) => {
    const story = db.prepare("SELECT id FROM stories WHERE id = ? AND author_id = ?").get(req.params.id, req.session.user.id);
    if (!story) fail(404, "NOT_FOUND");
    await removeMediaFiles(db, uploadDir, "story_id", story.id);
    db.prepare("DELETE FROM stories WHERE id = ?").run(story.id);
    res.status(204).end();
  }));

  app.put("/api/stories/:id/like", requireAuth, (req, res) => {
    if (!db.prepare("SELECT id FROM stories WHERE id = ?").get(req.params.id)) fail(404, "NOT_FOUND");
    db.prepare("INSERT OR IGNORE INTO story_likes (story_id, user_id, created_at) VALUES (?, ?, ?)")
      .run(req.params.id, req.session.user.id, new Date().toISOString());
    res.status(204).end();
  });

  app.delete("/api/stories/:id/like", requireAuth, (req, res) => {
    db.prepare("DELETE FROM story_likes WHERE story_id = ? AND user_id = ?").run(req.params.id, req.session.user.id);
    res.status(204).end();
  });

  app.post("/api/stories/:id/comments", requireAuth, (req, res) => {
    if (!db.prepare("SELECT id FROM stories WHERE id = ?").get(req.params.id)) fail(404, "NOT_FOUND");
    const body = normalizeText(req.body?.body, 1000);
    if (body.length < 1) fail(400, "INVALID_COMMENT");
    const id = randomUUID();
    const createdAt = new Date().toISOString();
    db.prepare("INSERT INTO story_comments (id, story_id, author_id, body, created_at) VALUES (?, ?, ?, ?, ?)")
      .run(id, req.params.id, req.session.user.id, body, createdAt);
    res.status(201).json({ comment: { id, body, createdAt, authorId: req.session.user.id, authorName: req.session.user.name } });
  });

  app.get("/media/:filename", requireAuth, (req, res) => {
    const filename = basename(req.params.filename);
    if (filename !== req.params.filename || !/^[0-9a-f-]+\.(?:jpg|png|webp|webm|ogg|wav|m4a|mp3)$/i.test(filename)) fail(404, "NOT_FOUND");
    const item = db.prepare(`
      SELECT media.*, c.status AS contribution_status, c.author_id AS contribution_owner
      FROM media LEFT JOIN contributions c ON c.id = media.contribution_id
      WHERE media.filename = ?
    `).get(filename);
    if (!item) fail(404, "NOT_FOUND");
    if (item.contribution_id && item.contribution_status !== "published" &&
        item.contribution_owner !== req.session.user.id) fail(404, "NOT_FOUND");
    res.type(item.mime_type).set("X-Content-Type-Options", "nosniff");
    res.sendFile(join(uploadDir, filename), (error) => {
      if (error && !res.headersSent) res.status(error.statusCode || 404).end();
    });
  });

  app.use("/api", (req, res) => res.status(404).json({ error: { code: "NOT_FOUND" } }));

  const distDir = resolve("dist");
  if (existsSync(distDir) && options.serveStatic !== false) {
    app.use(express.static(distDir, { index: false, maxAge: process.env.NODE_ENV === "production" ? "1h" : 0 }));
    app.get(/.*/, (req, res, next) => {
      if (req.method !== "GET") return next();
      res.sendFile(join(distDir, "index.html"), (error) => error && next(error));
    });
  }

  app.use((error, req, res, next) => {
    if (res.headersSent) return next(error);
    if (error instanceof HttpError) {
      res.status(error.status).json({ error: { code: error.code } });
      return;
    }
    if (error instanceof multer.MulterError) {
      const status = error.code === "LIMIT_FILE_SIZE" ? 413 : 400;
      res.status(status).json({ error: { code: error.code === "LIMIT_FILE_SIZE" ? "FILE_TOO_LARGE" : "INVALID_UPLOAD" } });
      return;
    }
    console.error("ReRoot request failed:", error);
    res.status(500).json({ error: { code: "INTERNAL_ERROR" } });
  });

  app.locals.database = db;
  app.locals.uploadDir = uploadDir;
  app.locals.close = () => db.close();
  return app;
}

function mkdirSyncForUploads(uploadDir) {
  mkdirSync(uploadDir, { recursive: true });
}
