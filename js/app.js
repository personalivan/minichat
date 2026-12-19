/* ============================================================
 * MiniChat — мессенджер на Firebase (Auth + Firestore)
 * GitHub Pages (статика) + серверная проверка прав через rules.
 *
 * Роли: admin / moderator / user. Первый зарегистрированный — admin.
 * Права проверяются на сервере (firestore.rules),
 * клиентские проверки — только для удобного UI.
 * ============================================================ */
"use strict";

/* ---------------- Утилиты ---------------- */
function $(id) { return document.getElementById(id); }
function qs(sel) { return document.querySelector(sel); }
function qsa(sel) { return Array.prototype.slice.call(document.querySelectorAll(sel)); }

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, function (c) {
    return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
  });
}
function linkify(text) {
  return escapeHtml(text).replace(/(https?:\/\/[^\s<]+)/g, function (url) {
    return '<a href="' + url + '" target="_blank" rel="noopener noreferrer">' + url + "</a>";
  });
}

function hashStr(s) {
  var h = 0;
  for (var i = 0; i < s.length; i++) { h = (h * 31 + s.charCodeAt(i)) | 0; }
  return Math.abs(h);
}
var AVATAR_COLORS = [["#ff7ab0","#e60023"],["#34d399","#0d7c66"],["#60a5fa","#1a56db"],["#c084fc","#7b1fa2"],["#fb923c","#c2410c"],["#22d3ee","#0e7490"],["#a3e635","#4d7c0f"],["#f87171","#b91c1c"]];
function colorFor(name) {  // градиент для фона аватара
  var c = AVATAR_COLORS[hashStr(name || "?") % AVATAR_COLORS.length];
  return "linear-gradient(135deg, " + c[0] + ", " + c[1] + ")";
}
function solidFor(name) {  // сплошной цвет (подписи автора)
  return AVATAR_COLORS[hashStr(name || "?") % AVATAR_COLORS.length][1];
}
function fmtSize(bytes) {
  if (bytes < 1024) return bytes + " Б";
  if (bytes < 1048576) return (bytes / 1024).toFixed(1) + " КБ";
  return (bytes / 1048576).toFixed(1) + " МБ";
}
function fmtDur(sec) {
  sec = Math.max(0, Math.round(sec));
  return Math.floor(sec / 60) + ":" + ("0" + (sec % 60)).slice(-2);
}

/* Подпись под медиа (фото/голосовое/файл/видео): текст, набранный в поле
   ввода в момент отправки, отображается под медиа — как подпись к фото
   в Telegram */
function makeCaption(text) {
  var cap = document.createElement("div");
  cap.className = "msg-caption";
  cap.textContent = String(text || "").slice(0, 4000);
  return cap;
}

/* Плеер голосового сообщения: кнопка play/пауза + перемотка по дорожке
   (нативный <audio controls> на iPhone открывается системным плеером
   на весь экран и не даёт нормальной перемотки) */
function makeVoicePlayer(src, duration) {
  var wrap = document.createElement("div");
  wrap.className = "voice-player";
  var btn = document.createElement("button");
  btn.type = "button";
  btn.className = "icon-btn sm voice-btn";
  btn.innerHTML = icon("play");
  var track = document.createElement("div");
  track.className = "voice-track";
  var fill = document.createElement("div");
  fill.className = "voice-fill";
  fill.style.width = "0%";
  track.appendChild(fill);
  var time = document.createElement("span");
  time.className = "voice-time";
  time.textContent = fmtDur(duration || 0);
  wrap.appendChild(btn); wrap.appendChild(track); wrap.appendChild(time);

  var audio = new Audio(src);
  audio.preload = "metadata";
  wrap._audio = audio;   // ссылка для тестов (audio не в DOM)
  var dur = duration || 0;
  audio.addEventListener("loadedmetadata", function () {
    if (isFinite(audio.duration) && audio.duration > 0) {
      dur = audio.duration;
      if (!audio.currentTime) time.textContent = fmtDur(dur);
    }
  });
  btn.addEventListener("click", function (e) {
    e.stopPropagation();
    if (audio.paused) { audio.play(); btn.innerHTML = icon("pause"); }
    else { audio.pause(); btn.innerHTML = icon("play"); }
  });
  audio.addEventListener("timeupdate", function () {
    fill.style.width = (dur ? Math.min(100, (audio.currentTime / dur) * 100) : 0) + "%";
    time.textContent = fmtDur(audio.currentTime) + " / " + fmtDur(dur);
  });
  audio.addEventListener("ended", function () {
    btn.innerHTML = icon("play");
    fill.style.width = "0%";
    time.textContent = fmtDur(dur);
  });
  track.addEventListener("click", function (e) {
    e.stopPropagation();
    var r = track.getBoundingClientRect();
    if (!dur || !r.width) return;
    var pct = (e.clientX - r.left) / r.width;
    audio.currentTime = Math.max(0, Math.min(dur - 0.05, pct * dur));
  });
  return wrap;
}
function fmtTime(ts) {
  if (!ts) return "";
  var d = new Date(ts);
  return ("0" + d.getHours()).slice(-2) + ":" + ("0" + d.getMinutes()).slice(-2);
}
function fmtDay(ts) {
  var d = new Date(ts), now = new Date();
  if (d.toDateString() === now.toDateString()) return "Сегодня";
  var y = new Date(now.getTime() - 86400000);
  if (d.toDateString() === y.toDateString()) return "Вчера";
  // прошлые годы — с годом, иначе «1 января» неотличимо от текущего года
  var opts = { day: "numeric", month: "long" };
  if (d.getFullYear() !== now.getFullYear()) opts.year = "numeric";
  return d.toLocaleDateString("ru-RU", opts);
}
function randomId() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 8); }

/* ---------------- Иконки (SVG, stroke) ---------------- */
/* Иконки — настоящий набор Lucide (https://lucide.dev, ISC): 24×24, stroke 2, скругления */
var ICONS = {
  logo: '<svg viewBox="0 0 24 24" fill="none"><defs><linearGradient id="mg-g" x1="0" y1="0" x2="24" y2="24" gradientUnits="userSpaceOnUse"><stop stop-color="#ff5a7a"/><stop offset="1" stop-color="#e60023"/></linearGradient></defs><rect width="24" height="24" rx="7" fill="url(#mg-g)"/><path d="M4.5 18.75 20.25 12 4.5 5.25 4.5 10.5 16.75 12 4.5 13.5z" fill="#fff" transform="translate(12 12) rotate(-30) scale(0.82) translate(-9.936 -13.868)"/></svg>',
  search: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.34-4.34"/></svg>',
  plus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h14"/><path d="M12 5v14"/></svg>',
  send: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M10.03 15.76a3 3 0 0 0-1.8-1.8l-5.71-2.08a1 1 0 0 1 .1-1.8l17-7a1 1 0 0 1 1.3 1.3l-7 17a1 1 0 0 1-1.86-.04z"/><path d="M20.7 3.3 9.34 14.66"/></svg>',
  clip: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m16 6-8.414 8.586a2 2 0 0 0 2.829 2.829l8.414-8.586a4 4 0 1 0-5.657-5.657l-8.379 8.551a6 6 0 1 0 8.485 8.485l8.379-8.551"/></svg>',
  image: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect width="18" height="18" x="3" y="3" rx="2" ry="2"/><circle cx="9" cy="9" r="2"/><path d="m21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21"/></svg>',
  video: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m16 13 5.223 3.482a.5.5 0 0 0 .777-.416V7.87a.5.5 0 0 0-.752-.432L16 10.5"/><rect x="2" y="6" width="14" height="12" rx="2"/></svg>',
  file: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 22a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h8a2.4 2.4 0 0 1 1.704.706l3.588 3.588A2.4 2.4 0 0 1 20 8v12a2 2 0 0 1-2 2z"/><path d="M14 2v5a1 1 0 0 0 1 1h5"/><path d="M10 9H8"/><path d="M16 13H8"/><path d="M16 17H8"/></svg>',
  mic: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 19v3"/><path d="M19 10v2a7 7 0 0 1-14 0v-2"/><rect x="9" y="2" width="6" height="13" rx="3"/></svg>',
  shield: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z"/><path d="m9 12 2 2 4-4"/></svg>',
  logout: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m16 17 5-5-5-5"/><path d="M21 12H9"/><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/></svg>',
  edit: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21.174 6.812a1 1 0 0 0-3.986-3.987L3.842 16.174a2 2 0 0 0-.5.83l-1.321 4.352a.5.5 0 0 0 .623.622l4.353-1.32a2 2 0 0 0 .83-.497z"/><path d="m15 5 4 4"/></svg>',
  trash: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M10 11v6"/><path d="M14 11v6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6"/><path d="M3 6h18"/><path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg>',
  x: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>',
  back: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m12 19-7-7 7-7"/><path d="M19 12H5"/></svg>',
  chatbig: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M2.992 16.342a2 2 0 0 1 .094 1.167l-1.065 3.29a1 1 0 0 0 1.236 1.168l3.413-.998a2 2 0 0 1 1.099.092 10 10 0 1 0-4.777-4.719"/></svg>',
  spinner: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M21 12a9 9 0 1 1-6.219-8.56"/></svg>',
  download: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 15V3"/><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="m7 10 5 5 5-5"/></svg>',
  ban: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><path d="M4.929 4.929 19.07 19.071"/></svg>',
  more: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="5" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="12" cy="19" r="1"/></svg>',
  userplus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><line x1="19" x2="19" y1="8" y2="14"/><line x1="22" x2="16" y1="11" y2="11"/></svg>',
  drive: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M10 16h.01"/><path d="M2.212 11.577a2 2 0 0 0-.212.896V18a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-5.527a2 2 0 0 0-.212-.896L18.55 5.11A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z"/><path d="M21.946 12.013H2.054"/><path d="M6 16h.01"/></svg>',
  user: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>',
  moon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/></svg>',
  volume: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M11 4.702a.705.705 0 0 0-1.203-.498L6.413 7.587A1.4 1.4 0 0 1 5.416 8H3a1 1 0 0 0-1 1v6a1 1 0 0 0 1 1h2.416a1.4 1.4 0 0 1 .997.413l3.383 3.384A.705.705 0 0 0 11 19.298z"/><path d="M16 9a5 5 0 0 1 0 6"/><path d="M19.364 18.364a9 9 0 0 0 0-12.728"/></svg>',
  link: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/></svg>',
  camera: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3l-2.5-3z"/><circle cx="12" cy="13" r="3"/></svg>',
  eye: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M2.062 12.348a1 1 0 0 1 0-.696 10.75 10.75 0 0 1 19.876 0 1 1 0 0 1 0 .696 10.75 10.75 0 0 1-19.876 0"/><circle cx="12" cy="12" r="3"/></svg>',
  eyeoff: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M10.733 5.076a10.744 10.744 0 0 1 11.205 6.575 1 1 0 0 1 0 .696 10.747 10.747 0 0 1-1.444 2.49"/><path d="M14.084 14.158a3 3 0 0 1-4.242-4.242"/><path d="M17.479 17.499a10.75 10.75 0 0 1-15.417-5.151 1 1 0 0 1 0-.696 10.75 10.75 0 0 1 4.446-5.143"/><path d="m2 2 20 20"/></svg>',
  check: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6 9 17l-5-5"/></svg>',
  wifioff: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h.01"/><path d="M8.5 16.429a5 5 0 0 1 7 0"/><path d="M5 12.859a10 10 0 0 1 5.17-2.69"/><path d="M19 12.859a10 10 0 0 0-2.007-1.523"/><path d="M2 8.82a15 15 0 0 1 4.177-2.643"/><path d="M22 8.82a15 15 0 0 0-11.288-3.764"/><path d="m2 2 20 20"/></svg>',
  checkcheck: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M18 6 7 17l-5-5"/><path d="m22 10-7.5 7.5L13 16"/></svg>',
  chevrondown: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m6 9 6 6 6-6"/></svg>',
  reply: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 17 4 12 9 7"/><path d="M20 18v-2a4 4 0 0 0-4-4H4"/></svg>',
  forward: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="15 17 20 12 15 7"/><path d="M4 18v-2a4 4 0 0 1 4-4h12"/></svg>',
  music: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/></svg>',
  chevdown: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m6 9 6 6 6-6"/></svg>',
  play: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M6 3l14 9-14 9V3z"/></svg>',
  pause: '<svg viewBox="0 0 24 24" fill="currentColor"><rect x="5" y="3" width="5" height="18" rx="1"/><rect x="14" y="3" width="5" height="18" rx="1"/></svg>'
};
function icon(name) { return ICONS[name] || ""; }
var iconSeq = 0;
function renderIcons(root) {
  (root || document).querySelectorAll("[data-icon]").forEach(function (el) {
    if (el.querySelector("svg")) return;   // уже отрисовано — не затираем текст
    var text = "";
    var extras = [];                        // элементы besides иконки/текста (напр. переключатель)
    el.childNodes.forEach(function (n) {
      if (n.nodeType === 3) text += n.textContent;
      else extras.push(n);
    });
    var svg = icon(el.getAttribute("data-icon"));
    // Уникальный id градиента для каждого экземпляра: ссылка url(#mg-g) на
    // первый в документе экземпляр ломается, если он внутри display:none
    // (скрытые экраны входа/настройки) — квадрат логотипа перестаёт краситься.
    if (svg.indexOf("mg-g") !== -1) {
      iconSeq += 1;
      svg = svg.split("mg-g").join("mg-g" + iconSeq);
    }
    el.innerHTML = svg +
      (text.trim() ? '<span class="icon-label">' + text.trim() + "</span>" : "");
    extras.forEach(function (n) { el.appendChild(n); });
  });
}

/* ---------------- Toast ---------------- */
var toastTimer = null;
function toast(text) {
  var el = $("toast");
  el.textContent = text;
  el.classList.remove("hidden");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(function () { el.classList.add("hidden"); }, 3000);
}

/* ---------------- Модальное подтверждение (вместо window.confirm) ---------------- */
function uiConfirm(opts) {
  opts = opts || {};
  return new Promise(function (resolve) {
    var backdrop = document.createElement("div");
    backdrop.className = "confirm-backdrop";
    var card = document.createElement("div");
    card.className = "confirm-card";

    var ico = document.createElement("div");
    ico.className = "confirm-ico";
    ico.innerHTML = icon(opts.icon || "trash");

    var title = document.createElement("h3");
    title.className = "confirm-title";
    title.textContent = opts.title || "Подтвердите действие";

    var text = document.createElement("p");
    text.className = "confirm-text muted";
    text.textContent = opts.text || "";

    var row = document.createElement("div");
    row.className = "confirm-row";
    var cancel = document.createElement("button");
    cancel.className = "btn-secondary";
    cancel.textContent = "Отмена";
    var ok = document.createElement("button");
    ok.className = "btn-danger";
    ok.textContent = opts.okLabel || "Удалить";

    var close = function (val) {
      document.removeEventListener("keydown", onKey);
      backdrop.remove();
      resolve(val);
    };
    var onKey = function (e) {
      if (e.key === "Escape") close(false);
      if (e.key === "Enter") close(true);
    };
    document.addEventListener("keydown", onKey);
    cancel.addEventListener("click", function () { close(false); });
    ok.addEventListener("click", function () { close(true); });
    backdrop.addEventListener("click", function (e) { if (e.target === backdrop) close(false); });

    row.appendChild(cancel);
    row.appendChild(ok);
    card.appendChild(ico);
    card.appendChild(title);
    card.appendChild(text);
    card.appendChild(row);
    backdrop.appendChild(card);
    document.body.appendChild(backdrop);
    ok.focus();
  });
}

/* ---------------- Состояние ---------------- */
var MAX_FILE = 500 * 1024;                // 500 КБ: медиа хранится base64 в Firestore (лимит документа 1 МБ)
var SEND_INTERVAL_MS = 600;               // анти-спам: не чаще раза в 600 мс
var lastSendAt = 0;

var state = {
  fb: null,           // {auth, db}
  user: null,         // firebase user
  me: null,           // документ users/{uid} {nickname, role, banned, mutedUntil, photo, reads}
  users: {},          // uid -> профиль (кэш для отрисовки)
  rooms: [],          // [{id, name, lastTs}]
  room: null,         // текущая комната {id, name}
  msgs: {},           // id -> данные сообщения
  msgOrder: [],       // отсортированные id
  msgsEnd: true,      // старые сообщения загружены не все (пагинация «ещё»)
  oldIds: {},         // id сообщений, дозагруженных кнопкой «ещё» (вне живого окна)
  outbox: [],         // неотправленные сообщения [{roomId, ref, data}]
  unsub: { rooms: null, msgs: null, users: null, meDoc: null, typing: null },
  editingId: null,
  replyTo: null,      // {id, nick, text} — сообщение, на которое отвечаем
  // Стейджинг вложения до отправки: { media: {kind, dataUrl, mime, name, size} | null,
  // voice: {dataUrl, dur} | null } — фото/файл и голосовое собираются в одно
  // сообщение, текст из поля ввода становится подписью
  pending: null,
  mediaRecorder: null,
  recChunks: [],
  recTimer: null,
  recStarted: 0,
  // Непрочитанные: последний виденный lastTs по каждой комнате
  lastRoomTs: {},
  roomsSeen: false,
  // Ссылка-приглашение: ?join=<roomId>&code=<код>
  pendingJoin: null,
  lastTypingSent: 0,
  lastReadMark: {},
  // Базлайн разделителя «Непрочитанные» — серверное время новейшего
  // прочитанного сообщения текущей комнаты (обновляется у низа)
  unreadSince: 0,
  // Разделение чатов как в Telegram: all / dm / groups
  roomFilter: (function () { try { return localStorage.getItem("mg-room-filter") || "all"; } catch (e) { return "all"; } })(),
  // Размеры пагинации сообщений: живое окно (real-time) и страница «ещё»
  _loadingOlder: false,
  _keepScroll: null
};

var MSGS_WINDOW = 30;   // живое окно real-time (остальное — по кнопке «ещё»)
var OLDER_PAGE = 30;    // сколько старых сообщений догружать за раз

var authErrorTexts = {
  "auth/email-already-in-use": "Этот email уже зарегистрирован",
  "auth/invalid-email": "Некорректный email",
  "auth/weak-password": "Пароль слишком короткий (минимум 6 символов)",
  "auth/user-not-found": "Пользователь не найден",
  "auth/wrong-password": "Неверный пароль",
  "auth/invalid-credential": "Неверный email или пароль",
  "auth/invalid-login-credential": "Неверный пароль",
  "auth/invalid-login-credentials": "Неверный пароль",
  "auth/requires-recent-login": "Для этого действия войдите заново и повторите",
  "auth/missing-password": "Введите пароль",
  "auth/too-many-requests": "Слишком много попыток входа. Подождите минуту",
  "auth/network-request-failed": "Ошибка сети. Проверьте подключение"
};
function authErrorText(err) {
  return authErrorTexts[err && err.code] || "Ошибка: " + ((err && err.message) || "неизвестно");
}

function configReady() {
  return FIREBASE_CONFIG && FIREBASE_CONFIG.apiKey &&
         String(FIREBASE_CONFIG.apiKey).indexOf("НАСТОЯЩИЙ") === -1;
}

/* ---------------- Инициализация Firebase ---------------- */
function initFirebase() {
  firebase.initializeApp(FIREBASE_CONFIG);
  // App Check (reCAPTCHA v3) — защита квот от ботов. Ключ берётся из
  // firebase-config.js; пустая строка = выключено. В консоли достаточно
  // режима «Мониторинг» — ничего не блокируется.
  try {
    if (FIREBASE_CONFIG.appCheckSiteKey) {
      firebase.appCheck().activate(FIREBASE_CONFIG.appCheckSiteKey, true);
    }
  } catch (e) { console.warn("App Check:", e); }
  state.fb = {
    auth: firebase.auth(),
    db: firebase.firestore()
  };
  // Оффлайн-устойчивость: Firestore кеширует базу в IndexedDB — недавние чаты
  // открываются без сети, а отправленные в оффлайне сообщения уходят сами,
  // как только связь появится. Должно вызываться до первых запросов.
  try { state.fb.db.enableIndexedDbPersistence().catch(function () {}); } catch (e) {}
}

/* ---------------- Показ экранов ---------------- */
function showScreen(name) {
  ["setup-screen", "splash-screen", "auth-screen", "app", "blocked-screen"].forEach(function (id) {
    $(id).classList.add("hidden");
  });
  $(name).classList.remove("hidden");
}

/* ============================================================
 * AUTH
 * ============================================================ */
function switchAuthTab(tab) {
  $("tab-login").classList.toggle("active", tab === "login");
  $("tab-register").classList.toggle("active", tab === "register");
  $("login-form").classList.toggle("hidden", tab !== "login");
  $("register-form").classList.toggle("hidden", tab !== "register");
}

function setAuthBusy(busy) {
  $("auth-spinner").classList.toggle("hidden", !busy);
  $("auth-error").textContent = "";
  qs("#login-form .btn-primary").disabled = busy;
  qs("#register-form .btn-primary").disabled = busy;
}

/* Регистрация может быть отключена администратором (meta/app.regDisabled) */
function registrationDisabled() {
  return state.fb.db.collection("meta").doc("app").get()
    .then(function (d) { return !!(d.exists && d.data().regDisabled); })
    .catch(function () { return false; });
}

function register(nickname, email, password) {
  if (!nickname || nickname.trim().length < 2) { $("auth-error").textContent = "Введите имя (мин. 2 символа)"; return; }
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) { $("auth-error").textContent = "Введите корректный email"; return; }
  if (!password || password.length < 6) { $("auth-error").textContent = "Пароль: минимум 6 символов"; return; }
  setAuthBusy(true);
  registrationDisabled().then(function (dis) {
    if (dis) {
      setAuthBusy(false);
      $("auth-error").textContent = "Регистрация временно отключена администратором";
      return;
    }
    // ВАЖНО: setAuthBusy(false) очищает auth-error — текст ошибки ставим ПОСЛЕ него
    return state.fb.auth.createUserWithEmailAndPassword(email.trim(), password)
      .then(function (cred) { setAuthBusy(false); return ensureProfile(cred.user, nickname.trim()); })
      .catch(function (err) { setAuthBusy(false); $("auth-error").textContent = authErrorText(err); });
  });
}

