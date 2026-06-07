const storageKey = "listenLaterItems";

const captureBtn = document.querySelector("#captureBtn");
const playerBtn = document.querySelector("#playerBtn");
const statusEl = document.querySelector("#status");
const preview = document.querySelector("#preview");
const previewTitle = document.querySelector("#previewTitle");
const previewText = document.querySelector("#previewText");

function setStatus(message, tone = "") {
  statusEl.textContent = message;
  statusEl.className = `status ${tone}`.trim();
}

function makeTitle(text, url) {
  const firstLine = text
    .replace(/\s+/g, " ")
    .trim()
    .split(/(?<=[.!?。！？])\s+/)[0];

  if (firstLine && firstLine.length > 12) {
    return firstLine.length > 82 ? `${firstLine.slice(0, 79)}...` : firstLine;
  }

  try {
    return `โพสต์จาก ${new URL(url).hostname.replace(/^www\./, "")}`;
  } catch {
    return "Facebook post";
  }
}

async function extractVisiblePost() {
  function clean(value) {
    return (value || "").replace(/\s+/g, " ").trim();
  }

  function getVisibleRect(node) {
    const rect = node.getBoundingClientRect();
    const visible = rect.width > 80 && rect.height > 30 && rect.bottom > 0 && rect.top < window.innerHeight;
    return visible ? rect : null;
  }

  function isUiLine(line) {
    return (
      line.length < 3 ||
      /^(like|comment|share|send|edit|boost post|reply|remove preview|see more|view more comments)$/i.test(line) ||
      /^(ถูกใจ|แสดงความคิดเห็น|ความคิดเห็น|แชร์|ตอบกลับ|ดูเพิ่มเติม|ดูความคิดเห็นเพิ่มเติม)$/i.test(line) ||
      /^(most relevant|all comments|comment as|write a comment)$/i.test(line) ||
      /^[\d,.KkMม]+$/.test(line) ||
      /^\d+\s*(m|h|d|w|y|นาที|ชม\.|วัน|สัปดาห์|ปี)$/i.test(line)
    );
  }

  function isCommentBoundary(line) {
    return /^(most relevant|all comments|comment as|write a comment|view more comments)$/i.test(line) ||
      /^(ความคิดเห็นที่เกี่ยวข้องที่สุด|ความคิดเห็นทั้งหมด|แสดงความคิดเห็นในชื่อ|เขียนความคิดเห็น)$/i.test(line);
  }

  function contentLinesFromNode(node) {
    const rawLines = (node.innerText || node.textContent || "")
      .split(/\n+/)
      .map(clean)
      .filter(Boolean);
    const lines = [];

    for (const line of rawLines) {
      if (isCommentBoundary(line)) break;
      if (isUiLine(line)) continue;
      lines.push(line);
    }

    return lines;
  }

  function removeHeaderLines(lines) {
    const result = [...lines];
    while (result.length) {
      const first = result[0];
      const second = result[1] || "";
      const looksLikeAuthor = /^[\p{L}\s'.-]{3,60}$/u.test(first) && !/[.!?。！？:]/.test(first);
      const looksLikeDate = /\d{1,2}\s+\p{L}+|\d{4}|yesterday|today|เมื่อวาน|วันนี้|·/iu.test(second);
      if (looksLikeAuthor && looksLikeDate) {
        result.shift();
        result.shift();
        continue;
      }
      if (/^\d{1,2}\s+\p{L}+|\d{4}|yesterday|today|เมื่อวาน|วันนี้|·/iu.test(first)) {
        result.shift();
        continue;
      }
      break;
    }
    return result;
  }

  async function expandVisibleSeeMore() {
    const labels = [/^see more$/i, /^ดูเพิ่มเติม$/i, /^เพิ่มเติม$/i];
    const nodes = [...document.querySelectorAll("div[role='button'], span[role='button'], a[role='link'], span, div")]
      .filter((node) => labels.some((pattern) => pattern.test(clean(node.innerText || node.textContent || ""))))
      .filter((node) => {
        const rect = getVisibleRect(node);
        return rect && rect.left > window.innerWidth * 0.45;
      })
      .slice(0, 4);

    nodes.forEach((node) => node.click());
    if (nodes.length) await new Promise((resolve) => window.setTimeout(resolve, 350));
  }

  function makeExtractedTitle(text, url) {
    const firstLine = text
      .split(/\n+/)
      .map(clean)
      .find((line) => line.length > 12) || clean(text).split(/(?<=[.!?。！？])\s+/)[0];
    if (firstLine && firstLine.length > 12) {
      return firstLine.length > 82 ? `${firstLine.slice(0, 79)}...` : firstLine;
    }

    try {
      return `โพสต์จาก ${new URL(url).hostname.replace(/^www\./, "")}`;
    } catch {
      return "Facebook post";
    }
  }

  function scoreText(text) {
    if (!text) return 0;
    const thaiChars = (text.match(/[ก-๙]/g) || []).length;
    const letters = (text.match(/[A-Za-z]/g) || []).length;
    const words = text.split(/\s+/).length;
    return text.length + thaiChars * 2 + letters + words * 3;
  }

  await expandVisibleSeeMore();

  const url = location.href;
  const selectedText = clean(window.getSelection().toString());
  if (selectedText.length > 30) {
    return {
      ok: true,
      title: makeExtractedTitle(selectedText, url),
      text: selectedText,
      url,
      source: "selection",
    };
  }

  const candidates = [];
  const boundaryNodes = [...document.querySelectorAll("span, div")]
    .map((node) => ({ node, text: clean(node.innerText || node.textContent || ""), rect: getVisibleRect(node) }))
    .filter((entry) => entry.rect && isCommentBoundary(entry.text));
  const commentBoundaryTop = Math.min(...boundaryNodes.map((entry) => entry.rect.top), window.innerHeight + 1);
  const selectors = [
    "[role='article']",
    "[role='complementary'] [role='article']",
    "[role='dialog'] [role='article']",
    "[data-pagelet*='FeedUnit']",
    "div[aria-posinset]",
    "article",
    "main [dir='auto']"
  ];

  selectors.forEach((selector) => {
    document.querySelectorAll(selector).forEach((node) => {
      const rect = getVisibleRect(node);
      if (!rect) return;

      const rightRail = rect.left > window.innerWidth * 0.55;
      const aboveComments = rect.top < commentBoundaryTop;
      const crossesComments = rect.bottom > commentBoundaryTop && commentBoundaryTop < window.innerHeight;
      let lines = contentLinesFromNode(node);
      lines = removeHeaderLines(lines);
      const text = lines.join("\n").trim();
      if (text.length <= 40) return;

      let score = scoreText(text);
      if (rightRail) score += 1800;
      if (aboveComments) score += 900;
      if (crossesComments) score -= 1400;
      if (/comment|reply|ตอบกลับ|comment as/i.test(text)) score -= 1000;
      candidates.push({
        text,
        score,
        selector,
        top: rect.top,
        left: rect.left,
        rightRail,
        aboveComments,
      });
    });
  });

  candidates.sort((a, b) => b.score - a.score);
  const rightRailBest = candidates.find((candidate) => candidate.rightRail && candidate.aboveComments);
  const best = rightRailBest || candidates[0];
  const text = best?.text || "";

  return {
    ok: text.length > 30,
    title: makeExtractedTitle(text, url),
    text,
    url,
    source: best?.selector || "selection",
  };
}

async function getActiveTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return tab;
}

