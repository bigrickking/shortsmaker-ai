/** 
 * SHORTSMAKER AI PRO GLOBAL
  * BACKEND SERVER 4.5.2
 * Node.js / Railway
 */

"use strict";

const http = require("node:http");
const { URL } = require("node:url");
const net = require("node:net");
// =====================================
// CONFIGURATION
// =====================================

const PORT = Number(process.env.PORT || 3000);
const BACKEND_VERSION = "4.5.3";
const GEMINI_API_KEY = process.env.GEMINI_API_KEY;
const YOUTUBE_API_KEY = process.env.YOUTUBE_API_KEY;
const PIXABAY_API_KEY = process.env.PIXABAY_API_KEY;

// =====================================
// GEMINI AI CONFIGURATION 4.5.2
// =====================================

function readEnvInt(name, fallback, min, max) {

  const value = Number(process.env[name]);

  if (!Number.isFinite(value)) {
    return fallback;
  }

  return Math.min(
    max,
    Math.max(min, Math.floor(value))
  );

}
// =====================================
// YOUTUBE TREND QUERY LIMIT 4.5.2
// =====================================

const MAX_TREND_QUERIES = readEnvInt(
  "YOUTUBE_MAX_QUERIES_PER_REQUEST",
  4,
  1,
  4
);

// Primary Gemini Model

const GEMINI_MODEL = String(
  process.env.GEMINI_MODEL ||
  "gemini-3.8-flash"
).trim();


// Automatic Fallback Model

const fallbackRaw = String(
  process.env.GEMINI_FALLBACK_MODEL ??
  "gemini-3.5-flash-lite"
).trim();

const GEMINI_FALLBACK_MODEL =
  /^(off|none|false)$/i.test(fallbackRaw)
    ? ""
    : fallbackRaw;


// Response Timeout

const GEMINI_TIMEOUT = readEnvInt(
  "GEMINI_TIMEOUT_MS",
  45000,
  15000,
  90000
);


// Retry Attempts

const GEMINI_RETRY_ATTEMPTS = readEnvInt(
  "GEMINI_RETRY_ATTEMPTS",
  3,
  1,
  3
);

// =====================================
// SECURITY & RATE LIMIT 4.5.2
// =====================================

const MAX_BODY_SIZE = 2 * 1024 * 1024;

const RATE_LIMIT_WINDOW = readEnvInt(
  "RATE_LIMIT_WINDOW_MS",
  60000,
  10000,
  600000
);

const RATE_LIMIT_MAX = readEnvInt(
  "RATE_LIMIT_MAX",
  20,
  1,
  200
);

const AI_RATE_LIMIT_MAX = readEnvInt(
  "AI_RATE_LIMIT_MAX",
  6,
  1,
  60
);

const TREND_RATE_LIMIT_MAX = readEnvInt(
  "TREND_RATE_LIMIT_MAX",
  8,
  1,
  60
);

const MEDIA_RATE_LIMIT_MAX = readEnvInt(
  "MEDIA_RATE_LIMIT_MAX",
  20,
  1,
  100
);

const MAX_RATE_LIMIT_ENTRIES = 50000;

const rateLimitStore = new Map();

const ALLOWED_ORIGINS = new Set(
  (
    process.env.ALLOWED_ORIGINS ||
    "https://bigrickking.github.io,http://localhost:5500,http://127.0.0.1:5500"
  )
    .split(",")
    .map(x => x.trim())
    .filter(Boolean)
);


// =====================================
// JSON RESPONSE
// =====================================

function sendJSON(res, status, data) {

  if (res.headersSent) return;

  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store"
  });

  res.end(JSON.stringify(data));

}


function createError(message, statusCode = 500) {

  const error = new Error(message);

  error.statusCode = statusCode;

  return error;

}


// =====================================
// CORS SECURITY
// =====================================

function applyCORS(req, res) {

  const origin = req.headers.origin;

  res.setHeader("Vary", "Origin");

  res.setHeader(
    "Access-Control-Allow-Methods",
    "GET, POST, OPTIONS"
  );

  res.setHeader(
    "Access-Control-Allow-Headers",
    "Content-Type, Authorization"
  );

  res.setHeader(
    "Access-Control-Max-Age",
    "86400"
  );

  if (!origin) return true;

  if (
    ALLOWED_ORIGINS.has("*") ||
    ALLOWED_ORIGINS.has(origin) ||
    (
      origin === "null" &&
      process.env.ALLOW_NULL_ORIGIN === "true"
    )
  ) {

    res.setHeader(
      "Access-Control-Allow-Origin",
      origin
    );

    return true;

  }

  return false;

}


// =====================================
// RATE LIMIT ENGINE 4.5.2
// =====================================

function getClientIP(req) {

  const forwarded =
    req.headers["x-forwarded-for"];

  if (forwarded) {

    const candidates = String(forwarded)

      .split(",")

      .map(x => x.trim())

      .filter(x => net.isIP(x));

    if (candidates.length) {

      return candidates[candidates.length - 1];

    }

  }

  return req.socket.remoteAddress || "unknown";

}


function checkRateLimit(req, res) {

  const ip = getClientIP(req);

  const path = String(
    req.url || "/"
  ).split("?")[0];

  let routeLimit = RATE_LIMIT_MAX;


  // AI GENERATION

  if ([

    "/api/generate",

    "/api/blog",

    "/api/ai/test"

  ].includes(path)) {

    routeLimit = AI_RATE_LIMIT_MAX;

  }


  // YOUTUBE TREND

  else if (path === "/api/trends") {

    routeLimit = TREND_RATE_LIMIT_MAX;

  }


  // PIXABAY MEDIA

  else if ([

    "/api/pixabay",

    "/api/media/search",

    "/api/search-media"

  ].includes(path)) {

    routeLimit = MEDIA_RATE_LIMIT_MAX;

  }


  const now = Date.now();


  const buckets = [

    {

      key: `${ip}:global`,

      limit: RATE_LIMIT_MAX

    },

    {

      key: `${ip}:${path}`,

      limit: routeLimit

    }

  ];


  // CHECK LIMITS

  for (const bucket of buckets) {

    const record = rateLimitStore.get(
      bucket.key
    );

    if (

      record &&

      now - record.start <= RATE_LIMIT_WINDOW &&

      record.count >= bucket.limit

    ) {

      const retryAfter = Math.max(

        1,

        Math.ceil(

          (

            record.start +

            RATE_LIMIT_WINDOW -

            now

          ) / 1000

        )

      );


      res.setHeader(
        "Retry-After",
        retryAfter
      );


      sendJSON(res, 429, {

        success: false,

        error: "API request limit exceeded.",

        retryAfter

      });

      return false;

    }

  }


  // UPDATE COUNTERS

  for (const bucket of buckets) {

    let record = rateLimitStore.get(
      bucket.key
    );

    if (

      !record ||

      now - record.start > RATE_LIMIT_WINDOW

    ) {

      record = {

        start: now,

        count: 0

      };

    }

    record.count++;

    rateLimitStore.set(
      bucket.key,
      record
    );

  }


  return true;

}


// =====================================
// RATE LIMIT MEMORY CLEANUP
// =====================================

