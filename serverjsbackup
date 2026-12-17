/**
 * SHORTSMAKER AI PRO GLOBAL
 * Backend Server 4.0
 * Node.js / Railway
 */

const http = require("node:http");
const { URL } = require("node:url");

const PORT = Number(process.env.PORT || 3000);

const GEMINI_API_KEY = process.env.GEMINI_API_KEY;
const PIXABAY_API_KEY = process.env.PIXABAY_API_KEY;
const YOUTUBE_API_KEY = process.env.YOUTUBE_API_KEY;

const GEMINI_MODEL =
  process.env.GEMINI_MODEL || "gemini-3.8-flash";

const MAX_BODY_SIZE = 2 * 1024 * 1024;

// 허용할 프런트엔드 주소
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

  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store"
  });

  res.end(JSON.stringify(data));

}


// =====================================
// CORS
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
// REQUEST BODY
// =====================================

function readJSON(req) {

  return new Promise((resolve, reject) => {

    let body = "";
    let size = 0;

    req.on("data", chunk => {

      size += chunk.length;

      if (size > MAX_BODY_SIZE) {

        const error = new Error(
          "Request body too large"
        );

        error.statusCode = 413;

        reject(error);

        req.pause();

        return;

      }

      body += chunk.toString("utf8");

    });

    req.on("end", () => {

      if (!body) {

        resolve({});

        return;

      }

      try {

        resolve(JSON.parse(body));

      } catch {

        const error = new Error(
          "Invalid JSON request"
        );

        error.statusCode = 400;

        reject(error);

      }

    });

    req.on("error", reject);

  });

}


// =====================================
// GEMINI AI ENGINE
// =====================================

async function openAIJson(systemPrompt, userData) {

  if (!GEMINI_API_KEY) {
    const error = new Error(
      "GEMINI_API_KEY is missing in Railway Variables."
    );
    error.statusCode = 503;
    throw error;
  }

  const response = await fetch(
    "https://generativelanguage.googleapis.com/v1beta/interactions",
    {
      method: "POST",

      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": GEMINI_API_KEY
      },

      body: JSON.stringify({

        model: GEMINI_MODEL,

        input:
          systemPrompt +
          "\n\nUSER DATA:\n" +
          JSON.stringify(userData),

        response_format: {
          type: "text",
          mime_type: "application/json"
        }

      })
    }
  );

  const result = await response.json();

  if (!response.ok) {
    const error = new Error(
      result.error?.message ||
      "Gemini API request failed."
    );

    error.statusCode = response.status;
    throw error;
  }

  const content = (result.steps || [])
    .filter(step => step.type === "model_output")
    .flatMap(step => step.content || [])
    .filter(part => part.type === "text")
    .map(part => part.text || "")
    .join("")
    .trim();

  if (!content) {
    throw new Error(
      "Gemini returned an empty response."
    );
  }

  try {

    const cleaned = content
      .replace(/^```(?:json)?\s*/i, "")
      .replace(/\s*```$/, "")
      .trim();

    return JSON.parse(cleaned);

  } catch (error) {

    throw new Error(
      "Gemini returned invalid JSON."
    );

  }
}


// =====================================
// AI SHORT VIDEO GENERATOR
// SHORTSMAKER AI PRO GLOBAL 4.0
// =====================================