async function saveItem(result) {
  const current = await chrome.storage.local.get({ [storageKey]: [] });
  const items = current[storageKey];
  const item = {
    id: `${Date.now()}-${Math.random().toString(16).slice(2)}`,
    title: result.title,
    text: result.text,
    url: result.url,
    source: "facebook-extension",
    status: "new",
    priority: "normal",
    createdAt: new Date().toISOString(),
  };
  await chrome.storage.local.set({ [storageKey]: [item, ...items] });
  return item;
}

async function captureCurrentPage() {
  setStatus("กำลังอ่านข้อความจากหน้า Facebook...");
  captureBtn.disabled = true;

  try {
    const tab = await getActiveTab();
    if (!tab?.id || !/^https:\/\/(www\.)?facebook\.com\//.test(tab.url || "")) {
      setStatus("เปิดหน้า Facebook post ก่อน แล้วค่อยกดดึงโพสต์", "warn");
      return;
    }

    const [injection] = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: extractVisiblePost,
    });

    const result = injection?.result;
    if (!result?.ok) {
      setStatus("ยังหาเนื้อหาโพสต์ไม่เจอ ลองคลิกเปิดโพสต์เต็มหรือ select ข้อความก่อนกดอีกครั้ง", "warn");
      return;
    }

    const item = await saveItem(result);
    preview.hidden = false;
    previewTitle.textContent = item.title;
    previewText.textContent = item.text;
    setStatus("เก็บเข้า queue แล้ว เปิด Player เพื่อฟังได้เลย", "good");
  } catch (error) {
    setStatus("ดึงข้อความไม่สำเร็จ ลอง reload หน้า Facebook แล้วกดใหม่อีกครั้ง", "warn");
  } finally {
    captureBtn.disabled = false;
  }
}

captureBtn.addEventListener("click", captureCurrentPage);
playerBtn.addEventListener("click", () => chrome.tabs.create({ url: chrome.runtime.getURL("player.html") }));