const rateLimitCleanup = setInterval(() => {

  const now = Date.now();

  for (const [key, record] of rateLimitStore) {

    if (

      now - record.start >

      RATE_LIMIT_WINDOW * 2

    ) {

      rateLimitStore.delete(key);

    }

  }


  while (

    rateLimitStore.size >

    MAX_RATE_LIMIT_ENTRIES

  ) {

    const oldestKey =

      rateLimitStore.keys().next().value;

    if (oldestKey === undefined) break;

    rateLimitStore.delete(oldestKey);

  }

}, 300000);

rateLimitCleanup.unref();
      

// =====================================
// REQUEST BODY
// =====================================

function readJSON(req) {

  return new Promise((resolve, reject) => {

    let chunks = [];
    let size = 0;
    let settled = false;

    req.on("data", chunk => {

      if (settled) return;

      size += chunk.length;

      if (size > MAX_BODY_SIZE) {

        settled = true;

        const error = createError(
          "Request body too large.",
          413
        );

        reject(error);

        req.resume();

        return;

      }

      chunks.push(chunk);

    });

    req.on("end", () => {

      if (settled) return;

      settled = true;

      const raw = Buffer.concat(chunks).toString("utf8").trim();

      if (!raw) {

        resolve({});

        return;

      }

      try {

        const data = JSON.parse(raw);

        if (
          !data ||
          typeof data !== "object" ||
          Array.isArray(data)
        ) {

          throw new Error();

        }

        resolve(data);

      } catch {

        reject(
          createError("Invalid JSON request.", 400)
        );

      }

    });

    req.on("error", error => {

      if (!settled) {

        settled = true;

        reject(error);

      }

    });

  });

}


// =====================================
// EXTERNAL API FETCH 4.5.2
// TIMEOUT + RETRY + NETWORK PROTECTION
// =====================================

function waitForRetry(ms) {

  return new Promise(resolve =>
    setTimeout(resolve, ms)
  );

}


async function fetchJSON(
  url,
  options = {},
  label = "External API",
  timeout = 20000,
  retryOptions = null
) {

  const retryableStatuses = [
    408,
    429,
    500,
    502,
    503,
    504
  ];

  const maxAttempts = retryOptions
    ? Math.max(
        1,
        Math.min(
          3,
          Math.floor(
            Number(retryOptions.attempts) || 2
          )
        )
      )
    : 1;


  for (
    let attempt = 1;
    attempt <= maxAttempts;
    attempt++
  ) {

    const controller = new AbortController();

    const timer = setTimeout(
      () => controller.abort(),
      timeout
    );

    let retryError = null;

    try {

      const response = await fetch(url, {

        ...options,

        signal: controller.signal

      });


      // Read body within timeout period

      const raw = await response.text();

      let data = {};

      if (raw) {

        try {

          data = JSON.parse(raw);

        } catch {

          throw createError(
            `${label}: Invalid JSON response.`,
            502
          );

        }

      }


      // HTTP ERROR

      if (!response.ok) {

        const retryable =
          retryableStatuses.includes(
            response.status
          );

        const message =
          typeof data.error === "string"
            ? data.error
            : data.error?.message ||
              data.message ||
              `${label} failed.`;

        const error = createError(
          message,
          retryable ? 503 : 502
        );

        error.upstreamStatus = response.status;

        error.retryable = retryable;


        const retryAfter = Number(
          response.headers.get("retry-after")
        );

        if (
          Number.isFinite(retryAfter) &&
          retryAfter > 0
        ) {

          error.retryAfterMs = Math.min(
            15000,
            retryAfter * 1000
          );

        }

        throw error;

      }


      return data;


    } catch (error) {

      let normalized = error;


      if (error.name === "AbortError") {

        normalized = createError(
          `${label} timed out after ${timeout}ms.`,
          504
        );

        normalized.retryable = true;

      } else if (
        error.name === "TypeError" &&
        !error.statusCode
      ) {

        normalized = createError(
          `${label} network request failed.`,
          502
        );

        normalized.retryable = true;

      }


      const canRetry =
        normalized.retryable === true ||
        normalized.statusCode === 504;


      if (
        !retryOptions ||
        !canRetry ||
        attempt >= maxAttempts
      ) {

        normalized.retryAttempts = attempt;

        throw normalized;

      }


      retryError = normalized;


    } finally {

      clearTimeout(timer);

    }


    if (retryError) {

      const initialDelay =
        Number(retryOptions.initialDelayMs) ||
        1200;

      const maxDelay =
        Number(retryOptions.maxDelayMs) ||
        4000;

      const backoff = Math.min(
        maxDelay,
        initialDelay *
        Math.pow(2, attempt - 1)
      );

      const jitter = Math.floor(
        Math.random() * 300
      );

      const delay = Math.min(
        15000,
        Math.max(
          backoff + jitter,
          retryError.retryAfterMs || 0
        )
      );


      console.warn(
        `[${label}] Retry ${attempt}/${maxAttempts - 1}`,
        `Waiting ${delay}ms:`,
        retryError.message
      );


      await waitForRetry(delay);

    }

  }


  throw createError(
    `${label} failed after retry attempts.`,
    503
  );

}      

// =====================================
// GEMINI AI ENGINE 4.5.2
// SMART FALLBACK + JSON VALIDATION
// =====================================

async function requestGeminiModel(
  model,
  systemPrompt,
  userData,
  schema,
  attempts = 1
) {

  const result = await fetchJSON(

    "https://generativelanguage.googleapis.com/v1beta/interactions",

    {

      method: "POST",

      headers: {

        "Content-Type": "application/json",

        "x-goog-api-key": GEMINI_API_KEY

      },

      body: JSON.stringify({

        model,

        system_instruction: systemPrompt,

        input: JSON.stringify(userData),

        store: false,

        stream: false,

        response_format: {

  type: "text",

  mime_type: "application/json",

  schema

}

              })

      },

      `Gemini API (${model})`,

    GEMINI_TIMEOUT,

    {

      attempts,

      initialDelayMs: 1200,

      maxDelayMs: 4000

    }

  );


  const interaction =
    result.interaction &&
    typeof result.interaction === "object"

      ? result.interaction

      : result;


  if (
    interaction.status &&
    interaction.status !== "completed"
  ) {

    const details = Array.isArray(interaction.errors)

      ? interaction.errors.map(item =>
          typeof item === "string"
            ? item
            : item?.message || JSON.stringify(item)
        ).join("; ")

      : "";

    throw createError(
      `Gemini status: ${interaction.status}. ${details}`,
      502
    );

  }


  let content = interaction.output_text || "";


  if (
    !content &&
    Array.isArray(interaction.steps)
  ) {

    content = interaction.steps

      .filter(step =>
        step.type === "model_output"
      )

      .flatMap(step =>
        Array.isArray(step.content)
          ? step.content
          : []
      )

      .filter(part =>
        part.type === "text"
      )

      .map(part =>
        part.text || ""
      )

      .join("");

  }


  content = String(content).trim();


  if (!content) {

    throw createError(
      "Gemini returned an empty response.",
      502
    );

  }


  content = content

    .replace(/^```(?:json)?\s*/i, "")

    .replace(/\s*```$/, "")

    .trim();


  let parsed;

  try {

    parsed = JSON.parse(content);

  } catch {

    throw createError(
      "Gemini returned invalid JSON.",
      502
    );

  }


  if (
    !parsed ||
    typeof parsed !== "object" ||
    Array.isArray(parsed)
  ) {

    throw createError(
      "Gemini JSON structure is invalid.",
      502
    );

  }


  return parsed;

}


// =====================================
// PRIMARY + FALLBACK MODEL ENGINE
// =====================================