function login(email, password) {
  if (!email || !email.trim()) { $("auth-error").textContent = "Введите email"; return; }
  if (!password) { $("auth-error").textContent = "Введите пароль"; return; }
  setAuthBusy(true);
  // ВАЖНО: setAuthBusy(false) очищает auth-error — текст ошибки ставим ПОСЛЕ него
  state.fb.auth.signInWithEmailAndPassword(email.trim(), password)
    .then(function () { setAuthBusy(false); })
    .catch(function (err) { setAuthBusy(false); $("auth-error").textContent = authErrorText(err); });
}

/* Создание профиля. Первый пользователь (мета-документ ещё не создан)
   становится администратором — атомарно, через batch, проверяется rules.
   Идемпотентно: если профиль уже есть — ничего не перезаписываем
   (иначе параллельный вызов может «разжаловать» только что созданного админа). */
function ensureProfile(user, nickname) {
  if (state._ensuringProfile) return Promise.resolve(null);
  state._ensuringProfile = true;
  var done = function (v) { state._ensuringProfile = false; return v; };
  var db = state.fb.db;
  var bootRef = db.collection("meta").doc("boot");
  return db.runTransaction(function (tx) {
    var userRef = db.collection("users").doc(user.uid);
    return tx.get(userRef).then(function (userDoc) {
      if (userDoc.exists) { return null; }   // профиль уже создан — не трогаем
      return tx.get(bootRef).then(function (bootDoc) {
        var isFirst = !bootDoc.exists;
        var data = {
          nickname: nickname || ("user" + user.uid.slice(0, 5)),
          email: user.email || "",
          role: isFirst ? "admin" : "user",
          banned: false,
          mutedUntil: 0,
          createdAt: firebase.firestore.FieldValue.serverTimestamp()
        };
        tx.set(userRef, data);
        if (isFirst) { tx.set(bootRef, { owner: user.uid, at: Date.now() }); }
        return data;
      });
    });
  }).then(done, function (err) {
    done();
    // Проиграли гонку за «первого» — создаём обычный профиль (если его ещё нет)
    console.warn("bootstrap race:", err && err.code);
    var ref = state.fb.db.collection("users").doc(user.uid);
    return ref.get().then(function (d) {
      if (d.exists) return null;
      return ref.set({
        nickname: nickname || ("user" + user.uid.slice(0, 5)),
        email: user.email || "",
        role: "user",
        banned: false,
        mutedUntil: 0,
        createdAt: firebase.firestore.FieldValue.serverTimestamp()
      }, { merge: true });
    });
  });
}

/* ============================================================
 * ВХОД В ПРИЛОЖЕНИЕ
 * ============================================================ */
function enterApp() {
  showScreen("app");
  renderIcons(document);

  // Подписка на свой профиль (роль, бан — realtime)
  if (state.unsub.meDoc) state.unsub.meDoc();
  state.unsub.meDoc = state.fb.db.collection("users").doc(state.user.uid)
    .onSnapshot(function (snap) {
      if (!snap.exists) { ensureProfile(state.user, "user" + state.user.uid.slice(0, 5)); return; }
      state.me = snap.data();
      state.me.__id = snap.id;
      if (state.me.banned) { showBlocked(); return; }
      renderMyInfo();
      $("admin-btn").classList.toggle("hidden", state.me.role !== "admin" && state.me.role !== "moderator");
    });

  // Кэш всех пользователей (для имён, цветов и админ-панели)
  if (state.unsub.users) state.unsub.users();
  state.unsub.users = state.fb.db.collection("users")
    .onSnapshot(function (snap) {
      snap.forEach(function (d) { state.users[d.id] = d.data(); state.users[d.id].__id = d.id; });
      if (!$("admin-panel").classList.contains("hidden")) renderAdminList();
      // Изменились отметки прочтения участников открытого чата — обновить
      // галочки «прочитано» (позицию скролла сохраняем: это фоновое событие)
      if (state.room && !$("chat-view").classList.contains("hidden")) {
        var sig = membersReadSignature();
        if (sig !== state._lastReadSig) {
          state._lastReadSig = sig;
          keepPosRender();
        }
      }
      renderChatSub();
    });

  startLastSeen();
  subscribeRooms();
  outboxLoad(state.user.uid);   // восстановить неотправленные с прошлого раза
}

function showBlocked() {
  showScreen("blocked-screen");
}

function renderMyInfo() {
  var av = $("my-avatar");
  paintAvatar(av, state.me);
  av.title = state.me.nickname + " · " + roleLabel(state.me.role);
  $("menu-nickname").textContent = state.me.nickname + " · " + roleLabel(state.me.role);
  $("menu-email").textContent = state.user.email || "";
}

/* ---------------- Аватары (буква на градиенте или фото) ---------------- */
function paintAvatar(el, u) {
  u = u || {};
  if (u.photo) {
    el.innerHTML = "";
    var img = document.createElement("img");
    img.src = u.photo;
    img.alt = "";
    el.appendChild(img);
    el.style.background = "var(--pill)";
  } else {
    el.innerHTML = "";
    el.style.background = colorFor(u.nickname);
    el.textContent = (u.nickname || "?").charAt(0);
  }
}

/* ============================================================
 * ТЁМНАЯ ТЕМА
 * ============================================================ */
function themeDark() {
  return document.documentElement.getAttribute("data-theme") === "dark";
}
function setTheme(dark, save) {
  document.documentElement.setAttribute("data-theme", dark ? "dark" : "light");
  if (save) {
    try { localStorage.setItem("mg-theme", dark ? "dark" : "light"); } catch (e) {}
  }
  var t = $("theme-toggle");
  if (t) t.checked = dark;
}

/* ============================================================
 * ЗВУК И УВЕДОМЛЕНИЯ О НОВЫХ СООБЩЕНИЯХ
 * ============================================================ */
function soundOn() {
  try { return localStorage.getItem("mg-sound") !== "off"; } catch (e) { return true; }
}
function setSound(on) {
  try { localStorage.setItem("mg-sound", on ? "on" : "off"); } catch (e) {}
  var t = $("sound-toggle");
  if (t) t.checked = on;
}
// Выбор мелодии уведомления: три встроенных сигнала, хранится в localStorage
var SOUND_KINDS = [
  { id: "pop", name: "Поп", notes: [[880, 0], [1174, 0.12]] },
  { id: "bell", name: "Колокольчик", notes: [[1046, 0], [1568, 0.12]] },
  { id: "pulse", name: "Пульс", notes: [[523, 0], [523, 0.14], [659, 0.28]] }
];
function soundKind() {
  var id = null;
  try { id = localStorage.getItem("mg-sound-kind"); } catch (e) {}
  for (var i = 0; i < SOUND_KINDS.length; i++) {
    if (SOUND_KINDS[i].id === id) return SOUND_KINDS[i];
  }
  return SOUND_KINDS[0];
}
function setSoundKind(id) {
  try { localStorage.setItem("mg-sound-kind", id); } catch (e) {}
}
// Короткий сигнал через WebAudio (без файлов) — ноты текущей мелодии
function playPop() {
  try {
    var Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    var ctx = state._audioCtx || (state._audioCtx = new Ctx());
    if (ctx.state === "suspended") ctx.resume();
    soundKind().notes.forEach(function (note) {
      var freq = note[0], offset = note[1];
      var o = ctx.createOscillator(), g = ctx.createGain();
      o.connect(g); g.connect(ctx.destination);
      o.type = "sine";
      o.frequency.value = freq;
      var t0 = ctx.currentTime + offset;
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(0.09, t0 + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.22);
      o.start(t0); o.stop(t0 + 0.24);
    });
  } catch (e) {}
}
function notifyNewMsg(room, text) {
  if (soundOn()) playPop();
  showMsgPopup(room, text);
  // Системное уведомление — только когда вкладка не видна и разрешение выдано
  if (document.hidden && "Notification" in window && Notification.permission === "granted") {
    try {
      var n = new Notification("MiniChat · " + room.name, { body: text || "Новое сообщение", tag: room.id });
      n.onclick = function () { window.focus(); n.close(); };
    } catch (e) {}
  }
}

/* Всплывающая карточка нового сообщения внутри приложения (работает и на iPhone,
   где системные Web-уведомления недоступны). Клик — открыть чат. */
function showMsgPopup(room, text) {
  var p = $("msg-popup");
  if (!p) return;
  p.innerHTML = "";
  var rTitle = roomTitle(room);
  var ava = document.createElement("div");
  ava.className = "avatar msg-popup-ava";
  paintAvatar(ava, { nickname: rTitle });
  var body = document.createElement("div");
  body.className = "msg-popup-body";
  var title = document.createElement("div");
  title.className = "msg-popup-title";
  title.textContent = rTitle;
  var txt = document.createElement("div");
  txt.className = "msg-popup-text";
  var t = String(text || "Новое сообщение");
  // Превью пишет отправитель («Вы: …» — это его «Вы»); чужой префикс срезаем
  if (room.lastUid && room.lastUid !== state.user.uid && t.indexOf("Вы: ") === 0) t = t.slice(4);
  txt.textContent = t;
  body.appendChild(title); body.appendChild(txt);
  var close = document.createElement("button");
  close.className = "msg-popup-close";
  close.title = "Закрыть";
  close.innerHTML = icon("x");
  close.addEventListener("click", function (e) {
    e.stopPropagation();
    p.classList.add("hidden");
  });
  p.appendChild(ava); p.appendChild(body); p.appendChild(close);
  p.onclick = function () {
    p.classList.add("hidden");
    openRoom(roomTitle(room), room.id, { skipWrite: !!room.dm });
  };
  p.classList.add("hidden");     // перезапуск анимации
  void p.offsetWidth;
  p.classList.remove("hidden");
  clearTimeout(state._popupTimer);
  state._popupTimer = setTimeout(function () { p.classList.add("hidden"); }, 6000);
}

function roleLabel(role) {
  return { admin: "администратор", moderator: "модератор", user: "пользователь" }[role] || role;
}
function isMod() { return state.me && (state.me.role === "admin" || state.me.role === "moderator"); }
function isAdmin() { return state.me && state.me.role === "admin"; }

/* ============================================================
 * КОМНАТЫ
 * ============================================================ */
// Id нового чата — случайный: имя больше не влияет на id (чат можно
// переименовать), а имя-производный id мог совпасть с чужим чатом
// и дать «Нет доступа» при создании.
function freshRoomId() {
  return "chat-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 8);
}

function subscribeRooms() {
  if (state.unsub.rooms) state.unsub.rooms();
  // Приватность: пользователь видит только чаты, куда его пригласили
  // (или которые сам создал) — фильтр по members на сервере
  state.unsub.rooms = state.fb.db.collection("rooms")
    .where("members", "array-contains", state.user.uid)
    .onSnapshot(function (snap) {
      state.rooms = [];
      snap.forEach(function (d) {
        var v = d.data();
        state.rooms.push({ id: d.id, name: v.name || d.id, dm: v.dm || null, lastTs: v.lastTs ? v.lastTs.toMillis() : 0, lastText: v.lastText || "", lastUid: v.lastUid || "", members: v.members || [], owner: v.owner || "", admins: v.admins || [], joinCode: v.joinCode || "" });
      });
      state.rooms.sort(function (a, b) { return b.lastTs - a.lastTs; });

      // Новые сообщения в фоне: звук + уведомление (если комната не открыта
      // на виду). При первом снимке просто запоминаем текущее состояние.
      state.rooms.forEach(function (r) {
        var prev = state.lastRoomTs[r.id] || 0;
        if (state.roomsSeen && r.lastTs > prev) {
          var visibleNow = state.room && state.room.id === r.id && !document.hidden;
          if (!visibleNow) notifyNewMsg(r, r.lastText);
        }
        state.lastRoomTs[r.id] = Math.max(prev, r.lastTs);
      });
      state.roomsSeen = true;

      renderRoomList();
      if (state.room) {
        // В личном диалоге заголовок — ник собеседника (у каждой стороны свой)
        var rr = currentRoom();
        if (rr) { $("chat-title").textContent = roomTitle(rr); renderRoomAvatar(); }
        refreshChatControls();
        renderChatSub();
      }
      if (state.pendingJoin) tryJoinFromLink();

      // Вкладки «Хранилище»/«Статистика» админки обновляются сами, пока
      // открыты (пересчёт дорогой — читает все комнаты, поэтому с паузой)
      if (!$("admin-panel").classList.contains("hidden") &&
          !$("admin-storage").classList.contains("hidden")) {
        clearTimeout(state.storageTimer);
        state.storageTimer = setTimeout(renderAdminStorage, 1500);
      }
      if (!$("admin-panel").classList.contains("hidden") &&
          !$("admin-stats").classList.contains("hidden")) {
        clearTimeout(state.statsTimer);
        state.statsTimer = setTimeout(renderAdminStats, 1500);
      }
    }, function (err) { console.warn("rooms:", err.message); });
}

function openRoom(name, forceId, opts) {
  opts = opts || {};
  name = String(name || "").trim().replace(/\s+/g, " ").slice(0, 32);
  if (!name) return;
  // Если комната с таким названием уже есть (например, чат переименовали) —
  // открываем её существующий документ, иначе сообщения «останутся» в старом
  var existing = null;
  state.rooms.forEach(function (r) {
    if (forceId ? r.id === forceId : r.name.toLowerCase() === name.toLowerCase()) existing = r;
  });
  var id = (forceId || existing) ? (forceId || existing.id) : freshRoomId();
  var ref = state.fb.db.collection("rooms").doc(id);

  // Новая комната: создатель — владелец и первый участник.
  // Существующую не трогаем (merge без members, чтобы не затереть список участников).
  // skipWrite: ДМ-комнату открываем без записи — её создал собеседник со своим
  // именем, а запись чужого имени правила бы не пропустили.
  var initData = (existing || forceId)
    ? (opts.skipWrite ? null : { name: name })
    : { name: name, owner: state.user.uid, members: [state.user.uid], admins: [state.user.uid], createdBy: state.user.uid, createdAt: firebase.firestore.FieldValue.serverTimestamp() };
  (initData ? ref.set(initData, { merge: true }) : Promise.resolve())
    .then(function () {
      if (state.unsub.msgs) state.unsub.msgs();
      if (state.unsub.typing) { state.unsub.typing(); state.unsub.typing = null; }
      state.room = { id: id, name: name };
      state.msgs = {};
      state.msgOrder = [];
      state.msgsEnd = false;
      state.oldIds = {};
      state._loadingOlder = false;
      state._searchCache = null;   // кеш поиска — только на комнату
      closeMsgSearch();
      resetCompose();
      state.pending = null;
      renderPending();
      restoreDraft(id); // черновик чата возвращается в поле ввода

      $("chat-placeholder").classList.add("hidden");
      $("chat-view").classList.remove("hidden");
      document.querySelector(".app").classList.add("chat-open");
      autoGrow($("msg-input")); // пересчитать высоту, пока textarea уже видимая
      $("chat-title").textContent = name;
      renderRoomAvatar();
      renderChatSub();
      refreshChatControls();
      markRoomRead(id);
      // базлайн «непрочитанных» обнулить: первый снапшот заполнит его
      // серверным временем новейшего сообщения (при открытии всё прочитано)
      state.unreadSince = 0;

      state.unsub.msgs = ref.collection("messages")
        .orderBy("createdAt", "desc").limit(MSGS_WINDOW)
        .onSnapshot(function (snap) {
          snap.docChanges().forEach(function (ch) {
            // «removed» также срабатывает, когда документ просто вытеснился
            // из живого окна новыми сообщениями — такие (догруженные кнопкой
            // «ещё») оставляем на месте, убираем только реально удалённые
            if (ch.type === "removed" && !state.oldIds[ch.doc.id]) { delete state.msgs[ch.doc.id]; }
            else if (ch.type !== "removed") { state.msgs[ch.doc.id] = ch.doc.data(); state.msgs[ch.doc.id].__id = ch.doc.id; }
          });
          // сообщение из отложенных подтвердилось сервером — убрать из отложенных
          state.outbox = state.outbox.filter(function (o) {
            if (state.msgs[o.ref.id]) { outboxDel(o.msgId || o.ref.id); return false; }
            return true;
          });
          if (state.outbox.length) renderMessages();
          state.msgOrder = Object.keys(state.msgs).sort(function (a, b) {
            // сообщение с ещё не подтверждённым serverTimestamp (createdAt=null)
            // — самое новое: иначе оно при перерисовке улетает вверх списка
            return (state.msgs[a].createdAt ? state.msgs[a].createdAt.toMillis() : Infinity) -
                   (state.msgs[b].createdAt ? state.msgs[b].createdAt.toMillis() : Infinity);
          });
          renderMessages();
          // читаем только то, что реально видно: если пользователь прокрутил
          // вверх — новые сообщения остаются «непрочитанными» на кнопке «вниз»
          var box = $("messages");
          var nearBottom = !box.scrollHeight ||
            box.scrollHeight - box.scrollTop - box.clientHeight < 120;
          if (nearBottom) { markRoomRead(id); state.unreadSince = newestMsgTs(); }
        }, function (err) { toast("Нет доступа: " + err.message); });

      // Индикатор «печатает…»: слушаем подколлекцию typing.
      // Статус «живёт» 5 секунд после последнего события — гасим по таймеру,
      // потому что новый снапшот при этом не приходит.
      state.unsub.typing = ref.collection("typing")
        .onSnapshot(function (tsnap) {
          state._typingDocs = tsnap.docs.map(function (td) {
            var v = td.data();
            return { id: td.id, name: v.name || "?", ts: v.ts ? v.ts.toMillis() : 0 };
          });
          renderTyping();
        }, function () {});

      renderRoomList();
      $("msg-input").focus();
    })
    .catch(function (err) {
      if (err && err.code === "permission-denied") toast("Нет доступа: вас не пригласили в этот чат");
      else toast("Не удалось открыть чат: " + ((err && err.message) || ""));
    });
}

/* ---------------- Пагинация: подгрузка старых сообщений ---------------- */
// Перерисовать чат, не улетая вниз (фоновые обновления и «ещё»)
function keepPosRender() {
  var box = $("messages");
  state._keepScroll = box ? { h: box.scrollHeight, top: box.scrollTop } : null;
  renderMessages();
}
function loadOlder() {
  if (!state.room || state.msgsEnd || state._loadingOlder || !state.msgOrder.length) return;
  state._loadingOlder = true;
  var btn = $("older-btn");
  if (btn) { btn.disabled = true; btn.textContent = "Загружаем…"; }
  // старейшее сообщение с ПОДТВЕРЖДЁННЫМ временем: только что отправленное
  // (createdAt ещё null от latency compensation) сортируется первым, но
  // startAfter(null) вернул бы пусто и ошибочно «закрыл» историю
  var oldest = null;
  for (var i = 0; i < state.msgOrder.length; i++) {
    if (state.msgs[state.msgOrder[i]].createdAt) { oldest = state.msgs[state.msgOrder[i]]; break; }
  }
  if (!oldest) {
    state._loadingOlder = false;
    if (btn) { btn.disabled = false; btn.textContent = "Показать ещё сообщения"; }
    return;
  }
  state.fb.db.collection("rooms").doc(state.room.id).collection("messages")
    .orderBy("createdAt", "desc").startAfter(oldest.createdAt).limit(OLDER_PAGE)
    .get()
    .then(function (snap) {
      snap.forEach(function (d) {
        state.msgs[d.id] = d.data(); state.msgs[d.id].__id = d.id;
        state.oldIds[d.id] = true;
      });
      // пересобрать порядок — иначе дозагруженное не попадёт в отрисовку
      state.msgOrder = Object.keys(state.msgs).sort(function (a, b) {
        return (state.msgs[a].createdAt ? state.msgs[a].createdAt.toMillis() : Infinity) -
               (state.msgs[b].createdAt ? state.msgs[b].createdAt.toMillis() : Infinity);
      });
      if (snap.empty || snap.size < OLDER_PAGE) state.msgsEnd = true;
      state._loadingOlder = false;
      keepPosRender();
    })
    .catch(function () {
      state._loadingOlder = false;
      toast("Не удалось загрузить историю");
      var b = $("older-btn");
      if (b) { b.disabled = false; b.textContent = "Показать ещё сообщения"; }
    });
}

/* ---------------- Кнопка «вниз» + счётчик непрочитанных ---------------- */
function updateScrollDownBtn() {
  var box = $("messages"), btn = $("scroll-down-btn");
  if (!box || !btn || !state.room) { if (btn) btn.classList.add("hidden"); return; }
  var far = box.scrollHeight - box.scrollTop - box.clientHeight > 400;
  btn.classList.toggle("hidden", !far);
  if (!far) return;
  var myRead = ((state.me || {}).reads || {})[state.room.id] || 0;
  var n = 0;
  state.msgOrder.forEach(function (id) {
    var m = state.msgs[id];
    if (m && m.uid !== state.user.uid && m.createdAt && m.createdAt.toMillis() > myRead) n++;
  });
  var badge = $("sd-badge");
  badge.classList.toggle("hidden", !n);
  badge.textContent = n > 99 ? "99+" : n;
}

/* ---------------- Галочки «прочитано» ---------------- */
// Сигнатура отметок прочтения участников открытого чата — чтобы
// перерисовывать пузыри только когда реально кто-то что-то прочитал
function membersReadSignature() {
  var r = currentRoom();
  if (!r) return "";
  var s = "";
  (r.members || []).forEach(function (uid) {
    s += uid.slice(0, 4) + ":" + (((state.users[uid] || {}).reads || {})[r.id] || 0) + "|";
  });
  return s;
}
// Все остальные участники прочитали это сообщение?
function othersReadMsg(m) {
  var r = currentRoom();
  if (!r || m.uid !== state.user.uid) return false;
  var ts = m.createdAt ? m.createdAt.toMillis() : 0;
  if (!ts) return false;
  var members = r.members || [];
  for (var i = 0; i < members.length; i++) {
    if (members[i] === state.user.uid) continue;
    var u = state.users[members[i]];
    if (!u) return false;
    if ((((u.reads || {})[r.id]) || 0) < ts) return false;
  }
  return true;
}

