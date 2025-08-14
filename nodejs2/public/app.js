const $ = (sel) => document.querySelector(sel);

const timeline = $("#timeline");
const syslog = $("#syslog");
const dbglog = $("#dbglog");
const finalBox = $("#final");
const runBtn = $("#runBtn");
const topicInput = $("#topic");

function addMessage({ round, persona, utterance, vote }) {
  const wrap = document.createElement("div");
  wrap.className = "msg";
  wrap.innerHTML = `
    <div class="badge">Round ${round}</div>
    <div class="persona ${personaClass(persona)}">${persona}</div>
    <div class="utter">${escapeHtml(utterance)}</div>
    <div class="vote ${voteClass(vote)}">投票: ${vote}</div>
  `;
  timeline.appendChild(wrap);
  timeline.scrollTop = timeline.scrollHeight;
}

function personaClass(name) {
  if (name.includes("メルキオール")) return "mel";
  if (name.includes("バルタザール")) return "bal";
  if (name.includes("カスパー")) return "cas";
  return "other";
}
function voteClass(v) {
  return v === "承認" ? "approve" : (v === "否決" ? "reject" : "hold");
}
function escapeHtml(s) {
  return s.replace(/[&<>"']/g, (m) => ({ "&":"&amp;","<":"&lt;",">":"&gt;","\"":"&quot;","'":"&#039;" }[m]));
}

function pushLog(el, msg, level="INFO") {
  const t = new Date().toLocaleTimeString();
  el.textContent += `[${t}] ${level}: ${msg}\n`;
  el.scrollTop = el.scrollHeight;
}

function setFinal({ rounds, personas, result }) {
  finalBox.innerHTML = `
    <div class="final-row"><b>ラウンド数:</b> ${rounds}</div>
    <div class="final-row"><b>各人格の最終表明:</b></div>
    <ul class="votes">
      <li>メルキオール: <span class="${voteClass(personas["メルキオール"])}">${personas["メルキオール"]}</span></li>
      <li>バルタザール: <span class="${voteClass(personas["バルタザール"])}">${personas["バルタザール"]}</span></li>
      <li>カスパー: <span class="${voteClass(personas["カスパー"])}">${personas["カスパー"]}</span></li>
    </ul>
    <div class="majority">最終結論: <span class="pill ${result === "可決" ? "approve" : (result === "否決" ? "reject" : "hold")}">${result}</span></div>
  `;
}

runBtn.addEventListener("click", () => {
  const topic = topicInput.value.trim();
  if (!topic) {
    alert("議題を入力してください。");
    return;
  }
  // 表示をクリア
  timeline.innerHTML = "";
  syslog.textContent = "";
  dbglog.textContent = "";
  finalBox.innerHTML = "";

  const url = `/debate-stream?topic=${encodeURIComponent(topic)}`;
  const es = new EventSource(url);

  es.addEventListener("message", (e) => {
    try {
      const payload = JSON.parse(e.data);
      addMessage(payload);
    } catch {}
  });

  es.addEventListener("log", (e) => {
    try {
      const { level, msg } = JSON.parse(e.data);
      if (level === "DEBUG") pushLog(dbglog, msg, level);
      else pushLog(syslog, msg, level);
    } catch {}
  });

  es.addEventListener("final", (e) => {
    try {
      const payload = JSON.parse(e.data);
      setFinal(payload);
    } catch {}
    es.close();
  });

  es.onerror = (err) => {
    pushLog(syslog, "SSE connection error/closed", "WARN");
    es.close();
  };
});