async function generateGeminiJSON(
  systemPrompt,
  userData,
  schema
) {

  if (!GEMINI_API_KEY) {

    throw createError(
      "GEMINI_API_KEY is missing in Railway Variables.",
      503
    );

  }


  const models = [

    GEMINI_MODEL,

    GEMINI_FALLBACK_MODEL

  ].filter((model, index, arr) =>

    model && arr.indexOf(model) === index

  );


  let lastError = null;


  for (
    let i = 0;
    i < models.length;
    i++
  ) {

    const model = models[i];

    try {

      console.log(
        `[GEMINI 4.5.2] Trying: ${model}`
      );


      const parsed = await requestGeminiModel(

  model,

  systemPrompt,

  userData,

  schema,

  i === 0 ? GEMINI_RETRY_ATTEMPTS : 1

);


      console.log(
        `[GEMINI 4.5.2] SUCCESS: ${model}`
      );


      return parsed;


    } catch (error) {

      lastError = error;


      console.error(
        `[GEMINI 4.5.2] FAILED: ${model}`,
        error.message
      );


            if (
        [401, 403].includes(
          error.upstreamStatus
        )
      ) {
        break;
      }


      if (i < models.length - 1) {

        console.warn(
          "[GEMINI 4.5.2] Switching to fallback model."
        );

      }

    }

  }


  throw lastError || createError(
    "All Gemini models failed.",
    503
  );

}


// =====================================
// GEMINI MODEL CONNECTION TEST
// =====================================

// =====================================
// GEMINI MODEL CONNECTION TEST 4.5.2
// RELIABLE PRIMARY + FALLBACK VALIDATION
// =====================================

async function testGeminiModels() {

  if (!GEMINI_API_KEY) {

    throw createError(
      "GEMINI_API_KEY is missing.",
      503
    );

  }

  const TEST_SCHEMA = {

    type: "object",

    properties: {

      ok: {
        type: "boolean"
      }

    },

    required: [
      "ok"
    ]

  };


  const targets = [

    {
      role: "primary",
      model: GEMINI_MODEL
    }

  ];


  const fallbackConfigured =

    Boolean(GEMINI_FALLBACK_MODEL) &&

    GEMINI_FALLBACK_MODEL !== GEMINI_MODEL;


  if (fallbackConfigured) {

    targets.push({

      role: "fallback",

      model: GEMINI_FALLBACK_MODEL

    });

  }


  const results = [];


  for (const target of targets) {

    const started = Date.now();

    try {

      const output = await requestGeminiModel(

        target.model,

        'Return exactly one JSON object: {"ok": true}. Do not include markdown or additional text.',

        {
          task: "Gemini API connection test"
        },

        TEST_SCHEMA,

target.role === "primary"
  ? GEMINI_RETRY_ATTEMPTS
  : 1

);


      if (
        !output ||
        output.ok !== true
      ) {

        throw createError(
          "Gemini test response validation failed.",
          502
        );

      }


      results.push({

        role: target.role,

        model: target.model,

        success: true,

        latencyMs: Date.now() - started

      });


    } catch (error) {

      results.push({

        role: target.role,

        model: target.model,

        success: false,

        error: error.message,

        upstreamStatus:
          error.upstreamStatus || null,

        latencyMs: Date.now() - started

      });

    }

  }

const primary = results.find(
  item => item.role === "primary"
);

const fallback = results.find(
  item => item.role === "fallback"
);

const primarySuccess =
  Boolean(primary?.success);

const fallbackSuccess =
  fallbackConfigured
    ? Boolean(fallback?.success)
    : null;

const serviceAvailable =
  primarySuccess ||
  Boolean(fallbackSuccess);

const status =
  primarySuccess &&
  (!fallbackConfigured || fallbackSuccess)
    ? "healthy"
    : serviceAvailable
      ? "degraded"
      : "unavailable";

return {
  success: serviceAvailable,

  serviceAvailable,

  status,

  primaryModel: GEMINI_MODEL,

  primarySuccess,

  fallbackModel:
    fallbackConfigured
      ? GEMINI_FALLBACK_MODEL
      : null,

  fallbackConfigured,

  fallbackSuccess,

  activeModel:
    primarySuccess
      ? GEMINI_MODEL
      : fallbackSuccess
        ? GEMINI_FALLBACK_MODEL
        : null,

  results
};
  
}

// =====================================
// VIDEO JSON SCHEMA
// =====================================

const VIDEO_SCHEMA = {

  type: "object",

  properties: {

    title: { type: "string" },

    hook: { type: "string" },

    description: { type: "string" },

    narration: { type: "string" },

    scenes: {

      type: "array",

      items: {

        type: "object",

        properties: {

          scene: { type: "integer" },

          duration: { type: "number" },

          visual: { type: "string" },

          narration: { type: "string" },

          subtitle: { type: "string" },

          searchKeywords: { type: "string" }

        },

        required: [

          "scene",
          "duration",
          "visual",
          "narration",
          "subtitle",
          "searchKeywords"

        ]

      }

    },

    captions: {

      type: "array",

      items: { type: "string" }

    },

    hashtags: {

      type: "array",

      items: { type: "string" }

    },

    language: { type: "string" },

    platform: { type: "string" }

  },

  required: [

    "title",
    "hook",
    "description",
    "narration",
    "scenes",
    "captions",
    "hashtags",
    "language",
    "platform"

  ]

};

// =====================================
// VIDEO DURATION NORMALIZER 4.5.2
// =====================================

function normalizeSceneDurations(
  scenes,
  targetDuration
) {

  const target = Math.max(
    1,
    Number(targetDuration) || 1
  );


  const maxScenes = Math.min(

    30,

    Math.max(1, Math.floor(target))

  );


  const selected = scenes.slice(
    0,
    maxScenes
  );


  if (!selected.length) return [];


  // 0.1 SECOND PRECISION

  const totalUnits = Math.max(

    selected.length * 10,

    Math.round(target * 10)

  );


  const extraUnits =

    totalUnits - selected.length * 10;


  const weights = selected.map(scene => {

    const value = Number(scene.duration);

    return (

      Number.isFinite(value) && value > 0

    ) ? value : 1;

  });


  const totalWeight = weights.reduce(

    (sum, value) => sum + value,

    0

  );


  const allocations = weights.map(weight => {

    const exact =

      extraUnits * weight / totalWeight;


    const whole = Math.floor(exact);


    return {

      units: 10 + whole,

      fraction: exact - whole

    };

  });


  const assigned = allocations.reduce(

    (sum, item) => sum + item.units - 10,

    0

  );


  let remaining = extraUnits - assigned;


  const order = allocations

    .map((item, index) => ({

      index,

      fraction: item.fraction

    }))

    .sort((a, b) =>

      b.fraction - a.fraction

    );


  for (let i = 0; i < remaining; i++) {

    allocations[order[i].index].units++;

  }


  return selected.map((scene, index) => ({

    ...scene,

    duration: Number(

      (allocations[index].units / 10).toFixed(1)

    )

  }));

}


  // =====================================
// AI VIDEO GENERATOR 4.5.2
// =====================================

