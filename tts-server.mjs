import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { extname, join, normalize, resolve } from "node:path";

async function loadDotEnv() {
  try {
    const env = await readFile(resolve(".env"), "utf8");
    env.split(/\r?\n/).forEach((line) => {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) return;
      const match = trimmed.match(/^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/);
      if (!match || process.env[match[1]]) return;
      process.env[match[1]] = match[2].replace(/^["']|["']$/g, "");
    });
  } catch {
    // .env is optional.
  }
}

await loadDotEnv();

const host = process.env.HOST || "127.0.0.1";
const port = Number(process.env.PORT || 8788);
const apiKey = process.env.OPENAI_API_KEY;
const audioDir = resolve("audio-cache");
const model = process.env.OPENAI_TTS_MODEL || "gpt-4o-mini-tts";
const scriptModel = process.env.OPENAI_SCRIPT_MODEL || "gpt-4o-mini";
const defaultVoice = process.env.OPENAI_TTS_VOICE || "marin";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
};

function sendJson(res, status, body) {
  res.writeHead(status, {
    ...corsHeaders,
    "Content-Type": "application/json; charset=utf-8",
  });
  res.end(JSON.stringify(body));
}

function hashAudioInput({ title, text, voice, mode = "read" }) {
  return createHash("sha256")
    .update(JSON.stringify({ model, scriptModel, voice, title, text, mode, chunked: true }))
    .digest("hex")
    .slice(0, 32);
}

async function readBody(req) {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  return JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
}

function buildInstructions(title) {
  return [
    "Read this like a warm Thai podcast narrator, not a robotic screen reader.",
    "Use natural pacing, clear pauses, and conversational emphasis.",
    "Keep URLs short and readable if they appear.",
    "Do not add facts that are not in the text.",
    title ? `The post title is: ${title}` : "",
  ]
    .filter(Boolean)
    .join(" ");
}

function splitTextForTts(text) {
  const maxChunkLength = Number(process.env.OPENAI_TTS_MAX_CHARS || 1600);
  const paragraphs = text
    .split(/\n{2,}|(?<=[.!?。！？])\s+/)
    .map((part) => part.replace(/\s+/g, " ").trim())
    .filter(Boolean);

  const chunks = [];
  let current = "";

  function pushLongPart(part) {
    let rest = part;
    while (rest.length > maxChunkLength) {
      let cutAt = rest.lastIndexOf(" ", maxChunkLength);
      if (cutAt < maxChunkLength * 0.5) cutAt = maxChunkLength;
      chunks.push(rest.slice(0, cutAt).trim());
      rest = rest.slice(cutAt).trim();
    }
    if (rest) chunks.push(rest);
  }

  paragraphs.forEach((part) => {
    if (part.length > maxChunkLength) {
      if (current) {
        chunks.push(current);
        current = "";
      }
      pushLongPart(part);
      return;
    }

    const next = `${current} ${part}`.trim();
    if (next.length > maxChunkLength && current) {
      chunks.push(current);
      current = part;
    } else {
      current = next;
    }
  });

  if (current) chunks.push(current);
  return chunks;
}

async function generateSpeechChunk({ input, instructions, voice }) {
  const response = await fetch("https://api.openai.com/v1/audio/speech", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model,
      voice,
      input,
      instructions,
      response_format: "mp3",
    }),
  });

  if (!response.ok) {
    const details = await response.text();
    const error = new Error(details || `OpenAI API returned ${response.status}`);
    error.status = response.status;
    throw error;
  }

  return Buffer.from(await response.arrayBuffer());
}

async function rewriteAsPodcastScript({ title = "", text = "" }) {
  const trimmedText = text.replace(/\s+/g, " ").trim().slice(0, 18000);
  const response = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model: scriptModel,
      temperature: 0.7,
      messages: [
        {
          role: "system",
          content: [
            "You transform saved social posts into Thai audio narration scripts.",
            "Write like a calm, warm Thai podcast host for listening while driving.",
            "Do not invent facts beyond the source. Do not mention that you are rewriting.",
            "Remove engagement UI, repeated links, timestamps, and noisy fragments.",
            "Keep the core ideas and useful details. Use spoken Thai, short paragraphs, and natural transitions.",
            "If the original is long, compress it to the most useful 3-6 minute narration.",
          ].join(" "),
        },
        {
          role: "user",
          content: [
            title ? `หัวข้อ: ${title}` : "",
            "โพสต์ต้นฉบับ:",
            trimmedText,
            "",
            "กรุณาเขียนเป็นบทเล่าเสียงภาษาไทยที่ฟังง่าย มีอินโทรสั้น ๆ แล้วเล่าเนื้อหาแบบเป็นธรรมชาติ ไม่ต้องใส่หัวข้อย่อย",
          ]
            .filter(Boolean)
            .join("\n"),
        },
      ],
    }),
  });

  if (!response.ok) {
    const details = await response.text();
    const error = new Error(details || `OpenAI API returned ${response.status}`);
    error.status = response.status;
    throw error;
  }

  const result = await response.json();
  return result.choices?.[0]?.message?.content?.trim() || trimmedText;
}