/* ---------------- Онлайн-статусы («был(а) 5 мин назад») ---------------- */
function startLastSeen() {
  if (state._lastSeenTimer) clearInterval(state._lastSeenTimer);
  var touch = function () {
    state.fb.db.collection("users").doc(state.user.uid)
      .update({ lastSeen: firebase.firestore.FieldValue.serverTimestamp() })
      .catch(function () {});
  };
  touch();
  state._lastSeenTimer = setInterval(function () {
    touch();
    renderChatSub(); // обновить «N мин назад» без снапшота
  }, 60000);
  document.addEventListener("visibilitychange", function () {
    if (!document.hidden && state.user) touch();
  });
}
function fmtLastSeen(ms) {
  if (!ms) return "давно не был(а) в сети";
  var d = Date.now() - ms;
  if (d < 70 * 1000) return "в сети";
  if (d < 60 * 60 * 1000) return "был(а) " + Math.max(1, Math.floor(d / 60000)) + " мин назад";
  if (d < 24 * 60 * 60 * 1000) return "был(а) " + Math.floor(d / 3600000) + " ч назад";
  return "был(а) " + fmtDay(ms);
}
// Подпись под заголовком чата: статус собеседника (ДМ) или число участников
function renderChatSub() {
  var el = $("chat-sub");
  if (!el || !state.room) { if (el) el.textContent = ""; return; }
  var r = currentRoom();
  if (!r) { el.textContent = ""; return; }
  if (r.dm && r.dm.length === 2) {
    var other = r.dm[0] === state.user.uid ? r.dm[1] : r.dm[0];
    var u = state.users[other] || {};
    var ms = u.lastSeen ? u.lastSeen.toMillis() : 0;
    var online = ms && Date.now() - ms < 70 * 1000;
    el.textContent = fmtLastSeen(ms);
    el.classList.toggle("online", !!online);
  } else {
    el.textContent = (r.members ? r.members.length : 0) + " участников";
    el.classList.remove("online");
  }
}

/* ---------------- Личные диалоги («написать пользователю») ----------------
   Комната вида dm-<uid1>-<uid2> (uid по алфавиту) — детерминированный id,
   поэтому диалог всегда один, кто бы его ни начал. Имя в документе — ник
   собеседника со стороны создателя; в интерфейсе у каждого заголовок свой
   (roomTitle берёт ник из списка пользователей). */
function roomTitle(r) {
  if (r && r.dm && r.dm.length === 2) {
    var other = r.dm[0] === state.user.uid ? r.dm[1] : r.dm[0];
    var u = state.users[other];
    if (u && u.nickname) return u.nickname;
  }
  return r ? (r.name || "") : "";
}
function uidByNick(name) {
  var n = String(name || "").trim().toLowerCase();
  if (!n) return null;
  var found = null;
  Object.keys(state.users).forEach(function (uid) {
    if (!found && (state.users[uid].nickname || "").toLowerCase() === n) found = uid;
  });
  return found;
}
function openDm(uid) {
  if (!uid || uid === state.user.uid) return;
  var u = state.users[uid] || {};
  var pair = [state.user.uid, uid].sort();
  // Диалог с этим человеком уже есть — открываем его, а не создаём новый
  var existing = null;
  state.rooms.forEach(function (r) {
    if (!existing && r.dm && r.dm.length === 2 &&
        r.dm[0] === pair[0] && r.dm[1] === pair[1]) existing = r;
  });
  if (existing) {
    openRoom(roomTitle(existing), existing.id, { skipWrite: true });
    toast("Диалог с «" + (u.nickname || "?") + "»");
    return;
  }
  var id = "dm-" + pair.join("-");
  // Если под детерминированным id уже есть групповой чат (бывший диалог),
  // личный диалог создаём под следующим свободным суффиксом.
  var busy = state.rooms.some(function (r) { return r.id === id && !r.dm; });
  if (busy) {
    var n = 2;
    while (state.rooms.some(function (r) { return r.id === id + "-" + n; })) n++;
    id = id + "-" + n;
  }
  var ref = state.fb.db.collection("rooms").doc(id);
  var otherNick = u.nickname || "Пользователь";
  // Пытаемся создать диалог; если он уже существует (начал собеседник),
  // create не пройдёт — тогда просто открываем существующую комнату.
  ref.set({
    name: otherNick,
    dm: pair,
    owner: state.user.uid,
    members: pair,
    admins: [state.user.uid],
    createdBy: state.user.uid,
    createdAt: firebase.firestore.FieldValue.serverTimestamp()
  }).then(function () { openRoom(otherNick, id, { skipWrite: true }); })
    .catch(function () { openRoom(otherNick, id, { skipWrite: true }); });
  toast("Диалог с «" + otherNick + "»");
}

/* Найти или создать диалог с пользователем, НЕ открывая чат.
   Возвращает Promise { id, title } — для пересылки «кому-то лично». */
function ensureDm(uid) {
  var u = state.users[uid] || {};
  var pair = [state.user.uid, uid].sort();
  var existing = null;
  state.rooms.forEach(function (r) {
    if (!existing && r.dm && r.dm.length === 2 &&
        r.dm[0] === pair[0] && r.dm[1] === pair[1]) existing = r;
  });
  if (existing) {
    return Promise.resolve({ id: existing.id, title: roomTitle(existing) });
  }
  var title = u.nickname || "Пользователь";
  var id = "dm-" + pair.join("-");
  // бывший диалог под детерминированным id стал группой — суффиксуем
  var busy = state.rooms.some(function (r) { return r.id === id && !r.dm; });
  if (busy) {
    var n = 2;
    while (state.rooms.some(function (r) { return r.id === id + "-" + n; })) n++;
    id = id + "-" + n;
  }
  return state.fb.db.collection("rooms").doc(id).set({
    name: title,
    dm: pair,
    owner: state.user.uid,
    members: pair,
    admins: [state.user.uid],
    createdBy: state.user.uid,
    createdAt: firebase.firestore.FieldValue.serverTimestamp()
  }).then(function () { return { id: id, title: title }; })
    // create не прошёл, потому что диалог уже создал собеседник —
    // всё равно пробуем переслать (мы участник по members)
    .catch(function () { return { id: id, title: title }; });
}

/* Карточка профиля: клик по аватарке в чате — фото крупно, ник, статус
   «в сети»/«был(а) N назад», кнопка «Написать» (личный диалог). */
function openProfileCard(uid) {
  var u = state.users[uid];
  if (!u) return;
  var backdrop = document.createElement("div");
  backdrop.className = "confirm-backdrop";
  var card = document.createElement("div");
  card.className = "confirm-card profile-card";

  var close = function () { document.removeEventListener("keydown", onKey); backdrop.remove(); };
  var onKey = function (e) { if (e.key === "Escape") close(); };
  document.addEventListener("keydown", onKey);

  var av = document.createElement("div");
  av.className = "avatar profile-avatar";
  paintAvatar(av, u);
  var nick = document.createElement("h3");
  nick.className = "profile-nick";
  nick.textContent = u.nickname || "?";
  var st = document.createElement("div");
  st.className = "profile-status";
  var ms = u.lastSeen ? (u.lastSeen.toMillis ? u.lastSeen.toMillis() : 0) : 0;
  st.textContent = fmtLastSeen(ms);
  st.classList.toggle("online", !!ms && Date.now() - ms < 70 * 1000);

  card.appendChild(av); card.appendChild(nick); card.appendChild(st);

  var actions = document.createElement("div");
  actions.className = "confirm-row";
  if (uid !== state.user.uid) {
    var write = document.createElement("button");
    write.className = "btn-primary";
    write.textContent = "Написать";
    write.addEventListener("click", function () { close(); openDm(uid); });
    actions.appendChild(write);
  }
  var cancel = document.createElement("button");
  cancel.className = "btn-secondary";
  cancel.textContent = "Закрыть";
  cancel.addEventListener("click", function () { close(); });
  actions.appendChild(cancel);
  card.appendChild(actions);

  backdrop.appendChild(card);
  backdrop.addEventListener("click", function (e) { if (e.target === backdrop) close(); });
  document.body.appendChild(backdrop);
}


/* Выбор собеседника для личного чата (кнопка «＋» на вкладке «Личные») */
function askWhoToWrite() {
  var others = Object.keys(state.users).filter(function (uid) { return uid !== state.user.uid; });
  var backdrop = document.createElement("div");
  backdrop.className = "confirm-backdrop";
  var card = document.createElement("div");
  card.className = "confirm-card";

  var title = document.createElement("h3");
  title.className = "confirm-title";
  title.textContent = "Кому написать";

  var close = function () { document.removeEventListener("keydown", onKey); backdrop.remove(); };
  var onKey = function (e) { if (e.key === "Escape") close(); };
  document.addEventListener("keydown", onKey);

  if (!others.length) {
    var text = document.createElement("p");
    text.className = "confirm-text muted";
    text.textContent = "Пока нет других пользователей. Зарегистрируйте второй аккаунт — и он появится здесь.";
    card.appendChild(title); card.appendChild(text);
  } else {
    var list = document.createElement("div");
    list.className = "who-list";
    others.forEach(function (uid) {
      var u = state.users[uid];
      var row = document.createElement("button");
      row.type = "button";
      row.className = "who-row";
      var av = document.createElement("div");
      av.className = "avatar";
      paintAvatar(av, u);
      var nm = document.createElement("div");
      nm.className = "who-nick";
      nm.textContent = u.nickname || "?";
      row.appendChild(av); row.appendChild(nm);
      row.addEventListener("click", function () { close(); openDm(uid); });
      list.appendChild(row);
    });
    card.appendChild(title); card.appendChild(list);
  }

  var cancel = document.createElement("button");
  cancel.className = "btn-secondary";
  cancel.textContent = "Отмена";
  cancel.addEventListener("click", function () { close(); });
  card.appendChild(cancel);

  backdrop.appendChild(card);
  backdrop.addEventListener("click", function (e) { if (e.target === backdrop) close(); });
  document.body.appendChild(backdrop);
}

/* Создание группы: модалка с названием чата и выбором участников
   (кнопка «＋» на вкладках «Все»/«Группы») */
function askNewGroup(prefill) {
  var others = Object.keys(state.users).filter(function (uid) { return uid !== state.user.uid; });
  var picked = {};
  var backdrop = document.createElement("div");
  backdrop.className = "confirm-backdrop";
  var card = document.createElement("div");
  card.className = "confirm-card group-card";

  var title = document.createElement("h3");
  title.className = "confirm-title";
  title.textContent = "Новая группа";

  var nameIn = document.createElement("input");
  nameIn.className = "group-name";
  nameIn.placeholder = "Название чата";
  nameIn.maxLength = 32;
  nameIn.value = prefill || "";
  var nameErr = document.createElement("div");
  nameErr.className = "confirm-error";
  nameIn.addEventListener("input", function () { nameErr.textContent = ""; });

  var label = document.createElement("div");
  label.className = "confirm-text muted";
  label.textContent = "Кого добавить (необязательно):";

  var close = function () { document.removeEventListener("keydown", onKey); backdrop.remove(); };
  var onKey = function (e) { if (e.key === "Escape") close(); };
  document.addEventListener("keydown", onKey);

  card.appendChild(title);
  card.appendChild(nameIn);
  card.appendChild(nameErr);
  card.appendChild(label);

  var list = document.createElement("div");
  list.className = "who-list";
  if (!others.length) {
    var none = document.createElement("div");
    none.className = "confirm-text muted";
    none.textContent = "Пока нет других пользователей — некого добавлять.";
    list.appendChild(none);
  } else {
    others.forEach(function (uid) {
      var u = state.users[uid];
      var row = document.createElement("button");
      row.type = "button";
      row.className = "who-row group-user";
      var left = document.createElement("span");
      left.className = "who-left";
      var av = document.createElement("div");
      av.className = "avatar";
      paintAvatar(av, u);
      var nm = document.createElement("span");
      nm.className = "who-nick";
      nm.textContent = u.nickname || "?";
      left.appendChild(av); left.appendChild(nm);
      var mark = document.createElement("span");
      mark.className = "who-check";
      mark.innerHTML = icon("check");
      row.appendChild(left); row.appendChild(mark);
      row.addEventListener("click", function () {
        picked[uid] = !picked[uid];
        row.classList.toggle("picked", !!picked[uid]);
      });
      list.appendChild(row);
    });
  }
  card.appendChild(list);

  var actions = document.createElement("div");
  actions.className = "confirm-row";
  var cancel = document.createElement("button");
  cancel.className = "btn-secondary";
  cancel.textContent = "Отмена";
  cancel.addEventListener("click", close);
  var ok = document.createElement("button");
  ok.className = "btn-primary";
  ok.textContent = "Создать";
  ok.addEventListener("click", function () {
    var nm = nameIn.value.trim();
    if (!nm) { nameErr.textContent = "Введите название чата"; nameIn.focus(); return; }
    var uids = Object.keys(picked).filter(function (k) { return picked[k]; });
    close();
    createGroup(nm, uids);
  });
  actions.appendChild(cancel);
  actions.appendChild(ok);
  card.appendChild(actions);

  backdrop.appendChild(card);
  backdrop.addEventListener("click", function (e) { if (e.target === backdrop) close(); });
  document.body.appendChild(backdrop);
  nameIn.focus();
}

// Создание группы на сервере: сначала комната с одним участником (так
// требуют правила), затем добавление выбранных, затем открытие чата
function createGroup(name, uids) {
  var id = freshRoomId();
  var ref = state.fb.db.collection("rooms").doc(id);
  var data = {
    name: name, owner: state.user.uid, members: [state.user.uid],
    admins: [state.user.uid], createdBy: state.user.uid,
    createdAt: firebase.firestore.FieldValue.serverTimestamp()
  };
  // Счётчик созданных групп — в том же batch, что и комната:
  // rules проверяют атомарно new == old + 1 против лимита meta/app.maxRooms
  var batch = state.fb.db.batch();
  batch.set(ref, data);
  batch.update(state.fb.db.collection("users").doc(state.user.uid),
    { roomsCreated: firebase.firestore.FieldValue.increment(1) });
  // Таймаут commit: «мёртвое» соединение не должно оставлять пользователя
  // в тишине — через 10 с честно говорим, что сервер не отвечает
  var committed = Promise.race([
    batch.commit(),
    new Promise(function (_, rej) {
      setTimeout(function () { var e = new Error("timeout"); e.code = "deadline-exceeded"; rej(e); }, 10000);
    })
  ]);
  committed.then(function () {
    var p = uids.length
      ? ref.update({ members: firebase.firestore.FieldValue.arrayUnion.apply(null, uids) })
      : Promise.resolve();
    return p.then(function () {
      openRoom(name, id, { skipWrite: true });
      toast("Группа «" + name + "» создана" + (uids.length ? " (+ " + uids.length + " участн.)" : ""));
    });
  }).catch(function (e) {
    if (e && e.code === "deadline-exceeded") {
      toast("Сервер не отвечает — проверьте соединение и обновите страницу");
    } else if (e && e.code === "permission-denied") {
      // сервер отклонил создание (лимит чатов) — человеческий текст
      toast("Лимит групповых чатов исчерпан — удалите текущие группы, чтобы создать новую");
    } else {
      toast("Не удалось создать группу: " + (e.message || e));
    }
  });
}

/* ---------------- Лайтбокс для фото ---------------- */
// Полноэкранный просмотр фото чата: стрелки между фотографиями,
// закрытие по Esc или клику по фону.
var LB_SVG_PREV = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m15 18-6-6 6-6"/></svg>';
var LB_SVG_NEXT = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m9 18 6-6-6-6"/></svg>';

function openLightbox(items, idx) {
  if (!items || !items.length) return;
  var cur = Math.max(0, Math.min(idx, items.length - 1));
  var overlay = document.createElement("div");
  overlay.className = "lightbox";

  var img = document.createElement("img");
  img.alt = "";
  var counter = document.createElement("div");
  counter.className = "lightbox-counter";

  var show = function (i) {
    cur = (i + items.length) % items.length;
    img.src = items[cur].src;
    counter.textContent = items.length > 1 ? (cur + 1) + " / " + items.length : "";
  };
  show(cur);

  var prev = document.createElement("button");
  prev.className = "lightbox-nav lb-prev";
  prev.innerHTML = LB_SVG_PREV;
  prev.addEventListener("click", function (e) { e.stopPropagation(); show(cur - 1); });
  var next = document.createElement("button");
  next.className = "lightbox-nav lb-next";
  next.innerHTML = LB_SVG_NEXT;
  next.addEventListener("click", function (e) { e.stopPropagation(); show(cur + 1); });

  var closeBtn = document.createElement("button");
  closeBtn.className = "lightbox-close";
  closeBtn.innerHTML = icon("x");
  closeBtn.addEventListener("click", function (e) { e.stopPropagation(); close(); });

  var close = function () {
    document.removeEventListener("keydown", onKey);
    overlay.remove();
  };
  var onKey = function (e) {
    if (e.key === "Escape") close();
    else if (e.key === "ArrowLeft") show(cur - 1);
    else if (e.key === "ArrowRight") show(cur + 1);
  };
  document.addEventListener("keydown", onKey);

  overlay.appendChild(img);
  overlay.appendChild(closeBtn);
  if (items.length > 1) { overlay.appendChild(prev); overlay.appendChild(next); }
  overlay.appendChild(counter);
  overlay.addEventListener("click", function (e) { if (e.target !== img) close(); });
  document.body.appendChild(overlay);
}

// Клик по фото в чате открывает лайтбокс (фото собираются из видимых сообщений)
document.addEventListener("click", function (e) {
  var img = e.target;
  if (!(img instanceof HTMLImageElement)) return;
  var box = img.closest("#messages");
  if (!box || !img.closest(".bubble")) return;
  var all = Array.prototype.slice.call(box.querySelectorAll(".bubble img"));
  openLightbox(
    all.map(function (el) { return { src: el.src, alt: el.alt }; }),
    all.indexOf(img)
  );
});


/* ---------------- Непрочитанные ---------------- */
// Отмечаем комнату прочитанной (в своем документе users/{uid}.reads).
// Пересылается вся карта reads — обновление не чаще раза в 2 секунды.
// Новейшее подтверждённое серверное время сообщения в живом окне.
// Служит базлайном «непрочитанных»: server-времена с обеих сторон сравнения,
// поэтому расхождение часов клиент/сервер на границу не влияет.
function newestMsgTs() {
  for (var i = state.msgOrder.length - 1; i >= 0; i--) {
    var m = state.msgs[state.msgOrder[i]];
    if (m && m.createdAt) return m.createdAt.toMillis();
  }
  return 0;
}

function markRoomRead(roomId) {
  if (!state.me || !roomId) return;
  var now = Date.now();
  if (now - (state.lastReadMark[roomId] || 0) < 2000) return;
  state.lastReadMark[roomId] = now;
  var reads = {};
  var old = (state.me.reads || {});
  Object.keys(old).forEach(function (k) { reads[k] = old[k]; });
  reads[roomId] = now;
  state.me.reads = reads;
  state.fb.db.collection("users").doc(state.user.uid).update({ reads: reads })
    .catch(function () {});
}

function previewText(m) {
  var who = m.uid === state.user.uid ? "Вы" : (m.nick || "?");
  var what = { text: m.text, image: "📷 фото", voice: "🎙 голосовое", video: "🎬 видео", file: "📎 " + (m.fileName || "файл") }[m.type] || "";
  return who + ": " + String(what).slice(0, 60);
}

function leaveRoom() {
  if (state.unsub.msgs) { state.unsub.msgs(); state.unsub.msgs = null; }
  if (state.unsub.typing) { state.unsub.typing(); state.unsub.typing = null; }
  var el = $("typing-status");
  el.classList.add("hidden"); el.textContent = "";
  state.room = null;
  state.msgsEnd = true;
  state.outbox = [];
  state._searchCache = null;
  closeMsgSearch();
  resetCompose();
  state.pending = null;
  renderPending();
  $("chat-view").classList.add("hidden");
  $("chat-placeholder").classList.remove("hidden");
  document.querySelector(".app").classList.remove("chat-open");
  renderRoomList();
  renderChatSub();
  updateScrollDownBtn();
}

/* ---------------- Права внутри чата ---------------- */
// Админ чата: создатель, назначенный админ чата или глобальный администратор.
// Может переименовывать чат, приглашать и удалять чат целиком.
function currentRoom() {
  if (!state.room) return null;
  for (var i = 0; i < state.rooms.length; i++) {
    if (state.rooms[i].id === state.room.id) return state.rooms[i];
  }
  return null;
}
function isRoomAdmin() {
  if (isAdmin()) return true;
  var r = currentRoom();
  if (!r) return false;
  return r.owner === state.user.uid || (r.admins || []).indexOf(state.user.uid) !== -1;
}
function isRoomOwner() {
  var r = currentRoom();
  return !!r && r.owner === state.user.uid;
}
function refreshChatControls() {
  var admin = isRoomAdmin();
  var rr = currentRoom();
  var isDm = !!(rr && rr.dm && rr.dm.length === 2);
  // В личном диалоге переименование не имеет смысла (заголовок — ник собеседника),
  // а приглашать третьего нельзя — иконка «＋» (участники) не нужна
  $("rename-btn").classList.toggle("hidden", !admin || isDm);
  $("invite-btn").classList.toggle("hidden", isDm);
  var del = $("delete-room-btn");
  if (del) del.classList.toggle("hidden", !admin);
}

/* ---------------- Переименование чата ---------------- */
function startRename() {
  if (!state.room) return;
  if (!isRoomAdmin()) { toast("Переименовывать может только админ чата"); return; }
  var title = $("chat-title");
  if (title.style.display === "none") return;   // уже редактируем
  var input = document.createElement("input");
  input.className = "chat-title-input";
  input.maxLength = 32;
  input.value = state.room.name;
  title.style.display = "none";
  title.parentNode.insertBefore(input, title.nextSibling);
  input.focus();
  input.select();
  var finished = false;
  var finish = function (save) {
    if (finished) return;
    finished = true;
    var newName = input.value.trim().replace(/\s+/g, " ").slice(0, 32);
    input.remove();
    title.style.display = "";
    if (save && newName && newName !== state.room.name) renameRoom(newName);
  };
  input.addEventListener("keydown", function (e) {
    if (e.key === "Enter") { e.preventDefault(); finish(true); }
    if (e.key === "Escape") finish(false);
  });
  input.addEventListener("blur", function () { finish(true); });
}
function renameRoom(newName) {
  var id = state.room.id;
  state.fb.db.collection("rooms").doc(id).update({ name: newName })
    .then(function () {
      state.room.name = newName;
      $("chat-title").textContent = newName;
      renderRoomList();
      toast("Чат переименован");
    })
    .catch(function (err) {
      $("chat-title").textContent = state.room.name;
      toast("Не удалось переименовать: " + ((err && err.message) || ""));
    });
}