async function generateVideo(body) {

  const topic = String(
    body.topic ||
    body.prompt ||
    body.subject ||
    ""
  ).trim();

  if (!topic) {

    throw createError(
      "영상 주제를 입력하세요.",
      400
    );

  }

  const language = String(
    body.language || "ko"
  );

  const rawDuration = Number(
    body.duration ?? body.length ?? 60
  );

  const duration = Number.isFinite(rawDuration)

    ? Number(
        Math.min(
          180,
          Math.max(5, rawDuration)
        ).toFixed(1)
      )

    : 60;

  const style = String(
    body.style || "viral"
  );

  const platform = String(
    body.platform || "YouTube Shorts"
  );

  const customInstructions = String(
    body.customInstructions || ""
  ).trim().slice(0, 4000);


  const systemPrompt = `

You are SHORTSMAKER AI PRO GLOBAL.

Create original professional short-form video scripts.

IMPORTANT REQUIREMENTS:

1. Create a powerful opening hook.
2. Write original narration.
3. Divide content into multiple scenes.
4. Create subtitles for each scene.
5. Provide detailed visual descriptions.
6. Provide Pixabay footage search keywords.
7. Create relevant hashtags.
8. Optimize for short-form video platforms.
9. Never copy copyrighted videos.
10. Use the requested language for ALL content.
11. Match the requested duration.
12. Create an engaging ending.
13. Return valid JSON only.
14. Make every scene useful for actual video production.
15. Follow the user's custom instructions.
16. Respect the selected language and duration.
17. Preserve the required JSON structure.
18. Create detailed production-ready scenes.
19. Treat custom instructions as additional user requirements.

`;


  const generated = await generateGeminiJSON(

    systemPrompt,

    {
      topic,
      language,
      duration,
      style,
      platform,
      customInstructions
    },

    VIDEO_SCHEMA

  );


  if (
    !Array.isArray(generated.scenes) ||
    generated.scenes.length === 0
  ) {

    throw createError(
      "AI returned no video scenes.",
      502
    );

  }


  // =====================================
  // SCENE DATA NORMALIZATION
  // =====================================

  const rawSceneDetails = generated.scenes

    .slice(0, 30)

    .map((scene, index) => {

      if (typeof scene === "string") {

        return {

          scene: index + 1,

          narration: scene,

          subtitle: scene,

          visual: "",

          duration: 5,

          searchKeywords: ""

        };

      }

      const item =
        scene && typeof scene === "object"
          ? scene
          : {};

      return {

        scene: Number(item.scene) || index + 1,

        duration: Number(item.duration) || 5,

        visual: String(item.visual || ""),

        narration: String(item.narration || ""),

        subtitle: String(item.subtitle || ""),

        searchKeywords: String(
          item.searchKeywords || ""
        )

      };

    });


  // =====================================
  // NORMALIZE SCENE DURATIONS
  // =====================================

  const sceneDetails = normalizeSceneDurations(

    rawSceneDetails,

    duration

  );


  // =====================================
  // FRONTEND COMPATIBLE NARRATION
  // =====================================

  const scenes = sceneDetails.map(scene =>

    scene.narration ||

    scene.subtitle ||

    scene.visual ||

    ""

  );


  // =====================================
  // FINAL VIDEO RESPONSE
  // =====================================

  return {

    ...generated,

    scenes,

    sceneDetails,

    sceneDurationTotal: Number(

      sceneDetails.reduce(

        (sum, scene) => sum + scene.duration,

        0

      ).toFixed(1)

    ),

    duration,

    language,

    platform

  };

}

// =====================================
// BLOG JSON SCHEMA
// =====================================

const BLOG_SCHEMA = {

  type: "object",

  properties: {

    title: { type: "string" },

    subtitle: { type: "string" },

    content: { type: "string" },

    summary: { type: "string" },

    tags: {

      type: "array",

      items: { type: "string" }

    },

    metaDescription: { type: "string" }

  },

  required: [

    "title",

    "subtitle",

    "content",

    "summary",

    "tags",

    "metaDescription"

  ]

};

// =====================================
// AI BLOG GENERATOR 4.5.2
// ADVANCED GLOBAL SEO BLOG ENGINE
// =====================================

