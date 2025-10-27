/* === Ponte mínima com Standard Notes via postMessage === */
const SN = (() => {
  let cached = null;

  function send(action, data = {}) {
    window.parent.postMessage({ action, data }, "*");
  }
  function init(onNote) {
    window.addEventListener("message", (event) => {
      const { action, data } = event.data || {};
      if (action === "note") {
        cached = data;
        onNote(data);
      }
    });
    send("component-registered", { name: "HabitTracker" });
    send("get-note");
  }
  function setContent(text) {
    send("set-note", { content: text });
  }
  return { init, setContent, get cachedNote(){ return cached; } };
})();

/* === Estado persistido dentro da nota ===
Estrutura:
{
  habits: [{ id, name }],
  marks:  { [dateISO]: { [habitId]: true } }
}
Guardamos num bloco JSON delimitado pelos comentários abaixo.
*/
const MARKER_START = "<!-- SN_HABITS_JSON_START -->";
const MARKER_END   = "<!-- SN_HABITS_JSON_END -->";

function extractStateFromNote(text) {
  if (!text) return null;
  const i = text.indexOf(MARKER_START);
  const j = text.indexOf(MARKER_END);
  if (i !== -1 && j !== -1 && j > i) {
    try {
      const json = text.slice(i + MARKER_START.length, j).trim();
      return JSON.parse(json);
    } catch {}
  }
  return null;
}

function injectStateIntoNote(origText, state, mdSummary) {
  const payload = JSON.stringify(state);
  const block = `${MARKER_START}\n${payload}\n${MARKER_END}`;
  let text = origText || "";
  text = text.replace(new RegExp(`${MARKER_START}[\\s\\S]*?${MARKER_END}`), "");
  return `${mdSummary}\n\n${text}\n\n${block}`.trim();
}

/* === Datas utilitárias === */
const toISO = (d) => d.toISOString().slice(0,10);
const todayISO = () => toISO(new Date());
function startOfWeek(d=new Date()) {
  const day = d.getDay(); // 0=domingo
  const copy = new Date(d);
  copy.setDate(d.getDate() - ((day+6)%7));
  copy.setHours(0,0,0,0);
  return copy;
}
function monthMatrix(year, monthIdx) {
  const first = new Date(year, monthIdx, 1);
  const start = startOfWeek(first);
  const grid = [];
  for (let i=0;i<42;i++){ // 6 semanas
    const d = new Date(start); d.setDate(start.getDate()+i);
    grid.push(d);
  }
  return grid;
}

/* === Estado em memória === */
const state = { habits: [], marks: {} };
let viewMode = "week";
const $ = (sel) => document.querySelector(sel);

/* === UI === */
function renderStats() {
  const totals = state.habits.map(h => {
    let count = 0;
    for (const iso in state.marks) if (state.marks[iso][h.id]) count++;
    return { name: h.name, count };
  });
  const streaks = state.habits.map(h => {
    let s=0; let cur=new Date();
    for (;;) {
      const iso = toISO(cur);
      if (state.marks[iso]?.[h.id]) { s++; cur.setDate(cur.getDate()-1); }
      else break;
    }
    return { name: h.name, streak: s };
  });
  const lines = [
    `Hábitos: ${state.habits.length}`,
    ...streaks.map(s => `${s.name}: sequência ${s.streak}`),
  ];
  $("#stats").textContent = lines.join(" · ");
}

function dayCell(dateISO, habitId) {
  const on = !!state.marks[dateISO]?.[habitId];
  const d = document.createElement("button");
  d.className = "day" + (on ? " on" : "");
  d.textContent = dateISO.slice(8,10);
  d.title = `Dia ${dateISO}`;
  d.setAttribute("aria-pressed", on ? "true" : "false");

  d.onclick = () => {
    state.marks[dateISO] = state.marks[dateISO] || {};
    state.marks[dateISO][habitId] = !on || undefined;
    if (!state.marks[dateISO][habitId]) delete state.marks[dateISO][habitId];
    if (Object.keys(state.marks[dateISO]).length === 0) delete state.marks[dateISO];
    render();
    persist();
  };
  return d;
}