async function generateVideo(body) {

  const topic = String(
    body.topic ||
    body.prompt ||
    body.subject ||
    ""
  ).trim();

  if (!topic) {
    const error = new Error(
      "Please enter a video topic."
    );

    error.statusCode = 400;
    throw error;
  }

  const language = body.language || "ko";

  // 프런트엔드 length와 서버 duration 모두 지원
  const rawDuration = Number(
    body.duration ?? body.length ?? 60
  );

  const duration = Number.isFinite(rawDuration)
    ? Math.min(180, Math.max(5, rawDuration))
    : 60;

  const platform =
    body.platform || "YouTube Shorts";

  const style =
    body.style || "Professional";

  const systemPrompt = `

You are SHORTSMAKER AI PRO GLOBAL.

Create original professional short-form video scripts.

Requirements:

1. Create engaging opening hooks.
2. Create original narration.
3. Divide the video into scenes.
4. Create subtitles for every scene.
5. Provide visual descriptions.
6. Provide footage search keywords.
7. Create hashtags.
8. Optimize for short-form platforms.
9. Never copy existing copyrighted videos.
10. Respond in the requested language.
11. Match the requested video duration.
12. Create a strong ending.

Return valid JSON:

{
  "title": "",
  "hook": "",
  "description": "",
  "narration": "",
  "scenes": [
    {
      "scene": 1,
      "duration": 10,
      "visual": "",
      "narration": "",
      "subtitle": "",
      "searchKeywords": ""
    }
  ],
  "captions": [],
  "hashtags": [],
  "language": "",
  "platform": ""
}

`;

  const generated = await openAIJson(
    systemPrompt,
    {
      topic,
      language,
      duration,
      platform,
      style
    }
  );

  // Gemini 장면 데이터 확인
  const sceneDetails = Array.isArray(generated.scenes)
    ? generated.scenes
    : [];

  if (!sceneDetails.length) {
    throw new Error(
      "AI returned no video scenes."
    );
  }

  // 프런트엔드가 사용하는 문자열 형식으로 변환
  const scenes = sceneDetails.map(
    (scene, index) => {

      if (typeof scene === "string") {
        return scene;
      }

      if (!scene || typeof scene !== "object") {
        return `장면 ${index + 1}`;
      }

      return [

        scene.subtitle
          ? "자막: " + scene.subtitle
          : "",

        scene.narration
          ? "내레이션: " + scene.narration
          : "",

        scene.visual
          ? "화면: " + scene.visual
          : ""

      ].filter(Boolean).join("\n")
        || `장면 ${index + 1}`;

    }
  );

  // 기존 상세 정보도 보존
  return {

    ...generated,

    scenes,

    sceneDetails,

    duration,

    language,

    platform

  };

}


// =====================================
// AI BLOG GENERATOR
// =====================================

async function generateBlog(body) {

  const topic = String(
    body.topic ||
    body.prompt ||
    ""
  ).trim();

  if (!topic) {

    const error = new Error(
      "Please enter a blog topic."
    );

    error.statusCode = 400;

    throw error;

  }

  const language =
    body.language || "ko";

  const systemPrompt = `

You are SHORTSMAKER AI PRO GLOBAL BLOG ENGINE.

Create original professional SEO-friendly blog content.

Return valid JSON:

{
  "title": "",
  "subtitle": "",
  "content": "",
  "summary": "",
  "tags": [],
  "metaDescription": ""
}

Write in the requested language.

`;

  return await openAIJson(
    systemPrompt,
    {
      topic,
      language
    }
  );

}

// ==========================================
// GLOBAL TREND AI ENGINE 4.0
// UNIFIED YOUTUBE SHORTS SEARCH
// ==========================================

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

  if (seconds === null || seconds === undefined) {
    return "Unknown";
  }

  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = Math.floor(seconds % 60);

  return h > 0
    ? `${h}:${String(m).padStart(2,"0")}:${String(s).padStart(2,"0")}`
    : `${m}:${String(s).padStart(2,"0")}`;

}