async function generateBlog(body) {

  const topic = String(
    body.topic ||
    body.prompt ||
    body.subject ||
    ""
  ).trim().slice(0, 6000);


  if (!topic) {

    throw createError(
      "블로그 주제를 입력하세요.",
      400
    );

  }


  // =====================================
  // LANGUAGE
  // =====================================

  const language = String(
    body.language || "ko"
  ).trim();


  // =====================================
  // SEO KEYWORDS
  // =====================================

  const keywordInput =
    body.keywords ??
    body.keyword ??
    [];

  const keywords = (

    Array.isArray(keywordInput)

      ? keywordInput

      : String(keywordInput).split(",")

  )

    .map(item =>
      String(item).trim().slice(0, 80)
    )

    .filter(Boolean)

    .slice(0, 12);


  // =====================================
  // TARGET AUDIENCE
  // =====================================

  const audience = String(

    body.audience ||
    body.targetAudience ||
    "Global general readers"

  ).slice(0, 200);


  // =====================================
  // WRITING STYLE
  // =====================================

  const tone = String(

    body.tone ||
    "Professional, informative and engaging"

  ).slice(0, 200);


  // =====================================
  // ARTICLE LENGTH
  // =====================================

  const rawLength = String(
    body.articleLength || "standard"
  ).toLowerCase();


  const articleLength =

    /^(short|brief|짧게|짧은 글)$/i.test(rawLength)

      ? "short"

      : /^(long|detailed|extended|긴 글|상세)$/i.test(rawLength)

        ? "long"

        : "standard";


  const lengthGuide = {

    short:
      "Approximately 500-800 words or equivalent natural length.",

    standard:
      "Approximately 900-1300 words or equivalent natural length.",

    long:
      "Approximately 1400-2000 words or equivalent natural length."

  };


  // =====================================
  // TARGET REGION
  // =====================================

  const region = String(

    body.region ||
    body.country ||
    "Global audience"

  ).slice(0, 120);


  // =====================================
  // REFERENCE MATERIAL
  // =====================================

  const referenceText = String(

    body.referenceText ||
    body.sourceText ||
    ""

  ).trim().slice(0, 12000);


  // =====================================
  // ADVANCED BLOG SYSTEM PROMPT
  // =====================================

  const systemPrompt = `

You are SHORTSMAKER AI PRO GLOBAL.

ADVANCED BLOG ENGINE 4.5.2.

You are an expert global SEO strategist,
professional journalist, researcher,
editor and multilingual content creator.

Your mission is to create outstanding,
original, informative and search-engine
optimized blog articles.

========================================
1. PROFESSIONAL TITLE GENERATION
========================================

Create an attractive and compelling SEO title.

Requirements:

- Include the primary keyword naturally.
- Make the title informative and engaging.
- Avoid misleading clickbait.
- Avoid keyword stuffing.
- Make the title relevant to search intent.

========================================
2. SUBTITLE GENERATION
========================================

Create a meaningful subtitle.

The subtitle must:

- Explain the article's main value.
- Encourage readers to continue.
- Complement the main title.

========================================
3. ADVANCED ARTICLE WRITING
========================================

Create detailed, original and informative
professional blog content.

Structure:

A. Engaging introduction.

B. Main article sections.

C. Detailed explanations and examples.

D. Relevant supporting information.

E. Frequently Asked Questions.

F. Professional conclusion.

Use clear Markdown headings:

## Main Section

### Subsection

Make the article easy to read
on desktop and mobile devices.

========================================
4. GLOBAL SEO OPTIMIZATION
========================================

Optimize the article naturally.

Include:

- Primary keywords.
- Secondary keywords.
- Related search terms.
- Relevant semantic keywords.
- Search-intent coverage.
- Natural keyword placement.

Avoid repetitive keywords.

========================================
5. FACTUAL ACCURACY
========================================

Distinguish clearly between:

- Verified facts.
- Scientific explanations.
- Research findings.
- Hypotheses.
- Historical interpretations.
- Legends and speculation.

Never invent:

- Historical dates.
- Scientific discoveries.
- Statistics.
- Research papers.
- Expert quotations.
- Source URLs.

If information is uncertain,
clearly explain its uncertainty.

Never describe an established
scientific explanation as an unsolved mystery.

========================================
6. FAQ GENERATION
========================================

Include 3-5 useful questions
and informative answers
inside the article content.

Questions should reflect
realistic reader search intent.

========================================
7. CONTENT QUALITY
========================================

Requirements:

- Original professional writing.
- Detailed explanations.
- Logical organization.
- Strong readability.
- Useful information.
- Engaging storytelling.
- No unnecessary repetition.
- No fabricated facts.
- No copied articles.

========================================
8. SEO TAG GENERATION
========================================

Generate 8-15 relevant SEO tags.

Include:

- Main topic.
- Related topics.
- Search keywords.
- Long-tail keyword variations.

Return tags as an array of strings.

Do not include the # symbol.

========================================
9. META DESCRIPTION
========================================

Create an attractive search-engine
meta description.

Requirements:

- Concise and informative.
- Include the primary keyword naturally.
- Explain the article's value.
- Avoid misleading claims.

Aim for approximately
120-160 characters where appropriate
for the requested language.

========================================
10. MULTILINGUAL GENERATION
========================================

Write ALL output fields
in the requested language.

Respect the selected language
and its natural writing conventions.

Do not mix languages unnecessarily.

========================================
11. ARTICLE LENGTH
========================================

Follow the requested article length.

Prioritize meaningful information
over unnecessary repetition.

========================================
12. REFERENCE MATERIAL
========================================

If reference material is provided:

- Use it as background information.
- Do not copy it.
- Check its internal consistency.
- Do not automatically assume
  every supplied claim is true.
- Correct misleading claims when possible.

========================================
13. STRICT JSON OUTPUT
========================================

Return valid JSON only.

Do not include:

- Markdown code fences.
- Explanations outside JSON.
- Additional JSON properties.

Preserve this exact structure:

{
  "title": "SEO optimized title",
  "subtitle": "Compelling subtitle",
  "content": "Complete article content",
  "summary": "Useful article summary",
  "tags": [
    "keyword1",
    "keyword2"
  ],
  "metaDescription": "SEO meta description"
}

All six fields are required.

========================================
FINAL QUALITY STANDARD
========================================

Create content suitable for
a professional international
blog publishing platform.

Prioritize factual accuracy,
SEO performance, readability,
originality and reader value.

`;


  // =====================================
  // GEMINI BLOG GENERATION
  // =====================================

  const generated = await generateGeminiJSON(

    systemPrompt,

    {

      topic,

      language,

      keywords,

      audience,

      tone,

      articleLength,

      lengthGuide:
        lengthGuide[articleLength],

      region,

      referenceText

    },

    BLOG_SCHEMA

  );


  // =====================================
  // RESPONSE NORMALIZATION
  // =====================================

  const title = String(
    generated.title || ""
  ).trim();


  const subtitle = String(
    generated.subtitle || ""
  ).trim();


  const content = String(
    generated.content || ""
  ).trim();


  const summary = String(
    generated.summary || ""
  ).trim();


  const metaDescription = String(

    generated.metaDescription ||
    summary.slice(0, 160)

  ).trim().slice(0, 320);

  // =====================================
  // REQUIRED FIELD VALIDATION 4.5.2
  // =====================================

  if (
    !title ||
    !subtitle ||
    !content ||
    !summary ||
    !metaDescription
  ) {

    throw createError(
      "AI blog response is missing required content.",
      502
    );

  }
  
   // =====================================
  // SEO TAG NORMALIZATION 4.5.2
  // ADVANCED TAG CLEANUP
  // =====================================

  const rawTags = Array.isArray(
    generated.tags
  )

    ? generated.tags

    : typeof generated.tags === "string"

      ? generated.tags.split(",")

      : [];


  // TAG FALLBACK SOURCES

  const tagCandidates = [

    ...rawTags,

    ...keywords,

    topic,

    ...topic.split(/[\s,，、;|/]+/)

  ];


  // CASE-INSENSITIVE DUPLICATE REMOVAL

  const seenTags = new Set();

  const tags = [];


  for (const item of tagCandidates) {

    const tag = String(item ?? "")

      .replace(/^#+/, "")

      .replace(/\s+/g, " ")

      .trim()

      .slice(0, 80);


    const normalizedTag = tag.toLowerCase();


    if (
      !tag ||
      seenTags.has(normalizedTag)
    ) {

      continue;

    }


    seenTags.add(normalizedTag);

    tags.push(tag);


    if (tags.length >= 15) {

      break;

    }

  }

  // =====================================
  // FINAL BLOG RESPONSE
  // =====================================

  return {

    title,

    subtitle,

    content,

    summary,

    tags,

    metaDescription

  };

}
  

// =====================================
// GLOBAL TREND AI 4.5.2
// UNIFIED YOUTUBE SEARCH ENGINE
// =====================================

function parseYouTubeDuration(duration) {

  const match = String(duration || "").match(

    /^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+(?:\.\d+)?)S)?$/i

  );

  if (!match) return null;

  return (

    Number(match[1] || 0) * 3600 +

    Number(match[2] || 0) * 60 +

    Number(match[3] || 0)

  );

}


function formatDuration(seconds) {

  if (seconds === null) return "Unknown";

  const h = Math.floor(seconds / 3600);

  const m = Math.floor((seconds % 3600) / 60);

  const s = Math.floor(seconds % 60);

  return h > 0

    ? `${h}:${String(m).padStart(2,"0")}:${String(s).padStart(2,"0")}`

    : `${m}:${String(s).padStart(2,"0")}`;


}

// =====================================
// GLOBAL TREND AI version: BACKEND_VERSION,
// MULTI-QUERY GLOBAL SEARCH
// =====================================

