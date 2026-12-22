import { showVisitSummary } from "./visit-summary.js";
const app = document.querySelector("#app");
const dialog = document.querySelector("#modal");
const modalContent = document.querySelector("#modal-content");
const state = {
  user: null,
  page: "dashboard",
  patientId: null,
  patient: null,
  departments: [],
  doctors: [],
  roles: [],
  archived: false,
  query: "",
  birthDate: "",
};
const icons = {
  logo: '<path d="M12 3v18M3 12h18"/><rect x="4" y="4" width="16" height="16" rx="5"/>',
  dashboard:
    '<rect x="3" y="3" width="8" height="8" rx="2"/><rect x="13" y="3" width="8" height="8" rx="2"/><rect x="3" y="13" width="8" height="8" rx="2"/><rect x="13" y="13" width="8" height="8" rx="2"/>',
  patients:
    '<circle cx="9" cy="8" r="3"/><path d="M3 20v-2a6 6 0 0 1 12 0v2M16 5a3 3 0 0 1 0 6M18 14a5 5 0 0 1 3 5v1"/>',
  encounters:
    '<rect x="5" y="4" width="14" height="17" rx="2"/><path d="M9 4V2h6v2M8 10h8M8 14h8M8 18h5"/>',
  stays:
    '<path d="M3 19V8M3 15h18v4M3 11h6v4M9 10h8a4 4 0 0 1 4 4v1"/><circle cx="6" cy="9" r="2"/>',
  users: '<circle cx="12" cy="8" r="4"/><path d="M4 21v-2a8 8 0 0 1 16 0v2"/>',
  audit: '<path d="M12 22s8-4 8-11V5l-8-3-8 3v6c0 7 8 11 8 11zM9 12l2 2 4-5"/>',
  pulse: '<path d="M2 12h5l3-7 4 14 3-7h5"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
};
const icon = (name) =>
  '<span class="icon"><svg viewBox="0 0 24 24" aria-hidden="true">' +
  (icons[name] || "") +
  "</svg></span>";
const logo =
  '<span class="logo"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round">' +
  icons.logo +
  "</svg></span>";
const esc = (v) =>
  String(v ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;",
      })[c],
  );
const can = (p) => state.user?.permissions.includes(p);
const name = (p) =>
  [p?.lastName, p?.firstName, p?.middleName].filter(Boolean).join(" ");
const initials = (p) =>
  [p?.lastName, p?.firstName]
    .filter(Boolean)
    .map((s) => s[0])
    .join("")
    .toUpperCase();
const date = (v) =>
  v
    ? new Intl.DateTimeFormat("ru-RU", {
        day: "2-digit",
        month: "2-digit",
        year: "numeric",
        timeZone: "UTC",
      }).format(new Date(v))
    : "—";
const localDate = () => {
  const d = new Date();
  return [
    d.getFullYear(),
    String(d.getMonth() + 1).padStart(2, "0"),
    String(d.getDate()).padStart(2, "0"),
  ].join("-");
};
const inputDate = (v) => (v ? String(v).slice(0, 10) : "");
const labels = {
  OUTPATIENT: "Амбулаторное",
  INPATIENT: "Стационарное",
  OPEN: "Открыто",
  CLOSED: "Закрыто",
  ACTIVE: "В стационаре",
  DISCHARGED: "Выписан",
  EXAM: "Осмотр",
  PROCEDURE: "Процедура",
  OTHER: "Другое",
};
const badge = (s) =>
  '<span class="badge ' +
  (["OPEN", "ACTIVE"].includes(s) ? "green" : "") +
  '">' +
  esc(labels[s] || s) +
  "</span>";
const btn = (label, action, attrs = "", style = "") =>
  '<button type="button" class="btn ' +
  style +
  '" data-action="' +
  action +
  '" ' +
  attrs +
  ">" +
  label +
  "</button>";