async function searchTrends(body) {

  const topic = String(body.topic || "").trim();

  if (!topic) {

    const error = new Error("검색 주제를 입력하세요.");
    error.statusCode = 400;
    throw error;

  }

  if (!YOUTUBE_API_KEY) {

    const error = new Error(
      "YOUTUBE_API_KEY가 Railway Variables에 없습니다."
    );

    error.statusCode = 503;
    throw error;

  }

  const requestedPlatform = String(
    body.platform || "YouTube"
  ).trim();

  const platformKey = requestedPlatform.toLowerCase();

  if (
    platformKey !== "youtube" &&
    platformKey !== "global all platforms"
  ) {

    const error = new Error(
      `${requestedPlatform} 검색은 아직 공식 API 연동이 필요합니다. 현재 YouTube 검색을 지원합니다.`
    );

    error.statusCode = 501;
    throw error;

  }

  const parsedMinViews = Number(body.minViews);

  const minViews = Number.isFinite(parsedMinViews)
    ? Math.max(0, parsedMinViews)
    : 100000;

  const parsedMaxResults = Number(body.maxResults);

  const maxResults = Number.isFinite(parsedMaxResults)
    ? Math.min(50, Math.max(1, Math.floor(parsedMaxResults)))
    : 50;

  const MAX_SHORT_SECONDS = 180;


  // =====================================
  // API FETCH HELPER
  // =====================================

  async function fetchYouTubeJSON(url, label) {

    const controller = new AbortController();

    const timer = setTimeout(
      () => controller.abort(),
      20000
    );

    try {

      const response = await fetch(url, {
        signal: controller.signal
      });

      const data = await response.json();

      if (!response.ok) {

        const error = new Error(
          data.error?.message || `${label} 실패`
        );

        error.statusCode = 502;

        throw error;

      }

      return data;

    } catch (error) {

      if (error.name === "AbortError") {

        const timeoutError = new Error(
          `${label}: YouTube 서버 응답 시간 초과`
        );

        timeoutError.statusCode = 504;

        throw timeoutError;

      }

      throw error;

    } finally {

      clearTimeout(timer);

    }

  }


  // =====================================
  // 1. YOUTUBE SEARCH
  // =====================================

  const searchURL = new URL(
    "https://www.googleapis.com/youtube/v3/search"
  );

  const searchParams = {

    part: "snippet",

    q: topic,

    type: "video",

    order: "viewCount",

    videoDuration: "short",

    maxResults: String(maxResults),

    safeSearch: "moderate",

    key: YOUTUBE_API_KEY

  };

  Object.entries(searchParams).forEach(
    ([key, value]) => {
      searchURL.searchParams.set(key, value);
    }
  );

  const searchData = await fetchYouTubeJSON(
    searchURL,
    "YouTube 영상 검색"
  );


  // =====================================
  // 2. VIDEO ID COLLECTION
  // =====================================

  const videoIds = (searchData.items || [])
    .map(item => item.id?.videoId)
    .filter(Boolean);

  if (!videoIds.length) {

    return {

      success: true,

      topic,

      platform: "YouTube",

      requestedPlatform,

      minViews,

      total: 0,

      totalResults: 0,

      searchedCount: 0,

      results: [],

      videos: [],

      message: "검색 결과가 없습니다."

    };

  }


  // =====================================
  // 3. VIDEO STATISTICS
  // =====================================

  const detailsURL = new URL(
    "https://www.googleapis.com/youtube/v3/videos"
  );

  detailsURL.searchParams.set(
    "part",
    "snippet,statistics,contentDetails"
  );

  detailsURL.searchParams.set(
    "id",
    videoIds.join(",")
  );

  detailsURL.searchParams.set(
    "key",
    YOUTUBE_API_KEY
  );

  const detailsData = await fetchYouTubeJSON(
    detailsURL,
    "YouTube 영상 통계 검색"
  );


  // =====================================
  // 4. DATA NORMALIZATION
  // =====================================

  const allVideos = (detailsData.items || [])
    .map(video => {

      const duration = video.contentDetails?.duration || "";

      const durationSeconds = parseYouTubeDuration(
        duration
      );

      const views = Number(
        video.statistics?.viewCount || 0
      );

      const likes = Number(
        video.statistics?.likeCount || 0
      );

      const comments = Number(
        video.statistics?.commentCount || 0
      );

      return {

        videoId: video.id,

        title: video.snippet?.title || "",

        description:
          video.snippet?.description || "",

        channel:
          video.snippet?.channelTitle || "",

        publishedAt:
          video.snippet?.publishedAt || "",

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

        shortFormCandidate:
          durationSeconds !== null &&
          durationSeconds > 0 &&
          durationSeconds <= MAX_SHORT_SECONDS,

        shortFormNote:
          "180초 이하 후보이며 세로형 또는 정사각형 여부는 별도 확인이 필요합니다."

      };

    });


  // =====================================
  // 5. VIEW + DURATION FILTER
  // =====================================

  const results = allVideos

    .filter(video => {

      return (
        video.views >= minViews &&
        video.shortFormCandidate
      );

    })

    .sort((a, b) => b.views - a.views);


  // =====================================
  // 6. FINAL RESPONSE
  // =====================================

  return {

    success: true,

    version: "4.0",

    engine: "GLOBAL TREND AI",

    platform: "YouTube",

    requestedPlatform,

    topic,

    minViews,

    maxDurationSeconds: MAX_SHORT_SECONDS,

    searchedCount: videoIds.length,

    total: results.length,

    totalResults: results.length,

    results,

    videos: results,

    notice:
      platformKey === "global all platforms"
        ? "현재 전체 플랫폼 선택은 YouTube 검색으로 처리됩니다. 다른 플랫폼은 별도 API 연동이 필요합니다."
        : "YouTube 검색 결과입니다. 숏폼 후보는 180초 이하 기준이며 공식 Shorts 판정과는 다릅니다.",

    message: "GLOBAL TREND AI 검색 완료"

  };

}      
 