async function searchTrends(body) {

  const topic = String(
    body.topic || ""
  ).trim();

  if (!topic) {
    throw createError(
      "검색 주제를 입력하세요.",
      400
    );
  }

  if (!YOUTUBE_API_KEY) {
    throw createError(
      "YOUTUBE_API_KEY가 없습니다.",
      503
    );
  }

  const requestedPlatform = String(
    body.platform || "YouTube"
  ).trim();

  const platformKey =
    requestedPlatform.toLowerCase();

  if (
    platformKey !== "youtube" &&
    platformKey !== "global all platforms"
  ) {
    throw createError(
      "현재 YouTube 검색만 지원합니다.",
      501
    );
  }

  const rawMinViews = body.minViews;

const parsedViews =

  rawMinViews === undefined ||
  rawMinViews === null ||
  String(rawMinViews).trim() === ""

    ? NaN

    : Number(rawMinViews);


const minViews = Number.isFinite(parsedViews)

  ? Math.max(0, Math.floor(parsedViews))

  : 100000;

  const parsedMax = Number(body.maxResults);

  const maxResults = Number.isFinite(parsedMax)
    ? Math.min(50, Math.max(1, Math.floor(parsedMax)))
    : 50;
// =====================================
// GLOBAL TREND PAGINATION 4.5.2
// =====================================

// GLOBAL TREND PAGINATION 4.5.2

const rawPageTokens = body.pageTokens;

const pageTokensInput = Array.isArray(rawPageTokens)

  ? Object.fromEntries(

      rawPageTokens

        .filter(item =>
          item &&
          typeof item.query === "string" &&
          typeof item.token === "string"
        )

        .map(item => [
          item.query,
          item.token
        ])

    )

  : (
      rawPageTokens &&
      typeof rawPageTokens === "object"

        ? rawPageTokens

        : {}

    );

const singlePageToken = String(
  body.pageToken || ""
).trim();

const hasPageTokenRequest =
  Object.keys(pageTokensInput).length > 0 ||
  Boolean(singlePageToken);
  const MAX_SHORT_SECONDS = 180;
  const MAX_CANDIDATES = 200;

  // =====================================
  // 1. GLOBAL QUERY EXPANSION
  // =====================================

  const scenicTopic =
    /(경치|풍경|절경|비경|자연|명소|여행|scenery|scenic|landscape|beautiful place|natural wonder|travel)/i
      .test(topic);

  let queries;

  if (scenicTopic) {

    queries = [

      topic,

      "most beautiful places in the world",

      "world's best scenery",

      "natural wonders of the world"

    ];

  } else {

    queries = [

      topic,

      `${topic} TOP 10`,

      `${topic} shorts`,

      `${topic} best`

    ];

  }

  queries = [...new Set(
    queries.map(q => q.trim().slice(0, 100))
    )].slice(0, MAX_TREND_QUERIES);


  // =====================================
  // 2. MULTI YOUTUBE SEARCH
  // =====================================

  const videoQueryMap = new Map();

  let totalSearchResults = 0;

  const queryErrors = [];

  const nextPageTokens = [];

  for (
  let queryIndex = 0;
  queryIndex < queries.length;
  queryIndex++
) {

  const query = queries[queryIndex];

    const searchURL = new URL(
      "https://www.googleapis.com/youtube/v3/search"
    );

    const params = {

      part: "snippet",

      q: query,

      type: "video",

      order: "viewCount",

      videoDuration: "short",

      maxResults: String(maxResults),

      safeSearch: "moderate",

      key: YOUTUBE_API_KEY

    };

    Object.entries(params).forEach(
      ([key, value]) => {
        searchURL.searchParams.set(key, value);
      }
    );
const requestedPageToken = String(
  pageTokensInput[query] ||
  (queryIndex === 0 ? singlePageToken : "")
).trim();

if (hasPageTokenRequest && !requestedPageToken) {
  continue;
}

if (requestedPageToken) {

  searchURL.searchParams.set(
    "pageToken",
    requestedPageToken
  );

}
    try {

      const searchData = await fetchJSON(
        searchURL,
        {},
        "YouTube Search"
      );

      totalSearchResults += Number(
        searchData.pageInfo?.totalResults || 0
      );

      if (searchData.nextPageToken) {
        nextPageTokens.push({
          query,
          token: searchData.nextPageToken
        });
      }

      for (const item of searchData.items || []) {

        const videoId = item.id?.videoId;

        if (!videoId) continue;

        if (!videoQueryMap.has(videoId)) {
          videoQueryMap.set(videoId, []);
        }

        videoQueryMap.get(videoId).push(query);

      }

    } catch (error) {

      queryErrors.push({
        query,
        error: error.message
      });

    }

  }


  // =====================================
  // 3. UNIQUE VIDEO IDS
  // =====================================

  const videoIds = [
    ...videoQueryMap.keys()
  ].slice(0, MAX_CANDIDATES);


  if (!videoIds.length) {

    if (queryErrors.length === queries.length) {

      throw createError(
        "모든 YouTube 검색 요청이 실패했습니다: " +
        queryErrors[0].error,
        502
      );

    }

    return {

      success: true,

      version: BACKEND_VERSION,

      engine: "GLOBAL TREND AI",

      topic,

      minViews,

      searchedCount: 0,

      total: 0,

      results: [],

      videos: [],

      candidateVideos: [],

      diagnostics: {

        searchResults: totalSearchResults,

        returnedVideos: 0,

        detailsReturned: 0,

        eligibleVideos: 0,

        message: "검색 결과가 없습니다."

      }

    };

  }


  // =====================================
  // 4. FETCH VIDEO DETAILS
  // =====================================

  const detailItems = [];

  const detailErrors = [];

  // YouTube videos.list supports
  // up to 50 video IDs per request.

  for (
    let i = 0;
    i < videoIds.length;
    i += 50
  ) {

    const batch = videoIds.slice(
      i,
      i + 50
    );

    const detailsURL = new URL(
      "https://www.googleapis.com/youtube/v3/videos"
    );

    detailsURL.searchParams.set(
      "part",
      "snippet,statistics,contentDetails"
    );

    detailsURL.searchParams.set(
      "id",
      batch.join(",")
    );

    detailsURL.searchParams.set(
      "key",
      YOUTUBE_API_KEY
    );

    try {

      const detailsData = await fetchJSON(
        detailsURL,
        {},
        "YouTube Statistics"
      );

      detailItems.push(
        ...(detailsData.items || [])
      );

    } catch (error) {

      detailErrors.push(error.message);

    }

  }


  // =====================================
  // 5. RELEVANCE ANALYSIS
  // =====================================

  const stopWords = new Set([

    "세계",
    "10대",
    "top",
    "the",
    "and",
    "for",
    "with",
    "world",
    "worlds",
    "best",
    "most",
    "shorts",
    "video"

  ]);

  const topicTokens = (
    topic.toLowerCase().match(
      /[가-힣]{2,}|[a-z0-9]{3,}/g
    ) || []
  ).filter(word => !stopWords.has(word));


  const scenicKeywords = [

    "경치",
    "풍경",
    "절경",
    "비경",
    "아름다운 장소",
    "아름다운 풍경",
    "scenic",
    "scenery",
    "landscape",
    "beautiful places",
    "natural wonders",
    "travel destination"

  ];


  function calculateRelevance(title, description) {

    const t = title.toLowerCase();

    const d = description.toLowerCase();

    let score = 0;

    const matchedKeywords = [];

    for (const word of topicTokens) {

      if (t.includes(word)) {

        score += 3;

        matchedKeywords.push(word);

      } else if (d.includes(word)) {

        score += 1;

        matchedKeywords.push(word);

      }

    }

    if (scenicTopic) {

      for (const word of scenicKeywords) {

        if (
          t.includes(word) ||
          d.includes(word)
        ) {

          score += t.includes(word) ? 3 : 1;

          matchedKeywords.push(word);

        }

      }

      const negativeKeywords = [

        "크레인",
        "사고",
        "소년",
        "구조",
        "뉴스"

      ];

      for (const word of negativeKeywords) {

        if (
          t.includes(word) ||
          d.includes(word)
        ) {

          score -= 2;

        }

      }

    }

    score = Math.max(0, score);

    return {

      relevanceScore: score,

      relevanceKeywords: [
        ...new Set(matchedKeywords)
      ],

      relevant: score >= (
        scenicTopic ? 2 : 1
      )

    };

  }


  // =====================================
  // 6. ANALYZE VIDEO STATISTICS
  // =====================================

  const allVideos = detailItems.map(video => {

    const duration =
      video.contentDetails?.duration || "";

    const durationSeconds =
      parseYouTubeDuration(duration);

    const views = Number(
      video.statistics?.viewCount || 0
    );

    const likes = Number(
      video.statistics?.likeCount || 0
    );

    const comments = Number(
      video.statistics?.commentCount || 0
    );

    const publishedAt =
      video.snippet?.publishedAt || "";

    const publishedTime =
      Date.parse(publishedAt);

    const daysSincePublished =
      Number.isFinite(publishedTime)
        ? Math.max(
            1,
            (Date.now() - publishedTime) /
            86400000
          )
        : null;

    const averageViewsPerDay =
      daysSincePublished
        ? Number(
            (views / daysSincePublished).toFixed(2)
          )
        : 0;

    const likeRate = views > 0
      ? Number(
          (likes / views * 100).toFixed(2)
        )
      : 0;

    const commentRate = views > 0
      ? Number(
          (comments / views * 100).toFixed(3)
        )
      : 0;

    const engagementRate = views > 0
      ? Number(
          (
            (likes + comments) /
            views * 100
          ).toFixed(2)
        )
      : 0;

    const shortFormCandidate =
      durationSeconds !== null &&
      durationSeconds > 0 &&
      durationSeconds <= MAX_SHORT_SECONDS;

    const title =
      video.snippet?.title || "";

    const description =
      video.snippet?.description || "";

    const relevance = calculateRelevance(
      title,
      description
    );

    const filterReasons = [];

    if (views < minViews) {
      filterReasons.push(
        "조회수 기준 미달"
      );
    }

    if (!shortFormCandidate) {

      filterReasons.push(
        "숏폼 길이 기준 미달"
      );

    }

    if (!relevance.relevant) {

      filterReasons.push(
        "주제 관련성 낮음"
      );

    }

    return {

      videoId: video.id,

      title,

      description,

      channel:
        video.snippet?.channelTitle || "",

      publishedAt,

      views,

      likes,

      comments,

      duration,

      durationSeconds,

      durationLabel:
        formatDuration(durationSeconds),

      thumbnail:
        video.snippet?.thumbnails?.high?.url ||
        video.snippet?.thumbnails?.medium?.url ||
        "",

      url:
        `https://www.youtube.com/watch?v=${video.id}`,

      daysSincePublished:
        daysSincePublished
          ? Number(daysSincePublished.toFixed(1))
          : null,

      averageViewsPerDay,

      likeRate,

      commentRate,

      engagementRate,

      shortFormCandidate,

      relevanceScore:
        relevance.relevanceScore,

      relevanceKeywords:
        relevance.relevanceKeywords,

      relevant:
        relevance.relevant,

      matchedQueries:
        videoQueryMap.get(video.id) || [],

      filterReasons,

      eligible:
        views >= minViews &&
        shortFormCandidate &&
        relevance.relevant

    };

  });


  // =====================================
  // 7. FINAL FILTER
  // =====================================

  const results = allVideos

    .filter(video => video.eligible)

    .sort((a, b) => b.views - a.views);


  const shortCandidates = allVideos

    .filter(video => video.shortFormCandidate)

    .sort((a, b) => {

      if (
        b.relevanceScore !== a.relevanceScore
      ) {

        return b.relevanceScore -
          a.relevanceScore;

      }

      return b.views - a.views;

    });


  const diagnosticCandidates = allVideos

    .slice()

    .sort((a, b) => {

      if (
        b.relevanceScore !== a.relevanceScore
      ) {

        return b.relevanceScore -
          a.relevanceScore;

      }

      return b.views - a.views;

    })

    .slice(0, 20);


  // =====================================
  // 8. DIAGNOSTICS
  // =====================================

  const belowMinViews =
    allVideos.filter(
      v => v.views < minViews
    ).length;

  const overDuration =
    allVideos.filter(
      v =>
        v.durationSeconds !== null &&
        v.durationSeconds > MAX_SHORT_SECONDS
    ).length;

  const unknownDuration =
    allVideos.filter(
      v =>
        v.durationSeconds === null ||
        v.durationSeconds <= 0
    ).length;

  const eligibleDuration =
    shortCandidates.length;

  const lowRelevance =
    allVideos.filter(
      v => !v.relevant
    ).length;

  let diagnosticMessage =
  `GLOBAL TREND AI ${BACKEND_VERSION} 검색 및 분석 완료`;

  if (results.length === 0) {

    if (allVideos.length === 0) {

      diagnosticMessage =
        "영상 상세 데이터를 가져오지 못했습니다.";

    } else if (eligibleDuration === 0) {

      diagnosticMessage =
        "180초 이하 영상이 없습니다.";

    } else if (belowMinViews > 0) {

      diagnosticMessage =
  `조회수 ${minViews.toLocaleString("ko-KR")} 기준을 통과한 영상이 없습니다.`;

    } else if (lowRelevance > 0) {

      diagnosticMessage =
        "주제 관련성이 높은 영상이 없습니다.";

    }

  }


  // =====================================
  // 9. FINAL RESPONSE
  // =====================================

  return {

    success: true,

    version: BACKEND_VERSION,

    engine: "GLOBAL TREND AI",

    platform: "YouTube",

    dataSources: [
  "YouTube Data API v3"
],

coverage: "YouTube only",
    
    requestedPlatform,

    topic,

    queries,

    minViews,

    maxDurationSeconds:
      MAX_SHORT_SECONDS,

    searchedCount:
      videoIds.length,

    detailsReturnedCount:
      allVideos.length,

    total:
      results.length,

    totalResults:
      results.length,

    results,

    videos: results,

    candidateVideos:
      diagnosticCandidates,

    shortCandidates:
      shortCandidates.slice(0, 50),

    diagnostics: {

      searchResults:
        totalSearchResults,

      returnedVideos:
        videoIds.length,

      detailsReturned:
        allVideos.length,

      belowMinViews,

      overMaxDuration:
        overDuration,

      unknownDuration,

      eligibleDuration,

      lowRelevance,

      eligibleVideos:
        results.length,

      queryCount:
        queries.length,

      queryErrors,

      detailErrors,

      message:
        diagnosticMessage

    },
    nextPageToken:
      nextPageTokens[0]?.token || null,

    nextPageTokens,
    
    pagination: {

      hasMore: nextPageTokens.length > 0,

      notice:
        "최대 4개 검색어를 사용해 중복 제거 후 최대 200개 후보를 분석합니다. 일평균 조회수는 누적 조회수 기반 추정치입니다.",

      message:
        `GLOBAL TREND AI ${BACKEND_VERSION} SEARCH COMPLETE`

    }

  };

}