// Свободное имя вида «Новый чат», «Новый чат 2», «Новый чат 3»…
function autoRoomName() {
  var taken = {};
  state.rooms.forEach(function (r) { taken[r.name.toLowerCase()] = true; });
  if (!taken["новый чат"]) return "Новый чат";
  for (var i = 2; ; i++) {
    if (!taken["новый чат " + i]) return "Новый чат " + i;
  }
}

/* ---------------- Участники и приглашения ---------------- */
function toggleInviteMenu() {
  var menu = $("invite-menu");
  if (menu.classList.contains("hidden")) renderInviteMenu();
  menu.classList.toggle("hidden");
}

function renderInviteMenu() {
  var menu = $("invite-menu");
  menu.innerHTML = "";

  var r = currentRoom();
  var memberIds = (r || {}).members || [];
  if (state.room && memberIds.indexOf(state.user.uid) === -1) memberIds = memberIds.concat([state.user.uid]);
  var roomAdmins = (r || {}).admins || [];
  var roomOwner = (r || {}).owner || "";
  var canManage = isRoomAdmin();       // приглашение + удаление чата
  var canAssignAdmin = isRoomOwner();  // выдача/снятие прав админа чата

  var head = document.createElement("div");
  head.className = "menu-head";
  head.innerHTML = '<div class="menu-nick">Участники</div>';
  menu.appendChild(head);

  var invited = {};
  Object.keys(state.users).forEach(function (uid) {
    var u = state.users[uid];
    if (memberIds.indexOf(uid) !== -1) {
      invited[uid] = true;
      var row = document.createElement("div");
      row.className = "invite-row";
      var av = document.createElement("div");
      av.className = "avatar";
      paintAvatar(av, u);
      // Клик по аватарке участника — личный диалог (как в Telegram)
      if (uid !== state.user.uid) {
        av.style.cursor = "pointer";
        av.title = "Написать лично";
        av.addEventListener("click", function () {
          $("invite-menu").classList.add("hidden");
          openDm(uid);
        });
      }
      var nm = document.createElement("div");
      nm.className = "invite-nick";
      nm.textContent = (u.nickname || "?") + (uid === state.user.uid ? " (вы)" : "");
      row.appendChild(av);
      row.appendChild(nm);

      var isRoomAdm = uid === roomOwner || roomAdmins.indexOf(uid) !== -1;

      // Кнопки-самолётики «Написать» в списке участников больше нет —
      // личный диалог открывается кликом по аватарке участника.
      if (isRoomAdm) {
        var chip = document.createElement("span");
        chip.className = "role-chip admin";
        chip.textContent = "админ";
        row.appendChild(chip);
      }

      // Создатель чата может назначать/снимать админа чата (кроме себя)
      if (canAssignAdmin && uid !== roomOwner && uid !== state.user.uid) {
        var tgl = document.createElement("button");
        tgl.className = "icon-btn sm" + (isRoomAdm ? " accent" : "");
        tgl.title = isRoomAdm ? "Снять права админа чата" : "Сделать админом чата";
        tgl.innerHTML = icon("shield");
        tgl.addEventListener("click", function () {
          var db = state.fb.db;
          var op = isRoomAdm
            ? firebase.firestore.FieldValue.arrayRemove(uid)
            : firebase.firestore.FieldValue.arrayUnion(uid);
          db.collection("rooms").doc(state.room.id).update({ admins: op })
            .then(function () {
              var rr = currentRoom();
              if (rr) rr.admins = isRoomAdm
                ? (rr.admins || []).filter(function (x) { return x !== uid; })
                : ((rr.admins || []).indexOf(uid) === -1 ? (rr.admins || []).concat([uid]) : rr.admins);
              renderInviteMenu();
            })
            .catch(function (err) { toast("Не удалось: " + ((err && err.message) || "")); });
        });
        row.appendChild(tgl);
      }
      menu.appendChild(row);
    }
  });

  // Приглашать может только админ чата (или глобальный администратор).
  // Личный диалог в группу не превращается — приглашений и ссылки в нём нет.
  var isDmRoom = !!(r && r.dm && r.dm.length === 2);
  if (canManage && !isDmRoom) {
    var head2 = document.createElement("div");
    head2.className = "menu-head";
    head2.innerHTML = '<div class="menu-nick">Пригласить</div>';
    menu.appendChild(head2);

    var any = false;
    Object.keys(state.users).forEach(function (uid) {
      if (invited[uid]) return;
      any = true;
      var u = state.users[uid];
      var btn = document.createElement("button");
      btn.className = "menu-item";
      btn.innerHTML = icon("userplus") + '<span class="icon-label">' + escapeHtml(u.nickname || "?") + "</span>";
      btn.addEventListener("click", function () {
        var patch = { members: firebase.firestore.FieldValue.arrayUnion(uid) };
        state.fb.db.collection("rooms").doc(state.room.id)
          .update(patch)
          .then(function () {
            toast((u.nickname || "Пользователь") + " приглашён");
            var rr = currentRoom();
            if (rr) {
              if ((rr.members || []).indexOf(uid) === -1) rr.members = (rr.members || []).concat([uid]);
            }
            renderInviteMenu();
          })
          .catch(function (err) { toast("Не удалось пригласить: " + ((err && err.message) || "")); });
      });
      menu.appendChild(btn);
    });
    if (!any) {
      var empty = document.createElement("div");
      empty.className = "menu-item muted";
      empty.textContent = "Все пользователи уже в чате";
      menu.appendChild(empty);
    }

    // Ссылка-приглашение: любой, кто откроет её, сам добавится в чат
    var linkBtn = document.createElement("button");
    linkBtn.className = "menu-item";
    linkBtn.innerHTML = icon("link") + '<span class="icon-label">Скопировать ссылку</span>';
    linkBtn.addEventListener("click", function () {
      copyInviteLink(linkBtn);
    });
    menu.appendChild(linkBtn);
  } else if (canManage && isDmRoom) {
    var dmNote = document.createElement("div");
    dmNote.className = "menu-item muted";
    dmNote.textContent = "Личный чат — только для двоих. Чтобы позвать других, создайте группу.";
    menu.appendChild(dmNote);
  }

  // Удаление чата целиком — админ чата (в личном диалоге тоже)
  if (canManage) {
    var del = document.createElement("button");
    del.className = "menu-item danger";
    del.id = "delete-room-btn";
    del.innerHTML = icon("trash") + '<span class="icon-label">Удалить чат</span>';
    del.addEventListener("click", function () {
      uiConfirm({
        title: "Удалить чат?",
        text: "Чат «" + state.room.name + "» и все его сообщения будут удалены безвозвратно."
      }).then(function (ok) {
        if (!ok) return;
        var db = state.fb.db;
        var ref = db.collection("rooms").doc(state.room.id);
        ref.collection("messages").get().then(function (snap) {
          var batch = db.batch();
          snap.forEach(function (md) { batch.delete(md.ref); });
          batch.delete(ref);
          return batch.commit();
        }).then(function () {
          toast("Чат удалён");
          leaveRoom();
        }).catch(function (err) { toast("Не удалось удалить: " + ((err && err.message) || "")); });
      });
    });
    menu.appendChild(del);
  }

  // Выход из группового чата — доступен любому участнику (в личном диалоге
  // выходить некуда, он просто закрывается крестом)
  if (!isDmRoom) {
    var lv = document.createElement("button");
    lv.className = "menu-item";
    lv.id = "leave-room-btn";
    lv.innerHTML = icon("logout") + '<span class="icon-label">Выйти из чата</span>';
    lv.addEventListener("click", function () { leaveGroupConfirm(); });
    menu.appendChild(lv);
  }
}

// Выход из группового чата: убираем себя из members (и из admins, если там
// были). Правила Firestore разрешают участнику убирать из members только
// самого себя — пригласивший вернуть его может только по ссылке.
function leaveGroupConfirm() {
  var r = currentRoom();
  if (!r) return;
  var isOwner = r.owner === state.user.uid;
  uiConfirm({
    icon: "logout",
    title: "Выйти из чата?",
    okLabel: "Выйти",
    text: isOwner
      ? "Вы создатель чата «" + state.room.name + "». После выхода вернуться в него можно только по ссылке-приглашению."
      : "Вы выйдете из чата «" + state.room.name + "». Вернуться можно только по ссылке-приглашению."
  }).then(function (ok) {
    if (!ok) return;
    var me = state.user.uid;
    var patch = { members: firebase.firestore.FieldValue.arrayRemove(me) };
    if ((r.admins || []).indexOf(me) !== -1) {
      patch.admins = firebase.firestore.FieldValue.arrayRemove(me);
    }
    state.fb.db.collection("rooms").doc(state.room.id).update(patch)
      .then(function () {
        toast("Вы вышли из чата");
        // Закрываем чат, только если пользователь всё ещё смотрит именно его:
        // пока сервер подтверждал выход, он мог уже открыть другой чат
        if (state.room && state.room.id === r.id) leaveRoom();
      })
      .catch(function (err) { toast("Не удалось выйти: " + ((err && err.message) || "")); });
  });
}

/* ============================================================
 * ССЫЛКА-ПРИГЛАШЕНИЕ
 * ============================================================
 * Админ чата копирует ссылку вида …?join=<roomId>&code=<joinCode>.
 * Открывший её пользователь сам добавляет себя в members, отправляя
 * поле joinProof с кодом — правила Firestore проверяют его совпадение
 * с joinCode комнаты (знать код = попасть; без кода правило отклоняет).
 */
function randomCode(len) {
  var abc = "abcdefghjkmnpqrstuvwxyz23456789", s = "";
  for (var i = 0; i < len; i++) s += abc.charAt(Math.floor(Math.random() * abc.length));
  return s;
}

function copyTextToClipboard(text) {
  // Резервный путь: скрытая textarea + execCommand (старые браузеры,
  // а также случаи, когда Clipboard API отклоняет запись).
  var fallback = function () {
    return new Promise(function (resolve, reject) {
      var ta = document.createElement("textarea");
      ta.value = text;
      ta.style.cssText = "position:fixed;opacity:0;";
      document.body.appendChild(ta);
      ta.select();
      try { document.execCommand("copy") ? resolve() : reject(new Error("copy fail")); }
      catch (e) { reject(e); }
      ta.remove();
    });
  };
  if (navigator.clipboard && navigator.clipboard.writeText) {
    return navigator.clipboard.writeText(text).catch(fallback);
  }
  return fallback();
}

function copyInviteLink(linkBtn) {
  if (!state.room || !isRoomAdmin()) { toast("Ссылку копирует админ чата"); return; }
  // Наглядный фидбек на самой кнопке: «Скопировано ✓» (svg-галочка) на пару секунд
  var markCopied = function () {
    toast("Ссылка-приглашение скопирована");
    var label = linkBtn && linkBtn.querySelector(".icon-label");
    if (label) {
      label.innerHTML = "Скопировано " + icon("check");
      linkBtn.classList.add("copied");
      setTimeout(function () {
        label.textContent = "Скопировать ссылку";
        linkBtn.classList.remove("copied");
      }, 2500);
    }
  };
  var ref = state.fb.db.collection("rooms").doc(state.room.id);
  var r = currentRoom();
  var ensure = r.joinCode
    ? Promise.resolve(r.joinCode)
    : ref.update({ joinCode: randomCode(12) }).then(function () {
        r.joinCode = r.joinCode || randomCode(12);
        // реальный код придёт в rooms-снапшоте; для ссылки берём из снапшота ниже
        return null;
      });
  // после update ждём актуальный код из снапшота комнат (надёжно)
  var waitForCode = function (attemptsLeft) {
    var rr = currentRoom();
    if (rr && rr.joinCode) return Promise.resolve(rr.joinCode);
    if (attemptsLeft <= 0) return Promise.reject(new Error("код не получен"));
    return new Promise(function (ok) { setTimeout(ok, 300); }).then(function () { return waitForCode(attemptsLeft - 1); });
  };
  ensure
    .then(function (code) { return code || waitForCode(10); })
    .then(function (code) {
      var url = location.origin + location.pathname +
        "?join=" + encodeURIComponent(state.room.id) + "&code=" + encodeURIComponent(code);
      return copyTextToClipboard(url);
    })
    .then(markCopied)
    .catch(function (err) { toast("Не удалось: " + ((err && err.message) || "")); });
}

// Обработка ?join=… после загрузки списка комнат
function tryJoinFromLink() {
  var pj = state.pendingJoin;
  if (!pj || !state.user) return;
  var existing = null;
  state.rooms.forEach(function (r) { if (r.id === pj.id) existing = r; });

  if (existing) {   // уже участник — просто открываем
    state.pendingJoin = null;
    openRoom(existing.name, existing.id);
    return;
  }
  state.pendingJoin = null;   // показываем модалку только один раз
  uiConfirm({
    icon: "userplus",
    title: "Вас пригласили в чат",
    text: "Присоединиться к чату по ссылке-приглашению?",
    okLabel: "Присоединиться"
  }).then(function (ok) {
    if (!ok) return;
    var ref = state.fb.db.collection("rooms").doc(pj.id);
    ref.update({
      members: firebase.firestore.FieldValue.arrayUnion(state.user.uid),
      joinProof: pj.code
    })
      .then(function () {
        // убираем служебное поле joinProof (участникам это разрешено)
        return ref.update({ joinProof: firebase.firestore.FieldValue.delete() });
      })
      .then(function () { return ref.get(); })
      .then(function (d) {
        if (!d.exists) { toast("Чат не найден"); return; }
        toast("Вы присоединились к чату");
        openRoom(d.data().name || pj.id, pj.id);
      })
      .catch(function (err) {
        toast(err && err.code === "permission-denied"
          ? "Ссылка недействительна или устарела"
          : "Не удалось присоединиться: " + ((err && err.message) || ""));
      });
  });
}

/* ============================================================
 * ПРОФИЛЬ: ник и аватар
 * ============================================================ */
function openProfile() {
  var backdrop = document.createElement("div");
  backdrop.className = "confirm-backdrop";
  var card = document.createElement("div");
  card.className = "confirm-card profile-card";

  var title = document.createElement("h3");
  title.className = "confirm-title";
  title.textContent = "Профиль";

  var avaWrap = document.createElement("div");
  avaWrap.className = "profile-ava-wrap";
  avaWrap.title = "Сменить фото";
  var ava = document.createElement("div");
  ava.className = "avatar";
  paintAvatar(ava, state.me);
  avaWrap.appendChild(ava);
  var cam = document.createElement("div");
  cam.className = "profile-ava-cam";
  cam.innerHTML = icon("camera");
  avaWrap.appendChild(cam);
  avaWrap.addEventListener("click", function () { $("file-avatar").click(); });

  var hint = document.createElement("div");
  hint.className = "profile-hint muted";
  hint.textContent = "Нажмите на фото, чтобы выбрать новое (JPEG, квадрат)";

  var nickLabel = document.createElement("label");
  nickLabel.textContent = "Имя в чатах";
  var nick = document.createElement("input");
  nick.className = "input";
  nick.maxLength = 24;
  nick.value = state.me.nickname || "";

  var newPhoto = null;   // dataURL выбранного, но ещё не сохранённого фото
  $("file-avatar").onchange = function () {
    var f = this.files[0];
    this.value = "";
    if (!f) return;
    compressAvatar(f).then(function (dataUrl) {
      if (!dataUrl) { toast("Не удалось обработать фото"); return; }
      newPhoto = dataUrl;
      paintAvatar(ava, { nickname: state.me.nickname, photo: newPhoto });
      hint.textContent = "Фото выбрано — нажмите «Сохранить»";
    });
  };

  var row = document.createElement("div");
  row.className = "btn-row";
  var cancel = document.createElement("button");
  cancel.className = "btn-secondary";
  cancel.textContent = "Отмена";
  var save = document.createElement("button");
  save.className = "btn-primary";
  save.textContent = "Сохранить";

  // Смена пароля (только для входа по email)
  // Смена пароля (только для входа по email).
  // Ошибки показываем КРАСНОЙ СТРОКОЙ внутри формы, а не тостом (тост
  // исчезает и легко остаётся незамеченным), плюс клиентские проверки
  // до обращения к серверу: заполненность, длина, совпадение повтора.
  var passSection = null, curPass = null, newPass = null, newPass2 = null, passErr = null, passBtn = null;
  if (state.user.email) {
    passSection = document.createElement("div");
    passSection.className = "profile-pass";
    var passHead = document.createElement("div");
    passHead.className = "profile-pass-head";
    passHead.textContent = "Смена пароля";
    curPass = document.createElement("input");
    curPass.type = "password";
    curPass.className = "input";
    curPass.placeholder = "Текущий пароль";
    curPass.autocomplete = "current-password";
    newPass = document.createElement("input");
    newPass.type = "password";
    newPass.className = "input";
    newPass.placeholder = "Новый пароль (мин. 6 символов)";
    newPass.autocomplete = "new-password";
    newPass2 = document.createElement("input");
    newPass2.type = "password";
    newPass2.className = "input";
    newPass2.placeholder = "Повторите новый пароль";
    newPass2.autocomplete = "new-password";
    passErr = document.createElement("div");
    passErr.className = "profile-pass-error";
    passBtn = document.createElement("button");
    passBtn.className = "btn-secondary";
    passBtn.textContent = "Изменить пароль";
    var passFail = function (msg) { passErr.textContent = msg; };
    passBtn.addEventListener("click", function () {
      passErr.textContent = "";
      var cur = curPass.value, nw = newPass.value, nw2 = newPass2.value;
      if (!cur) { passFail("Введите текущий пароль"); curPass.focus(); return; }
      if (nw.length < 6) { passFail("Новый пароль: минимум 6 символов"); newPass.focus(); return; }
      if (nw === cur) { passFail("Новый пароль совпадает с текущим"); return; }
      if (nw2 !== nw) { passFail("Пароли не совпадают — проверьте повтор"); newPass2.focus(); return; }
      passBtn.disabled = true;
      passBtn.textContent = "Меняем…";
      var user = firebase.auth().currentUser;
      var cred = firebase.auth.EmailAuthProvider.credential(user.email, cur);
      user.reauthenticateWithCredential(cred)
        .then(function () { return user.updatePassword(nw); })
        .then(function () {
          toast("Пароль изменён");
          curPass.value = ""; newPass.value = ""; newPass2.value = "";
        })
        .catch(function (err) { passFail(authErrorText(err)); })
        .then(function () { passBtn.disabled = false; passBtn.textContent = "Изменить пароль"; });
    });
    passSection.appendChild(passHead);
    passSection.appendChild(curPass);
    passSection.appendChild(newPass);
    passSection.appendChild(newPass2);
    passSection.appendChild(passErr);
    passSection.appendChild(passBtn);
  }

  var removeBtn = null;
  if (state.me.photo) {
    removeBtn = document.createElement("button");
    removeBtn.className = "btn-remove-photo";
    removeBtn.textContent = "Убрать фото";
  }

  var close = function () {
    $("file-avatar").onchange = null;
    document.removeEventListener("keydown", onKey);
    backdrop.remove();
  };
  var onKey = function (e) { if (e.key === "Escape") close(); };
  document.addEventListener("keydown", onKey);
  backdrop.addEventListener("click", function (e) { if (e.target === backdrop) close(); });

  save.addEventListener("click", function () {
    var newName = nick.value.trim().replace(/\s+/g, " ").slice(0, 24);
    if (newName.length < 2) { toast("Имя: минимум 2 символа"); return; }
    save.disabled = true;
    var patch = { nickname: newName };
    if (newPhoto) {
      patch.photo = newPhoto;
      patch.photoV = (state.me.photoV || 0) + 1;
    }
    state.fb.db.collection("users").doc(state.user.uid).update(patch)
      .then(function () { toast("Профиль сохранён"); close(); })
      .catch(function (err) { save.disabled = false; toast("Не удалось: " + ((err && err.message) || "")); });
  });
  if (removeBtn) {
    removeBtn.addEventListener("click", function () {
      state.fb.db.collection("users").doc(state.user.uid)
        .update({ photo: firebase.firestore.FieldValue.delete() })
        .then(function () { toast("Фото удалено"); close(); })
        .catch(function (err) { toast("Не удалось: " + ((err && err.message) || "")); });
    });
  }
  cancel.addEventListener("click", close);

  row.appendChild(cancel);
  row.appendChild(save);
  card.appendChild(title);
  card.appendChild(avaWrap);
  card.appendChild(hint);
  card.appendChild(nickLabel);
  card.appendChild(nick);
  if (removeBtn) card.appendChild(removeBtn);
  if (passSection) card.appendChild(passSection);
  card.appendChild(row);
  backdrop.appendChild(card);
  document.body.appendChild(backdrop);
  nick.focus();
  nick.select();
}

// Аватар: квадрат 256px, JPEG, чтобы уложиться в пару десятков КБ
function compressAvatar(file) {
  return new Promise(function (resolve) {
    var img = new Image();
    var url = URL.createObjectURL(file);
    img.onload = function () {
      URL.revokeObjectURL(url);
      try {
        var canvas = drawScaled(img, 256);
        canvas.toBlob(function (b) {
          if (!b) { resolve(null); return; }
          var r = new FileReader();
          r.onload = function () { resolve(String(r.result)); };
          r.onerror = function () { resolve(null); };
          r.readAsDataURL(b);
        }, "image/jpeg", 0.85);
      } catch (e) { resolve(null); }
    };
    img.onerror = function () { URL.revokeObjectURL(url); resolve(null); };
    img.src = url;
  });
}

function renderRoomAvatar() {
  var av = $("chat-avatar");
  var rr = currentRoom() || state.room || {};
  // В личном диалоге — «@» и цвет по нику собеседника, как в списке чатов
  var title = roomTitle(rr);
  av.textContent = rr.dm ? "@" : "#";
  av.style.background = colorFor(title);
}

/* Единый пустой блок для списков: иконка в круге + текст, всё по центру */
function emptyState(iconName, text) {
  var wrap = document.createElement("div");
  wrap.className = "empty-state";
  var ico = document.createElement("div");
  ico.className = "empty-ico";
  ico.innerHTML = icon(iconName);
  var t = document.createElement("div");
  t.textContent = text;
  wrap.appendChild(ico); wrap.appendChild(t);
  return wrap;
}