function renderGrid() {
  const grid = $("#grid");
  grid.innerHTML = "";
  const frag = document.createDocumentFragment();
  const base = new Date();

  const habits = state.habits.length ? state.habits : [];

  if (viewMode === "week") {
    const start = startOfWeek(base);
    const days = Array.from({length:7},(_,i)=>{ const d=new Date(start); d.setDate(start.getDate()+i); return d; });
    habits.forEach(h => {
      const box = document.createElement("section");
      box.className = "habit";
      const header = document.createElement("div");
      header.className = "habitHeader";
      header.innerHTML = `<div><strong>${h.name}</strong> <span class="badge">(semana)</span></div>`;
      const actions = document.createElement("div");
      actions.className = "habitActions";
      const del = document.createElement("button"); del.textContent = "Excluir";
      del.onclick = () => { state.habits = state.habits.filter(x => x.id !== h.id); render(); persist(); };
      actions.appendChild(del); header.appendChild(actions);
      const daysWrap = document.createElement("div"); daysWrap.className = "days week";
      days.forEach(d => daysWrap.appendChild(dayCell(toISO(d), h.id)));
      box.appendChild(header); box.appendChild(daysWrap); frag.appendChild(box);
    });
  } else {
    const m = monthMatrix(base.getFullYear(), base.getMonth());
    habits.forEach(h => {
      const box = document.createElement("section");
      box.className = "habit";
      const header = document.createElement("div");
      header.className = "habitHeader";
      header.innerHTML = `<div><strong>${h.name}</strong> <span class="badge">(mês)</span></div>`;
      const actions = document.createElement("div");
      actions.className = "habitActions";
      const del = document.createElement("button"); del.textContent = "Excluir";
      del.onclick = () => { state.habits = state.habits.filter(x => x.id !== h.id); render(); persist(); };
      actions.appendChild(del); header.appendChild(actions);
      const daysWrap = document.createElement("div"); daysWrap.className = "days month";
      m.forEach(d => daysWrap.appendChild(dayCell(toISO(d), h.id)));
      box.appendChild(header); box.appendChild(daysWrap); frag.appendChild(box);
    });
  }
  grid.appendChild(frag);
}

function toMarkdownSummary() {
  const base = new Date();
  const title = `### Hábitos – ${base.toLocaleDateString()}`;
  const lines = state.habits.map(h => {
    let total = 0;
    for (const iso in state.marks) if (state.marks[iso][h.id]) total++;
    return `- ${h.name}: ${total} marcações`;
  });
  return [title, ...lines].join("\\n");
}

function persist() {
  const note = SN.cachedNote || {};
  const newText = injectStateIntoNote(note.content || "", state, toMarkdownSummary());
  SN.setContent(newText);
}

function render() {
  renderStats();
  renderGrid();
}

/* === Inicialização === */
document.addEventListener("DOMContentLoaded", () => {
  document.getElementById("addHabit").onclick = () => {
    const input = document.getElementById("habitInput");
    const name = input.value.trim();
    if (!name) return;
    state.habits.push({ id: crypto.randomUUID(), name });
    input.value = "";
    render(); persist();
  };
  document.getElementById("viewMode").onchange = (e) => { viewMode = e.target.value; render(); };
  document.getElementById("exportCsv").onclick = () => {
    const rows = [["date","habit","done"]];
    for (const iso of Object.keys(state.marks).sort()) {
      for (const h of state.habits) {
        rows.push([iso, h.name, state.marks[iso]?.[h.id] ? "1" : "0"]);
      }
    }
    const csv = rows.map(r => r.map(v => `"${String(v).replace(/"/g,'""')}"`).join(",")).join("\\n");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
    a.download = "habitos.csv";
    a.click();
  };

  SN.init((note) => {
    const parsed = extractStateFromNote(note.content);
    if (parsed) {
      state.habits = parsed.habits || [];
      state.marks = parsed.marks || {};
    } else {
      // Estado inicial com exemplo
      const id = crypto.randomUUID();
      state.habits = [{ id, name: "Exercício" }];
      state.marks[todayISO()] = { [id]: true };
      persist();
    }
    render();
  });
});
