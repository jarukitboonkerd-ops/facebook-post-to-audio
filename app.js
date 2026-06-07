const storageKey = "listen-later-items-v1";

const state = {
  items: [],
  currentId: null,
  filter: "all",
  voices: [],
};

const form = document.querySelector("#entryForm");
const titleInput = document.querySelector("#titleInput");
const urlInput = document.querySelector("#urlInput");
const textInput = document.querySelector("#textInput");
const priorityInput = document.querySelector("#priorityInput");
const sampleBtn = document.querySelector("#sampleBtn");
const fetchBtn = document.querySelector("#fetchBtn");
const fetchStatus = document.querySelector("#fetchStatus");
const voiceSelect = document.querySelector("#voiceSelect");
const currentCard = document.querySelector("#currentCard");
const playBtn = document.querySelector("#playBtn");
const pauseBtn = document.querySelector("#pauseBtn");
const stopBtn = document.querySelector("#stopBtn");
const nextBtn = document.querySelector("#nextBtn");
const doneBtn = document.querySelector("#doneBtn");
const rateInput = document.querySelector("#rateInput");
const rateLabel = document.querySelector("#rateLabel");
const pitchInput = document.querySelector("#pitchInput");
const pitchLabel = document.querySelector("#pitchLabel");
const naturalModeInput = document.querySelector("#naturalModeInput");
const queueList = document.querySelector("#queueList");
const newCount = document.querySelector("#newCount");
const doneCount = document.querySelector("#doneCount");
const showAllBtn = document.querySelector("#showAllBtn");
const showNewBtn = document.querySelector("#showNewBtn");
const clearDoneBtn = document.querySelector("#clearDoneBtn");
const template = document.querySelector("#queueItemTemplate");

const playback = {
  cancelled: false,
  itemId: null,
  chunks: [],
  index: 0,
};

function loadItems() {
  try {
    state.items = JSON.parse(localStorage.getItem(storageKey) || "[]");
  } catch {
    state.items = [];
  }
}

function saveItems() {
  localStorage.setItem(storageKey, JSON.stringify(state.items));
}

