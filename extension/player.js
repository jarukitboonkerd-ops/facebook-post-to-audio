const storageKey = "listenLaterItems";

const state = {
  items: [],
  currentId: null,
  voices: [],
};

const voiceSelect = document.querySelector("#voiceSelect");
const currentCard = document.querySelector("#currentCard");
const playBtn = document.querySelector("#playBtn");
const pauseBtn = document.querySelector("#pauseBtn");
const stopBtn = document.querySelector("#stopBtn");
const nextBtn = document.querySelector("#nextBtn");
const doneBtn = document.querySelector("#doneBtn");
const aiAudioBtn = document.querySelector("#aiAudioBtn");
const podcastAudioBtn = document.querySelector("#podcastAudioBtn");
const aiAudioPanel = document.querySelector("#aiAudioPanel");
const aiAudioStatus = document.querySelector("#aiAudioStatus");
const aiAudio = document.querySelector("#aiAudio");
const rateInput = document.querySelector("#rateInput");
const rateLabel = document.querySelector("#rateLabel");
const newCount = document.querySelector("#newCount");
const doneCount = document.querySelector("#doneCount");
const clearDoneBtn = document.querySelector("#clearDoneBtn");
const queueList = document.querySelector("#queueList");
const template = document.querySelector("#queueItemTemplate");

const playback = {
  cancelled: false,
  itemId: null,
  chunks: [],
  index: 0,
};

async function loadItems() {
  const result = await chrome.storage.local.get({ [storageKey]: [] });
  state.items = result[storageKey];
}

async function saveItems() {
  await chrome.storage.local.set({ [storageKey]: state.items });
}

function formatDate(value) {
  return new Intl.DateTimeFormat("th-TH", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(value));
}

function getReadableText(item) {
  return [item.title, item.text].filter(Boolean).join(". ");
}

function getNextNewItem(afterId = state.currentId) {
  const newItems = state.items.filter((item) => item.status !== "done" && getReadableText(item).trim());
  if (!newItems.length) return null;
  const currentIndex = newItems.findIndex((item) => item.id === afterId);
  return newItems[currentIndex + 1] || newItems[0];
}

function getCurrentItem() {
  return state.items.find((item) => item.id === state.currentId) || getNextNewItem();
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
    currentCard.innerHTML = `
      <p class="eyebrow">Now playing</p>
      <h3>ยังไม่มีโพสต์ในคิว</h3>
      <p>กด extension บนหน้า Facebook เพื่อเก็บโพสต์เข้ามาก่อน</p>
    `;
    return;
  }

  state.currentId = item.id;
  renderAiAudio(item);
  currentCard.innerHTML = `
    <p class="eyebrow">Now playing</p>
    <h3>${escapeHtml(item.title || "Facebook post")}</h3>
    <p>${escapeHtml(item.text || item.url || "")}</p>
  `;
}

function renderAiAudio(item = getCurrentItem()) {
  if (!item) {
    aiAudioPanel.hidden = true;
    aiAudio.removeAttribute("src");
    aiAudioStatus.textContent = "ยังไม่ได้สร้างเสียง AI สำหรับโพสต์นี้";
    return;
  }

  aiAudioPanel.hidden = false;
  if (item.aiAudioUrl) {
    aiAudio.src = item.aiAudioUrl;
    aiAudioStatus.textContent = "เสียง AI พร้อมฟังแล้ว";
  } else {
    aiAudio.removeAttribute("src");
    aiAudioStatus.textContent = "ยังไม่ได้สร้างเสียง AI สำหรับโพสต์นี้";
  }
}