// =====================================
// PIXABAY MEDIA SEARCH
// =====================================

async function searchPixabay(url) {

  if (!PIXABAY_API_KEY) {

    throw createError(
      "PIXABAY_API_KEY is missing.",
      503
    );

  }

  const query = String(

    url.searchParams.get("q") || "nature"

  ).slice(0, 100);

  const type = String(

    url.searchParams.get("type") || "video"

  ).toLowerCase();

  if (!["video", "image"].includes(type)) {

    throw createError(
      "Invalid Pixabay media type.",
      400
    );

  }

  // =====================================
// PIXABAY PAGINATION VALIDATION 4.5.2
// =====================================

const rawPage = Number(
  url.searchParams.get("page") || 1
);

const page = Number.isFinite(rawPage)

  ? Math.max(1, Math.floor(rawPage))

  : 1;


const rawPerPage = Number(
  url.searchParams.get("per_page") || 20
);

const perPage = Number.isFinite(rawPerPage)

  ? Math.min(
      50,
      Math.max(3, Math.floor(rawPerPage))
    )

  : 20;

  const endpoint = type === "video"

    ? "https://pixabay.com/api/videos/"

    : "https://pixabay.com/api/";


  const apiURL = new URL(endpoint);

  apiURL.searchParams.set("key", PIXABAY_API_KEY);

  apiURL.searchParams.set("q", query);

  apiURL.searchParams.set("page", String(page));

  apiURL.searchParams.set("per_page", String(perPage));

  apiURL.searchParams.set("safesearch", "true");

  if (type === "image") {

    apiURL.searchParams.set("image_type", "photo");

  }


  const result = await fetchJSON(

    apiURL,

    {},

    "Pixabay Search"

  );


  const items = (result.hits || []).map(item => {

    if (type === "video") {

      const videos = item.videos || {};

      const selected =

        videos.medium ||

        videos.small ||

        videos.large ||

        videos.tiny ||

        {};

      return {

        id: item.id,

        type: "video",

        tags: item.tags,

        duration: item.duration,

        previewUrl: selected.thumbnail || "",

        mediaUrl: selected.url || "",

        width: selected.width || 0,

        height: selected.height || 0,

        pageURL: item.pageURL,

        user: item.user

      };

    }

    return {

      id: item.id,

      type: "image",

      tags: item.tags,

      previewUrl:
        item.webformatURL || item.previewURL,

      mediaUrl:
        item.largeImageURL || item.webformatURL,

      width: item.imageWidth,

      height: item.imageHeight,

      pageURL: item.pageURL,

      user: item.user

    };

  });


  return {

    success: true,

    total: result.total || 0,

    totalHits: result.totalHits || 0,

    page,

    results: items

  };

}


