// =============================================
// SHORTSMAKER AI PRO GLOBAL 4.0
// Backend API Server
// Node.js 20+
// =============================================

import http from "node:http";

// ---------------------------------------------
// SETTINGS
// ---------------------------------------------

const PORT = Number(process.env.PORT || 3000);

const OPENAI_KEY = process.env.OPENAI_API_KEY || "";
const PIXABAY_KEY = process.env.PIXABAY_API_KEY || "";
const YOUTUBE_KEY = process.env.YOUTUBE_API_KEY || "";

const OPENAI_MODEL =
  process.env.OPENAI_MODEL || "gpt-4.1-mini";

const TTS_MODEL =
  process.env.OPENAI_TTS_MODEL || "gpt-4o-mini-tts";

const ALLOWED_ORIGINS = (
  process.env.ALLOWED_ORIGINS ||
  "https://bigrickking.github.io"
).split(",").map(x => x.trim()).filter(Boolean);

// Pixabay search cache (24 hours)
const mediaCache = new Map();
const CACHE_TIME = 24 * 60 * 60 * 1000;

// ---------------------------------------------
// RESPONSE
// ---------------------------------------------

function sendJSON(res, status, data) {
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store"
  });

  res.end(JSON.stringify(data));
}

function error(status, message) {
  const e = new Error(message);
  e.status = status;
  return e;
}

// ---------------------------------------------
// CORS
// ---------------------------------------------

function cors(req, res) {
  const origin = req.headers.origin;

  res.setHeader("Vary", "Origin");

  if (!origin) return true;

  if (!ALLOWED_ORIGINS.includes(origin)) {
    return false;
  }

  res.setHeader(
    "Access-Control-Allow-Origin",
    origin
  );

  res.setHeader(
    "Access-Control-Allow-Methods",
    "GET, POST, OPTIONS"
  );

  res.setHeader(
    "Access-Control-Allow-Headers",
    "Content-Type, Authorization"
  );

  return true;
}

// ---------------------------------------------
// READ JSON
// ---------------------------------------------

function readJSON(req) {
  return new Promise((resolve, reject) => {
    let body = "";

    req.on("data", chunk => {
      body += chunk;

      if (body.length > 1024 * 1024) {
        reject(error(413, "Request too large"));
        req.destroy();
      }
    });

    req.on("end", () => {
      try {
        resolve(body ? JSON.parse(body) : {});
      } catch {
        reject(error(400, "Invalid JSON"));
      }
    });

   