function createId() {
  return `${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function getReadableText(item) {
  const text = item.text || item.excerpt || "";
  const parts = [item.title, text].filter(Boolean);
  if (!text && item.url) parts.push(`ยังดึงข้อความจากลิงก์นี้ไม่ได้ ${item.url}`);
  return parts.join(". ");
}

function getCurrentItem() {
  return state.items.find((item) => item.id === state.currentId) || getNextNewItem();
}

function getNextNewItem(afterId = state.currentId) {
  const newItems = state.items.filter((item) => item.status !== "done" && getReadableText(item).trim());
  if (!newItems.length) return null;
  const currentIndex = newItems.findIndex((item) => item.id === afterId);
  return newItems[currentIndex + 1] || newItems[0];
}

function formatDate(value) {
  return new Intl.DateTimeFormat("th-TH", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(value));
}

function renderStats() {
  const pending = state.items.filter((item) => item.status !== "done").length;
  const done = state.items.length - pending;
  newCount.textContent = `${pending} new`;
  doneCount.textContent = `${done} done`;
}

function renderCurrent() {
  const item = getCurrentItem();
  if (!item) {
    state.currentId = null;
    currentCard.className = "current-card empty";
    currentCard.innerHTML = `
      <p class="eyebrow">Now playing</p>
      <h3>ยังไม่มีโพสต์ในคิว</h3>
      <p>เพิ่มข้อความหรือ URL ที่มีข้อความก่อน แล้วกด Play เพื่อเริ่มฟัง</p>
    `;
    return;
  }

  state.currentId = item.id;
  currentCard.className = "current-card";
  currentCard.innerHTML = `
    <p class="eyebrow">Now playing</p>
    <h3>${escapeHtml(item.title || "Untitled post")}</h3>
    <p>${escapeHtml(item.text || item.excerpt || item.url || "รายการนี้ยังไม่มีข้อความให้อ่าน")}</p>
  `;
}

function renderQueue() {
  queueList.innerHTML = "";
  const items = state.filter === "new" ? state.items.filter((item) => item.status !== "done") : state.items;

  if (!items.length) {
    const empty = document.createElement("div");
    empty.className = "empty-state";
    empty.textContent = state.filter === "new" ? "ไม่มีรายการที่รอฟังอยู่ตอนนี้" : "ยังไม่มีรายการในคิว";
    queueList.append(empty);
    return;
  }

  items.forEach((item) => {
    const node = template.content.firstElementChild.cloneNode(true);
    node.classList.toggle("done", item.status === "done");
    node.querySelector(".queue-title").textContent = item.title || "Untitled post";
    node.querySelector(".queue-meta").textContent = `${item.priority} · ${item.status} · ${item.source || "manual"} · ${formatDate(item.createdAt)}`;
    node.querySelector(".queue-preview").textContent = item.text || item.excerpt || item.url || "ไม่มีข้อความ";
    node.querySelector(".queue-main").addEventListener("click", () => selectItem(item.id));
    node.querySelector(".listen-btn").addEventListener("click", () => {
      selectItem(item.id);
      speakCurrent();
    });
    node.querySelector(".mark-btn").addEventListener("click", () => markDone(item.id));
    node.querySelector(".delete-btn").addEventListener("click", () => deleteItem(item.id));
    queueList.append(node);
  });
}

function render() {
  renderStats();
  renderCurrent();
  renderQueue();
}

function escapeHtml(value) {
  return value.replace(/[&<>"']/g, (char) => {
    const map = {
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#039;",
    };
    return map[char];
  });
}

function setFetchStatus(message, tone = "") {
  fetchStatus.textContent = message;
  fetchStatus.className = `fetch-status ${tone}`.trim();
}

function cleanText(value) {
  return value
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function makeTitleFromText(text, url = "") {
  const cleaned = cleanText(text)
    .replace(/^https?:\/\/\S+/i, "")
    .replace(/^[#\s:;,.!?]+/, "");
  const firstSentence = cleaned.split(/(?<=[.!?。！？])\s+|\n/).find(Boolean) || cleaned;
  const title = firstSentence.split(/\s+/).slice(0, 12).join(" ");
  if (title.length > 10) return title.length > 90 ? `${title.slice(0, 87)}...` : title;

  if (url) {
    try {
      const parsed = new URL(url);
      return `โพสต์จาก ${parsed.hostname.replace(/^www\./, "")}`;
    } catch {
      return "โพสต์ที่เก็บไว้ฟัง";
    }
  }
  return "โพสต์ที่เก็บไว้ฟัง";
}

function isFacebookUrl(url) {
  try {
    const host = new URL(url).hostname.replace(/^www\./, "");
    return host === "facebook.com" || host === "fb.watch" || host.endsWith(".facebook.com");
  } catch {
    return false;
  }
}

function extractArticleText(doc) {
  const selectors = ["article p", "main p", "[role='main'] p", ".post p", "p"];
  const paragraphs = [];
  selectors.some((selector) => {
    doc.querySelectorAll(selector).forEach((node) => {
      const text = cleanText(node.textContent || "");
      if (text.length > 50 && !paragraphs.includes(text)) paragraphs.push(text);
    });
    return paragraphs.join(" ").length > 900;
  });
  return paragraphs.join("\n\n").slice(0, 12000);
}

async function extractFromUrl(url) {
  const response = await fetch(url, { mode: "cors" });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const html = await response.text();
  const doc = new DOMParser().parseFromString(html, "text/html");
  const title =
    doc.querySelector("meta[property='og:title']")?.content ||
    doc.querySelector("meta[name='twitter:title']")?.content ||
    doc.querySelector("title")?.textContent ||
    "";
  const excerpt =
    doc.querySelector("meta[property='og:description']")?.content ||
    doc.querySelector("meta[name='description']")?.content ||
    "";
  const text = extractArticleText(doc) || cleanText(excerpt);
  return {
    title: cleanText(title),
    text,
    excerpt: cleanText(excerpt),
  };
}

async function fillFromUrl({ quiet = false } = {}) {
  const url = urlInput.value.trim();
  if (!url) {
    if (!quiet) setFetchStatus("ใส่ลิงก์ก่อน แล้วค่อยให้แอปลองดึงข้อมูล", "warn");
    return false;
  }

  if (isFacebookUrl(url)) {
    setFetchStatus("กำลังลองดึงจาก Facebook ถ้าโพสต์ต้องล็อกอินหรือไม่ public อาจถูกบล็อก", "warn");
  } else {
    setFetchStatus("กำลังดึงหัวข้อและข้อความจากลิงก์...");
  }

  fetchBtn.disabled = true;
  try {
    const result = await extractFromUrl(url);
    if (result.title && !titleInput.value.trim()) titleInput.value = result.title;
    if (result.text && !textInput.value.trim()) textInput.value = result.text;

    if (result.title || result.text) {
      setFetchStatus("ดึงข้อมูลได้แล้ว ตรวจนิดหนึ่งแล้วกดบันทึกได้เลย", "good");
      return true;
    }

    setFetchStatus("เจอหน้าเว็บแล้ว แต่ยังไม่เจอข้อความหลัก ต้องวางข้อความเอง", "warn");
    return false;
  } catch {
    const message = isFacebookUrl(url)
      ? "Facebook ไม่เปิดให้ดึงโพสต์นี้จากหน้า local โดยตรง ให้ copy ข้อความโพสต์มาวางแทน"
      : "ลิงก์นี้ไม่อนุญาตให้หน้า local ดึงข้อมูลโดยตรง ให้ copy ข้อความมาวางแทน";
    setFetchStatus(message, "warn");
    return false;
  } finally {
    fetchBtn.disabled = false;
  }
}

function selectItem(id) {
  window.speechSynthesis.cancel();
  playback.cancelled = true;
  state.currentId = id;
  renderCurrent();
}

function addItem({ title, url, text, priority, source = "manual" }) {
  const fallbackTitle = title || makeTitleFromText(text, url);
  state.items.unshift({
    id: createId(),
    title: fallbackTitle,
    url,
    text,
    excerpt: text ? "" : "ยังไม่มีข้อความจากโพสต์นี้",
    priority,
    source,
    status: "new",
    createdAt: new Date().toISOString(),
  });
  state.currentId = state.currentId || state.items[0].id;
  saveItems();
  render();
}

function markDone(id = state.currentId) {
  const item = state.items.find((entry) => entry.id === id);
  if (!item) return;
  item.status = "done";
  saveItems();
  if (id === state.currentId) state.currentId = getNextNewItem(id)?.id || null;
  render();
}

function deleteItem(id) {
  const wasCurrent = state.currentId === id;
  state.items = state.items.filter((item) => item.id !== id);
  if (wasCurrent) {
    window.speechSynthesis.cancel();
    playback.cancelled = true;
    state.currentId = getNextNewItem(id)?.id || null;
  }
  saveItems();
  render();
}

function clearDoneItems() {
  state.items = state.items.filter((item) => item.status !== "done");
  if (state.currentId && !state.items.some((item) => item.id === state.currentId)) {
    state.currentId = null;
  }
  saveItems();
  render();
}

function splitForSpeech(text) {
  if (!naturalModeInput.checked) return [text];
  const sentences = cleanText(text).match(/[^.!?。！？\n]+[.!?。！？]?/g) || [text];
  const chunks = [];
  let current = "";
  sentences.forEach((sentence) => {
    const next = `${current} ${sentence}`.trim();
    if (next.length > 260 && current) {
      chunks.push(current);
      current = sentence.trim();
    } else {
      current = next;
    }
  });
  if (current) chunks.push(current);
  return chunks;
}

function speakChunk() {
  if (playback.cancelled || playback.index >= playback.chunks.length) {
    const finishedId = playback.itemId;
    if (!playback.cancelled && finishedId) {
      markDone(finishedId);
      const next = getCurrentItem();
      if (next && next.id !== finishedId) speakCurrent();
    }
    return;
  }

  const utterance = new SpeechSynthesisUtterance(playback.chunks[playback.index]);
  utterance.rate = Number(rateInput.value);
  utterance.pitch = Number(pitchInput.value);
  const selectedVoice = state.voices.find((voice) => voice.name === voiceSelect.value);
  if (selectedVoice) utterance.voice = selectedVoice;
  utterance.lang = selectedVoice?.lang || "th-TH";
  utterance.onend = () => {
    playback.index += 1;
    window.setTimeout(speakChunk, naturalModeInput.checked ? 180 : 0);
  };
  window.speechSynthesis.speak(utterance);
}

function speakCurrent() {
  const item = getCurrentItem();
  if (!item) return;
  const text = getReadableText(item).trim();
  if (!text) return;

  window.speechSynthesis.cancel();
  playback.cancelled = false;
  playback.itemId = item.id;
  playback.chunks = splitForSpeech(text);
  playback.index = 0;
  state.currentId = item.id;
  speakChunk();
  renderCurrent();
}

function loadVoices() {
  state.voices = window.speechSynthesis.getVoices();
  voiceSelect.innerHTML = "";
  const preferredVoices = state.voices.filter((voice) => voice.lang.startsWith("th") || voice.lang.startsWith("en"));
  const voices = preferredVoices.length ? preferredVoices : state.voices;
  voices.forEach((voice) => {
    const option = document.createElement("option");
    option.value = voice.name;
    option.textContent = `${voice.name} (${voice.lang})`;
    voiceSelect.append(option);
  });
  const thaiVoice = voices.find((voice) => voice.lang.startsWith("th") && /premium|enhanced|siri|kanya|narisa/i.test(voice.name)) || voices.find((voice) => voice.lang.startsWith("th"));
  if (thaiVoice) voiceSelect.value = thaiVoice.name;
}

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  let title = titleInput.value.trim();
  const url = urlInput.value.trim();
  let text = textInput.value.trim();
  if (!title && !url && !text) return;

  if (url && !text) {
    await fillFromUrl({ quiet: true });
    title = titleInput.value.trim();
    text = textInput.value.trim();
  }

  if (!title) title = makeTitleFromText(text, url);

  addItem({
    title,
    url,
    text,
    priority: priorityInput.value,
    source: url ? (text ? "url" : "link-only") : "manual",
  });
  form.reset();
  priorityInput.value = "normal";
  setFetchStatus("บันทึกแล้ว รายการนี้อยู่ในคิวฟัง", "good");
});

sampleBtn.addEventListener("click", () => {
  titleInput.value = "";
  urlInput.value = "https://facebook.com/example-post";
  textInput.value =
    "นี่คือตัวอย่างข้อความภาษาไทยสำหรับทดสอบระบบอ่านออกเสียง เวอร์ชันนี้จะตั้งหัวข้อให้อัตโนมัติ และแบ่งประโยคเป็นช่วงสั้นๆ เพื่อให้เสียงอ่านมีจังหวะหายใจมากขึ้น";
});

fetchBtn.addEventListener("click", () => fillFromUrl());
playBtn.addEventListener("click", speakCurrent);
pauseBtn.addEventListener("click", () => window.speechSynthesis.pause());
stopBtn.addEventListener("click", () => {
  playback.cancelled = true;
  window.speechSynthesis.cancel();
});
nextBtn.addEventListener("click", () => {
  playback.cancelled = true;
  window.speechSynthesis.cancel();
  state.currentId = getNextNewItem(state.currentId)?.id || null;
  render();
});
doneBtn.addEventListener("click", () => markDone());
rateInput.addEventListener("input", () => {
  rateLabel.textContent = `${Number(rateInput.value).toFixed(1)}x`;
});
pitchInput.addEventListener("input", () => {
  pitchLabel.textContent = Number(pitchInput.value).toFixed(2);
});
showAllBtn.addEventListener("click", () => {
  state.filter = "all";
  showAllBtn.classList.add("active");
  showNewBtn.classList.remove("active");
  renderQueue();
});
showNewBtn.addEventListener("click", () => {
  state.filter = "new";
  showNewBtn.classList.add("active");
  showAllBtn.classList.remove("active");
  renderQueue();
});
clearDoneBtn.addEventListener("click", clearDoneItems);

window.speechSynthesis.addEventListener("voiceschanged", loadVoices);
loadItems();
loadVoices();
render();
