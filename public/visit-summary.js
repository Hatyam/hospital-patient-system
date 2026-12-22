// Each timeline item keeps the source encounter and the recorded event date.
export function timeline(patient, { name, labels, date }) {
  const events = [];
  for (const encounter of patient.encounters) {
    const source = {
      encounterId: encounter.id,
      department: encounter.department.name,
    };
    events.push({
      ...source,
      key: "enc-" + encounter.id,
      date: encounter.date,
      type: "Обращение",
      title: labels[encounter.type] + " обращение",
      lines: [
        ["Зарегистрировал", name(encounter.registeredBy)],
        ["Ответственный врач", name(encounter.responsibleDoctor)],
        ["Текущий статус", labels[encounter.status]],
        ["Итог обращения", encounter.resultSummary],
      ],
    });
    for (const record of encounter.records || []) {
      events.push({
        ...source,
        key: "rec-" + record.id,
        date: record.date,
        type: labels[record.type],
        title: labels[record.type],
        lines: [
          ["Автор", name(record.author)],
          ["Запись", record.content],
          ["Диагноз", record.diagnosis],
          ["Рекомендации", record.recommendations],
        ],
      });
    }
    const stay = encounter.hospitalization;
    if (stay) {
      const location = { ...source, department: stay.department.name };
      const staff = ["Лечащий врач", name(stay.doctor)];
      events.push({
        ...location,
        key: "in-" + stay.id,
        date: stay.admissionDate,
        type: "Госпитализация",
        title: "Поступление в стационар",
        lines: [staff, ["Корпус", stay.ward], ["Палата", stay.room]],
      });
      if (stay.dischargeDate)
        events.push({
          ...location,
          key: "out-" + stay.id,
          date: stay.dischargeDate,
          type: "Выписка",
          title: "Выписка из стационара",
          lines: [staff, ["Дата поступления", date(stay.admissionDate)]],
        });
    }
  }
  return events.sort((a, b) => b.date.localeCompare(a.date));
}