// =====================================
// PIXABAY MEDIA SEARCH
// =====================================

async function searchPixabay(url) {

  if (!PIXABAY_API_KEY) {

    const error = new Error(
      "PIXABAY_API_KEY is missing in Railway Variables."
    );

    error.statusCode = 503;

    throw error;

  }

  const query =
    url.searchParams.get("q") || "nature";

  const type =
    url.searchParams.get("type") || "video";

  const page = Math.max(
    1,
    Number(url.searchParams.get("page") || 1)
  );

  const perPage = Math.min(
    50,
    Math.max(
      3,
      Number(url.searchParams.get("per_page") || 20)
    )
  );

  const endpoint =
    type === "video"
      ? "https://pixabay.com/api/videos/"
      : "https://pixabay.com/api/";

  const apiURL = new URL(endpoint);

  apiURL.searchParams.set(
    "key",
    PIXABAY_API_KEY
  );

  apiURL.searchParams.set(
    "q",
    query
  );

  apiURL.searchParams.set(
    "page",
    page
  );

  apiURL.searchParams.set(
    "per_page",
    perPage
  );

  apiURL.searchParams.set(
    "safesearch",
    "true"
  );

  if (type !== "video") {

    apiURL.searchParams.set(
      "image_type",
      "photo"
    );

  }

  const response = await fetch(apiURL);

  const result = await response.json();

  if (!response.ok) {

    throw new Error(
      result.error || "Pixabay search failed"
    );

  }

  const hits = result.hits || [];

  const items = hits.map(item => {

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

        previewUrl:
          selected.thumbnail || "",

        mediaUrl:
          selected.url || "",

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

    if (!applyCORS(req, res)) {

      sendJSON(res, 403, {

        success: false,

        error: "CORS origin not allowed."

      });

      return;

    }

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

    try {

      // SERVER HEALTH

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

          service:
            "SHORTSMAKER AI PRO GLOBAL",

          version: "4.0",

          timestamp:
            new Date().toISOString()

        });

        return;

      }


      // HOME

      if (
        req.method === "GET" &&
        path === "/"
      ) {

        sendJSON(res, 200, {

          success: true,

          message:
            "SHORTSMAKER AI PRO GLOBAL SERVER",

          version: "4.0",

          health: "/health"

        });

        return;

      }


      // AI VIDEO GENERATION

      if (
        req.method === "POST" &&
        path === "/api/generate"
      ) {

        const body = await readJSON(req);

        const result =
          await generateVideo(body);

        sendJSON(res, 200, {

          success: true,

          ok: true,

          data: result,

          ...result

        });

        return;

      }


      // AI BLOG GENERATION

      if (
        req.method === "POST" &&
        path === "/api/blog"
      ) {

        const body = await readJSON(req);

        const result =
          await generateBlog(body);

        sendJSON(res, 200, {

          success: true,

          ok: true,

          data: result,

          ...result

        });

        return;

      }

// =====================================
// GLOBAL TREND API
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
      // PIXABAY SEARCH

      if (
        req.method === "GET" &&
        (
          path === "/api/pixabay" ||
          path === "/api/media/search" ||
          path === "/api/search-media"
        )
      ) {

        const result =
          await searchPixabay(url);

        sendJSON(res, 200, {

          success: true,

          data: result,

          ...result

        });

        return;

      }


      // UNKNOWN ROUTE

      sendJSON(res, 404, {

        success: false,

        error: "API endpoint not found.",

        path

      });

    } catch (error) {

      console.error(
        "[SERVER ERROR]",
        error.message
      );

      sendJSON(
        res,
        error.statusCode || 500,
        {

          success: false,

          error: error.message

        }
      );

    }

  }
);


// =====================================
// START
// =====================================

server.listen(PORT, "0.0.0.0", () => {

  console.log(
    "=================================="
  );

  console.log(
    "SHORTSMAKER AI PRO GLOBAL"
  );

  console.log(
    "SERVER VERSION 4.0"
  );

  console.log(
    `PORT: ${PORT}`
  );

  console.log(
    "SERVER STATUS: ONLINE"
  );

  console.log(
    "=================================="

  );

});