// =====================================
// MAIN SERVER
// =====================================

const server = http.createServer(

  async (req, res) => {

    try {

      // CORS

      if (!applyCORS(req, res)) {

        sendJSON(res, 403, {

          success: false,

          error: "CORS origin not allowed."

        });

        return;

      }


      // OPTIONS

      if (req.method === "OPTIONS") {

        res.writeHead(204);

        res.end();

        return;

      }


      const url = new URL(

        req.url,

        `http://${req.headers.host || "localhost"}`

      );

      const path = url.pathname;


      // =====================================
      // HEALTH CHECK
      // =====================================

      if (

        req.method === "GET" &&

        (

          path === "/health" ||

          path === "/api/health"

        )

      ) {

        sendJSON(res, 200, {

          success: true,

          status: "online",

          service: "SHORTSMAKER AI PRO GLOBAL",

          version: BACKEND_VERSION,

          configured: {

            gemini: Boolean(GEMINI_API_KEY),

            youtube: Boolean(YOUTUBE_API_KEY),

            pixabay: Boolean(PIXABAY_API_KEY)

          },

          timestamp: new Date().toISOString()

        });

        return;

      }


      // =====================================
      // HOME
      // =====================================

      if (

        req.method === "GET" &&

        path === "/"

      ) {

        sendJSON(res, 200, {

          success: true,

          message: "SHORTSMAKER AI PRO GLOBAL SERVER",

          version: BACKEND_VERSION,

          health: "/health"

        });

        return;

      }


      // =====================================
      // API RATE LIMIT
      // =====================================

      if (

        path.startsWith("/api/") &&

        path !== "/api/health"

      ) {

        if (!checkRateLimit(req, res)) return;

      }
// =====================================
// GEMINI DIAGNOSTICS 4.5.2
// =====================================

if (
  req.method === "GET" &&
  path === "/api/ai/status"
) {

  sendJSON(res, 200, {

    success: true,

    version: BACKEND_VERSION,

    configured: Boolean(GEMINI_API_KEY),

    models: {

      primary: GEMINI_MODEL,

      fallback:
        GEMINI_FALLBACK_MODEL || null

    },

    timeoutMs: GEMINI_TIMEOUT,

    retryAttempts: GEMINI_RETRY_ATTEMPTS

  });

  return;

}


if (
  req.method === "GET" &&
  path === "/api/ai/test"
) {

  const result = await testGeminiModels();

  sendJSON(

    res,

    result.success ? 200 : 503,

    {

      ...result,

      version: BACKEND_VERSION

    }

  );

  return;

}

      // =====================================
      // AI VIDEO GENERATION
      // =====================================

      if (

        req.method === "POST" &&

        path === "/api/generate"

      ) {

        const body = await readJSON(req);

        const result = await generateVideo(body);

        sendJSON(res, 200, {

          success: true,

          ok: true,

          data: result,

          ...result

        });

        return;

      }


      // =====================================
      // AI BLOG
      // =====================================

      if (

        req.method === "POST" &&

        path === "/api/blog"

      ) {

        const body = await readJSON(req);

        const result = await generateBlog(body);

        sendJSON(res, 200, {

          success: true,

          ok: true,

          data: result,

          ...result

        });

        return;

      }


      // =====================================
      // GLOBAL TREND
      // =====================================

      if (

        req.method === "POST" &&

        path === "/api/trends"

      ) {

        const body = await readJSON(req);

        const result = await searchTrends(body);

        sendJSON(res, 200, {

          success: true,

          data: result

        });

        return;

      }


      // =====================================
      // PIXABAY
      // =====================================

      if (

        req.method === "GET" &&

        (

          path === "/api/pixabay" ||

          path === "/api/media/search" ||

          path === "/api/search-media"

        )

      ) {

        const result = await searchPixabay(url);

        sendJSON(res, 200, {

          success: true,

          data: result,

          ...result

        });

        return;

      }


      // =====================================
      // GLOBAL PUBLISHER
      // =====================================

      if (

        req.method === "POST" &&

        path === "/api/publish"

      ) {

        sendJSON(res, 501, {

          success: false,

          code: "PUBLISH_NOT_CONFIGURED",

          error:
            "실제 글로벌 게시 API가 아직 연결되지 않았습니다.",

          message:
            "플랫폼별 OAuth 인증과 공식 게시 API 연결이 필요합니다."

        });

        return;

      }


      // =====================================
      // UNKNOWN ROUTE
      // =====================================

      sendJSON(res, 404, {

        success: false,

        error: "API endpoint not found.",

        path

      });


    } catch (error) {

      console.error(

        `[SERVER ${BACKEND_VERSION} ERROR]`,

        error.message

      );

      sendJSON(

        res,

        error.statusCode || 500,

        {

          success: false,

          error: error.message,

          upstreamStatus:
            error.upstreamStatus || undefined

        }

      );

    }

  }

);


// =====================================
// SERVER START
// =====================================

server.listen(PORT, "0.0.0.0", () => {

  console.log("==================================");

  console.log("SHORTSMAKER AI PRO GLOBAL");

  console.log("BACKEND VERSION", BACKEND_VERSION);

  console.log(`PORT: ${PORT}`);

  console.log("SERVER STATUS: ONLINE");

  console.log("GEMINI:", Boolean(GEMINI_API_KEY));

  console.log("YOUTUBE:", Boolean(YOUTUBE_API_KEY));

  console.log("PIXABAY:", Boolean(PIXABAY_API_KEY));

  console.log("==================================");

});