export function showVisitSummary(el, patient, helpers) {
  const { esc, name, date } = helpers;
  const events = timeline(patient, helpers);
  const departments = [...new Set(events.map((e) => e.department))].sort();
  const types = [...new Set(events.map((e) => e.type))].sort();
  const options = (items) =>
    items.map((v) => "<option>" + esc(v) + "</option>").join("");
  el.innerHTML = `<button class="back summary-controls" data-action="nav" data-page="patient">← К карточке</button>
    <div class="page-head summary-controls"><div><h1>Сводка к приёму</h1><p class="muted">Выберите сведения для передачи врачу.</p></div>
    <button class="btn" id="summary-print">Печать / Сохранить в PDF</button></div>
    <form class="card card-pad summary-controls" id="summary-filters">
      <label>Состав сводки <select name="mode"><option value="all">Полная история</option><option value="custom">Для специалиста</option></select></label>
      <div class="summary-fields hidden" id="summary-fields">
        <label>С даты<input name="from" type="date"></label><label>По дату<input name="to" type="date"></label>
        <label>Отделение<select name="department"><option value="">Все отделения</option>${options(departments)}</select></label>
        <label>Тип события<select name="type"><option value="">Все типы</option>${options(types)}</select></label>
      </div>
      <div id="summary-picks"></div>
    </form><article class="card card-pad section-gap" id="visit-document" aria-label="Предпросмотр сводки"></article>`;
  const form = el.querySelector("form");
  const controls = form.elements;
  const picks = el.querySelector("#summary-picks");
  const documentView = el.querySelector("#visit-document");
  const printButton = el.querySelector("#summary-print");
  const overrides = new Map();
  function update(rebuildList = true) {
    const custom = controls.mode.value === "custom";
    el.querySelector("#summary-fields").classList.toggle("hidden", !custom);
    const { from, to, department, type } = Object.fromEntries(
      new FormData(form),
    );
    const invalid = custom && from && to && from > to;
    const matches = (e) =>
      !custom ||
      ((!from || e.date.slice(0, 10) >= from) &&
        (!to || e.date.slice(0, 10) <= to) &&
        (!department || department === e.department) &&
        (!type || type === e.type));
    const selected = invalid
      ? []
      : events.filter((e) => overrides.get(e.key) ?? matches(e));
    const included = selected.filter((e) => !matches(e)).length;
    const excluded = events.filter(
      (e) => matches(e) && overrides.get(e.key) === false,
    ).length;
    const expanded = !!picks.querySelector("details[open]");
    if (rebuildList)
      picks.innerHTML =
        custom && !invalid && events.length
          ? '<details class="section-gap" ' +
            (expanded ? "open" : "") +
            "><summary>Выбрать события вручную</summary>" +
            events
              .map(
                (e) =>
                  '<label class="summary-option"><input type="checkbox" data-event="' +
                  e.key +
                  '" ' +
                  ((overrides.get(e.key) ?? matches(e)) ? "checked" : "") +
                  "><span>" +
                  date(e.date) +
                  " · " +
                  esc(e.title) +
                  " · " +
                  esc(e.department) +
                  " · Обращение № " +
                  e.encounterId +
                  (!matches(e) ? " (вне фильтра)" : "") +
                  "</span></label>",
              )
              .join("") +
            "</details>"
          : "";
    printButton.disabled = selected.length === 0;
    if (invalid) {
      documentView.innerHTML =
        '<p role="alert">Конец периода должен быть не раньше начала.</p>';
      return;
    }
    const scope = custom
      ? [
          department || "Все отделения",
          type || "Все типы событий",
          from ? "с " + date(from) : "",
          to ? "по " + date(to) : "",
          !from && !to ? "за всё время" : "",
          included ? "добавлено вне фильтров: " + included : "",
          excluded ? "исключено вручную: " + excluded : "",
        ]
          .filter(Boolean)
          .join(" · ")
      : "Полная история за всё время";
    const period = selected.length
      ? date(selected.at(-1).date) + " — " + date(selected[0].date)
      : "";
    const visits = new Set(selected.map((e) => e.encounterId)).size;
    const admissions = selected.filter(
      (e) => e.type === "Госпитализация",
    ).length;
    const lastEncounter = selected.find((e) => e.type === "Обращение");
    documentView.innerHTML =
      "<h2>Сводка пациента к приёму</h2><h3>" +
      esc(name(patient)) +
      "</h3>" +
      "<p>Карта " +
      esc(patient.cardNumber) +
      " · Дата рождения " +
      date(patient.birthDate) +
      "</p>" +
      "<p>" +
      esc(scope) +
      '</p><p class="muted small">Сформировано ' +
      new Date().toLocaleDateString("ru-RU") +
      "</p>" +
      (selected.length
        ? '<p class="summary-overview">Период событий: ' +
          period +
          "<br>Событий: " +
          selected.length +
          " · Обращений в подборке: " +
          visits +
          " · Поступлений: " +
          admissions +
          (lastEncounter
            ? " · Последнее включённое обращение: " + date(lastEncounter.date)
            : "") +
          "</p>"
        : '<p class="notice">В подборке нет событий.</p>') +
      selected
        .map(
          (e) =>
            '<section class="summary-event"><h3>' +
            date(e.date) +
            " · " +
            esc(e.title) +
            "</h3>" +
            '<p class="muted small">' +
            esc(e.department) +
            " · Обращение № " +
            e.encounterId +
            "</p>" +
            e.lines
              .filter(([, v]) => v)
              .map(
                ([label, v]) =>
                  "<p><strong>" + esc(label) + "</strong> — " + esc(v) + "</p>",
              )
              .join("") +
            "</section>",
        )
        .join("");
  }
  form.onsubmit = (e) => e.preventDefault();
  form.onchange = (e) => {
    if (e.target.dataset.event)
      overrides.set(e.target.dataset.event, e.target.checked);
    else overrides.clear();
    update(!e.target.dataset.event);
  };
  printButton.onclick = () => window.print();
  update();
}