function renderRoomList() {
  var list = $("room-list");
  var filter = $("search-input").value.trim().toLowerCase();
  list.innerHTML = "";
  // Синхронизировать вкладки «Все / Личные / Группы» с текущим фильтром
  [["room-tab-all", "all"], ["room-tab-dm", "dm"], ["room-tab-groups", "groups"]].forEach(function (p) {
    var el = $(p[0]);
    if (el) el.classList.toggle("active", state.roomFilter === p[1]);
  });
  var rooms = state.rooms.filter(function (r) {
    if (state.roomFilter === "dm" && !r.dm) return false;       // только личные
    if (state.roomFilter === "groups" && r.dm) return false;    // только группы
    if (!filter) return true;
    return r.name.toLowerCase().indexOf(filter) !== -1 || roomTitle(r).toLowerCase().indexOf(filter) !== -1;
  });
  // Вкладка «Личные»: показываем всех пользователей (с последним онлайном),
  // клик открывает/создаёт личный диалог
  if (state.roomFilter === "dm") {
    renderDmUserList(list, filter);
    return;
  }
  if (!rooms.length) {
    var emptyText = filter ? "Ничего не найдено"
      : state.roomFilter === "groups" ? "Групп пока нет — нажмите «＋», чтобы создать"
      : "Чатов пока нет. Нажмите «＋» — создадим первый чат.";
    list.appendChild(emptyState(filter ? "search" : "chatbig", emptyText));
    return;
  }
  rooms.forEach(function (r) {
    var item = document.createElement("div");
    item.className = "room-item" + (state.room && state.room.id === r.id ? " active" : "");

    var rTitle = roomTitle(r);
    var av = document.createElement("div");
    av.className = "avatar room";
    av.textContent = r.dm ? "@" : "#";
    av.style.background = colorFor(rTitle);

    var body = document.createElement("div");
    body.className = "room-item-body";
    var nm = document.createElement("div");
    nm.className = "room-name";
    nm.textContent = rTitle;
    var last = document.createElement("div");
    last.className = "room-last";
    // Превью пишет отправитель («Вы: …» — это его собственное «Вы»).
    // Чужое «Вы: …» показываем без префикса, чтобы не путать.
    var lastPreview = String(r.lastText || "");
    var readTs = ((state.me || {}).reads || {})[r.id] || 0;
    // Непрочитанные: последнее сообщение новее отметки прочтения и это
    // не собственное сообщение (по lastUid; для старых данных — по префиксу «Вы:»)
    var isOwnLast = r.lastUid ? r.lastUid === state.user.uid
                              : lastPreview.indexOf("Вы:") === 0;
    if (!isOwnLast && r.lastUid && lastPreview.indexOf("Вы: ") === 0) {
      lastPreview = lastPreview.slice(4);
    }
    last.textContent = lastPreview || "Нет сообщений";
    body.appendChild(nm); body.appendChild(last);

    item.appendChild(av); item.appendChild(body);

    if (r.lastTs && r.lastTs > readTs && !isOwnLast) {
      item.classList.add("unread");
      var dot = document.createElement("span");
      dot.className = "room-unread";
      item.appendChild(dot);
    }

    // Удаление чата прямо из списка — только админ чата
    var canDel = isAdmin() || r.owner === state.user.uid || (r.admins || []).indexOf(state.user.uid) !== -1;
    if (canDel) item.setAttribute("data-candel", "1");
    if (canDel) {
      var delBtn = document.createElement("button");
      delBtn.className = "icon-btn sm room-del";
      delBtn.title = "Удалить чат";
      delBtn.innerHTML = icon("trash");
      delBtn.addEventListener("click", function (e) {
        e.stopPropagation();
        uiConfirm({
          title: "Удалить чат?",
          text: "Чат «" + r.name + "» и все его сообщения будут удалены безвозвратно."
        }).then(function (ok) {
          if (!ok) return;
          var db = state.fb.db;
          var ref = db.collection("rooms").doc(r.id);
          ref.collection("messages").get().then(function (snap) {
            var batch = db.batch();
            snap.forEach(function (md) { batch.delete(md.ref); });
            batch.delete(ref);
            return batch.commit();
          }).then(function () {
            toast("Чат «" + r.name + "» удалён");
            if (state.room && state.room.id === r.id) leaveRoom();
            renderRoomList();
          }).catch(function (err) { toast("Не удалось удалить: " + ((err && err.message) || "")); });
        });
      });
      item.appendChild(delBtn);
    }

    // В заголовок диалога подставляем ник собеседника, а не имя документа
    item.addEventListener("click", function () { openRoom(roomTitle(r), r.id, { skipWrite: !!r.dm }); });
    list.appendChild(item);
  });
}

/* Вкладка «Личные»: все пользователи приложения с временем последнего
   онлайна; клик — открыть/создать личный диалог. Без ролей и служебных
   пометок — просто люди. */
function renderDmUserList(list, filter) {
  var uids = Object.keys(state.users).filter(function (uid) {
    if (uid === state.user.uid) return false;
    if (!filter) return true;
    var u = state.users[uid];
    return ((u.nickname || "") + " " + (u.email || "")).toLowerCase().indexOf(filter) !== -1;
  }).sort(function (a, b) {
    return (state.users[a].nickname || "").localeCompare(state.users[b].nickname || "", "ru");
  });
  if (!uids.length) {
    list.appendChild(emptyState(filter ? "search" : "chatbig", filter ? "Никого не найдено"
      : "Пока нет других пользователей — они появятся здесь после регистрации."));
    return;
  }
  uids.forEach(function (uid) {
    var u = state.users[uid];
    var item = document.createElement("div");
    // state.room хранит только {id, name} — dm берём из currentRoom()
    var curDm = currentRoom() && currentRoom().dm;
    item.className = "room-item dm-user" + (curDm && curDm.indexOf(uid) !== -1 ? " active" : "");
    var av = document.createElement("div");
    av.className = "avatar";
    paintAvatar(av, u);
    var body = document.createElement("div");
    body.className = "room-item-body";
    var nm = document.createElement("div");
    nm.className = "room-name";
    nm.textContent = u.nickname || "?";
    var last = document.createElement("div");
    last.className = "room-last";
    var ls = 0;
    if (u.lastSeen) {
      ls = u.lastSeen.toMillis ? u.lastSeen.toMillis() : (typeof u.lastSeen === "number" ? u.lastSeen : 0);
    }
    last.textContent = fmtLastSeen(ls);
    if (ls && Date.now() - ls < 70 * 1000) last.classList.add("online");
    body.appendChild(nm); body.appendChild(last);
    item.appendChild(av); item.appendChild(body);
    item.addEventListener("click", function () { openDm(uid); });
    list.appendChild(item);
  });
}

/* ============================================================
 * СООБЩЕНИЯ
 * ============================================================ */
function canSendNow() {
  var now = Date.now();
  if (now - lastSendAt < SEND_INTERVAL_MS) { toast("Слишком часто — подождите секунду"); return false; }
  lastSendAt = now;
  return true;
}

/* ---------------- Оффлайн-очередь (IndexedDB) ---------------- */
// Неотправленные сообщения переживают закрытие вкладки: хранятся в
// IndexedDB (база minichat-outbox), при входе восстанавливаются.
// DocumentReference в базу не положить — храним roomId + id сообщения.
var OUTBOX_DB = "minichat-outbox", OUTBOX_STORE = "outbox";

function outboxOpen() {
  return new Promise(function (res) {
    try {
      var req = indexedDB.open(OUTBOX_DB, 1);
      req.onupgradeneeded = function () { req.result.createObjectStore(OUTBOX_STORE); };
      req.onsuccess = function () { res(req.result); };
      req.onerror = function () { res(null); };
    } catch (e) { res(null); }
  });
}
function outboxPut(id, rec) {
  outboxOpen().then(function (db) {
    if (!db) return;
    try { db.transaction(OUTBOX_STORE, "readwrite").objectStore(OUTBOX_STORE).put(rec, id); } catch (e) {}
  });
}
function outboxDel(id) {
  outboxOpen().then(function (db) {
    if (!db) return;
    try { db.transaction(OUTBOX_STORE, "readwrite").objectStore(OUTBOX_STORE).delete(id); } catch (e) {}
  });
}
// Восстановление при входе: свои записи — в state.outbox, чужие (другой
// аккаунт на этом устройстве) — удаляем.
function outboxLoad(uid) {
  return outboxOpen().then(function (db) {
    if (!db) return;
    var tx = db.transaction(OUTBOX_STORE, "readwrite");
    var store = tx.objectStore(OUTBOX_STORE);
    var all = store.getAll(), keys = store.getAllKeys();
    all.onsuccess = keys.onsuccess = function () {
      for (var i = 0; i < all.result.length; i++) {
        var rec = all.result[i], key = keys.result[i];
        if (rec && rec.data && rec.data.uid === uid) {
          if (!state.outbox.some(function (o) { return o.msgId === key; })) {
            state.outbox.push({
              roomId: rec.roomId, msgId: key,
              ref: state.fb.db.collection("rooms").doc(rec.roomId).collection("messages").doc(key),
              data: rec.data
            });
          }
        } else {
          store.delete(key);
        }
      }
      if (state.outbox.length && state.room) renderMessages();
      renderRoomList();
    };
  });
}

function sendMessageData(data) {
  var roomRef = state.fb.db.collection("rooms").doc(state.room.id);
  data.uid = state.user.uid;
  data.nick = state.me.nickname;
  data.createdAt = firebase.firestore.FieldValue.serverTimestamp();
  clearTyping();
  // Заранее известный id: при сбое сможем повторить ровно это сообщение
  var ref = roomRef.collection("messages").doc();
  return commitMessage(ref, data).then(function () {
    if (state.room) saveTextToRoom(data);
  }).catch(function (err) {
    // При включённом локальном кеше оффлайн-отправка уйдёт сама, как только
    // появится связь; сюда попадаем при запрете правил (мут/бан/нет доступа)
    state.outbox.push({ roomId: state.room ? state.room.id : roomRef.id, msgId: ref.id, ref: ref, data: data });
    // serverTimestamp — FieldValue, в IndexedDB не сохраняется: пишем копию без него
    var storable = {};
    Object.keys(data).forEach(function (k) { storable[k] = (k === "createdAt") ? null : data[k]; });
    outboxPut(ref.id, { roomId: roomRef.id, data: storable });
    if (state.room && state.room.id === roomRef.id) renderMessages();
    if (err && err.code === "permission-denied") toast("Отправка запрещена: вы в бане или муте");
    else toast("Ошибка отправки: " + (err && err.message));
  });
}

// Запись сообщения в Firestore. Медиа-сообщение в том же batch атомарно
// увеличивает счётчик занятого места users/{uid}.mediaBytes — по нему
// правила сверяют лимит из «Настройки → Лимит медиа» (getAfter счётчика
// в том же batch должен уложиться в meta/app.maxUserMb).
function commitMessage(ref, data) {
  if (data.mediaData && state.me && state.me.role !== "admin") {
    // в квоте считаем mediaData + voiceData (голосовое при фото) — ровно
    // столько же правила требуют в mediaQuotaOk, иначе batch отклоняется
    var inc = String(data.mediaData).length + (data.voiceData ? String(data.voiceData).length : 0);
    var batch = state.fb.db.batch();
    batch.set(ref, data);
    batch.update(state.fb.db.collection("users").doc(state.user.uid), {
      mediaBytes: firebase.firestore.FieldValue.increment(inc)
    });
    return batch.commit();
  }
  return ref.set(data);
}

function sendText() {
  if (!state.room) return;
  var input = $("msg-input");
  var text = input.value.trim();
  var p = state.pending;
  if (!text && !p) return;
  // правка текста приоритетнее: вложение, если было, остаётся в стейджинге
  if (state.editingId) {
    if (text) { saveEditFromComposer(); return; }
    resetCompose();
    clearDraft();
  }
  if (p) {
    // вложение/голосовое + подпись из поля ввода
    if (text.length > 4000) text = text.slice(0, 4000);
    input.value = "";
    autoGrow(input);
    resetCompose();
    clearTyping();
    clearDraft();
    sendPending(text);
    return;
  }
  if (!canSendNow()) return;
  if (text.length > 4000) text = text.slice(0, 4000);
  var data = { type: "text", text: text };
  if (state.replyTo) {
    data.reTo = state.replyTo.id;
    data.reNick = state.replyTo.nick;
    data.reText = state.replyTo.text;
  }
  input.value = "";
  autoGrow(input);
  resetCompose();
  clearTyping();
  clearDraft();
  sendMessageData(data);
}

/* ---------------- «Печатает…» ---------------- */
// Рисуем индикатор из кеша документов typing и гасим его через 5 секунд
// после самого свежего статуса (снапшот в этот момент не приходит).
function renderTyping() {
  var el = $("typing-status");
  if (!el) return;
  var now = Date.now(), names = [], nextWake = Infinity;
  (state._typingDocs || []).forEach(function (td) {
    if (td.id === state.user.uid) return;
    if (td.ts && now - td.ts < 5000) {
      names.push(td.name);
      nextWake = Math.min(nextWake, td.ts + 5000 - now);
    }
  });
  clearTimeout(state._typingTimer);
  if (!names.length) { el.classList.add("hidden"); el.textContent = ""; return; }
  el.textContent = names.length === 1 ? names[0] + " печатает…" : "несколько человек печатают…";
  el.classList.remove("hidden");
  state._typingTimer = setTimeout(renderTyping, Math.max(nextWake, 200) + 50);
}
// Пишем свой статус набора (не чаще раза в 2.5 с), читаем чужие в openRoom.
function notifyTyping() {
  if (!state.room || !state.me) return;
  var now = Date.now();
  if (now - state.lastTypingSent < 2500) return;
  state.lastTypingSent = now;
  state.fb.db.collection("rooms").doc(state.room.id).collection("typing")
    .doc(state.user.uid)
    .set({ name: state.me.nickname, ts: firebase.firestore.FieldValue.serverTimestamp() })
    .catch(function () {});
}
function clearTyping() {
  state.lastTypingSent = 0;
  if (!state.room) return;
  state.fb.db.collection("rooms").doc(state.room.id).collection("typing")
    .doc(state.user.uid).delete().catch(function () {});
}

function saveTextToRoom(m) {
  var ref = state.fb.db.collection("rooms").doc(state.room.id);
  ref.set({ lastTs: firebase.firestore.FieldValue.serverTimestamp(), lastText: previewText(m), lastUid: state.user.uid }, { merge: true });
}

/* ---------------- Загрузка медиа (base64 в Firestore) ---------------- */
function readFileAsDataUrl(file) {
  return new Promise(function (resolve, reject) {
    var r = new FileReader();
    r.onload = function () { resolve(r.result); };
    r.onerror = function () { reject(new Error("Не удалось прочитать файл")); };
    r.readAsDataURL(file);
  });
}

// Фото всегда сжимаем в JPEG: максимум 1280px, качество подбираем так,
// чтобы результат уложился в ~250 КБ (в base64 ≈ 330 КБ — запас до лимита
// документа 1 МБ). Так база заполняется в разы медленнее.
var IMG_MAX_SIDE = 1280;
var IMG_TARGET_BYTES = 250 * 1024;
var IMG_MIN_QUALITY = [0.75, 0.6, 0.45, 0.35, 0.28];
var IMG_MIN_SIDE = 480;   // ниже не уменьшаем — фото должно остаться читаемым
function drawScaled(img, maxSide) {
  var k = Math.min(1, maxSide / Math.max(img.width, img.height));
  var canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(img.width * k));
  canvas.height = Math.max(1, Math.round(img.height * k));
  canvas.getContext("2d").drawImage(img, 0, 0, canvas.width, canvas.height);
  return canvas;
}
function compressImage(file) {
  return new Promise(function (resolve) {
    var img = new Image();
    var url = URL.createObjectURL(file);
    img.onload = function () {
      URL.revokeObjectURL(url);
      // Совсем маленькие картинки оставляем как есть
      if (file.size <= 80 * 1024 && img.width <= IMG_MAX_SIDE && img.height <= IMG_MAX_SIDE) { resolve(null); return; }
      // Цель — качество (250 КБ). Если не вышло — уменьшаем сторону и жмём
      // снова, до IMG_MIN_SIDE: ЛЮБОЕ фото должно ужаться в лимит файла
      // (раньше сторонние фото отклонялись, не доходя до сжатия)
      var best = null;   // самый маленький blob из всех попыток
      var maxSide = IMG_MAX_SIDE;
      var attempt = function (i) {
        drawScaled(img, maxSide).toBlob(function (b) {
          if (b && (!best || b.size < best.size)) best = b;
          if (b && b.size <= IMG_TARGET_BYTES) { finish(); return; }
          if (i < IMG_MIN_QUALITY.length - 1) { attempt(i + 1); return; }
          if (maxSide > IMG_MIN_SIDE) {
            maxSide = Math.max(IMG_MIN_SIDE, Math.round(maxSide / 2));
            attempt(0);
            return;
          }
          finish();
        }, "image/jpeg", IMG_MIN_QUALITY[i]);
      };
      var finish = function () {
        // сжатый вариант берём, только если он действительно меньше оригинала
        resolve(best && best.size < file.size ? best : null);
      };
      attempt(0);
    };
    img.onerror = function () { URL.revokeObjectURL(url); resolve(null); };
    img.src = url;
  });
}

// Быстрая предпроверка лимита медиа (для UX): сколько байт ещё можно занять.
// Возвращает { maxMb, left } либо null — лимита нет или проверить не удалось
// (зависший запрос/нет связи). Окончательно квоту всегда считает сервер.
function mediaQuotaLeft() {
  var p = state.fb.db.collection("meta").doc("app").get().then(function (d) {
    var maxMb = (d.exists && typeof d.data().maxUserMb === "number") ? d.data().maxUserMb : 0;
    if (maxMb <= 0 || (state.me && state.me.role === "admin")) return null;
    return { maxMb: maxMb, left: maxMb * 1048576 - ((state.me && state.me.mediaBytes) || 0) };
  });
  return Promise.race([
    p.catch(function () { return null; }),
    new Promise(function (res) { setTimeout(function () { res(null); }, 1200); })
  ]);
}

/* Вложения не отправляются сразу: фото/файл и голосовое сначала попадают
   в стейджинг над полем ввода (как черновик), где их можно послушать,
   убрать или дополнить; текст из поля ввода становится подписью. */
function prepareMedia(file, kind) {
  if (!state.room) return Promise.resolve(null);

  var bar = $("upload-bar");
  $("upload-name").textContent = file.name || kind;
  bar.classList.remove("hidden");

  // Фото сжимаем ДО проверки лимита: проверка размера у исходного файла
  // отклоняла любое фото с камеры (> 500 КБ), не доходя до компрессора.
  // Не-картинки (файлы, голосовые) проверяем сразу — их сжать нечем.
  var earlyFail = (kind !== "image" && file.size > MAX_FILE);
  var prepare = earlyFail
    ? Promise.resolve(null)
    : ((kind === "image")
      ? compressImage(file).then(function (b) { return b ? new File([b], "photo.jpg", { type: "image/jpeg" }) : file; })
      : Promise.resolve(file));

  return prepare
    .then(function (f) {
      if (f && f.size > MAX_FILE) {
        toast("Даже после сжатия фото больше 500 КБ — попробуйте другое фото");
        return null;
      }
      return f;
    })
    .then(function (f) { if (!f) return null; return readFileAsDataUrl(f).then(function (d) { return { f: f, d: d }; }); })
    .then(function (r) {
      // Предпроверка лимита хранилища до отправки (сервер проверит ещё раз)
      if (!r) return null;
      return mediaQuotaLeft().then(function (q) {
        if (q && r.d.length > q.left) {
          toast("Лимит хранилища (" + q.maxMb + " МБ) исчерпан — освободите место или попросите администратора поднять лимит");
          return null;
        }
        return { kind: kind, dataUrl: r.d, mime: r.f.type || "application/octet-stream", name: r.f.name || kind, size: r.f.size };
      });
    })
    .catch(function (err) {
      toast("Ошибка загрузки: " + ((err && err.message) || ""));
      return null;
    })
    .then(function (res) {
      bar.classList.add("hidden");
      return res;
    });
}

function stageMedia(file, kind) {
  prepareMedia(file, kind).then(function (p) {
    if (!p) return;
    if (!state.pending) state.pending = { media: null, voice: null };
    state.pending.media = p;
    renderPending();
  });
}

/* Панель стейджинга над полем ввода: превью вложения (миниатюра фото /
   карточка файла) и/или голосовое с плеером для переслушивания. */
function renderPending() {
  var bar = $("pending-bar");
  if (!bar) return;
  var p = state.pending;
  if (!p || (!p.media && !p.voice)) {
    state.pending = null;
    bar.classList.add("hidden");
    bar.innerHTML = "";
    var inp0 = $("msg-input");
    if (inp0) inp0.placeholder = "Сообщение";
    return;
  }
  bar.innerHTML = "";
  var inp = $("msg-input");
  if (inp) inp.placeholder = "Добавьте подпись…";

  if (p.media) {
    var part = document.createElement("div");
    part.className = "pending-part";
    if (p.media.kind === "image") {
      var th = document.createElement("img");
      th.className = "pending-thumb";
      th.src = p.media.dataUrl;
      th.alt = "фото";
      part.appendChild(th);
    } else {
      var fc = document.createElement("div");
      fc.className = "pending-file";
      fc.innerHTML = icon("file");
      var fn = document.createElement("span");
      fn.className = "pending-file-name";
      fn.textContent = p.media.name;
      fc.appendChild(fn);
      part.appendChild(fc);
    }
    var xm = document.createElement("button");
    xm.type = "button";
    xm.className = "icon-btn sm";
    xm.title = "Убрать вложение";
    xm.innerHTML = icon("x");
    xm.addEventListener("click", function () {
      state.pending.media = null;
      renderPending();
    });
    part.appendChild(xm);
    bar.appendChild(part);
  }

  if (p.voice) {
    var vp = document.createElement("div");
    vp.className = "pending-part pending-voice";
    var lbl = document.createElement("span");
    lbl.className = "pending-voice-label";
    lbl.innerHTML = icon("mic");
    vp.appendChild(lbl);
    vp.appendChild(makeVoicePlayer(p.voice.dataUrl, p.voice.dur));
    var xv = document.createElement("button");
    xv.type = "button";
    xv.className = "icon-btn sm";
    xv.title = "Убрать голосовое";
    xv.innerHTML = icon("x");
    xv.addEventListener("click", function () {
      state.pending.voice = null;
      renderPending();
    });
    vp.appendChild(xv);
    bar.appendChild(vp);
  }
  bar.classList.remove("hidden");
}