function renderQueue() {
  queueList.innerHTML = "";

  if (!state.items.length) {
    const empty = document.createElement("div");
    empty.className = "empty-state";
    empty.textContent = "ยังไม่มีโพสต์ในคิว";
    queueList.append(empty);
    return;
  }

  state.items.forEach((item) => {
    const node = template.content.firstElementChild.cloneNode(true);
    node.classList.toggle("done", item.status === "done");
    node.querySelector(".queue-title").textContent = item.title || "Facebook post";
    node.querySelector(".queue-meta").textContent = `${item.status} · ${formatDate(item.createdAt)}`;
    node.querySelector(".queue-preview").textContent = item.text || item.url || "";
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

function selectItem(id) {
  playback.cancelled = true;
  window.speechSynthesis.cancel();
  state.currentId = id;
  renderCurrent();
}

async function markDone(id = state.currentId) {
  const item = state.items.find((entry) => entry.id === id);
  if (!item) return;
  item.status = "done";
  await saveItems();
  if (id === state.currentId) state.currentId = getNextNewItem(id)?.id || null;
  render();
}

async function updateCurrentItem(updates) {
  const item = state.items.find((entry) => entry.id === state.currentId);
  if (!item) return null;
  Object.assign(item, updates);
  await saveItems();
  render();
  return item;
}

async function deleteItem(id) {
  const wasCurrent = state.currentId === id;
  state.items = state.items.filter((item) => item.id !== id);
  if (wasCurrent) {
    playback.cancelled = true;
    window.speechSynthesis.cancel();
    state.currentId = getNextNewItem(id)?.id || null;
  }
  await saveItems();
  render();
}

async function clearDoneItems() {
  state.items = state.items.filter((item) => item.status !== "done");
  if (state.currentId && !state.items.some((item) => item.id === state.currentId)) {
    state.currentId = null;
  }
  await saveItems();
  render();
}

function cleanText(value) {
  return value.replace(/\s+/g, " ").trim();
}

function splitForSpeech(text) {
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
      markDone(finishedId).then(() => {
        const next = getCurrentItem();
        if (next && next.id !== finishedId) speakCurrent();
      });
    }
    return;
  }

  const utterance = new SpeechSynthesisUtterance(playback.chunks[playback.index]);
  utterance.rate = Number(rateInput.value);
  const selectedVoice = state.voices.find((voice) => voice.name === voiceSelect.value);
  if (selectedVoice) utterance.voice = selectedVoice;
  utterance.lang = selectedVoice?.lang || "th-TH";
  utterance.onend = () => {
    playback.index += 1;
    window.setTimeout(speakChunk, 180);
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
  renderCurrent();
  speakChunk();
}

async function generateAiAudio() {
  await generateServerAudio({
    endpoint: "synthesize",
    button: aiAudioBtn,
    startedText: "กำลังสร้างเสียง AI ด้วย gpt-4o-mini-tts...",
    freshText: "สร้างเสียง AI เสร็จแล้ว",
    cachedText: "ใช้เสียง AI จาก cache แล้ว",
    updates: (result) => ({
      aiAudioUrl: result.audioUrl,
      aiAudioCreatedAt: new Date().toISOString(),
    }),
  });
}

async function generatePodcastAudio() {
  await generateServerAudio({
    endpoint: "podcast",
    button: podcastAudioBtn,
    startedText: "กำลังเรียบเรียงเป็นบทเล่า แล้วสร้างเสียง podcast...",
    freshText: "สร้าง Podcast Audio เสร็จแล้ว",
    cachedText: "ใช้ Podcast Audio จาก cache แล้ว",
    updates: (result) => ({
      aiAudioUrl: result.audioUrl,
      podcastAudioUrl: result.audioUrl,
      podcastScript: result.script,
      podcastAudioCreatedAt: new Date().toISOString(),
    }),
  });
}

async function generateServerAudio({ endpoint, button, startedText, freshText, cachedText, updates }) {
  const item = getCurrentItem();
  if (!item) return;

  const text = getReadableText(item).trim();
  if (!text) return;

  button.disabled = true;
  aiAudioPanel.hidden = false;
  aiAudioStatus.textContent = startedText;

  try {
    const response = await fetch(`http://127.0.0.1:8788/${endpoint}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        id: item.id,
        title: item.title,
        text,
        voice: "marin",
      }),
    });

    const result = await response.json();
    if (!response.ok) throw new Error(result.error || "Generate failed");

    await updateCurrentItem(updates(result));
    aiAudio.src = result.audioUrl;
    aiAudioStatus.textContent = result.cached ? cachedText : freshText;
    await aiAudio.play();
  } catch (error) {
    aiAudioStatus.textContent = `ยังสร้างเสียง AI ไม่ได้: ${error.message || "เปิด local TTS server และตรวจ OPENAI_API_KEY ก่อน"}`;
  } finally {
    button.disabled = false;
  }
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
  const thaiVoice = voices.find((voice) => voice.lang.startsWith("th"));
  if (thaiVoice) voiceSelect.value = thaiVoice.name;
}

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
aiAudioBtn.addEventListener("click", generateAiAudio);
podcastAudioBtn.addEventListener("click", generatePodcastAudio);
clearDoneBtn.addEventListener("click", clearDoneItems);
rateInput.addEventListener("input", () => {
  rateLabel.textContent = `${Number(rateInput.value).toFixed(1)}x`;
});
window.speechSynthesis.addEventListener("voiceschanged", loadVoices);

loadVoices();
loadItems().then(render);
