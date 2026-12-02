const $ = (selector) => document.querySelector(selector);

const canvasWrap = $("#canvasWrap");
const nodesLayer = $("#nodes");
const connections = $("#connections");

let state = {
  id: "english",
  title: "Học tiếng Anh",
  zoom: 1,
  panX: 0,
  panY: 0,
  selectedId: null,
  nodes: [
    { id: "root", text: "Tiếng Anh", x: 390, y: 230, parentId: null, root: true },
    { id: "n1", text: "Từ vựng", x: 650, y: 130, parentId: "root" },
    { id: "n2", text: "Ngữ pháp", x: 650, y: 230, parentId: "root" },
    { id: "n3", text: "Phát âm", x: 650, y: 330, parentId: "root" },
    { id: "n4", text: "Từ đồng nghĩa", x: 880, y: 80, parentId: "n1" },
    { id: "n5", text: "Thành ngữ", x: 880, y: 180, parentId: "n1" },
  ]
};

let maps = [];
let db;

function openDatabase() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open("MindlyDatabase", 1);
    request.onupgradeneeded = () => {
      const database = request.result;
      if (!database.objectStoreNames.contains("maps")) {
        database.createObjectStore("maps", { keyPath: "id" });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function dbGetAll() {
  return new Promise((resolve, reject) => {
    const request = db.transaction("maps", "readonly").objectStore("maps").getAll();
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function dbPut(map) {
  return new Promise((resolve, reject) => {
    const request = db.transaction("maps", "readwrite").objectStore("maps").put(map);
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error);
  });
}

function dbDelete(id) {
  return new Promise((resolve, reject) => {
    const request = db.transaction("maps", "readwrite").objectStore("maps").delete(id);
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error);
  });
}

async function initializeDatabase() {
  db = await openDatabase();
  maps = await dbGetAll();

  if (maps.length === 0) {
    try {
      const legacy = localStorage.getItem("mindly-map");
      if (legacy) state = { ...state, ...JSON.parse(legacy), id: "english" };
    } catch (_) {}
    await dbPut(state);
    maps = [state];
  }

  const savedId = localStorage.getItem("mindly-active-map");
  state = maps.find((map) => map.id === savedId) || maps[0];
  $("#mapTitle").value = state.title;
  render();
  renderMapList();
}

function renderMapList() {
  const list = $("#mapList");
  list.innerHTML = "";
  maps.forEach((map) => {
    const button = document.createElement("button");
    button.className = `map-list-item${map.id === state.id ? " active" : ""}`;
    button.textContent = map.title || "Sơ đồ chưa đặt tên";
    button.title = button.textContent;
    button.addEventListener("click", () => openMap(map.id));
    list.appendChild(button);
  });
}

async function openMap(id) {
  await save();
  state = maps.find((map) => map.id === id);
  if (!state) return;
  localStorage.setItem("mindly-active-map", state.id);
  $("#mapTitle").value = state.title;
  state.selectedId = null;
  render();
  renderMapList();
}

async function createNewMap() {
  await save();
  const id = `map-${Date.now()}`;
  state = {
    id,
    title: "Bài mới",
    zoom: 1,
    panX: 0,
    panY: 0,
    selectedId: null,
    nodes: [{ id: "root", text: "Chủ đề chính", x: 390, y: 230, parentId: null, root: true }]
  };
  await dbPut(state);
  maps.push(state);
  localStorage.setItem("mindly-active-map", id);
  $("#mapTitle").value = state.title;
  $("#mapTitle").select();
  render();
  renderMapList();
}

function nodeSize(node) {
  const el = [...nodesLayer.querySelectorAll(".node")].find((item) => item.dataset.id === node.id);
  if (!el) return { width: node.root ? 180 : 150, height: 52 };
  return { width: el.offsetWidth, height: el.offsetHeight };
}

function getNodeDepth(node) {
  let depth = 0;
  let parentId = node.parentId;
  const visited = new Set([node.id]);
  while (parentId && !visited.has(parentId)) {
    visited.add(parentId);
    depth += 1;
    const parent = state.nodes.find((item) => item.id === parentId);
    parentId = parent?.parentId || null;
  }
  return depth;
}

function render() {
  nodesLayer.innerHTML = "";
  connections.innerHTML = "";

  state.nodes.forEach((node) => {
    const el = document.createElement("div");
    const depth = getNodeDepth(node);
    el.className = `node node-level-${depth}${node.root ? " root" : ""}${state.selectedId === node.id ? " selected" : ""}`;
    el.dataset.id = node.id;
    el.dataset.depth = String(depth);
    el.style.left = `${node.x}px`;
    el.style.top = `${node.y}px`;
    el.innerHTML = `
      <span class="depth-label">Cấp ${depth + 1}</span>
      <div class="node-content">${escapeHtml(node.text)}</div>
      <div class="node-actions">
        <button class="add-child" title="Thêm chủ đề con">+</button>
        <button class="delete-node" title="Xóa">×</button>
      </div>`;
    nodesLayer.appendChild(el);
  });

  drawConnections();
  applyTransform();
}

function escapeHtml(text) {
  const div = document.createElement("div");
  div.textContent = text;
  return div.innerHTML;
}

function drawConnections() {
  const ns = "http://www.w3.org/2000/svg";
  connections.setAttribute("viewBox", `0 0 ${canvasWrap.clientWidth} ${canvasWrap.clientHeight}`);
  state.nodes.forEach((node) => {
    if (!node.parentId) return;
    const parent = state.nodes.find((item) => item.id === node.parentId);
    if (!parent) return;
    const ps = nodeSize(parent);
    const ns2 = nodeSize(node);
    const startX = parent.x + ps.width;
    const startY = parent.y + ps.height / 2;
    const endX = node.x;
    const endY = node.y + ns2.height / 2;
    const middleX = (startX + endX) / 2;
    const path = document.createElementNS(ns, "path");
    path.setAttribute("class", `connection connection-level-${getNodeDepth(node)}`);
    path.setAttribute("d", `M ${startX} ${startY} C ${middleX} ${startY}, ${middleX} ${endY}, ${endX} ${endY}`);
    connections.appendChild(path);
  });
}

function applyTransform() {
  nodesLayer.style.transform = `translate(${state.panX}px, ${state.panY}px) scale(${state.zoom})`;
  connections.style.transform = `translate(${state.panX}px, ${state.panY}px) scale(${state.zoom})`;
  $("#zoomLabel").textContent = `${Math.round(state.zoom * 100)}%`;
}

async function save() {
  state.title = $("#mapTitle").value;
  if (db) await dbPut(state);
  const index = maps.findIndex((map) => map.id === state.id);
  if (index >= 0) maps[index] = state;
  else maps.push(state);
  localStorage.setItem("mindly-active-map", state.id);
  renderMapList();
}

function addNode(parentId = null, x, y) {
  const parent = state.nodes.find((item) => item.id === parentId);
  let newX = x ?? (parent ? parent.x + 240 : 400);
  let newY = y ?? (parent ? parent.y : 250);
  const id = `n${Date.now()}`;
  state.nodes.push({ id, text: "Chủ đề mới", x: newX, y: newY, parentId });
  state.selectedId = id;
  render();
  save();
  const el = [...nodesLayer.querySelectorAll(".node")].find((item) => item.dataset.id === id);
  const content = el?.querySelector(".node-content");
  if (content) {
    content.contentEditable = "true";
    content.focus();
    document.execCommand("selectAll", false, null);
  }
}

function deleteNode(id) {
  const ids = new Set([id]);
  let changed = true;
  while (changed) {
    changed = false;
    state.nodes.forEach((node) => {
      if (node.parentId && ids.has(node.parentId) && !ids.has(node.id)) {
        ids.add(node.id);
        changed = true;
      }
    });
  }
  state.nodes = state.nodes.filter((node) => !ids.has(node.id));
  if (state.selectedId === id) state.selectedId = null;
  render();
  save();
}

nodesLayer.addEventListener("pointerdown", (event) => {
  const nodeEl = event.target.closest(".node");
  if (!nodeEl) return;
  event.stopPropagation();
  const id = nodeEl.dataset.id;

  if (event.target.closest(".delete-node")) {
    deleteNode(id);
    return;
  }
  if (event.target.closest(".add-child")) {
    const node = state.nodes.find((item) => item.id === id);
    addNode(id, node.x + 240, node.y + 70);
    return;
  }

  state.selectedId = id;
  render();

  const node = state.nodes.find((item) => item.id === id);
  const startX = event.clientX;
  const startY = event.clientY;
  const originX = node.x;
  const originY = node.y;

  const move = (moveEvent) => {
    node.x = originX + (moveEvent.clientX - startX) / state.zoom;
    node.y = originY + (moveEvent.clientY - startY) / state.zoom;
    const el = [...nodesLayer.querySelectorAll(".node")].find((item) => item.dataset.id === id);
    el.style.left = `${node.x}px`;
    el.style.top = `${node.y}px`;
    drawConnections();
  };
  const up = () => {
    window.removeEventListener("pointermove", move);
    window.removeEventListener("pointerup", up);
    save();
  };
  window.addEventListener("pointermove", move);
  window.addEventListener("pointerup", up);
});

nodesLayer.addEventListener("dblclick", (event) => {
  const content = event.target.closest(".node-content");
  if (!content) return;
  content.contentEditable = "true";
  content.focus();
  content.addEventListener("blur", () => {
    content.contentEditable = "false";
    const id = content.closest(".node").dataset.id;
    const node = state.nodes.find((item) => item.id === id);
    node.text = content.textContent.trim() || "Chủ đề";
    save();
  }, { once: true });
});

canvasWrap.addEventListener("dblclick", (event) => {
  if (event.target.closest(".node")) return;
  const rect = canvasWrap.getBoundingRect?.() || canvasWrap.getBoundingClientRect();
  addNode(null, (event.clientX - rect.left - state.panX) / state.zoom, (event.clientY - rect.top - state.panY) / state.zoom);
});

$("#addRootBtn").addEventListener("click", () => addNode(null));
$("#mapTitle").addEventListener("input", save);
$("#newMapBtn").addEventListener("click", createNewMap);

$("#zoomIn").addEventListener("click", () => { state.zoom = Math.min(1.8, state.zoom + 0.1); applyTransform(); });
$("#zoomOut").addEventListener("click", () => { state.zoom = Math.max(0.4, state.zoom - 0.1); applyTransform(); });
$("#fitBtn").addEventListener("click", () => {
  if (state.nodes.length === 0) {
    state.zoom = 1;
    state.panX = 0;
    state.panY = 0;
    applyTransform();
    return;
  }

  const rect = canvasWrap.getBoundingClientRect();
  const padding = window.innerWidth <= 760 ? 32 : 64;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  state.nodes.forEach((node) => {
    const size = nodeSize(node);
    minX = Math.min(minX, node.x);
    minY = Math.min(minY, node.y);
    maxX = Math.max(maxX, node.x + size.width);
    maxY = Math.max(maxY, node.y + size.height);
  });

  const contentWidth = Math.max(1, maxX - minX);
  const contentHeight = Math.max(1, maxY - minY);
  state.zoom = Math.min(
    1.8,
    Math.max(0.15, Math.min(
      (rect.width - padding * 2) / contentWidth,
      (rect.height - padding * 2) / contentHeight
    ))
  );
  state.panX = (rect.width - contentWidth * state.zoom) / 2 - minX * state.zoom;
  state.panY = (rect.height - contentHeight * state.zoom) / 2 - minY * state.zoom;
  applyTransform();
});

let canvasPanning = null;

canvasWrap.addEventListener("pointerdown", (event) => {
  if (event.target.closest(".node")) return;
  if (event.button !== undefined && event.button !== 0) return;

  canvasPanning = {
    startX: event.clientX,
    startY: event.clientY,
    panX: state.panX,
    panY: state.panY,
  };
  canvasWrap.classList.add("panning");
  canvasWrap.setPointerCapture?.(event.pointerId);
});

canvasWrap.addEventListener("pointermove", (event) => {
  if (!canvasPanning) return;
  state.panX = canvasPanning.panX + event.clientX - canvasPanning.startX;
  state.panY = canvasPanning.panY + event.clientY - canvasPanning.startY;
  applyTransform();
});

function stopCanvasPan(event) {
  if (!canvasPanning) return;
  canvasPanning = null;
  canvasWrap.classList.remove("panning");
  if (event?.pointerId !== undefined) {
    canvasWrap.releasePointerCapture?.(event.pointerId);
  }
  save();
}

canvasWrap.addEventListener("pointerup", stopCanvasPan);
canvasWrap.addEventListener("pointercancel", stopCanvasPan);

$("#exportBtn").addEventListener("click", () => {
  save();
  const blob = new Blob([JSON.stringify(state, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `${state.title || "so-do-tu-duy"}.json`;
  a.click();
  URL.revokeObjectURL(url);
});

$("#importBtn").addEventListener("click", () => $("#fileInput").click());
$("#fileInput").addEventListener("change", (event) => {
  const file = event.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => {
    try {
      state = { ...state, ...JSON.parse(reader.result), id: `map-${Date.now()}`, zoom: 1, panX: 0, panY: 0 };
      $("#mapTitle").value = state.title || "Sơ đồ tư duy";
      dbPut(state).then(() => {
        maps.push(state);
        renderMapList();
      });
      render();
      save();
    } catch (_) {
      alert("Không thể đọc file sơ đồ này.");
    }
  };
  reader.readAsText(file);
});

let studyIndex = 0;
let cardFlipped = false;
function openStudy() {
  if (state.nodes.length === 0) return;
  studyIndex = 0;
  cardFlipped = false;
  $("#studyModal").classList.add("open");
  updateCard();
}
function updateCard() {
  const node = state.nodes[studyIndex];
  $("#cardQuestion").textContent = cardFlipped ? `Chi tiết: ${node.text}` : node.text;
  $("#flashcard").classList.toggle("flipped", cardFlipped);
  $("#studyProgress").style.width = `${((studyIndex + 1) / state.nodes.length) * 100}%`;
}
$("#studyBtn").addEventListener("click", openStudy);
$("#flashcardNav").addEventListener("click", openStudy);
$("#closeStudy").addEventListener("click", () => $("#studyModal").classList.remove("open"));
$("#flashcard").addEventListener("click", () => { cardFlipped = !cardFlipped; updateCard(); });
$("#nextCard").addEventListener("click", () => { studyIndex = (studyIndex + 1) % state.nodes.length; cardFlipped = false; updateCard(); });
$("#prevCard").addEventListener("click", () => { studyIndex = (studyIndex - 1 + state.nodes.length) % state.nodes.length; cardFlipped = false; updateCard(); });
$("#studyModal").addEventListener("click", (event) => {
  if (event.target === $("#studyModal")) $("#studyModal").classList.remove("open");
});

initializeDatabase();