/* Отправка стейджинга: вложение (+ голосовое) + подпись из поля ввода */
function sendPending(caption) {
  var p = state.pending;
  if (!p || (!p.media && !p.voice)) return;
  var data;
  if (p.media) {
    data = { type: p.media.kind, text: caption, mediaData: p.media.dataUrl, mediaMime: p.media.mime, fileName: p.media.name, fileSize: p.media.size };
    // фото + голосовое одним сообщением: плеер рисуется под снимком
    if (p.voice) { data.voiceData = p.voice.dataUrl; data.voiceDur = p.voice.dur; }
  } else {
    // одиночное голосовое: как раньше — mediaData + duration
    data = { type: "voice", text: caption, mediaData: p.voice.dataUrl, mediaMime: "audio/webm", fileName: "voice-" + fmtDur(p.voice.dur) + ".webm", duration: p.voice.dur };
  }
  state.pending = null;
  renderPending();
  sendMessageData(data);
}

/* ---------------- Голосовые ---------------- */
function startRecording() {
  if (!state.room) return;
  if (!navigator.mediaDevices || !window.MediaRecorder) { toast("Запись не поддерживается этим браузером"); return; }
  navigator.mediaDevices.getUserMedia({ audio: true })
    .then(function (stream) {
      var mime = MediaRecorder.isTypeSupported("audio/webm") ? "audio/webm" : "";
      state.mediaRecorder = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
      state.recChunks = [];
      state.mediaRecorder.ondataavailable = function (e) { if (e.data.size) state.recChunks.push(e.data); };
      state.mediaRecorder.onstop = function () {
        stream.getTracks().forEach(function (t) { t.stop(); });
        clearInterval(state.recTimer);
        $("rec-bar").classList.add("hidden");
        var dur = Math.round((Date.now() - state.recStarted) / 1000);
        var recRoomId = state.recRoomId;
        if (!state.recCancelled && state.recChunks.length) {
          var blob = new Blob(state.recChunks, { type: state.mediaRecorder.mimeType || "audio/webm" });
          var file = new File([blob], "voice-" + fmtDur(dur) + ".webm", { type: blob.type });
          // Голосовое не уходит сразу: сначала переслушивание в стейджинге
          readFileAsDataUrl(file).then(function (d) {
            if (!state.room || state.room.id !== recRoomId) return; // ушли из чата во время записи
            if (!state.pending) state.pending = { media: null, voice: null };
            state.pending.voice = { dataUrl: d, dur: dur };
            renderPending();
          });
        }
        state.recCancelled = false;
      };
      state.recStarted = Date.now();
      state.recRoomId = state.room ? state.room.id : null;
      state.mediaRecorder.start();
      $("rec-bar").classList.remove("hidden");
      $("rec-time").textContent = "0:00";
      state.recTimer = setInterval(function () {
        $("rec-time").textContent = fmtDur((Date.now() - state.recStarted) / 1000);
      }, 500);
    })
    .catch(function () { toast("Нет доступа к микрофону"); });
}
function stopRecording(cancel) {
  state.recCancelled = !!cancel;
  if (state.mediaRecorder && state.mediaRecorder.state !== "inactive") state.mediaRecorder.stop();
}

/* ---------------- Ответ и редактирование (панель над полем ввода, как в Telegram) ---------------- */
function quoteTextOf(m) {
  if (m.type === "text") return String(m.text || "").slice(0, 140);
  // у медиа с подписью в цитате показываем подпись, иначе — тип вложения
  if (m.text) return String(m.text).slice(0, 140);
  return { image: "📷 Фото", voice: "🎙 Голосовое сообщение", file: "📎 " + (m.fileName || "Файл"), video: "🎬 Видео" }[m.type] || "Сообщение";
}
function resetCompose() {
  state.editingId = null;
  state.replyTo = null;
  var bar = $("compose-bar");
  if (bar) bar.classList.add("hidden");
}

/* ---------------- Черновики по чатам ----------------
   Недописанный текст сохраняется в localStorage и возвращается,
   когда пользователь вернулся в чат. */
function draftKey(roomId) { return "mg-draft-" + roomId; }
function saveDraft() {
  if (!state.room || state.editingId) return; // во время правки поле занято старым текстом
  try { localStorage.setItem(draftKey(state.room.id), $("msg-input").value); } catch (e) {}
}
function clearDraft(roomId) {
  try { localStorage.removeItem(draftKey(roomId || (state.room && state.room.id))); } catch (e) {}
}
function restoreDraft(roomId) {
  var d = "";
  try { d = localStorage.getItem(draftKey(roomId)) || ""; } catch (e) {}
  $("msg-input").value = d;
  autoGrow($("msg-input"));
}
function showComposeBar(kind, m) {
  var bar = $("compose-bar");
  var t = $("compose-quote-title"), x = $("compose-quote-text");
  if (!bar || !t || !x) return;
  if (kind === "edit") {
    t.textContent = "Редактирование сообщения";
    t.style.color = "";
    x.textContent = m.text || "";
  } else {
    t.textContent = "Ответ: " + (m.nick || "?");
    t.style.color = solidFor(m.nick);
    x.textContent = quoteTextOf(m);
  }
  bar.classList.remove("hidden");
}
function cancelCompose() {
  var wasEdit = !!state.editingId;
  resetCompose();
  if (wasEdit) {
    restoreDraft(state.room ? state.room.id : "");
    // строка правки рендерилась без «⋯»/меню — вернуть инструменты сразу,
    // не дожидаясь следующего снапшота (иначе действие с ней недоступно)
    renderMessages();
  }
}
function startEdit(id) {
  var m = state.msgs[id];
  if (!m || !canEditMsg(m)) return;
  state.replyTo = null;
  state.editingId = id;
  $("msg-input").value = m.text || "";
  autoGrow($("msg-input"));
  showComposeBar("edit", m);
  renderMessages();
  $("msg-input").focus();
}
function saveEditFromComposer() {
  var id = state.editingId;
  if (!id || !state.room) return;
  var text = $("msg-input").value.trim();
  if (!text) return;
  state.fb.db.collection("rooms").doc(state.room.id).collection("messages").doc(id)
    .update({ text: text.slice(0, 4000), editedAt: firebase.firestore.FieldValue.serverTimestamp() })
    .then(function () {
      resetCompose();
      $("msg-input").value = "";
      autoGrow($("msg-input"));
      renderMessages(); // сразу вернуть «⋯»/меню у строки правки
    })
    .catch(function (err) { toast("Не удалось изменить: " + (err && err.message)); });
}
function startReply(id) {
  var m = state.msgs[id];
  if (!m) return;
  state.editingId = null;
  state.replyTo = { id: id, nick: m.nick || "?", text: quoteTextOf(m).slice(0, 200) };
  showComposeBar("reply", m);
  renderMessages();
  $("msg-input").focus();
}
// Клик по цитате в пузыре — прокрутка к оригиналу с подсветкой
function scrollToMsg(id) {
  var el = document.querySelector('[data-msg-id="' + id + '"]');
  if (!el) { toast("Оригинал не найден"); return; }
  el.scrollIntoView({ behavior: "smooth", block: "center" });
  el.classList.add("msg-flash");
  setTimeout(function () { el.classList.remove("msg-flash"); }, 1100);
}