async function synthesize({ title = "", text = "", voice = defaultVoice, mode = "read" }) {
  if (!apiKey) {
    const error = new Error("OPENAI_API_KEY is not set");
    error.status = 401;
    throw error;
  }

  const trimmedText = text.replace(/\s+/g, " ").trim();
  if (trimmedText.length < 10) {
    const error = new Error("Text is too short");
    error.status = 400;
    throw error;
  }

  await mkdir(audioDir, { recursive: true });
  const key = hashAudioInput({ title, text: trimmedText, voice, mode });
  const filename = `${key}.mp3`;
  const filePath = join(audioDir, filename);

  try {
    await readFile(filePath);
    return { filename, cached: true, chunks: 0 };
  } catch {
    // Cache miss.
  }

  const chunks = splitTextForTts(trimmedText);
  const audioParts = [];
  for (const [index, chunk] of chunks.entries()) {
    const instructions = [
      buildInstructions(title),
      chunks.length > 1 ? `This is part ${index + 1} of ${chunks.length}. Continue naturally without saying the part number.` : "",
    ]
      .filter(Boolean)
      .join(" ");
    audioParts.push(await generateSpeechChunk({ input: chunk, instructions, voice }));
  }

  const audio = Buffer.concat(audioParts);
  await writeFile(filePath, audio);
  return { filename, cached: false, chunks: chunks.length };
}

async function synthesizePodcast({ title = "", text = "", voice = defaultVoice }) {
  if (!apiKey) {
    const error = new Error("OPENAI_API_KEY is not set");
    error.status = 401;
    throw error;
  }

  const originalText = text.replace(/\s+/g, " ").trim();
  if (originalText.length < 10) {
    const error = new Error("Text is too short");
    error.status = 400;
    throw error;
  }

  await mkdir(audioDir, { recursive: true });
  const key = hashAudioInput({ title, text: originalText, voice, mode: "podcast" });
  const filename = `${key}.mp3`;
  const filePath = join(audioDir, filename);
  const scriptPath = join(audioDir, `${key}.txt`);

  try {
    const script = await readFile(scriptPath, "utf8");
    await readFile(filePath);
    return { filename, cached: true, chunks: 0, script };
  } catch {
    // Cache miss.
  }

  const script = await rewriteAsPodcastScript({ title, text: originalText });
  await writeFile(scriptPath, script);
  const audioResult = await synthesize({ title, text: script, voice, mode: "podcast-script" });

  const generatedAudioPath = join(audioDir, audioResult.filename);
  const audio = await readFile(generatedAudioPath);
  await writeFile(filePath, audio);
  return { filename, cached: false, chunks: audioResult.chunks, script };
}

function serveAudio(req, res) {
  const requested = decodeURIComponent(req.url.replace("/audio/", ""));
  const safeName = normalize(requested).replace(/^(\.\.(\/|\\|$))+/, "");
  const filePath = join(audioDir, safeName);

  if (extname(filePath) !== ".mp3") {
    sendJson(res, 404, { error: "Not found" });
    return;
  }

  res.writeHead(200, {
    ...corsHeaders,
    "Content-Type": "audio/mpeg",
    "Cache-Control": "public, max-age=31536000, immutable",
  });
  createReadStream(filePath).on("error", () => {
    if (!res.headersSent) sendJson(res, 404, { error: "Not found" });
    else res.destroy();
  }).pipe(res);
}

const server = createServer(async (req, res) => {
  if (req.method === "OPTIONS") {
    res.writeHead(204, corsHeaders);
    res.end();
    return;
  }

  if (req.method === "GET" && req.url === "/health") {
    sendJson(res, 200, {
      ok: true,
      model,
      scriptModel,
      voice: defaultVoice,
      hasApiKey: Boolean(apiKey),
    });
    return;
  }

  if (req.method === "GET" && req.url.startsWith("/audio/")) {
    serveAudio(req, res);
    return;
  }

  if (req.method === "POST" && req.url === "/synthesize") {
    try {
      const body = await readBody(req);
      const result = await synthesize(body);
      sendJson(res, 200, {
        ...result,
        audioUrl: `http://${host}:${port}/audio/${result.filename}`,
      });
    } catch (error) {
      sendJson(res, error.status || 500, {
        error: error.message || "Unable to synthesize audio",
      });
    }
    return;
  }

  if (req.method === "POST" && req.url === "/podcast") {
    try {
      const body = await readBody(req);
      const result = await synthesizePodcast(body);
      sendJson(res, 200, {
        ...result,
        audioUrl: `http://${host}:${port}/audio/${result.filename}`,
      });
    } catch (error) {
      sendJson(res, error.status || 500, {
        error: error.message || "Unable to synthesize podcast audio",
      });
    }
    return;
  }

  sendJson(res, 404, { error: "Not found" });
});

server.listen(port, host, () => {
  console.log(`Listen Later TTS server running at http://${host}:${port}`);
  console.log(`TTS model: ${model}, script model: ${scriptModel}, voice: ${defaultVoice}`);
  if (!apiKey) console.log("OPENAI_API_KEY is not set yet.");
});