async function api(url, method = "GET", body) {
  const response = await fetch("/api" + url, {
    method,
    headers: body !== undefined ? { "Content-Type": "application/json" } : {},
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const data = await response.json();
  if (!response.ok) {
    if (response.status === 401 && state.user && url !== "/auth/login") {
      state.user = null;
      closeModal();
      loginPage();
    }
    const error = new Error(data.error || "Ошибка запроса");
    error.status = response.status;
    throw error;
  }
  return data;
}
let toastTimer;
function toast(message) {
  const el = document.querySelector("#toast");
  el.textContent = message;
  el.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove("show"), 3500);
}
function field(label, key, type = "text", value = "", opts = {}) {
  const attrs =
    (opts.required ? " required" : "") +
    (opts.max ? ' maxlength="' + opts.max + '"' : "") +
    (opts.min ? ' min="' + esc(opts.min) + '"' : "") +
    (opts.maxDate ? ' max="' + esc(opts.maxDate) + '"' : "");
  let control;
  if (type === "select")
    control =
      '<select name="' +
      key +
      '"' +
      attrs +
      ">" +
      (opts.options || [])
        .map(
          (o) =>
            '<option value="' +
            esc(o[0]) +
            '" ' +
            (String(o[0]) === String(value) ? "selected" : "") +
            ">" +
            esc(o[1]) +
            "</option>",
        )
        .join("") +
      "</select>";
  else if (type === "textarea")
    control =
      '<textarea name="' + key + '"' + attrs + ">" + esc(value) + "</textarea>";
  else
    control =
      '<input name="' +
      key +
      '" type="' +
      type +
      '" value="' +
      esc(value) +
      '"' +
      attrs +
      (opts.placeholder ? ' placeholder="' + esc(opts.placeholder) + '"' : "") +
      (type === "password" ? ' autocomplete="current-password"' : "") +
      ">";
  return (
    '<div class="field ' +
    (opts.full ? "full" : "") +
    '"><label for="field-' +
    key +
    '">' +
    esc(label) +
    "</label>" +
    control.replace(
      'name="' + key + '"',
      'id="field-' + key + '" name="' + key + '"',
    ) +
    "</div>"
  );
}
const required = { required: true };
function modal(title, content, submit) {
  modalContent.innerHTML =
    '<div class="modal-head"><h2>' +
    esc(title) +
    '</h2><button class="close-x" type="button" data-action="close-modal" aria-label="Закрыть">×</button></div><div class="modal-body"><form id="modal-form">' +
    content +
    '<div class="error" id="form-error" role="alert"></div><div class="modal-actions"><button type="button" class="btn secondary" data-action="close-modal">Отмена</button><button class="btn" type="submit">Сохранить</button></div></form></div>';
  if (!dialog.open) dialog.showModal();
  modalContent.querySelector("form").onsubmit = async (e) => {
    e.preventDefault();
    const form = e.currentTarget,
      button = form.querySelector("[type=submit]"),
      error = form.querySelector(".error");
    button.disabled = true;
    error.textContent = "";
    try {
      await submit(Object.fromEntries(new FormData(form)), form);
      closeModal();
    } catch (err) {
      error.textContent = err.message;
    } finally {
      button.disabled = false;
    }
  };
}
function closeModal() {
  if (dialog.open) dialog.close();
}
function loginPage() {
  app.innerHTML =
    '<div class="login-page"><section class="login-art"><div class="brand">' +
    logo +
    "МедРеестр</div>" +
    '<svg class="art-graphic" viewBox="0 0 480 260" fill="none" aria-hidden="true"><g stroke="#bce8de" stroke-width="2" opacity=".8"><path d="M30 228h420M82 228V112h91v116M173 228V65h134v163M307 228V112h91v116M163 65h154M199 65V42h82v23M240 48v12M234 54h12"/><path d="M105 132h20v20h-20zM137 132h20v20h-20zM105 168h20v20h-20zM137 168h20v20h-20zM326 132h20v20h-20zM358 132h20v20h-20zM326 168h20v20h-20zM358 168h20v20h-20zM193 91h22v22h-22zM229 91h22v22h-22zM265 91h22v22h-22zM193 132h22v22h-22zM229 132h22v22h-22zM265 132h22v22h-22zM216 228v-49h48v49M240 179v49"/><circle cx="58" cy="204" r="13"/><path d="M58 217v11M421 217v11"/><circle cx="421" cy="204" r="13"/></g></svg>' +
    '<div class="art-copy"><h1>Учёт пациентов больницы</h1><p>Единый реестр карточек, обращений и госпитализаций.</p></div><p class="small">Учебная информационная система</p></section>' +
    '<section class="login-form"><div class="login-box"><div class="eyebrow">Рабочее пространство</div><h1>Вход в систему</h1><p class="muted">Введите данные учётной записи сотрудника.</p>' +
    '<form id="login-form">' +
    field("Логин", "login", "text", "", {
      required: true,
      placeholder: "Например, registrar",
    }) +
    field("Пароль", "password", "password", "", { required: true }) +
    '<div class="error" id="login-error"></div><button class="btn wide" type="submit">Войти</button></form>' +
    '<div class="demo"><strong>Демонстрационные роли</strong><p class="muted small">Выберите роль, чтобы заполнить форму входа.</p><div class="demo-buttons">' +
    [
      ["registrar", "Регистратор"],
      ["doctor", "Врач"],
      ["nurse", "Медсестра"],
      ["admin", "Администратор"],
      ["manager", "Руководитель"],
    ]
      .map(
        ([l, n]) =>
          '<button class="chip" data-action="demo-login" data-login="' +
          l +
          '">' +
          n +
          "</button>",
      )
      .join("") +
    "</div></div></div></section></div>";
  document.querySelector("#login-form").onsubmit = async (e) => {
    e.preventDefault();
    const form = e.currentTarget,
      b = form.querySelector("[type=submit]");
    b.disabled = true;
    try {
      state.user = await api(
        "/auth/login",
        "POST",
        Object.fromEntries(new FormData(form)),
      );
      state.page = "dashboard";
      await enter();
    } catch (err) {
      document.querySelector("#login-error").textContent = err.message;
    } finally {
      b.disabled = false;
    }
  };
}
const navItems = [
  ["dashboard", "Сводка", "reports.read"],
  ["handoff", "Передача смены", "encounters.close"],
  ["patients", "Пациенты", "patients.read"],
  ["encounters", "Обращения", "patients.read"],
  ["stays", "Госпитализации", "patients.read"],
  ["beds", "Палаты и койки", "patients.read"],
  ["training", "Пройди смену", "patients.read"],
  ["users", "Сотрудники", "users.manage"],
  ["audit", "Журнал действий", "audit.read"],
];
async function enter() {
  shiftStart = null;
  state.departments = await api("/departments");
  if (can("patients.read")) state.doctors = await api("/doctors");
  if (can("users.manage")) state.roles = await api("/roles");
  await render();
}
function shell() {
  const current = navItems.find((n) => n[0] === state.page) || navItems[1];
  app.innerHTML =
    '<div class="shell"><aside class="sidebar"><div class="brand">' +
    logo +
    'МедРеестр</div><div class="side-label">РАЗДЕЛЫ</div><nav class="nav">' +
    navItems
      .filter((n) => can(n[2]))
      .map(
        ([p, label]) =>
          '<button data-action="nav" data-page="' +
          p +
          '" class="' +
          (state.page === p || (state.page === "patient" && p === "patients")
            ? "active"
            : "") +
          '">' +
          icon(
            { handoff: "clock", beds: "stays", training: "encounters" }[p] || p,
          ) +
          "<span>" +
          label +
          "</span></button>",
      )
      .join("") +
    '</nav><div class="side-bottom">Учебный проект<br>Система учёта пациентов</div></aside><main class="main"><header class="topbar"><span class="top-title">МедРеестр / ' +
    esc(current[1]) +
    "</span>" +
    '<div class="user"><span class="avatar">' +
    esc(initials(state.user)) +
    '</span><div><div class="user-name">' +
    esc(name(state.user)) +
    '</div><div class="muted small">' +
    esc(state.user.roles.map((r) => r.name).join(", ")) +
    "</div></div>" +
    btn("Выход", "logout", "", "secondary tiny") +
    '</div></header><div class="content" id="content"><div class="loading">Загрузка…</div></div></main></div>';
}
const head = (title, subtitle, actions = "") =>
  '<div class="page-head"><div><div class="eyebrow">МедРеестр</div><h1>' +
  esc(title) +
  '</h1><p class="muted">' +
  esc(subtitle) +
  '</p></div><div class="actions">' +
  actions +
  "</div></div>";
async function render() {
  if (!state.user) return loginPage();
  shell();
  const el = document.querySelector("#content");
  try {
    if (state.page === "beds") await bedBoard(el);
    if (state.page === "training") await trainingPage(el);
    if (state.page === "handoff") await handoff(el);
    if (state.page === "dashboard") await dashboard(el);
    if (state.page === "patients") await patients(el);
    if (state.page === "summary" && can("records.read")) {
      const patient = await api("/patients/" + state.patientId);
      showVisitSummary(el, patient, { esc, name, date, labels });
    }
    if (state.page === "patient") await patientDetail(el);
    if (state.page === "encounters" || state.page === "stays")
      await encounters(el);
    if (state.page === "users") await users(el);
    if (state.page === "audit") await audit(el);
  } catch (err) {
    el.innerHTML =
      '<div class="notice">' +
      esc(err.message) +
      "</div>" +
      btn("Повторить", "refresh");
  }
}
let shiftStart = null;
const handoffReasons = {
  exam: "В открытом обращении ещё нет записи об осмотре.",
  admit: "У стационарного обращения ещё нет записи о поступлении.",
  close: "Выписка оформлена, обращение остаётся открытым.",
};
const taskKey = (task) => task.encounterId + "/" + task.kind;

async function handoff(el) {
  const tasks = await api("/handoff");
  if (!el.isConnected) return;
  const current = new Map(tasks.map((task) => [taskKey(task), task]));
  const resolved = shiftStart
    ? shiftStart.tasks.filter((task) => !current.has(taskKey(task)))
    : [];
  const original = new Set(shiftStart?.tasks.map(taskKey));
  function taskList(rows, done = false) {
    return rows
      .map((task) => {
        const isNew = shiftStart && !done && !original.has(taskKey(task));
        return (
          '<article class="episode"><div class="episode-head"><div><h3>' +
          esc(name(task.patient)) +
          '</h3><span class="small muted">' +
          esc(task.department) +
          " · Обращение № " +
          task.encounterId +
          "</span></div>" +
          (isNew ? '<span class="badge amber">Новое</span>' : "") +
          "</div><p>" +
          (done ? "При сверке было отмечено: " : "") +
          esc(handoffReasons[task.kind]) +
          '</p><div class="actions">' +
          btn(
            "Открыть карточку",
            "open-patient",
            'data-id="' + task.patientId + '"',
            "secondary tiny",
          ) +
          "</div></article>"
        );
      })
      .join("");
  }
  el.innerHTML =
    head(
      "Передача смены",
      "Незавершённое оформление по открытым обращениям всех отделений.",
      btn("Обновить", "refresh", "", "secondary"),
    ) +
    '<section class="card card-pad"><div class="episode-head"><div><h2>Сверка смены</h2><p class="muted">' +
    (shiftStart
      ? "Снимок в " +
        esc(shiftStart.time) +
        " · Новых пунктов: " +
        tasks.filter((task) => !original.has(taskKey(task))).length +
        " · Снято: " +
        resolved.length
      : "Зафиксируйте список, чтобы увидеть изменения при следующем просмотре.") +
    '</p></div><button id="shift-snapshot" class="btn">' +
    (shiftStart ? "Начать новую сверку" : "Зафиксировать список") +
    "</button></div></section>" +
    '<h2 class="section-gap">Требуют оформления · ' +
    tasks.length +
    '</h2><div class="timeline">' +
    (taskList(tasks) ||
      '<p class="card empty">По проверяемым правилам незавершённых пунктов нет.</p>') +
    "</div>" +
    (resolved.length
      ? '<h2 class="section-gap">Снято со сверки</h2><div class="timeline">' +
        taskList(resolved, true) +
        "</div>"
      : "");
  el.querySelector("#shift-snapshot").onclick = () => {
    shiftStart = { tasks, time: new Date().toLocaleTimeString("ru-RU") };
    render();
  };
}
async function dashboard(el) {
  const d = await api("/dashboard"),
    max = Math.max(1, ...d.summary.map((s) => s.count));
  const stats = [
    ["patients", "Пациенты", d.patients],
    ["encounters", "Все обращения", d.encounters],
    ["clock", "Открытые обращения", d.open],
    ["stays", "В стационаре", d.activeStays],
  ];
  el.innerHTML =
    head("Сводка", "Основные показатели по учётным данным больницы.") +
    '<div class="stats">' +
    stats
      .map(
        ([i, l, v]) =>
          '<div class="card stat"><div class="stat-icon">' +
          icon(i) +
          '</div><div class="stat-value">' +
          v +
          '</div><div class="stat-label">' +
          l +
          "</div></div>",
      )
      .join("") +
    "</div>" +
    '<div class="grid-2"><section class="card"><div class="section-title"><h2>Обращения по отделениям</h2></div><div class="card-pad">' +
    d.summary
      .map(
        (s) =>
          '<div class="bar-row"><div class="bar-label"><span>' +
          esc(s.name) +
          "</span><strong>" +
          s.count +
          '</strong></div><progress class="bar-progress" max="' +
          max +
          '" value="' +
          s.count +
          '"></progress></div>',
      )
      .join("") +
    '</div></section><section class="card"><div class="section-title"><h2>Быстрый доступ</h2></div><div class="card-pad quick">' +
    (can("patients.read")
      ? btn(
          "Открыть реестр пациентов",
          "nav",
          'data-page="patients"',
          "secondary",
        )
      : '<p class="muted">Доступна сводная отчётность.</p>') +
    (can("patients.write")
      ? btn("Добавить пациента", "new-patient", "", "secondary")
      : "") +
    (can("users.manage")
      ? btn("Управление сотрудниками", "nav", 'data-page="users"', "secondary")
      : "") +
    "</div></section></div>";
}
function patientRows(rows) {
  return rows.length
    ? '<div class="table-wrap"><table><thead><tr><th>Пациент</th><th>№ карты</th><th>Дата рождения</th><th>Телефон</th></tr></thead><tbody>' +
        rows
          .map(
            (p) =>
              "<tr><td>" +
              btn(
                esc(name(p)),
                "open-patient",
                'data-id="' + p.id + '"',
                "secondary tiny",
              ).replace("btn secondary tiny", "person-link") +
              "</td><td>" +
              esc(p.cardNumber) +
              "</td><td>" +
              date(p.birthDate) +
              "</td><td>" +
              esc(p.phone || "—") +
              "</td></tr>",
          )
          .join("") +
        "</tbody></table></div>"
    : '<div class="empty">Карточки не найдены</div>';
}
async function loadPatients() {
  const params = new URLSearchParams({
    q: state.query,
    archived: String(state.archived),
    birthDate: state.birthDate,
  });
  const rows = await api("/patients?" + params);
  const target = document.querySelector("#patient-rows");
  if (target) target.innerHTML = patientRows(rows);
}
async function patients(el) {
  el.innerHTML =
    head(
      "Реестр пациентов",
      "Поиск и управление медицинскими карточками.",
      can("patients.write") ? btn("＋ Новый пациент", "new-patient") : "",
    ) +
    '<section class="card"><div class="toolbar"><input id="patient-search" placeholder="ФИО или номер карты" value="' +
    esc(state.query) +
    '"><input class="date-filter" id="birth-filter" type="date" aria-label="Дата рождения" value="' +
    esc(state.birthDate) +
    '"><button class="btn secondary" data-action="toggle-archive">' +
    (state.archived ? "Активные" : "Архив") +
    '</button></div><div id="patient-rows"></div></section>';
  let timer;
  document.querySelector("#patient-search").oninput = (e) => {
    state.query = e.target.value;
    clearTimeout(timer);
    timer = setTimeout(
      () => loadPatients().catch((x) => toast(x.message)),
      250,
    );
  };
  document.querySelector("#birth-filter").onchange = (e) => {
    state.birthDate = e.target.value;
    loadPatients().catch((x) => toast(x.message));
  };
  await loadPatients();
}
async function patientDetail(el) {
  const p = await api("/patients/" + state.patientId);
  state.patient = p;
  el.innerHTML =
    '<button class="back" data-action="nav" data-page="patients">← К реестру</button>' +
    '<section class="card card-pad"><div class="page-head"><div class="profile"><span class="avatar">' +
    esc(initials(p)) +
    '</span><div><div class="eyebrow">' +
    esc(p.cardNumber) +
    "</div><h1>" +
    esc(name(p)) +
    '</h1></div></div><div class="actions">' +
    (can("records.read")
      ? btn("Сводка к приёму", "nav", 'data-page="summary"')
      : "") +
    (can("patients.write") && !p.archivedAt
      ? btn("Редактировать", "edit-patient", "", "secondary") +
        btn("В архив", "archive-patient", "", "danger")
      : "") +
    "</div></div>" +
    '<div class="detail-grid"><div><span>Дата рождения</span><strong>' +
    date(p.birthDate) +
    "</strong></div><div><span>Телефон</span><strong>" +
    esc(p.phone || "—") +
    "</strong></div><div><span>Email</span><strong>" +
    esc(p.email || "—") +
    "</strong></div></div></section>" +
    '<div class="page-head section-gap"><div><h2>История обращений</h2><p class="muted">Обращения, записи и госпитализации.</p></div>' +
    (can("encounters.write") && !p.archivedAt
      ? btn("＋ Обращение", "new-encounter")
      : "") +
    '</div><div class="timeline">' +
    (p.encounters.length
      ? p.encounters.map(episode).join("")
      : '<div class="card empty">Обращений пока нет</div>') +
    "</div>";
}
function episode(e) {
  const h = e.hospitalization;
  let actions = "";
  if (e.status === "OPEN") {
    if (can("records.write"))
      actions += btn(
        "Добавить запись",
        "new-record",
        'data-id="' + e.id + '"',
        "secondary tiny",
      );
    if (can("stays.write") && e.type === "INPATIENT" && !h)
      actions += btn(
        "Госпитализация",
        "new-stay",
        'data-id="' + e.id + '"',
        "secondary tiny",
      );
    if (can("stays.write") && h?.status === "ACTIVE")
      actions += btn(
        "Оформить выписку",
        "discharge",
        'data-id="' + h.id + '"',
        "secondary tiny",
      );
    if (can("encounters.close") && h?.status !== "ACTIVE")
      actions += btn(
        "Закрыть обращение",
        "close-encounter",
        'data-id="' + e.id + '"',
        "secondary tiny",
      );
  }
  return (
    '<article class="episode"><div class="episode-head"><div><h3>' +
    esc(labels[e.type]) +
    " · " +
    date(e.date) +
    '</h3><p class="muted small">' +
    esc(e.department?.name) +
    " · № " +
    e.id +
    "</p></div>" +
    badge(e.status) +
    "</div>" +
    (h
      ? '<div class="record"><strong>Госпитализация</strong><p>' +
        esc(h.department?.name) +
        " · " +
        date(h.admissionDate) +
        " · " +
        esc(h.room || "Палата не указана") +
        "</p>" +
        badge(h.status) +
        "</div>"
      : "") +
    (e.records || [])
      .map(
        (r) =>
          '<div class="record"><strong>' +
          esc(labels[r.type]) +
          " · " +
          date(r.date) +
          '</strong><div class="muted small">' +
          esc(name(r.author)) +
          "</div><p>" +
          esc(r.content) +
          "</p>" +
          (r.diagnosis ? "<p>Диагноз: " + esc(r.diagnosis) + "</p>" : "") +
          (r.recommendations
            ? "<p>Рекомендации: " + esc(r.recommendations) + "</p>"
            : "") +
          "</div>",
      )
      .join("") +
    (e.resultSummary
      ? '<p class="section-gap">Итог: ' + esc(e.resultSummary) + "</p>"
      : "") +
    '<div class="actions">' +
    actions +
    "</div></article>"
  );
}
async function encounters(el) {
  const stays = state.page === "stays",
    rows = await api("/encounters");
  const list = stays ? rows.filter((e) => e.hospitalization) : rows;
  el.innerHTML =
    head(
      stays ? "Госпитализации" : "Обращения",
      stays
        ? "Учёт стационарного пребывания."
        : "Зарегистрированные обращения пациентов.",
    ) +
    '<section class="card">' +
    (list.length
      ? '<div class="table-wrap"><table><thead><tr><th>Пациент</th><th>Дата</th><th>Отделение</th><th>Тип</th><th>Статус</th></tr></thead><tbody>' +
        list
          .map(
            (e) =>
              "<tr><td>" +
              btn(
                esc(name(e.patient)),
                "open-patient",
                'data-id="' + e.patientId + '"',
                "secondary tiny",
              ).replace("btn secondary tiny", "person-link") +
              "</td><td>" +
              date(e.date) +
              "</td><td>" +
              esc(e.department.name) +
              "</td><td>" +
              esc(labels[e.type]) +
              "</td><td>" +
              badge(stays ? e.hospitalization.status : e.status) +
              "</td></tr>",
          )
          .join("") +
        "</tbody></table></div>"
      : '<div class="empty">Записей пока нет</div>') +
    "</section>";
}
async function users(el) {
  const rows = await api("/employees");
  el.innerHTML =
    head(
      "Сотрудники",
      "Учётные записи и роли сотрудников.",
      btn("＋ Сотрудник", "new-user"),
    ) +
    '<section class="card"><div class="table-wrap"><table><thead><tr><th>Сотрудник</th><th>Логин</th><th>Роль</th><th>Статус</th><th></th></tr></thead><tbody>' +
    rows
      .map(
        (u) =>
          "<tr><td>" +
          esc(name(u)) +
          "</td><td>" +
          esc(u.login) +
          "</td><td>" +
          esc(u.roles.map((r) => r.name).join(", ")) +
          "</td><td>" +
          badge(u.active ? "ACTIVE" : "CLOSED")
            .replace("В стационаре", "Активна")
            .replace("Закрыто", "Заблокирована") +
          "</td><td>" +
          (u.id !== state.user.id
            ? btn(
                "Изменить",
                "edit-user",
                'data-id="' + u.id + '"',
                "secondary tiny",
              )
            : "") +
          "</td></tr>",
      )
      .join("") +
    "</tbody></table></div></section>";
  state.users = rows;
}
async function audit(el) {
  const rows = await api("/audit");
  el.innerHTML =
    head("Журнал действий", "Последние 200 событий системы.") +
    '<section class="card"><div class="table-wrap"><table><thead><tr><th>Время</th><th>Логин</th><th>Действие</th><th>Объект</th><th>Поля</th></tr></thead><tbody>' +
    rows
      .map(
        (r) =>
          "<tr><td>" +
          new Date(r.eventTime).toLocaleString("ru-RU") +
          "</td><td>" +
          esc(r.actorLogin || "Система") +
          "</td><td>" +
          esc(r.action) +
          "</td><td>" +
          esc(r.entityType) +
          " " +
          esc(r.entityId || "") +
          "</td><td>" +
          esc(
            Array.isArray(r.changedFields) ? r.changedFields.join(", ") : "—",
          ) +
          "</td></tr>",
      )
      .join("") +
    "</tbody></table></div></section>";
}
const patientFields = (p) =>
  '<div class="form-grid">' +
  field("Фамилия", "lastName", "text", p?.lastName || "", {
    required: true,
    max: 80,
  }) +
  field("Имя", "firstName", "text", p?.firstName || "", {
    required: true,
    max: 80,
  }) +
  field("Отчество", "middleName", "text", p?.middleName || "", { max: 80 }) +
  field("Дата рождения", "birthDate", "date", inputDate(p?.birthDate), {
    required: true,
    min: "1900-01-01",
    maxDate: localDate(),
  }) +
  field("Телефон", "phone", "tel", p?.phone || "", { max: 30 }) +
  field("Email", "email", "email", p?.email || "", { max: 150 }) +
  "</div>";
function compareCards(form, data, matches) {
  const values = [
    ["Фамилия", "lastName"],
    ["Имя", "firstName"],
    ["Отчество", "middleName"],
    ["Дата рождения", "birthDate"],
    ["Телефон", "phone"],
    ["Email", "email"],
  ];
  const value = (p, k) => (k === "birthDate" ? date(p[k]) : p[k] || "—");
  const signature = JSON.stringify([
    values.map(([, k]) => value(data, k)),
    matches.map((m) => [m.id, m.updatedAt, m.archivedAt]),
  ]);
  const previous = form.querySelector(".compare-cards");
  if (
    previous?.dataset.signature === signature &&
    previous.querySelector("input").checked
  )
    return true;
  previous?.remove();
  const panel = document.createElement("section");
  panel.className = "compare-cards";
  panel.dataset.signature = signature;
  panel.innerHTML =
    "<h3>Похожие карточки</h3>" +
    matches
      .map(
        (m) =>
          '<div class="section-gap"><strong>' +
          esc(m.cardNumber) +
          (m.archivedAt ? " · Архив" : "") +
          '</strong><div class="table-wrap"><table><thead><tr><th>Поле</th><th>Введено</th><th>В реестре</th></tr></thead><tbody>' +
          values
            .map(
              ([label, k]) =>
                '<tr class="' +
                (value(data, k) !== value(m, k) ? "difference" : "") +
                '"><th>' +
                label +
                "</th><td>" +
                esc(value(data, k)) +
                "</td><td>" +
                esc(value(m, k)) +
                "</td></tr>",
            )
            .join("") +
          "</tbody></table></div>" +
          btn(
            "Открыть эту карточку",
            "use-match",
            'data-id="' + m.id + '"',
            "secondary tiny",
          ) +
          "</div>",
      )
      .join("") +
    '<label class="check section-gap"><input type="checkbox" required> Это другой человек. Создать отдельную карточку</label>';
  form.querySelector("#form-error").before(panel);
  return false;
}
function patientModal(edit = false) {
  const p = edit ? state.patient : null;
  modal(
    edit ? "Редактировать карточку" : "Новый пациент",
    patientFields(p),
    async (data, form) => {
      if (edit) await api("/patients/" + p.id, "PATCH", data);
      else {
        const matches = await api("/patients/duplicates", "POST", data);
        if (matches.length && !compareCards(form, data, matches)) {
          throw new Error("Сравните данные перед сохранением.");
        }
        await api("/patients", "POST", {
          ...data,
          confirmDuplicate: matches.length > 0,
        });
      }
      toast(edit ? "Карточка обновлена" : "Карточка создана");
      await render();
    },
  );
  if (!edit) {
    const form = modalContent.querySelector("form");
    form.addEventListener("input", (e) => {
      if (e.target.closest(".compare-cards")) return;
      form.querySelector(".compare-cards")?.remove();
      form.querySelector("#form-error").textContent = "";
    });
  }
}
function encounterModal() {
  const depts = state.departments.map((d) => [d.id, d.name]);
  const doctors = [
    ["", "Не назначен"],
    ...state.doctors.map((d) => [d.id, name(d)]),
  ];
  modal(
    "Регистрация обращения",
    '<div class="form-grid">' +
      field(
        "Подразделение",
        "departmentId",
        "select",
        state.patient?.departmentId || depts[0]?.[0],
        { required: true, options: depts, full: true },
      ) +
      field("Тип обращения", "type", "select", "OUTPATIENT", {
        options: [
          ["OUTPATIENT", "Амбулаторное"],
          ["INPATIENT", "Стационарное"],
        ],
        full: true,
      }) +
      field("Дата обращения", "date", "date", localDate(), required) +
      field("Ответственный врач", "doctorId", "select", "", {
        options: doctors,
      }) +
      "</div>",
    async (d) => {
      await api("/encounters", "POST", {
        patientId: state.patientId,
        departmentId: Number(d.departmentId),
        type: d.type,
        date: new Date(d.date + "T12:00:00").toISOString(),
        responsibleDoctorId: d.doctorId ? Number(d.doctorId) : null,
      });
      toast("Обращение зарегистрировано");
      await render();
    },
  );
}
function recordModal(id) {
  const doctor = state.user.roles.some((r) => r.code === "DOCTOR");
  const types = doctor
    ? [
        ["EXAM", "Осмотр"],
        ["PROCEDURE", "Процедура"],
        ["OTHER", "Другое"],
      ]
    : [["PROCEDURE", "Процедура"]];
  modal(
    "Медицинская запись",
    field("Тип записи", "type", "select", types[0][0], { options: types }) +
      field("Описание", "content", "textarea", "", {
        required: true,
        max: 5000,
      }) +
      (doctor
        ? field("Диагноз", "diagnosis", "textarea", "", { max: 2000 }) +
          field("Рекомендации", "recommendations", "textarea", "", {
            max: 2000,
          })
        : ""),
    async (d) => {
      await api("/encounters/" + id + "/records", "POST", d);
      toast("Запись добавлена");
      await render();
    },
  );
}
async function stayModal(id) {
  const beds = await api("/beds");
  const free = beds.filter((b) => !b.patient);
  if (!free.length) return toast("Все койки заняты");
  const departments = state.departments.filter((d) =>
    free.some((b) => b.departmentId === d.id),
  );
  const preferred = state.patient.encounters.find(
    (e) => e.id === id,
  )?.departmentId;
  const initial = departments.find((d) => d.id === preferred) || departments[0];
  const options = (departmentId) =>
    free
      .filter((b) => b.departmentId === departmentId)
      .map((b) => [
        b.id,
        "Корпус " + b.ward + " · Палата " + b.room + " · Койка " + b.number,
      ]);
  modal(
    "Оформление госпитализации",
    field("Отделение", "departmentId", "select", initial.id, {
      options: departments.map((d) => [d.id, d.name]),
      required: true,
    }) +
      field("Свободное место", "bedId", "select", "", {
        options: options(initial.id),
        required: true,
      }) +
      field("Дата поступления", "admissionDate", "date", localDate(), required),
    async (d) => {
      await api("/encounters/" + id + "/hospitalization", "POST", {
        departmentId: Number(d.departmentId),
        bedId: Number(d.bedId),
        admissionDate: d.admissionDate,
      });
      toast("Госпитализация оформлена");
      await render();
    },
  );
  const form = modalContent.querySelector("form");
  form.elements.departmentId.onchange = () => {
    form.elements.bedId.replaceChildren(
      ...options(Number(form.elements.departmentId.value)).map(
        ([id, label]) => new Option(label, id),
      ),
    );
  };
}

async function bedBoard(el) {
  const beds = await api("/beds");
  const departments = state.departments.filter((d) =>
    beds.some((b) => b.departmentId === d.id),
  );
  const selected = departments.some((d) => d.id === state.bedDepartment)
    ? state.bedDepartment
    : departments[0]?.id;
  el.innerHTML =
    head(
      "Палаты и койки",
      "Размещение пациентов по отделениям.",
      btn("Обновить", "refresh", "", "secondary"),
    ) +
    field("Отделение", "boardDepartment", "select", selected, {
      options: departments.map((d) => [d.id, d.name]),
    }) +
    '<div id="bed-rooms"></div>';
  function rooms(departmentId) {
    const places = beds.filter((b) => b.departmentId === departmentId);
    const groups = new Map();
    for (const bed of places) {
      const room = "Корпус " + bed.ward + " · Палата " + bed.room;
      if (!groups.has(room)) groups.set(room, []);
      groups.get(room).push(bed);
    }
    el.querySelector("#bed-rooms").innerHTML =
      '<p class="muted">Свободно ' +
      places.filter((b) => !b.patient).length +
      " из " +
      places.length +
      "</p>" +
      '<div class="rooms">' +
      Array.from(
        groups,
        ([title, items]) =>
          '<section class="card card-pad"><h2>' +
          esc(title) +
          "</h2>" +
          items
            .map(
              (b) =>
                '<div class="place"><strong>Койка ' +
                b.number +
                "</strong>" +
                (b.patient
                  ? '<div><span class="badge amber">Занята</span> ' +
                    btn(
                      esc(name(b.patient)),
                      "open-patient",
                      'data-id="' + b.patient.id + '"',
                      "secondary tiny",
                    ) +
                    "</div>"
                  : '<span class="badge green">Свободна</span>') +
                "</div>",
            )
            .join("") +
          "</section>",
      ).join("") +
      "</div>";
  }
  rooms(selected);
  el.querySelector("select").onchange = (e) =>
    rooms((state.bedDepartment = Number(e.target.value)));
}

const trainingKey = "medregistry.training.run";
async function trainingPage(el) {
  const run = sessionStorage.getItem(trainingKey);
  const progress = run ? await api("/training/" + run) : null;
  const titles = [
    "Зарегистрировать стационарное обращение",
    "Разместить пациента на койке",
    "Оформить выписку",
    "Закрыть обращение",
  ];
  const hints = [
    "Регистратор · В карточке нажмите «＋ Обращение» и выберите тип «Стационарное».",
    "Врач · Откройте госпитализацию в этом обращении и выберите свободное место.",
    "Врач · В этой же карточке укажите дату выписки.",
    "Врач · Укажите итог обращения и сохраните.",
  ];
  const count = progress?.steps.filter(Boolean).length || 0;
  el.innerHTML =
    head("Пройди смену", "Учебный сценарий приёма и выписки одного пациента.") +
    '<section class="card card-pad"><h2>' +
    (count === 4 ? "Смена завершена" : "Стационар за одну смену") +
    "</h2>" +
    '<p class="muted">' +
    (progress
      ? "Учебная Алиса Демовна · Ваша учебная карта № " +
        progress.patientId +
        (progress.encounterId ? " · Обращение № " + progress.encounterId : "")
      : "Начните под ролью регистратора. Для каждой попытки создаётся отдельная вымышленная карта.") +
    "</p>" +
    "<p>Выполнено " +
    count +
    ' из 4</p><progress class="bar-progress" max="4" value="' +
    count +
    '"></progress>' +
    titles
      .map(
        (title, i) =>
          '<div class="place"><div><strong>' +
          esc(title) +
          '</strong><p class="muted small">' +
          hints[i] +
          "</p></div>" +
          (progress?.steps[i]
            ? '<span class="badge green">Готово</span>'
            : '<span class="badge">Шаг ' + (i + 1) + "</span>") +
          "</div>",
      )
      .join("") +
    '<div class="actions section-gap">' +
    (progress
      ? btn(
          "Открыть учебную карту",
          "open-patient",
          'data-id="' + progress.patientId + '"',
        )
      : "") +
    (can("encounters.write")
      ? btn(
          progress ? "Начать заново" : "Начать смену",
          "start-training",
          "",
          "secondary",
        )
      : "") +
    '</div></section><p class="small muted section-gap">Меняйте роли в этой вкладке. Прогресс рассчитывается по действиям в учебной карте.</p>';
}
function userModal(edit) {
  const u = edit ? state.users.find((x) => x.id === edit) : null;
  const roles = state.roles.map((r) => [r.id, r.name]),
    depts = state.departments.map((d) => [d.id, d.name]);
  const fields = edit
    ? ""
    : '<div class="form-grid">' +
      field("Фамилия", "lastName", "text", "", required) +
      field("Имя", "firstName", "text", "", required) +
      field("Отчество", "middleName") +
      field("Логин", "login", "text", "", required) +
      field("Пароль (от 8 символов)", "password", "password", "", {
        required: true,
      }) +
      field("Подразделение", "departmentId", "select", depts[0]?.[0], {
        options: depts,
        required: true,
      }) +
      "</div>";
  const roleId = edit
    ? roles.find(
        ([id]) =>
          state.roles.find((r) => r.id === id)?.code === u.roles[0]?.code,
      )?.[0]
    : roles[0]?.[0];
  modal(
    edit ? "Изменить сотрудника" : "Новый сотрудник",
    fields +
      field("Роль", "roleId", "select", roleId, {
        options: roles,
        required: true,
      }) +
      (edit
        ? '<label class="check"><input name="active" type="checkbox" ' +
          (u.active ? "checked" : "") +
          "> Учётная запись активна</label>"
        : ""),
    async (d) => {
      if (edit)
        await api("/employees/" + edit, "PATCH", {
          roleId: Number(d.roleId),
          active: d.active === "on",
        });
      else
        await api("/employees", "POST", {
          ...d,
          roleId: Number(d.roleId),
          departmentId: Number(d.departmentId),
        });
      toast("Учётная запись сохранена");
      await render();
    },
  );
}
document.addEventListener("click", async (e) => {
  const b = e.target.closest("[data-action]");
  if (!b) return;
  const action = b.dataset.action,
    id = Number(b.dataset.id);
  try {
    if (action === "close-modal") closeModal();
    else if (action === "demo-login") {
      const f = document.querySelector("#login-form");
      f.elements.login.value = b.dataset.login;
      f.elements.password.value = "Demo12345!";
      f.elements.password.focus();
    } else if (action === "logout") {
      await api("/auth/logout", "POST", {});
      state.user = null;
      state.query = "";
      state.birthDate = "";
      state.archived = false;
      loginPage();
    } else if (action === "nav") {
      state.page = b.dataset.page;
      await render();
    } else if (action === "refresh") await render();
    else if (action === "start-training") {
      b.disabled = true;
      try {
        const run = crypto.randomUUID();
        await api("/training", "POST", { run });
        sessionStorage.setItem(trainingKey, run);
        await render();
      } finally {
        b.disabled = false;
      }
    } else if (action === "open-patient" || action === "use-match") {
      closeModal();
      state.patientId = id;
      state.page = "patient";
      await render();
    } else if (action === "toggle-archive") {
      state.archived = !state.archived;
      await render();
    } else if (action === "new-patient") patientModal();
    else if (action === "edit-patient") patientModal(true);
    else if (action === "archive-patient")
      modal(
        "Архивировать карточку",
        "<p>Карточка будет скрыта из активного реестра. История сохранится.</p>",
        async () => {
          await api("/patients/" + state.patientId + "/archive", "POST", {});
          toast("Карточка архивирована");
          state.page = "patients";
          await render();
        },
      );
    else if (action === "new-encounter") encounterModal();
    else if (action === "new-record") recordModal(id);
    else if (action === "new-stay") await stayModal(id);
    else if (action === "discharge")
      modal(
        "Оформить выписку",
        field("Дата выписки", "dischargeDate", "date", localDate(), required),
        async (d) => {
          await api("/hospitalizations/" + id + "/discharge", "POST", d);
          toast("Выписка оформлена");
          await render();
        },
      );
    else if (action === "close-encounter")
      modal(
        "Закрыть обращение",
        field("Итог обращения", "resultSummary", "textarea", "", {
          required: true,
          max: 2000,
        }),
        async (d) => {
          await api("/encounters/" + id + "/close", "POST", d);
          toast("Обращение закрыто");
          await render();
        },
      );
    else if (action === "new-user") userModal();
    else if (action === "edit-user") userModal(id);
  } catch (err) {
    toast(err.message);
  }
});
try {
  state.user = await api("/auth/me");
  await enter();
} catch {
  state.user = null;
  loginPage();
}