/* ---------- Поиск по сообщениям открытого чата ---------- */
// Читает все сообщения комнаты один раз (кеш до выхода из чата) и фильтрует
// по подстроке; клик по результату прокручивает к сообщению, если оно
// загружено в окне истории.
function openMsgSearch() {
  $("msg-search").classList.remove("hidden");
  $("msg-search-count").textContent = "";
  var inp = $("msg-search-input");
  inp.value = "";
  inp.focus();
}
function closeMsgSearch() {
  $("msg-search").classList.add("hidden");
  $("msg-search-results").innerHTML = "";
  $("msg-search-count").textContent = "";
  $("msg-search-input").value = "";
}
function ensureSearchCache() {
  if (state._searchCache && state._searchCache.roomId === state.room.id) {
    return Promise.resolve(state._searchCache.msgs);
  }
  return state.fb.db.collection("rooms").doc(state.room.id)
    .collection("messages").get()
    .then(function (snap) {
      var msgs = [];
      snap.forEach(function (d) {
        var m = d.data();
        m.__id = d.id;
        msgs.push(m);
      });
      msgs.sort(function (a, b) { return (a.createdAt && a.createdAt.toMillis ? a.createdAt.toMillis() : 0) - (b.createdAt && b.createdAt.toMillis ? b.createdAt.toMillis() : 0); });
      state._searchCache = { roomId: state.room.id, msgs: msgs };
      return msgs;
    });
}
function doMsgSearch(q) {
  var low = q.toLowerCase();
  var countEl = $("msg-search-count");
  var resEl = $("msg-search-results");
  resEl.innerHTML = "";
  if (low.length < 2) { countEl.textContent = ""; return; }
  ensureSearchCache().then(function (msgs) {
    if (!state.room || !$("msg-search-input").value) return;
    var qlow = $("msg-search-input").value.toLowerCase();
    if (qlow.length < 2) return;
    var hits = msgs.filter(function (m) {
      return (m.text && m.text.toLowerCase().indexOf(qlow) !== -1) ||
             (m.fileName && m.fileName.toLowerCase().indexOf(qlow) !== -1) ||
             (m.reText && m.reText.toLowerCase().indexOf(qlow) !== -1);
    });
    countEl.textContent = hits.length + " из " + msgs.length;
    hits.slice(-50).forEach(function (m) {
      var row = document.createElement("div");
      row.className = "msg-search-row";
      var u = state.users[m.uid];
      var head = document.createElement("div");
      head.className = "msg-search-head";
      head.textContent = ((u && u.nickname) || "?") + " · " +
        (m.createdAt && m.createdAt.toMillis ? new Date(m.createdAt.toMillis()).toLocaleString("ru", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "");
      var body = document.createElement("div");
      body.className = "msg-search-text";
      var src = m.text || m.fileName || "";
      var idx = src.toLowerCase().indexOf(qlow);
      if (idx !== -1) {
        var from = Math.max(0, idx - 40), to = Math.min(src.length, idx + qlow.length + 40);
        body.innerHTML = (from > 0 ? "…" : "") +
          escapeHtml(src.slice(from, idx)) + "<b>" + escapeHtml(src.slice(idx, idx + qlow.length)) + "</b>" +
          escapeHtml(src.slice(idx + qlow.length, to)) + (to < src.length ? "…" : "");
      } else {
        body.textContent = src;
      }
      row.appendChild(head); row.appendChild(body);
      row.addEventListener("click", function () {
        closeMsgSearch();
        if (document.querySelector('[data-msg-id="' + m.__id + '"]')) scrollToMsg(m.__id);
        else toast("Сообщение в старой истории — нажмите «Показать ещё сообщения» наверху чата");
      });
      resEl.appendChild(row);
    });
    if (!hits.length) {
      var empty = document.createElement("div");
      empty.className = "msg-search-row muted";
      empty.textContent = "Ничего не найдено";
      resEl.appendChild(empty);
    }
  }).catch(function (err) { countEl.textContent = "Ошибка: " + err.message; });
}
function deleteMsg(id) {
  state.fb.db.collection("rooms").doc(state.room.id).collection("messages").doc(id)
    .delete()
    .catch(function (err) { toast("Не удалось удалить: " + (err && err.message)); });
}

/* ---------------- Пересылка сообщения в другой чат ---------------- */
// Копия сообщения уходит в выбранный чат от имени пересылающего;
// в пузыре — строка «Переслано от <автор>» (ник денормализован в fwNick).
function askForward(m) {
  var targets = state.rooms.filter(function (r) { return !state.room || r.id !== state.room.id; });
  var backdrop = document.createElement("div");
  backdrop.className = "confirm-backdrop";
  var card = document.createElement("div");
  card.className = "confirm-card";

  var title = document.createElement("h3");
  title.className = "confirm-title";
  title.textContent = "Переслать в…";

  var close = function () { document.removeEventListener("keydown", onKey); backdrop.remove(); };
  var onKey = function (e) { if (e.key === "Escape") close(); };
  document.addEventListener("keydown", onKey);

  if (!targets.length) {
    var text = document.createElement("p");
    text.className = "confirm-text muted";
    text.textContent = "Нет других чатов — можно переслать кому-то лично ниже.";
    card.appendChild(title);
  } else {
    // свежий превью-текст важнее порядка списка: сортируем по последней активности
    targets.sort(function (a, b) { return (b.lastTs || 0) - (a.lastTs || 0); });
    var list = document.createElement("div");
    list.className = "who-list";
    targets.forEach(function (r) {
      var row = document.createElement("button");
      row.type = "button";
      row.className = "who-row";
      var av = document.createElement("div");
      av.className = "avatar room";
      var rTitle0 = roomTitle(r);
      av.textContent = r.dm ? "@" : "#";
      av.style.background = colorFor(rTitle0);
      var nm = document.createElement("div");
      nm.className = "who-nick";
      nm.textContent = roomTitle(r);
      row.appendChild(av); row.appendChild(nm);
      row.addEventListener("click", function () { close(); forwardTo(r, m); });
      list.appendChild(row);
    });
    card.appendChild(title); card.appendChild(list);
  }

  // «Переслать лично»: все пользователи, кроме себя — клик создаст (или
  // откроет) личный диалог и отправит сообщение туда
  var others = Object.keys(state.users).filter(function (uid) { return uid !== state.user.uid; });
  if (others.length) {
    var sepTitle = document.createElement("div");
    sepTitle.className = "fw-users-sep";
    sepTitle.textContent = "Или лично:";
    card.appendChild(sepTitle);
    var ulist = document.createElement("div");
    ulist.className = "who-list";
    others.sort(function (a, b) {
      var na = (state.users[a].nickname || "").toLowerCase();
      var nb = (state.users[b].nickname || "").toLowerCase();
      return na < nb ? -1 : na > nb ? 1 : 0;
    }).forEach(function (uid) {
      var u = state.users[uid];
      var row = document.createElement("button");
      row.type = "button";
      row.className = "who-row";
      var av = document.createElement("div");
      av.className = "avatar";
      paintAvatar(av, u);
      var nm = document.createElement("div");
      nm.className = "who-nick";
      nm.textContent = u.nickname || "?";
      row.appendChild(av); row.appendChild(nm);
      row.addEventListener("click", function () {
        close();
        ensureDm(uid).then(function (dmr) { forwardTo(dmr, m, dmr.title); });
      });
      ulist.appendChild(row);
    });
    card.appendChild(ulist);
  }
  if (!targets.length && !others.length) {
    var empty = document.createElement("p");
    empty.className = "confirm-text muted";
    empty.textContent = "Нет ни чатов, ни других пользователей для пересылки.";
    card.appendChild(empty);
  }

  var cancel = document.createElement("button");
  cancel.className = "btn-secondary";
  cancel.textContent = "Отмена";
  cancel.addEventListener("click", function () { close(); });
  card.appendChild(cancel);

  backdrop.appendChild(card);
  backdrop.addEventListener("click", function (e) { if (e.target === backdrop) close(); });
  document.body.appendChild(backdrop);
}

function forwardTo(r, m, titleOverride) {
  var data = { type: m.type, text: m.text || "", fwNick: String(m.nick || "?").slice(0, 32) };
  // правила требуют uid == request.auth.uid и валидный nick — как у обычной отправки
  data.uid = state.user.uid;
  data.nick = state.me.nickname;
  data.createdAt = firebase.firestore.FieldValue.serverTimestamp();
  if (m.mediaData) {
    data.mediaData = m.mediaData;
    data.mediaMime = m.mediaMime;
    data.fileName = m.fileName;
    data.fileSize = m.fileSize;
    if (m.duration) data.duration = m.duration;
    if (m.voiceData) { data.voiceData = m.voiceData; data.voiceDur = m.voiceDur; }
  }
  var ref = state.fb.db.collection("rooms").doc(r.id).collection("messages").doc();
  commitMessage(ref, data)
    .then(function () {
      // превью целевой комнаты (мы в ней не открыты — saveTextToRoom не подойдёт)
      state.fb.db.collection("rooms").doc(r.id).set({
        lastTs: firebase.firestore.FieldValue.serverTimestamp(),
        lastText: previewText({ uid: state.user.uid, type: data.type, text: data.text, fileName: data.fileName }),
        lastUid: state.user.uid
      }, { merge: true });
      toast("Переслано в «" + (titleOverride || roomTitle(r)) + "»");
    })
    .catch(function (err) {
      toast("Не удалось переслать: " + ((err && err.message) || ""));
    });
}
function canEditMsg(m) {
  // пересланные сообщения (fwNick) не редактируются — это чужой текст
  return m.uid === state.user.uid && m.type === "text" && !m.fwNick;
}
function canDeleteMsg(m) {
  return m.uid === state.user.uid || isMod();
}

/* ============================================================
 * ОТРИСОВКА СООБЩЕНИЙ
 * ============================================================ */
function renderMessages() {
  var box = $("messages");
  // был ли пользователь у низа ДО перерисовки: если листал историю —
  // не дёргаем его вниз при приходе новых сообщений
  var wasNearBottom = !box.scrollHeight ||
    box.scrollHeight - box.scrollTop - box.clientHeight < 120;
  box.innerHTML = "";
  var lastDay = null, lastUid = null;

  // Разделитель «Непрочитанные сообщения» — перед первым чужим сообщением
  // новее базлайна state.unreadSince (серверные времена с обеих сторон — не
  // зависит от расхождения часов клиент/сервер). Показываем только когда
  // пользователь НЕ у низа (у низа всё прочитано — иначе разделитель мигал
  // бы зря); как только докрутил до низа — базлайн обновлён, разделитель
  // исчезает на следующей перерисовке.
  var myReadTs = state.unreadSince || 0;
  var unreadDrawn = false;

  // Кнопка подгрузки истории — только когда живое окно заполнено до предела
  // (есть что догружать) и история ещё не кончилась
  if (state.msgOrder.length >= MSGS_WINDOW && !state.msgsEnd) {
    var ob = document.createElement("button");
    ob.className = "older-btn";
    ob.id = "older-btn";
    ob.type = "button";
    ob.textContent = "Показать ещё сообщения";
    ob.addEventListener("click", loadOlder);
    box.appendChild(ob);
  }

  state.msgOrder.forEach(function (id) {
    var m = state.msgs[id];
    // Неподтверждённое сообщение (latency compensation, createdAt=null) —
    // всегда самое свежее и точно «сегодня»: иначе разделитель дня рисует «1 января»
    var ts = m.createdAt ? m.createdAt.toMillis() : Date.now();
    var day = fmtDay(ts);

    if (day !== lastDay) {
      var sep = document.createElement("div");
      sep.className = "day-sep";
      sep.textContent = day;
      box.appendChild(sep);
      lastDay = day; lastUid = null;
    }

    var mine = m.uid === state.user.uid;

    if (!unreadDrawn && !wasNearBottom && !mine && ts > myReadTs) {
      var udiv = document.createElement("div");
      udiv.className = "unread-divider";
      udiv.textContent = "Непрочитанные сообщения";
      box.appendChild(udiv);
      unreadDrawn = true;
    }
    var user = state.users[m.uid] || {};
    var row = document.createElement("div");
    row.className = "msg-row " + (mine ? "out" : "in") + (m.uid !== lastUid ? " first" : "");
    row.setAttribute("data-msg-id", id);

    // Аватар слева для чужих сообщений (фото из профиля, если есть).
    // Клик — карточка профиля (фото крупно, статус, «Написать»)
    if (!mine) {
      var avWrap = document.createElement("div");
      avWrap.className = "msg-avatar";
      var av = document.createElement("div");
      av.className = "avatar";
      av.title = "Профиль";
      paintAvatar(av, state.users[m.uid] || { nickname: m.nick });
      av.addEventListener("click", function () { openProfileCard(m.uid); });
      avWrap.appendChild(av);
      row.appendChild(avWrap);
    }

    var stack = document.createElement("div");
    stack.className = "msg-stack";

    var bubble = document.createElement("div");
    bubble.className = "bubble";

    if (!mine && m.uid !== lastUid) {
      var author = document.createElement("div");
      author.className = "bubble-author";
      author.style.color = solidFor(m.nick);
      author.textContent = m.nick || "?";
      bubble.appendChild(author);
    }

    // Пересланное сообщение: кто автор оригинала
    if (m.fwNick) {
      var fw = document.createElement("div");
      fw.className = "fw-from";
      fw.textContent = "Переслано от " + m.fwNick;
      bubble.appendChild(fw);
    }

    // Цитата сообщения, на которое отвечали (клик — прокрутка к оригиналу)
    if (m.reTo) {
      var quote = document.createElement("div");
      quote.className = "reply-quote";
      var qbar = document.createElement("span");
      qbar.className = "reply-quote-bar";
      qbar.style.background = solidFor(m.reNick);
      var qbody = document.createElement("span");
      qbody.className = "reply-quote-body";
      var qn = document.createElement("span");
      qn.className = "reply-quote-nick";
      qn.style.color = solidFor(m.reNick);
      qn.textContent = m.reNick || "?";
      var qt = document.createElement("span");
      qt.className = "reply-quote-text";
      qt.textContent = m.reText || "";
      qbody.appendChild(qn); qbody.appendChild(qt);
      quote.appendChild(qbar); quote.appendChild(qbody);
      quote.addEventListener("click", function () { scrollToMsg(m.reTo); });
      bubble.appendChild(quote);
    }

    // Контент по типу (редактирование — в панели над полем ввода, как в Telegram)
    if (m.type === "text") {
      var div = document.createElement("div");
      div.innerHTML = linkify(m.text);
      div.style.whiteSpace = "pre-wrap";
      bubble.appendChild(div);
      appendMeta(bubble, m, ts);
    } else if (m.type === "image") {
      var img = document.createElement("img");
      img.src = m.mediaData;
      img.alt = m.fileName || "фото";
      img.loading = "lazy";
      bubble.appendChild(img);
      // фото + голосовое одним сообщением: плеер под снимком
      if (m.voiceData) bubble.appendChild(makeVoicePlayer(m.voiceData, m.voiceDur));
      if (m.text) bubble.appendChild(makeCaption(m.text));
      appendMeta(bubble, m, ts);
    } else if (m.type === "video") {
      var vid = document.createElement("video");
      vid.src = m.mediaData;
      vid.controls = true;
      vid.preload = "metadata";
      bubble.appendChild(vid);
      if (m.text) bubble.appendChild(makeCaption(m.text));
      appendMeta(bubble, m, ts);
    } else if (m.type === "voice") {
      bubble.appendChild(makeVoicePlayer(m.mediaData, m.duration));
      if (m.text) bubble.appendChild(makeCaption(m.text));
      appendMeta(bubble, m, ts);
    } else if (m.type === "file") {
      var fc = document.createElement("div");
      fc.className = "file-card";
      fc.innerHTML = icon("file");
      var finfo = document.createElement("div");
      var fn = document.createElement("div");
      fn.className = "file-name";
      fn.textContent = m.fileName || "файл";
      var fs = document.createElement("div");
      fs.className = "file-size";
      fs.textContent = m.fileSize ? fmtSize(m.fileSize) : "";
      finfo.appendChild(fn); finfo.appendChild(fs);
      var a = document.createElement("a");
      a.href = m.mediaData;
      a.download = m.fileName || "file";
      a.className = "icon-btn";
      a.title = "Скачать";
      a.innerHTML = icon("download");
      fc.appendChild(finfo); fc.appendChild(a);
      bubble.appendChild(fc);
      if (m.text) bubble.appendChild(makeCaption(m.text));
      appendMeta(bubble, m, ts);
    }

    // Действия с сообщением — как в Telegram: долгое нажатие/контекстное меню
    // или кнопка «⋯» (наведение) → Ответить / Изменить / Удалить
    if (state.editingId !== id) {
      var tools = document.createElement("div");
      tools.className = "msg-tools";
      var moreBtn = document.createElement("button");
      moreBtn.className = "icon-btn sm msg-more";
      moreBtn.title = "Действия";
      moreBtn.innerHTML = icon("more");
      var menu = document.createElement("div");
      menu.className = "menu msg-menu hidden";
      {
        var miRep = document.createElement("button");
        miRep.className = "menu-item";
        miRep.innerHTML = icon("reply") + '<span class="icon-label">Ответить</span>';
        miRep.addEventListener("click", function () { menu.classList.add("hidden"); startReply(id); });
        menu.appendChild(miRep);
        var miFw = document.createElement("button");
        miFw.className = "menu-item";
        miFw.innerHTML = icon("forward") + '<span class="icon-label">Переслать</span>';
        miFw.addEventListener("click", function () { menu.classList.add("hidden"); askForward(m); });
        menu.appendChild(miFw);
      }
      if (canEditMsg(m)) {
        var miEdit = document.createElement("button");
        miEdit.className = "menu-item";
        miEdit.innerHTML = icon("edit") + '<span class="icon-label">Изменить</span>';
        miEdit.addEventListener("click", function () { startEdit(id); });
        menu.appendChild(miEdit);
      }
      if (canDeleteMsg(m)) {
        var miDel = document.createElement("button");
        miDel.className = "menu-item danger";
        miDel.innerHTML = icon("trash") + '<span class="icon-label">Удалить</span>';
        miDel.addEventListener("click", function () { menu.classList.add("hidden"); deleteMsg(id); });
        menu.appendChild(miDel);
      }
      // Как в Telegram: пузырь «выделяется», меню раскрывается над ним
      var openMsgMenu = function () {
        document.querySelectorAll(".msg-menu").forEach(function (m2) {
          if (m2 !== menu) {
            m2.classList.add("hidden");
            var r2 = m2.closest(".msg-row");
            if (r2) r2.classList.remove("msg-selected");
          }
        });
        row.classList.add("msg-selected");
        menu.classList.remove("hidden");
        // Меню не должно вылезать за экран: у сообщений у шапки раскрываем
        // вниз, у нижнего края — вверх, по горизонтали прижимаем к краю
        menu.style.top = ""; menu.style.bottom = "";
        menu.style.left = ""; menu.style.right = "";
        var vw = document.documentElement.clientWidth;
        var vh = document.documentElement.clientHeight;
        var head = document.querySelector(".chat-head");
        var headBottom = head ? head.getBoundingClientRect().bottom + 8 : 60;
        var mr = menu.getBoundingClientRect();
        if (mr.top < headBottom) { menu.style.bottom = "auto"; menu.style.top = "calc(100% + 8px)"; }
        else if (mr.bottom > vh - 12) { menu.style.top = "auto"; menu.style.bottom = "calc(100% + 8px)"; }
        mr = menu.getBoundingClientRect();
        if (mr.right > vw - 8) { menu.style.left = "auto"; menu.style.right = "0"; }
        else if (mr.left < 8) { menu.style.right = "auto"; menu.style.left = "0"; }
      };
      var closeMsgMenu = function () {
        menu.classList.add("hidden");
        row.classList.remove("msg-selected");
      };
      moreBtn.addEventListener("click", function (e) {
        e.stopPropagation();
        if (menu.classList.contains("hidden")) openMsgMenu();
        else closeMsgMenu();
      });
      // Тач на пузыре: долгое нажатие — меню, свайп влево — быстрый ответ
      var pressTimer = null;
      var sx = 0, sy = 0, swiped = false;
      bubble.addEventListener("touchstart", function (e) {
        var t = e.touches[0];
        sx = t.clientX; sy = t.clientY; swiped = false;
        pressTimer = setTimeout(openMsgMenu, 500);
      }, { passive: true });
      bubble.addEventListener("touchmove", function (e) {
        var t = e.touches[0];
        var dx = t.clientX - sx, dy = t.clientY - sy;
        clearTimeout(pressTimer); // палец поехал — это не долгое нажатие
        if (swiped || Math.abs(dy) > Math.abs(dx)) return;
        if (dx < -46) {
          // Свайп влево до порога — ответить (как в Telegram)
          swiped = true;
          bubble.style.transform = "";
          startReply(id);
        } else if (dx < -10) {
          bubble.style.transition = "none";
          bubble.style.transform = "translateX(" + (dx / 2.4).toFixed(1) + "px)";
        } else {
          bubble.style.transform = "";
        }
      }, { passive: true });
      ["touchend", "touchcancel"].forEach(function (ev) {
        bubble.addEventListener(ev, function () {
          clearTimeout(pressTimer);
          bubble.style.transition = "";
          bubble.style.transform = "";
        });
      });
      bubble.addEventListener("contextmenu", function (e) { e.preventDefault(); openMsgMenu(); });
      document.addEventListener("click", function (e) {
        if (!tools.contains(e.target)) closeMsgMenu();
      });
      tools.appendChild(moreBtn);
      tools.appendChild(menu);
      bubble.appendChild(tools);
    }

    stack.appendChild(bubble);
    row.appendChild(stack);
    box.appendChild(row);
    lastUid = m.uid;
  });

  // Неотправленные сообщения — красной строкой снизу с кнопкой «Повторить»
  state.outbox.forEach(function (o) {
    if (!state.room || o.roomId !== state.room.id) return;
    var orow = document.createElement("div");
    orow.className = "outbox-row";
    var otxt = document.createElement("span");
    otxt.className = "outbox-text";
    otxt.textContent = "✕ Не отправлено: " + (quoteTextOf(o.data).slice(0, 60));
    var again = document.createElement("button");
    again.className = "outbox-retry";
    again.textContent = "Повторить";
    again.addEventListener("click", function () {
      state.outbox = state.outbox.filter(function (x) { return x !== o; });
      // serverTimestamp не сохранился в IndexedDB — восстанавливаем
      var d = o.data;
      if (!d.createdAt) d.createdAt = firebase.firestore.FieldValue.serverTimestamp();
      commitMessage(o.ref, d).then(function () { outboxDel(o.msgId || o.ref.id); }).catch(function () {
        state.outbox.push(o);
        renderMessages();
      });
      renderMessages();
    });
    var drop = document.createElement("button");
    drop.className = "outbox-drop";
    drop.textContent = "Убрать";
    drop.addEventListener("click", function () {
      state.outbox = state.outbox.filter(function (x) { return x !== o; });
      outboxDel(o.msgId || o.ref.id);
      renderMessages();
    });
    orow.appendChild(otxt); orow.appendChild(drop); orow.appendChild(again);
    box.appendChild(orow);
  });

  if (state._keepScroll) {
    // фоновая перерисовка/дозагрузка истории — держим позицию просмотра
    var k = state._keepScroll;
    state._keepScroll = null;
    box.scrollTop = k.top + (box.scrollHeight - k.h);
  } else if (wasNearBottom) {
    box.scrollTop = box.scrollHeight;
  }
  updateScrollDownBtn();
}

function appendMeta(bubble, m, ts) {
  var meta = document.createElement("span");
  meta.className = "bubble-meta";
  meta.textContent = fmtTime(ts) + (m.editedAt ? " · изменено" : "");
  bubble.appendChild(meta);
  // Галочки «прочитано» у своих сообщений: ✓ доставлено, ✓✓ прочитано всеми
  if (m.uid === state.user.uid && m.createdAt) {
    var t = document.createElement("span");
    t.className = "bubble-ticks" + (othersReadMsg(m) ? " read" : "");
    t.innerHTML = icon(othersReadMsg(m) ? "checkcheck" : "check");
    bubble.appendChild(t);
  }
}

/* ============================================================
 * АДМИН-ПАНЕЛЬ: вкладки «Пользователи» / «Хранилище» / «Настройки»
 * ============================================================ */
function switchAdminTab(tab) {
  var users = tab === "users", storage = tab === "storage", settings = tab === "settings", stats = tab === "stats";
  $("admin-tab-users").classList.toggle("active", users);
  $("admin-tab-stats").classList.toggle("active", stats);
  $("admin-tab-storage").classList.toggle("active", storage);
  $("admin-tab-settings").classList.toggle("active", settings);
  $("admin-list").classList.toggle("hidden", !users);
  $("admin-stats").classList.toggle("hidden", !stats);
  $("admin-storage").classList.toggle("hidden", !storage);
  if (users) {
    $("admin-reg").classList.add("hidden");
  } else if (stats) {
    $("admin-reg").classList.add("hidden");
    renderAdminStats();
  } else if (storage) {
    $("admin-reg").classList.add("hidden");
    renderAdminStorage();
  } else {
    renderAdminReg();   // настройки: переключатель регистрации
  }
}

/* ============================================================
 * АДМИН-ПАНЕЛЬ: память Firestore + удаление чатов
 * ============================================================ */
var FIRESTORE_QUOTA_MB = 1024;   // бесплатный лимит хранения ~1 ГБ

function renderAdminStorage() {
  if (!isAdmin()) { $("admin-storage").classList.add("hidden"); return; }
  $("admin-storage").classList.remove("hidden");
  var usageEl = $("admin-usage");
  var roomsEl = $("admin-rooms");
  usageEl.textContent = "Считаю…";
  roomsEl.innerHTML = "";

  var db = state.fb.db;
  db.collection("rooms").get().then(function (roomsSnap) {
    var rooms = [];
    roomsSnap.forEach(function (d) { rooms.push({ id: d.id, name: d.data().name || d.id, ref: d.ref }); });

    var jobs = rooms.map(function (r) {
      return r.ref.collection("messages").get().then(function (msnap) {
        var bytes = 0;
        msnap.forEach(function (md) {
          var m = md.data();
          bytes += String(m.mediaData || "").length + String(m.text || "").length + 120; // ~накладные расходы документа
        });
        r.size = bytes;
        r.count = msnap.size;
      }).catch(function () {
        // комнату не удалось прочитать — не подвешиваем вкладку
        r.size = null;
        r.count = null;
      });
    });

    Promise.all(jobs).then(function () {
      var hidden = rooms.filter(function (r) { return r.size === null; }).length;
      var total = rooms.reduce(function (s, r) { return s + (r.size || 0); }, 0);
      var totalMb = total / 1048576;
      var pct = Math.min(100, (totalMb / FIRESTORE_QUOTA_MB) * 100);
      usageEl.innerHTML =
        '<div class="usage-line">' + icon("drive") +
        '<span>Занято <b>' + fmtSize(total) + '</b> из ~' + FIRESTORE_QUOTA_MB / 1024 + ' ГБ (Firestore, бесплатно)</span></div>' +
        '<div class="usage-bar"><div class="usage-fill" style="width:' + Math.max(pct, total > 0 ? 1.5 : 0) + '%"></div></div>' +
        (hidden ? '<div class="muted" style="font-size:12px;margin-top:6px">В ' + hidden + ' ' + (hidden === 1 ? "чате" : "чатах") + ' объём посчитать не удалось</div>' : "");

      rooms.sort(function (a, b) { return (b.size || 0) - (a.size || 0); });
      roomsEl.innerHTML = "";
      if (!rooms.length) { roomsEl.innerHTML = '<div class="muted" style="font-size:13px">Чатов нет</div>'; return; }
      rooms.forEach(function (r) {
        var row = document.createElement("div");
        row.className = "admin-room-row";
        var info = document.createElement("div");
        info.className = "admin-room-info";
        var nm = document.createElement("div");
        nm.className = "admin-room-name";
        nm.textContent = r.name;
        var meta = document.createElement("div");
        meta.className = "admin-room-meta";
        meta.textContent = r.count === null ? "нет доступа к сообщениям"
          : r.count + " сообщ. · " + fmtSize(r.size || 0);
        info.appendChild(nm); info.appendChild(meta);

        var del = document.createElement("button");
        del.className = "icon-btn sm danger";
        del.title = "Удалить чат со всеми сообщениями";
        del.innerHTML = icon("trash");
        del.addEventListener("click", function () {
          uiConfirm({
            title: "Удалить чат?",
            text: "Чат «" + r.name + "» и все его сообщения будут удалены безвозвратно."
          }).then(function (ok) {
            if (!ok) return;
            del.disabled = true;
            r.ref.collection("messages").get().then(function (msnap) {
              var batch = db.batch();
              msnap.forEach(function (md) { batch.delete(md.ref); });
              batch.delete(r.ref);
              return batch.commit();
            }).then(function () {
              toast("Чат «" + r.name + "» удалён");
              renderAdminStorage();
            }).catch(function (err) {
              del.disabled = false;
              toast("Не удалось удалить: " + ((err && err.message) || ""));
            });
          });
        });

        row.appendChild(info);
        row.appendChild(del);
        roomsEl.appendChild(row);
      });
    });
  }).catch(function (err) { usageEl.textContent = "Ошибка: " + err.message; });
}

/* ---------- Вкладка «Статистика»: активность пользователей ---------- */
// Читает все сообщения чатов (как «Хранилище») и считает: сколько написал
// каждый пользователь всего и за последние 24 часа, плюс занятое медиа
// (счётчик mediaBytes из профиля — сканировать его не нужно).
function renderAdminStats() {
  if (!isAdmin()) { $("admin-stats").classList.add("hidden"); return; }
  $("admin-stats").classList.remove("hidden");
  var body = $("admin-stats-body");
  body.textContent = "Считаю…";

  var db = state.fb.db;
  db.collection("rooms").get().then(function (roomsSnap) {
    var jobs = [];
    roomsSnap.forEach(function (d) { jobs.push(d.ref); });

    var perUser = {};   // uid -> { total, day, media }
    var dayAgo = Date.now() - 24 * 3600 * 1000;
    var totalMsgs = 0, dayMsgs = 0, noAccess = 0;

    var reads = jobs.map(function (ref) {
      return ref.collection("messages").get().then(function (msnap) {
        msnap.forEach(function (md) {
          var m = md.data();
          var uid = m.uid || "?";
          var row = perUser[uid] || (perUser[uid] = { total: 0, day: 0, media: 0 });
          row.total++;
          totalMsgs++;
          var ts = m.createdAt && m.createdAt.toMillis ? m.createdAt.toMillis() : 0;
          if (ts >= dayAgo) { row.day++; dayMsgs++; }
          if (m.mediaData) row.media += String(m.mediaData).length;
        });
      }).catch(function () { noAccess++; });
    });

    Promise.all(reads).then(function () {
      var uids = Object.keys(perUser).sort(function (a, b) { return perUser[b].total - perUser[a].total; });
      var nameOf = function (uid) {
        var u = state.users[uid];
        return (u && u.nickname) || "uid " + uid.slice(0, 6);
      };
      var html = '<div class="stat-cards">' +
        '<div class="stat-card"><div class="stat-num">' + totalMsgs + '</div><div class="stat-cap">сообщений всего</div></div>' +
        '<div class="stat-card"><div class="stat-num">' + dayMsgs + '</div><div class="stat-cap">за 24 часа</div></div>' +
        '<div class="stat-card"><div class="stat-num">' + uids.length + '</div><div class="stat-cap">писавших</div></div>' +
        "</div>";
      if (noAccess) html += '<div class="muted" style="font-size:12px">В ' + noAccess + ' чатах статистику собрать не удалось</div>';
      html += '<div class="admin-subhead"><h4>Топ по сообщениям</h4></div>';
      if (!uids.length) html += '<div class="muted" style="font-size:13px">Сообщений пока нет</div>';
      uids.slice(0, 10).forEach(function (uid, i) {
        var r = perUser[uid];
        html += '<div class="stat-row"><span class="stat-place">' + (i + 1) + "</span>" +
          '<span class="stat-name">' + escapeHtml(nameOf(uid)) + "</span>" +
          '<span class="stat-val">' + r.total + ' сообщ.' + (r.day ? ' · <b>' + r.day + '</b> за сутки' : "") + "</span></div>";
      });
      // Занятое медиа — из профилей (mediaBytes, растёт с каждой отправкой)
      var mediaUids = Object.keys(state.users)
        .filter(function (uid) { return (state.users[uid].mediaBytes || 0) > 0; })
        .sort(function (a, b) { return (state.users[b].mediaBytes || 0) - (state.users[a].mediaBytes || 0); });
      if (mediaUids.length) {
        html += '<div class="admin-subhead"><h4>Занято медиа</h4></div>';
        mediaUids.slice(0, 10).forEach(function (uid) {
          html += '<div class="stat-row"><span class="stat-place"></span>' +
            '<span class="stat-name">' + escapeHtml(state.users[uid].nickname || "uid " + uid.slice(0, 6)) + "</span>" +
            '<span class="stat-val">' + fmtSize(state.users[uid].mediaBytes) + "</span></div>";
        });
      }
      body.innerHTML = html;
    });
  }).catch(function (err) { body.textContent = "Ошибка: " + err.message; });
}

/* ============================================================
 * АДМИН-ПАНЕЛЬ: пользователи
 * ============================================================ */
// Кастомный выпадающий список вместо native <select> (тот не стилизуется):
// кнопка с текущим значением + стеклянное меню в стиле .menu
function makeDropdown(options, current, onChange, title, currentLabel) {
  var wrap = document.createElement("div");
  wrap.className = "dd";
  var cur = options.filter(function (o) { return o.v === current; })[0] || options[0];
  var btn = document.createElement("button");
  btn.type = "button";
  btn.className = "dd-btn";
  btn.title = title || "";
  btn.innerHTML = '<span class="dd-label">' + escapeHtml(currentLabel || cur.t) + "</span>" + icon("chevdown");
  var menu = document.createElement("div");
  menu.className = "dd-menu hidden";
  options.forEach(function (o) {
    var it = document.createElement("button");
    it.type = "button";
    it.className = "menu-item" + (o.v === current ? " active" : "");
    it.innerHTML = '<span class="icon-label">' + escapeHtml(o.t) + "</span>";
    it.addEventListener("click", function (e) {
      e.stopPropagation();
      menu.classList.add("hidden");
      // защита «значение не менялось» не нужна: действие идемпотентно,
      // а актуальное состояние могло измениться после рендера (напр. мут)
      onChange(o.v);
    });
    menu.appendChild(it);
  });
  btn.addEventListener("click", function (e) {
    e.stopPropagation();
    var willOpen = menu.classList.contains("hidden");
    document.querySelectorAll(".dd-menu").forEach(function (m) {
      if (m !== menu) m.classList.add("hidden");
    });
    if (willOpen) {
      // fixed-позиционирование: меню не обрезается overflow списка админки.
      // min-width задаём от кнопки: в fixed 100% = ширина вьюпорта
      var r = btn.getBoundingClientRect();
      menu.style.position = "fixed";
      menu.style.top = (r.bottom + 6) + "px";
      menu.style.right = Math.max(8, window.innerWidth - r.right) + "px";
      menu.style.left = "auto";
      menu.style.minWidth = r.width + "px";
    }
    menu.classList.toggle("hidden", !willOpen);
  });
  // Ширина кнопки — по самой длинной опции, чтобы не «прыгала» при выборе
  var meas = document.createElement("span");
  meas.style.cssText = "position:absolute;visibility:hidden;white-space:nowrap;font:600 13px Inter,sans-serif;";
  document.body.appendChild(meas);
  var maxW = 0;
  options.forEach(function (o) { meas.textContent = o.t; if (meas.offsetWidth > maxW) maxW = meas.offsetWidth; });
  meas.remove();
  btn.style.minWidth = Math.max(150, maxW + 48) + "px"; // + паддинги, зазор и стрелка
  wrap.appendChild(btn);
  wrap.appendChild(menu);
  return wrap;
}
// Закрыть открытые дропдауны по клику вне них
document.addEventListener("click", function (e) {
  if (e.target && e.target.closest && !e.target.closest(".dd")) {
    document.querySelectorAll(".dd-menu").forEach(function (m) { m.classList.add("hidden"); });
  }
});
function renderAdminList() {
  var list = $("admin-list");
  list.innerHTML = "";
  var users = Object.keys(state.users).map(function (uid) {
    var u = state.users[uid]; u.__id = uid; return u;
  }).sort(function (a, b) { return (a.nickname || "").localeCompare(b.nickname || ""); });

  users.forEach(function (u) {
    var row = document.createElement("div");
    row.className = "admin-row";

    var av = document.createElement("div");
    av.className = "avatar";
    paintAvatar(av, u);

    var info = document.createElement("div");
    info.className = "admin-row-info";
    var nick = document.createElement("div");
    nick.className = "admin-row-nick";
    nick.textContent = u.nickname || "?";
    if (u.__id === state.user.uid) {
      var meChip = document.createElement("span");
      meChip.className = "role-chip";
      meChip.textContent = "вы";
      nick.appendChild(meChip);
    }
    var chip = document.createElement("span");
    chip.className = "role-chip " + (u.role || "user");
    chip.textContent = roleLabel(u.role);
    nick.appendChild(chip);
    if (u.banned) {
      var bchip = document.createElement("span");
      bchip.className = "badge-banned";
      bchip.textContent = "бан";
      nick.appendChild(bchip);
    }
    var mail = document.createElement("div");
    mail.className = "admin-row-mail";
    mail.textContent = u.email || "";
    info.appendChild(nick); info.appendChild(mail);

    row.appendChild(av); row.appendChild(info);

    var isSelf = u.__id === state.user.uid;
    var targetIsUser = (u.role || "user") === "user";

    // Роли меняет только админ
    if (isAdmin() && !isSelf) {
      row.appendChild(makeDropdown(
        // Роль «модератор» убрана: остаются пользователь и администратор
        // (серверные правила не менялись — старые модераторы сохраняют права)
        [{ v: "user", t: "Пользователь" }, { v: "admin", t: "Администратор" }],
        u.role || "user",
        function (v) {
          state.fb.db.collection("users").doc(u.__id).update({ role: v })
            .then(function () { toast("Роль обновлена"); renderAdminList(); })
            .catch(function (err) { toast("Отказано: " + ((err && err.message) || "")); renderAdminList(); });
        },
        "Роль"
      ));
    }

    // Мут: админ и модератор, только на обычных пользователей
    if (isMod() && targetIsUser && !isSelf) {
      var mutedLeft = Math.max(0, (u.mutedUntil || 0) - Date.now());
      row.appendChild(makeDropdown(
        [{ v: "0", t: "Без мута" }, { v: "5", t: "Мут 5 мин" }, { v: "60", t: "Мут 1 час" }, { v: "1440", t: "Мут 24 часа" }],
        "0",
        function (v) {
          var minutes = parseInt(v, 10);
          var patch = minutes > 0 ? { mutedUntil: Date.now() + minutes * 60000 } : { mutedUntil: 0 };
          state.fb.db.collection("users").doc(u.__id).update(patch)
            .then(function () { toast(minutes > 0 ? "Пользователь в муте" : "Мут снят"); renderAdminList(); })
            .catch(function (err) { toast("Отказано: " + ((err && err.message) || "")); renderAdminList(); });
        },
        "Мут",
        mutedLeft > 0 ? "Мут " + fmtDur(mutedLeft / 1000) : "Без мута"
      ));
    }

    // Бан
    if (isMod() && targetIsUser && !isSelf) {
      var banBtn = document.createElement("button");
      banBtn.className = "icon-btn" + (u.banned ? "" : " danger");
      banBtn.title = u.banned ? "Разбанить" : "Забанить";
      banBtn.innerHTML = icon("ban");
      banBtn.addEventListener("click", function () {
        state.fb.db.collection("users").doc(u.__id).update({ banned: !u.banned, mutedUntil: 0 })
          .then(function () { toast(u.banned ? "Разбанен" : "Забанен"); })
          .catch(function (err) { toast("Отказано: " + ((err && err.message) || "")); });
      });
      row.appendChild(banBtn);
    }

    list.appendChild(row);
  });
}

/* ============================================================
 * АДМИН-ПАНЕЛЬ: отключение регистрации
 * ============================================================ */
function renderAdminReg() {
  var wrap = $("admin-reg");
  if (!isAdmin()) { wrap.classList.add("hidden"); return; }
  wrap.classList.remove("hidden");
  var tgl = $("admin-reg-toggle");
  tgl.disabled = true;
  registrationDisabled().then(function (dis) {
    tgl.checked = !dis;
    tgl.disabled = false;
  });
  // Лимит групповых чатов на пользователя (meta/app.maxRooms): не задан = 3,
  // 0 = без лимита; допустимые значения 0–100
  var mr = $("admin-maxrooms");
  mr.value = "";
  mr.placeholder = "3";
  var mu = $("admin-maxusermb");
  mu.value = "";
  mu.placeholder = "0";
  state.fb.db.collection("meta").doc("app").get().then(function (d) {
    var v = d.exists ? d.data().maxRooms : undefined;
    mr.value = (v === undefined || v === null) ? "" : v;
    var w = d.exists ? d.data().maxUserMb : undefined;
    mu.value = (w === undefined || w === null) ? "" : w;
  }).catch(function () {});
}

/* ============================================================
 * ПРОЧЕЕ
 * ============================================================ */
function autoGrow(el) {
  el.style.height = "auto";
  var h = el.scrollHeight;
  // Пока элемент скрыт, scrollHeight = 0 — сбрасываем инлайн-высоту,
  // иначе после открытия чата остаётся height:0 и «лишний» скроллбар.
  if (!h) { el.style.height = ""; return; }
  el.style.height = Math.min(h, 140) + "px";
}

function logout() {
  Object.keys(state.unsub).forEach(function (k) {
    if (state.unsub[k]) { state.unsub[k](); state.unsub[k] = null; }
  });
  state.fb.auth.signOut();
  location.reload();
}

/* ---------------- Инициализация UI ---------------- */
function initUI() {
  renderIcons(document);

  // Настройка: перепроверка ключей
  $("setup-recheck-btn").addEventListener("click", function () { location.reload(); });

  // Авторизация
  $("tab-login").addEventListener("click", function () { switchAuthTab("login"); });
  $("tab-register").addEventListener("click", function () { switchAuthTab("register"); });
  $("login-form").addEventListener("submit", function (e) {
    e.preventDefault();
    login($("login-email").value, $("login-password").value);
  });
  $("register-form").addEventListener("submit", function (e) {
    e.preventDefault();
    register($("reg-nickname").value, $("reg-email").value, $("reg-password").value);
  });
  $("blocked-logout-btn").addEventListener("click", logout);

  // Тема и звук: применяем сохранённый выбор (или системную тему).
  // Чекбокс лежит внутри <button> и кликами не переключается — переключаем
  // сами по клику на пункт меню.
  setTheme(themeDark(), false);
  setSound(soundOn());
  $("theme-btn").addEventListener("click", function () {
    setTheme(!$("theme-toggle").checked, true);
  });
  $("sound-btn").addEventListener("click", function () {
    var on = !$("sound-toggle").checked;
    setSound(on);
    if (on) {
      playPop();   // подтверждение выбора
      // Разрешение на системные уведомления спрашиваем по жесту пользователя
      if ("Notification" in window && Notification.permission === "default") {
        Notification.requestPermission().catch(function () {});
      }
    }
  });
  // Мелодия уведомления: клик по пункту циклично переключает Поп → Колокольчик → Пульс
  var kind = soundKind();
  var kindName = $("soundkind-name");
  if (kindName) kindName.textContent = kind.name;
  $("soundkind-btn").addEventListener("click", function () {
    var cur = soundKind();
    var idx = 0;
    for (var i = 0; i < SOUND_KINDS.length; i++) {
      if (SOUND_KINDS[i].id === cur.id) idx = (i + 1) % SOUND_KINDS.length;
    }
    var next = SOUND_KINDS[idx];
    setSoundKind(next.id);
    if (kindName) kindName.textContent = next.name;
    if (soundOn()) playPop();   // превью выбранной мелодии
  });

  // «Показать пароль» — глазки на экране входа/регистрации
  qsa(".pass-eye").forEach(function (btn) {
    btn.addEventListener("click", function () {
      var inp = document.getElementById(btn.getAttribute("data-eye"));
      if (!inp) return;
      var show = inp.type === "password";
      inp.type = show ? "text" : "password";
      btn.innerHTML = icon(show ? "eyeoff" : "eye");
      btn.title = show ? "Скрыть пароль" : "Показать пароль";
    });
  });

  // Верхняя панель
  $("my-avatar").addEventListener("click", function (e) {
    e.stopPropagation();
    $("user-menu").classList.toggle("hidden");
  });
  $("profile-btn").addEventListener("click", function () {
    $("user-menu").classList.add("hidden");
    openProfile();
  });
  $("logout-btn").addEventListener("click", logout);
  $("admin-btn").addEventListener("click", function () {
    renderAdminList();
    renderAdminReg();
    switchAdminTab("users");
    $("admin-panel").classList.remove("hidden");
  });
  // Вкладки админ-панели: «Пользователи» / «Хранилище» / «Настройки»
  $("admin-tab-users").addEventListener("click", function () { switchAdminTab("users"); });
  $("admin-tab-stats").addEventListener("click", function () { switchAdminTab("stats"); });
  $("admin-tab-storage").addEventListener("click", function () { switchAdminTab("storage"); });
  $("admin-tab-settings").addEventListener("click", function () { switchAdminTab("settings"); });
  $("admin-reg-toggle").addEventListener("change", function () {
    var allowed = this.checked;
    this.disabled = true;
    state.fb.db.collection("meta").doc("app")
      .set({ regDisabled: !allowed }, { merge: true })
      .then(function () { toast(allowed ? "Регистрация разрешена" : "Регистрация отключена"); })
      .catch(function (err) { toast("Не удалось: " + ((err && err.message) || "")); })
      .then(renderAdminReg);
  });
  // Сохранение лимита групповых чатов: целое 0–100, пусто = 3 (по умолчанию)
  $("admin-maxrooms-save").addEventListener("click", function () {
    var raw = $("admin-maxrooms").value.trim();
    var n = raw === "" ? 3 : parseInt(raw, 10);
    if (isNaN(n) || n < 0 || n > 100) {
      toast("Лимит должен быть числом от 0 до 100");
      return;
    }
    this.disabled = true;
    state.fb.db.collection("meta").doc("app")
      .set({ maxRooms: n }, { merge: true })
      .then(function () { toast(n > 0 ? "Лимит: " + n + " чатов" : "Лимит снят — без ограничений"); })
      .catch(function (err) { toast("Не удалось: " + ((err && err.message) || "")); })
      .then(function () { $("admin-maxrooms-save").disabled = false; renderAdminReg(); });
  });
  // Сохранение лимита медиа: МБ хранилища на пользователя, 0 — без лимита
  $("admin-maxusermb-save").addEventListener("click", function () {
    var raw = $("admin-maxusermb").value.trim();
    var n = raw === "" ? 0 : parseInt(raw, 10);
    if (isNaN(n) || n < 0 || n > 10000) {
      toast("Лимит должен быть числом от 0 до 10000");
      return;
    }
    this.disabled = true;
    state.fb.db.collection("meta").doc("app")
      .set({ maxUserMb: n }, { merge: true })
      .then(function () { toast(n > 0 ? "Лимит медиа: " + n + " МБ на пользователя" : "Лимит медиа снят"); })
      .catch(function (err) { toast("Не удалось: " + ((err && err.message) || "")); })
      .then(function () { $("admin-maxusermb-save").disabled = false; renderAdminReg(); });
  });
  $("admin-close-btn").addEventListener("click", function () {
    $("admin-panel").classList.add("hidden");
  });
  document.addEventListener("click", function (e) {
    var menu = $("user-menu");
    if (!menu.classList.contains("hidden") && !menu.contains(e.target) && e.target !== $("my-avatar")) {
      menu.classList.add("hidden");
    }
  });

  // «＋» на любой вкладке открывает одну и ту же модалку новой группы —
  // название чата + чек-лист, кого добавить (набранный текст подставляется).
  // При исчерпанном лимите групповых чатов — сообщение с просьбой удалить
  // текущие группы (серверный лимит продублирован правилами).
  function createFromInput() {
    var v = $("room-input").value.trim();
    $("room-input").value = "";
    // Проверка лимита в фоне с таймаутом: зависший запрос (пропала связь)
    // не должен блокировать «＋» — модалка открывается сразу, лимит всё
    // равно проверит сервер, отказ придёт понятным тостом при создании.
    Promise.race([
      state.fb.db.collection("meta").doc("app").get(),
      new Promise(function (res) { setTimeout(res, 1200); })
    ]).then(function (d) {
      if (!d) { askNewGroup(v); return; }   // таймаут проверки — открываем без предпроверки
      var m = d.exists ? d.data().maxRooms : undefined;
      var max = (m === undefined || m === null) ? 3 : m;
      var created = (state.me && state.me.roomsCreated) || 0;
      var admin = state.me && state.me.role === "admin";   // администратор не ограничен (как в rules)
      if (!admin && max > 0 && created >= max) {
        toast("Лимит групповых чатов (" + max + ") исчерпан — удалите текущие группы, чтобы создать новую");
        return;
      }
      askNewGroup(v);
    }).catch(function () { askNewGroup(v); });
  }
  $("join-room-btn").addEventListener("click", createFromInput);
  $("room-input").addEventListener("keydown", function (e) {
    if (e.key === "Enter") createFromInput();
  });
  $("search-input").addEventListener("input", renderRoomList);
  // Вкладки «Все / Личные / Группы» — как в Telegram
  [["room-tab-all", "all"], ["room-tab-dm", "dm"], ["room-tab-groups", "groups"]].forEach(function (p) {
    $(p[0]).addEventListener("click", function () {
      state.roomFilter = p[1];
      try { localStorage.setItem("mg-room-filter", p[1]); } catch (e) {}
      renderRoomList();
    });
  });
  $("back-btn").addEventListener("click", leaveRoom);
  // Поиск по сообщениям открытого чата
  $("msg-search-btn").addEventListener("click", openMsgSearch);
  $("msg-search-close").addEventListener("click", closeMsgSearch);
  $("msg-search-input").addEventListener("input", function () {
    clearTimeout(state._searchTimer);
    state._searchTimer = setTimeout(function () { doMsgSearch($("msg-search-input").value.trim()); }, 250);
  });
  $("msg-search-input").addEventListener("keydown", function (e) {
    if (e.key === "Escape") { e.stopPropagation(); closeMsgSearch(); }
  });
  $("rename-btn").addEventListener("click", startRename);
  $("invite-btn").addEventListener("click", function (e) {
    e.stopPropagation();
    toggleInviteMenu();
  });
  document.addEventListener("click", function (e) {
    var m = $("invite-menu");
    if (!m.classList.contains("hidden") && !$("invite-wrap").contains(e.target)) m.classList.add("hidden");
  });

  // Сообщения
  $("send-btn").addEventListener("click", sendText);
  $("msg-input").addEventListener("keydown", function (e) {
    if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); sendText(); }
    if (e.key === "Escape") cancelCompose();   // выйти из ответа/правки
  });
  $("compose-cancel-btn").addEventListener("click", cancelCompose);
  $("msg-input").addEventListener("input", function () { autoGrow(this); notifyTyping(); saveDraft(); });
  // Вставка фото из буфера (Ctrl+V скриншота) — сразу в стейджинг вложений
  $("msg-input").addEventListener("paste", function (e) {
    var items = (e.clipboardData || {}).items;
    if (!items) return;
    for (var i = 0; i < items.length; i++) {
      if (items[i].type && items[i].type.indexOf("image/") === 0) {
        var f = items[i].getAsFile();
        if (f) {
          e.preventDefault();
          if (!f.name) f = new File([f], "clipboard." + (f.type.split("/")[1] || "png"), { type: f.type });
          stageMedia(f, "image");
        }
        return;
      }
    }
  });
  // Кнопка «вниз» — видна, когда прокрутили вверх от конца чата
  $("messages").addEventListener("scroll", function () {
    updateScrollDownBtn();
    // у низа всё прочитано — обновить и серверный базлайн «непрочитанных»,
    // иначе уже увиденные сообщения при следующем подъёме получат разделитель.
    // Пустой/короткий бокс игнорируем: scroll-событие при перестройке
    // (innerHTML="") сработает на пустом боксе и ложно обнулит базлайн
    if (state.room) {
      var box = $("messages");
      if (box.scrollHeight - box.clientHeight > 0 &&
        box.scrollHeight - box.scrollTop - box.clientHeight < 120) {
        markRoomRead(state.room.id);
        state.unreadSince = newestMsgTs();
      }
    }
  }, { passive: true });
  $("scroll-down-btn").addEventListener("click", function () {
    var box = $("messages");
    // мгновенный переход: плавный скролл браузер отменяет при первой же
    // программной перерисовке (снапшот прочтений), и кнопка не пряталась
    box.scrollTop = box.scrollHeight;
    if (state.room) { markRoomRead(state.room.id); state.unreadSince = newestMsgTs(); }
  });
  // Аватар в шапке личного диалога — карточка профиля собеседника
  $("chat-avatar").addEventListener("click", function () {
    var r = currentRoom();
    if (r && r.dm && r.dm.length === 2) {
      openProfileCard(r.dm[0] === state.user.uid ? r.dm[1] : r.dm[0]);
    }
  });

  // Вложения
  $("attach-btn").addEventListener("click", function (e) {
    e.stopPropagation();
    $("attach-menu").classList.toggle("hidden");
  });
  document.addEventListener("click", function (e) {
    var m = $("attach-menu");
    if (!m.classList.contains("hidden") && !$("attach-wrap").contains(e.target)) m.classList.add("hidden");
  });
  qs('[data-attach="image"]').addEventListener("click", function () { $("file-image").click(); $("attach-menu").classList.add("hidden"); });
  qs('[data-attach="file"]').addEventListener("click", function () { $("file-any").click(); $("attach-menu").classList.add("hidden"); });
  $("file-image").addEventListener("change", function () { if (this.files[0]) stageMedia(this.files[0], "image"); this.value = ""; });
  $("file-any").addEventListener("change", function () { if (this.files[0]) stageMedia(this.files[0], "file"); this.value = ""; });

  // Голосовые
  $("mic-btn").addEventListener("click", startRecording);
  $("rec-cancel-btn").addEventListener("click", function () { stopRecording(true); });
  $("rec-stop-btn").addEventListener("click", function () { stopRecording(false); });
}

/* ---------------- Кружок проверки соединения (как в Telegram) ---------------- */
// Спиннер — когда сеть пропала; зелёная галочка на ~1.5 с — когда связь
// с сервером Firestore подтверждена (проверка запросом с source:"server")
function initConnBadge() {
  var badge = $("conn-badge");
  if (!badge || !state.fb) return;
  var hideTimer = null;
  function show(cls) {
    badge.className = "conn-badge " + cls;
    badge.innerHTML = icon(cls === "ok" ? "check" : "spinner");
    badge.classList.remove("hidden");
  }
  function hideSoon() {
    clearTimeout(hideTimer);
    hideTimer = setTimeout(function () { badge.classList.add("hidden"); }, 1500);
  }
  function wentOffline() { show("spin"); }
  // Серверная проверка канала с таймаутом: зависший запрос (ослепший канал,
  // «вечная» сеть) не должен крутить спиннер бесконечно — на iPhone кружок
  // восстановления крутился без остановки. "ok" — ответ пришёл; "error" —
  // отказ (канал жив, сеть шалит); "timeout" — 15 с тишины, канал мёртв.
  function checkChannel(cb) {
    var settled = false;
    function done(kind) { if (!settled) { settled = true; cb(kind); } }
    state.fb.db.collection("meta").doc("app").get({ source: "server" })
      .then(function () { done("ok"); })
      .catch(function () { done("error"); });
    setTimeout(function () { done("timeout"); }, 15000);
  }
  function cameOnline() {
    show("spin");
    checkChannel(function (k) {
      if (k === "ok") { show("ok"); hideSoon(); }
      else if (k === "error") wentOffline();
      else die();
    });
  }
  window.addEventListener("offline", wentOffline);
  window.addEventListener("online", cameOnline);
  if (!navigator.onLine) wentOffline();

  // Самоисцеление: долгоживущая вкладка может «ослепнуть» — gRPC-канал к
  // Firestore умирает, запросы висят вечно (ни resolve, ни reject), хотя
  // navigator.onLine = true. Раз в минуту (на видимой вкладке) пробуем
  // серверный запрос; если за 15 секунд ответа нет — красный индикатор,
  // клик по нему перезагружает страницу. Любой ответ (даже ошибка прав)
  // доказывает, что канал жив.
  var probing = false, deadShown = false;
  function die() {
    badge.className = "conn-badge dead";
    badge.innerHTML = icon("wifioff");
    badge.classList.remove("hidden");
    if (!deadShown) {
      deadShown = true;
      toast("Связь с сервером потеряна — нажмите на красный индикатор для переподключения");
    }
  }
  function revive() {
    deadShown = false;
    if (badge.classList.contains("dead")) { show("ok"); hideSoon(); }
  }
  function probe() {
    if (probing || document.visibilityState !== "visible") return;
    probing = true;
    checkChannel(function (k) {
      probing = false;
      if (k === "timeout") { die(); return; }
      // Любой ответ (даже ошибка прав) доказывает, что канал жив
      revive();
      // Спиннер мог остаться с прошлого сбоя (кружок крутился вечно) —
      // канал подтверждён, гасим зелёной галочкой
      if (badge.classList.contains("spin")) { show("ok"); hideSoon(); }
    });
  }
  badge.addEventListener("click", function () {
    if (badge.classList.contains("dead")) location.reload();
  });
  setInterval(probe, 60000);
  document.addEventListener("visibilitychange", function () {
    if (document.visibilityState === "visible") probe();
  });
}

/* ---------------- Точка входа ---------------- */
document.addEventListener("DOMContentLoaded", function () {
  initUI();

  // Ссылка-приглашение: ?join=<roomId>&code=<код> (параметр убираем из адреса,
  // чтобы перезагрузка не предлагала вступить снова)
  try {
    var q = new URLSearchParams(location.search);
    if (q.get("join")) {
      state.pendingJoin = { id: q.get("join"), code: q.get("code") || "" };
      history.replaceState(null, "", location.pathname);
    }
  } catch (e) {}

  if (!configReady()) {
    showScreen("setup-screen");
    return;
  }

  try { initFirebase(); }
  catch (e) { showScreen("setup-screen"); return; }

  initConnBadge();
  // Сплэш: пока Firebase определяет, залогинен ли пользователь, показываем
  // экран загрузки, а не форму входа (иначе залогиненный «зависал» на входе)
  renderIcons(document);
  showScreen("splash-screen");

  // Регистрация может быть отключена администратором (читается до входа,
  // rules: meta/app allow read: if true)
  state.fb.db.collection("meta").doc("app").get().then(function (d) {
    if (d.exists && d.data().regDisabled) {
      $("tab-register").classList.add("hidden");
      switchAuthTab("login");
    }
  }).catch(function () {});

  state.fb.auth.onAuthStateChanged(function (user) {
    clearTimeout(splashGuard);
    if (user) {
      state.user = user;
      enterApp();
    } else {
      state.user = null;
      showScreen("auth-screen");
    }
  });

  // Страховка: если определение входа зависло (мёртвый канал) — не держим
  // сплэш вечно, показываем форму входа
  var splashGuard = setTimeout(function () {
    if (!$("splash-screen").classList.contains("hidden")) showScreen("auth-screen");
  }, 12000);
});
