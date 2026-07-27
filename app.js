const STORAGE_KEY = "treino-gabriel-v1";
const THEME_KEY = "treino-gabriel-theme";
const DAYS = [
  { key: "segunda", short: "Seg", label: "Segunda" },
  { key: "terca", short: "Ter", label: "Terça" },
  { key: "quarta", short: "Qua", label: "Quarta" },
  { key: "quinta", short: "Qui", label: "Quinta" },
  { key: "sexta", short: "Sex", label: "Sexta" },
  { key: "sabado", short: "Sáb", label: "Sábado" },
  { key: "domingo", short: "Dom", label: "Domingo" },
];

const app = document.querySelector("#app");
const weekSelect = document.querySelector("#week-select");
const toast = document.querySelector("#toast");
const timerDock = document.querySelector("#timer-dock");
const timerValue = document.querySelector("#timer-value");
const themeToggle = document.querySelector("#theme-toggle");
const themeIcon = document.querySelector("#theme-icon");
const themeMeta = document.querySelector('meta[name="theme-color"]');

let plan;
let activeView = "today";
let activeSession = null;
let previousView = "today";
let timerInterval = null;
let timerRemaining = 0;
let toastTimeout = null;
let state = loadState();

init();

async function init() {
  try {
    const response = await fetch("./plano-treino.json");
    if (!response.ok) throw new Error("Não foi possível abrir o plano de treino.");
    plan = await response.json();
    const progressMigrated = migrateStateToCurrentPlan();
    populateWeekSelect();
    bindGlobalEvents();
    render();
    if (progressMigrated) {
      showToast("Plano v3 aplicado. Seu progresso compatível foi preservado.");
    }
  } catch (error) {
    app.innerHTML = `
      <div class="error-state">
        <div>
          <p class="eyebrow">Plano indisponível</p>
          <h2>Não foi possível carregar os dados.</h2>
          <p class="muted">Abra a página por um servidor local ou pelo GitHub Pages e tente novamente.</p>
        </div>
      </div>`;
    console.error(error);
  }
}

function loadState() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY));
    if (saved?.version === 1) return saved;
  } catch (error) {
    console.warn("O progresso salvo não pôde ser lido.", error);
  }
  return { version: 1, currentWeek: 1, sessions: {} };
}

function saveState() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
}

function migrateStateToCurrentPlan() {
  if (state.planVersion === plan.meta.versao) return false;

  const changedExercisesByWorkout = {
    treino_a: ["a9"],
    treino_b: ["b9"],
    treino_c: ["c9", "c10"],
  };

  Object.entries(state.sessions).forEach(([key, session]) => {
    const workoutId = key.split(":")[1];
    const changedIds = changedExercisesByWorkout[workoutId];
    if (!changedIds) return;

    changedIds.forEach((exerciseId) => {
      if (session.sets) delete session.sets[exerciseId];
      if (session.levels) delete session.levels[exerciseId];
    });
    session.done = false;
  });

  state.planVersion = plan.meta.versao;
  saveState();
  return Object.keys(state.sessions).length > 0;
}

function populateWeekSelect() {
  weekSelect.innerHTML = Array.from(
    { length: plan.meta.duracao_semanas },
    (_, index) => `<option value="${index + 1}">Semana ${index + 1}</option>`,
  ).join("");
  weekSelect.value = String(state.currentWeek);
}

function bindGlobalEvents() {
  updateThemeToggle();
  themeToggle.addEventListener("click", toggleTheme);

  weekSelect.addEventListener("change", () => {
    state.currentWeek = Number(weekSelect.value);
    activeSession = null;
    saveState();
    render();
  });

  document.querySelector(".bottom-nav").addEventListener("click", (event) => {
    const button = event.target.closest("[data-view]");
    if (!button) return;
    activeView = button.dataset.view;
    activeSession = null;
    setNavState();
    render();
    window.scrollTo({ top: 0, behavior: "smooth" });
  });

  document.querySelector("[data-view-link]").addEventListener("click", (event) => {
    event.preventDefault();
    activeView = event.currentTarget.dataset.viewLink;
    activeSession = null;
    setNavState();
    render();
  });

  app.addEventListener("click", handleAppClick);
  app.addEventListener("input", handleAppInput);
  document.querySelector("#timer-cancel").addEventListener("click", stopTimer);
}

function toggleTheme() {
  const currentTheme = document.documentElement.dataset.theme === "dark" ? "dark" : "light";
  applyTheme(currentTheme === "dark" ? "light" : "dark", true);
}

function applyTheme(theme, persist = false) {
  document.documentElement.dataset.theme = theme;
  document.documentElement.style.colorScheme = theme;
  if (themeMeta) themeMeta.content = theme === "dark" ? "#0c1511" : "#17251f";
  if (persist) {
    try {
      localStorage.setItem(THEME_KEY, theme);
    } catch (error) {
      console.warn("A preferência de tema não pôde ser salva.", error);
    }
  }
  updateThemeToggle();
}

function updateThemeToggle() {
  const isDark = document.documentElement.dataset.theme === "dark";
  if (themeMeta) themeMeta.content = isDark ? "#0c1511" : "#17251f";
  themeToggle.setAttribute("aria-label", isDark ? "Ativar modo claro" : "Ativar modo escuro");
  themeToggle.setAttribute("aria-pressed", String(isDark));
  themeToggle.title = isDark ? "Ativar modo claro" : "Ativar modo escuro";
  themeIcon.textContent = isDark ? "☀" : "☾";
}

function setNavState() {
  document.querySelectorAll(".nav-item").forEach((button) => {
    const selected = button.dataset.view === activeView && !activeSession;
    button.classList.toggle("is-active", selected);
    if (selected) button.setAttribute("aria-current", "page");
    else button.removeAttribute("aria-current");
  });
}

function render() {
  setNavState();
  if (activeSession) {
    renderSession(activeSession);
    return;
  }
  if (activeView === "week") renderWeek();
  else if (activeView === "plan") renderPlan();
  else renderToday();
}

function renderToday() {
  const week = state.currentWeek;
  const weekStats = getWeekStats(week);
  const todayDay = getTodayDay();
  const todaySchedule = plan.divisao_semanal.find((item) => item.dia === todayDay.key);
  const currentItem = getScheduleItem(todaySchedule, week);
  const progressDegrees = Math.round((weekStats.percent / 100) * 360);
  const phase = getRunningPhase(week);
  const nextIncomplete = getNextIncomplete(week);

  app.innerHTML = `
    <section class="hero-grid" aria-labelledby="today-title">
      <div class="hero-card">
        <p class="eyebrow">${escapeHTML(todayDay.label)} · semana ${week}</p>
        <h1 id="today-title">${escapeHTML(getGreeting())}, Gabriel.</h1>
        <p>${escapeHTML(getTodayMessage(currentItem, week))}</p>
        <div class="hero-actions">
          ${
            currentItem.type === "rest"
              ? `<button class="button" type="button" data-open-ref="descanso_ativo">Ver recuperação</button>`
              : `<button class="button" type="button" data-open-ref="${escapeHTML(todaySchedule.ref)}">Abrir treino de hoje <span aria-hidden="true">→</span></button>`
          }
          ${
            nextIncomplete && nextIncomplete.ref !== todaySchedule.ref
              ? `<button class="button button-quiet" type="button" data-open-ref="${escapeHTML(nextIncomplete.ref)}">Próximo pendente</button>`
              : ""
          }
        </div>
      </div>

      <aside class="progress-card" aria-label="Progresso da semana">
        <div>
          <p class="eyebrow">Seu ritmo</p>
          <div class="progress-ring" style="--progress: ${progressDegrees}deg">
            <span>${weekStats.percent}%</span>
          </div>
        </div>
        <p><strong>${weekStats.completed} de ${weekStats.total}</strong> sessões concluídas nesta semana.</p>
      </aside>
    </section>

    <section aria-labelledby="schedule-title">
      <div class="section-heading">
        <div>
          <p class="eyebrow">Visão rápida</p>
          <h2 id="schedule-title">Sua semana</h2>
        </div>
        <button class="button button-secondary button-small" type="button" data-go-view="week">Ver detalhes</button>
      </div>
      <div class="schedule-grid">${renderScheduleCards(week, todayDay.key)}</div>
    </section>

    <section class="status-strip" aria-label="Resumo do ciclo">
      <div class="stat-card"><strong>${escapeHTML(phase.shortName)}</strong><span>fase atual da corrida</span></div>
      <div class="stat-card"><strong>${week === 6 || week === 12 ? "Deload" : "1–3 RIR"}</strong><span>${week === 6 || week === 12 ? "2 séries por exercício" : "reserva nas séries de força"}</span></div>
      <div class="stat-card"><strong>5 km</strong><span>meta ao fim da semana 12</span></div>
    </section>`;
}

function renderWeek() {
  const week = state.currentWeek;
  const stats = getWeekStats(week);

  app.innerHTML = `
    <div class="page-heading">
      <div>
        <p class="eyebrow">Organização</p>
        <h1>Semana ${week}</h1>
      </div>
      <p class="muted">Força, corrida e recuperação no mesmo lugar.</p>
    </div>
    <div class="week-layout">
      <section class="week-list" aria-label="Sessões da semana">
        ${plan.divisao_semanal.map((item, index) => renderWeekRow(item, DAYS[index], week)).join("")}
      </section>
      <aside>
        <div class="side-card">
          <p class="eyebrow">Progresso</p>
          <h3>${stats.completed} de ${stats.total} sessões</h3>
          <div class="mini-progress" aria-label="${stats.percent}% concluído"><span style="--width: ${stats.percent}%"></span></div>
          <p>${getWeekEncouragement(stats)}</p>
          <button class="button button-secondary button-small" type="button" data-go-view="plan">Consultar plano completo</button>
        </div>
      </aside>
    </div>`;
}

function renderPlan() {
  const allRunningWeeks = plan.plano_corrida.fases.flatMap((phase) =>
    phase.semanas.map((week) => ({ ...week, phase: phase.nome })),
  );

  app.innerHTML = `
    <div class="page-heading">
      <div>
        <p class="eyebrow">Plano original · versão ${escapeHTML(plan.meta.versao)}</p>
        <h1>Força para correr.<br />Corrida para avançar.</h1>
      </div>
    </div>

    <section class="plan-intro" aria-label="Resumo do plano">
      <div class="plan-statement">
        <p class="eyebrow">Fullbody 3× + corrida 5 km</p>
        <h2>Um ciclo de consistência, não de perfeição.</h2>
        <p>Três sessões de força e três corridas por semana, com ênfase em peitoral e core. Nesta versão, todo o core é feito com peso corporal e progressão por dificuldade.</p>
      </div>
      <div class="goal-card">
        <strong>12</strong>
        <span>semanas até o teste de 5 km</span>
        <div class="goal-tags">
          ${plan.meta.objetivos.map((goal) => `<span>${escapeHTML(goal)}</span>`).join("")}
        </div>
      </div>
    </section>

    <section class="plan-section" aria-labelledby="strength-title">
      <div class="section-heading">
        <div><p class="eyebrow">Musculação</p><h2 id="strength-title">Treinos de força</h2></div>
        <span class="muted">3× por semana</span>
      </div>
      <div class="strength-cards">
        ${plan.treinos.map(renderStrengthSummary).join("")}
      </div>
    </section>

    <section class="plan-section" aria-labelledby="running-title">
      <div class="section-heading">
        <div><p class="eyebrow">Progressão</p><h2 id="running-title">Corrida em 12 semanas</h2></div>
        <span class="muted">5 min de caminhada antes e depois</span>
      </div>
      <div class="run-weeks">
        ${allRunningWeeks.map(renderRunningWeek).join("")}
      </div>
    </section>

    <section class="plan-section" aria-labelledby="rules-title">
      <div class="section-heading">
        <div><p class="eyebrow">Lembretes</p><h2 id="rules-title">Regras do ciclo</h2></div>
      </div>
      <div class="info-grid">
        <article class="info-card"><h3>Dupla progressão</h3><p>${escapeHTML(plan.progressao.regra)}</p></article>
        <article class="info-card"><h3>Core sem equipamento</h3><p>${escapeHTML(plan.progressao.nota_core)}</p></article>
        <article class="info-card"><h3>Semanas 6 e 12</h3><p>${escapeHTML(plan.progressao.deload_regra)}. São as semanas de deload.</p></article>
        <article class="info-card"><h3>Ritmo fácil</h3><p>${escapeHTML(plan.plano_corrida.regra_ritmo)}. Corridas e musculação devem ficar, de preferência, em dias separados.</p></article>
      </div>
    </section>

    <section class="danger-zone" aria-label="Dados salvos">
      <p>Seu progresso fica salvo somente neste navegador e neste dispositivo.</p>
      <button class="button button-secondary button-small" type="button" data-reset-progress>Apagar todo o progresso</button>
    </section>`;
}

function renderSession(ref) {
  if (ref === "descanso_ativo") {
    renderRestSession();
    return;
  }

  const strength = plan.treinos.find((workout) => workout.id === ref);
  if (strength) {
    renderStrengthSession(strength);
    return;
  }

  const running = getRunningSession(ref, state.currentWeek);
  if (running) renderRunningSession(running, ref);
}

function renderStrengthSession(workout) {
  const week = state.currentWeek;
  const session = getSessionState(week, workout.id);
  const isDeload = plan.progressao.deload_semanas.includes(week);
  const counts = getStrengthSetCounts(workout, week);

  app.innerHTML = `
    <button class="back-button" type="button" data-back><span aria-hidden="true">←</span> Voltar</button>
    <header class="session-hero">
      <div>
        <p class="eyebrow">Semana ${week} · musculação</p>
        <h1>${escapeHTML(workout.nome)}</h1>
        <p class="muted">${escapeHTML(workout.foco)}</p>
      </div>
      <div class="session-meta">
        <span class="pill">~${workout.duracao_min} min</span>
        <span class="pill">${isDeload ? "2 séries/exercício" : `${workout.total_series} séries`}</span>
        ${isDeload ? `<span class="pill orange">Deload</span>` : ""}
      </div>
    </header>

    <div class="notice">
      <strong>Aquecimento</strong>
      <p>${escapeHTML(workout.aquecimento)}.</p>
    </div>

    <section class="exercise-list" aria-label="Exercícios do ${escapeHTML(workout.nome)}">
      ${workout.exercicios.map((exercise, index) => renderExercise(exercise, index, session, isDeload)).join("")}
    </section>

    <div class="notice" style="margin-top: 22px">
      <strong>Core do dia</strong>
      <p>${escapeHTML(workout.core_do_dia)}.</p>
    </div>

    <footer class="session-footer">
      <p><strong>${counts.done} de ${counts.total}</strong> séries marcadas</p>
      <button class="button" type="button" data-complete-strength="${escapeHTML(workout.id)}">
        ${isStrengthComplete(workout, week) ? "Reabrir treino" : "Concluir treino"}
      </button>
    </footer>`;
}

function renderExercise(exercise, index, session, isDeload) {
  const setTotal = isDeload ? Math.min(2, exercise.series) : exercise.series;
  const sets = getExerciseSets(session, exercise.id, setTotal);
  const restLabel = formatDuration(exercise.descanso_seg);
  const hasProgression = Array.isArray(exercise.progressao) && exercise.progressao.length > 0;
  const selectedLevel = session.levels?.[exercise.id];

  return `
    <article class="exercise-card">
      <div class="exercise-head">
        <span class="exercise-number">${String(index + 1).padStart(2, "0")}</span>
        <div class="exercise-title">
          <strong>${escapeHTML(exercise.nome)}</strong>
          <small>${escapeHTML(formatGroup(exercise.grupo))} · ${hasProgression ? "peso corporal" : `carga sugerida: ${escapeHTML(exercise.carga_sugerida)}`}</small>
        </div>
        <div class="prescription">
          <strong>${setTotal} × ${escapeHTML(exercise.reps)}</strong>
          <small>descanso ${restLabel}</small>
        </div>
      </div>
      ${hasProgression ? renderProgressionLevels(exercise, selectedLevel) : ""}
      <div class="set-grid">
        ${sets.map((set, setIndex) => renderSetRow(exercise, set, setIndex, hasProgression)).join("")}
      </div>
    </article>`;
}

function renderProgressionLevels(exercise, selectedLevel) {
  return `
    <div class="progression-panel">
      <div class="progression-copy">
        <strong>Nível de dificuldade</strong>
        <small>Escolha o nível realizado e avance quando atingir o topo da faixa com folga.</small>
      </div>
      <div class="level-options" role="group" aria-label="Nível de ${escapeHTML(exercise.nome)}">
        ${exercise.progressao
          .map(
            (level, index) => `
              <button
                class="level-option"
                type="button"
                aria-pressed="${selectedLevel === index}"
                data-set-level="${index}"
                data-exercise-id="${escapeHTML(exercise.id)}"
              >
                <span>Nível ${index + 1}</span>
                <strong>${escapeHTML(level)}</strong>
              </button>`,
          )
          .join("")}
      </div>
    </div>`;
}

function renderSetRow(exercise, set, setIndex, isBodyweight) {
  return `
    <div class="set-row ${isBodyweight ? "is-bodyweight" : ""}">
      <button
        class="set-toggle"
        type="button"
        aria-label="${set.done ? "Desmarcar" : "Marcar"} série ${setIndex + 1} de ${escapeHTML(exercise.nome)}"
        aria-pressed="${set.done}"
        data-toggle-set="${escapeHTML(exercise.id)}"
        data-set-index="${setIndex}"
      >${set.done ? "✓" : setIndex + 1}</button>
      ${
        isBodyweight
          ? ""
          : `<div class="field-inline">
              <label for="load-${exercise.id}-${setIndex}">Carga</label>
              <input id="load-${exercise.id}-${setIndex}" inputmode="decimal" value="${escapeHTML(set.load || "")}" data-set-input="load" data-exercise-id="${escapeHTML(exercise.id)}" data-set-index="${setIndex}" aria-label="Carga da série ${setIndex + 1}" />
              <span>kg</span>
            </div>`
      }
      <div class="field-inline">
        <label for="reps-${exercise.id}-${setIndex}">${isBodyweight ? "Realizado" : "Reps"}</label>
        <input id="reps-${exercise.id}-${setIndex}" inputmode="${isBodyweight ? "text" : "numeric"}" placeholder="${isBodyweight ? escapeHTML(exercise.reps) : ""}" value="${escapeHTML(set.reps || "")}" data-set-input="reps" data-exercise-id="${escapeHTML(exercise.id)}" data-set-index="${setIndex}" aria-label="${isBodyweight ? "Repetições ou tempo" : "Repetições"} da série ${setIndex + 1}" />
      </div>
      <button class="timer-button" type="button" data-start-timer="${exercise.descanso_seg}">Descanso ${formatDuration(exercise.descanso_seg)}</button>
    </div>`;
}

function renderRunningSession(running, ref) {
  const session = getSessionState(state.currentWeek, ref);
  const slotNumber = Number(ref.split("_")[1]);
  const day = slotNumber === 1 ? "Terça" : slotNumber === 2 ? "Quinta" : "Domingo";

  app.innerHTML = `
    <button class="back-button" type="button" data-back><span aria-hidden="true">←</span> Voltar</button>
    <header class="session-hero">
      <div>
        <p class="eyebrow">Semana ${state.currentWeek} · ${day}</p>
        <h1>Corrida ${slotNumber}</h1>
      </div>
      <div class="session-meta">
        <span class="pill orange">${escapeHTML(formatIntensity(running.intensidade))}</span>
        <span class="pill">~${running.duracao_min} min</span>
      </div>
    </header>

    <section class="run-layout">
      <article class="run-card run-main">
        <p class="eyebrow">Sessão de hoje</p>
        <h2>${escapeHTML(running.descricao)}</h2>
        <div class="check-list">
          <div class="check-item">5 min de caminhada antes</div>
          <div class="check-item">Respeitar a intensidade indicada</div>
          <div class="check-item">5 min de caminhada depois</div>
        </div>
        <p>${escapeHTML(plan.plano_corrida.regra_ritmo)}.</p>
      </article>

      <aside class="run-card">
        <p class="eyebrow">Seu registro</p>
        <div class="field">
          <label for="actual-duration">Duração realizada (min)</label>
          <input id="actual-duration" type="number" min="0" inputmode="numeric" value="${escapeHTML(session.duration || "")}" data-session-input="duration" />
        </div>
        <div class="field">
          <label for="actual-distance">Distância (km, opcional)</label>
          <input id="actual-distance" type="number" min="0" step="0.01" inputmode="decimal" value="${escapeHTML(session.distance || "")}" data-session-input="distance" />
        </div>
        <div class="field">
          <label for="run-notes">Como foi?</label>
          <textarea id="run-notes" placeholder="Ritmo, sensação, observações…" data-session-input="notes">${escapeHTML(session.notes || "")}</textarea>
        </div>
        <button class="button" style="width: 100%" type="button" data-toggle-simple="${escapeHTML(ref)}">
          ${session.done ? "Marcar como pendente" : "Concluir corrida"}
        </button>
      </aside>
    </section>`;
}

function renderRestSession() {
  const session = getSessionState(state.currentWeek, "descanso_ativo");
  app.innerHTML = `
    <button class="back-button" type="button" data-back><span aria-hidden="true">←</span> Voltar</button>
    <header class="session-hero">
      <div>
        <p class="eyebrow">Semana ${state.currentWeek} · sábado</p>
        <h1>Descanso ativo</h1>
      </div>
      <div class="session-meta"><span class="pill">Recuperação</span></div>
    </header>
    <section class="run-layout">
      <article class="run-card run-main">
        <p class="eyebrow">Sem cobrança</p>
        <h2>Caminhada de 30 min ou mobilidade.</h2>
        <p>O descanso faz parte do plano. Mantenha a atividade leve e priorize recuperação, sono e hidratação.</p>
      </article>
      <aside class="run-card">
        <p class="eyebrow">Registro opcional</p>
        <div class="field">
          <label for="rest-notes">Como você recuperou?</label>
          <textarea id="rest-notes" placeholder="Mobilidade, caminhada, descanso total…" data-session-input="notes">${escapeHTML(session.notes || "")}</textarea>
        </div>
        <button class="button button-secondary" style="width: 100%" type="button" data-toggle-simple="descanso_ativo">
          ${session.done ? "Desmarcar recuperação" : "Marcar recuperação"}
        </button>
      </aside>
    </section>`;
}

function renderScheduleCards(week, todayKey) {
  return plan.divisao_semanal
    .map((item, index) => {
      const info = getScheduleItem(item, week);
      const complete = isSessionComplete(item.ref, week);
      const classes = ["day-card", item.dia === todayKey ? "is-today" : "", complete ? "is-complete" : ""]
        .filter(Boolean)
        .join(" ");
      const typeClass = info.type === "run" ? "run" : info.type === "rest" ? "rest" : "";
      const inner = `
        <span class="day-name">${DAYS[index].short}${item.dia === todayKey ? " · hoje" : ""}</span>
        <span><i class="type-dot ${typeClass}" aria-hidden="true"></i><small>${escapeHTML(info.typeLabel)}</small></span>
        <strong>${escapeHTML(info.title)}</strong>
        <small>${escapeHTML(info.subtitle)}</small>`;
      return info.type === "rest"
        ? `<button class="${classes}" type="button" data-open-ref="descanso_ativo">${inner}</button>`
        : `<button class="${classes}" type="button" data-open-ref="${escapeHTML(item.ref)}">${inner}</button>`;
    })
    .join("");
}

function renderWeekRow(item, day, week) {
  const info = getScheduleItem(item, week);
  const complete = isSessionComplete(item.ref, week);
  const status = complete ? "Concluído" : info.type === "rest" ? "Opcional" : "Pendente";
  return `
    <button class="week-row ${complete ? "is-complete" : ""}" type="button" data-open-ref="${escapeHTML(item.ref)}">
      <span class="day-badge">${day.short}</span>
      <span class="week-row-content"><strong>${escapeHTML(info.title)}</strong><small>${escapeHTML(info.subtitle)}</small></span>
      <span class="row-status">${complete ? "✓ " : ""}${status}</span>
    </button>`;
}

function renderStrengthSummary(workout) {
  return `
    <details class="plan-details">
      <summary>
        <strong>${escapeHTML(workout.nome)}</strong>
        <small>${escapeHTML(workout.foco)} · ${workout.total_series} séries · ~${workout.duracao_min} min</small>
      </summary>
      <ol class="compact-list">
        ${workout.exercicios.map((exercise) => `<li>${escapeHTML(exercise.nome)} — ${exercise.series} × ${escapeHTML(exercise.reps)}</li>`).join("")}
      </ol>
    </details>`;
}

function renderRunningWeek(week) {
  return `
    <article class="run-week-card ${week.semana === state.currentWeek ? "is-current" : ""}">
      <h3>Semana ${week.semana}</h3>
      ${week.sessoes.map((session, index) => `<p><strong>${index + 1}.</strong> ${escapeHTML(session.descricao)}</p>`).join("")}
    </article>`;
}

function handleAppClick(event) {
  const openButton = event.target.closest("[data-open-ref]");
  if (openButton) {
    previousView = activeView;
    activeSession = openButton.dataset.openRef;
    render();
    window.scrollTo({ top: 0, behavior: "smooth" });
    return;
  }

  const viewButton = event.target.closest("[data-go-view]");
  if (viewButton) {
    activeView = viewButton.dataset.goView;
    activeSession = null;
    render();
    window.scrollTo({ top: 0, behavior: "smooth" });
    return;
  }

  if (event.target.closest("[data-back]")) {
    activeView = previousView;
    activeSession = null;
    render();
    window.scrollTo({ top: 0, behavior: "smooth" });
    return;
  }

  const setButton = event.target.closest("[data-toggle-set]");
  if (setButton) {
    toggleSet(setButton.dataset.toggleSet, Number(setButton.dataset.setIndex));
    return;
  }

  const timerButton = event.target.closest("[data-start-timer]");
  if (timerButton) {
    startTimer(Number(timerButton.dataset.startTimer));
    return;
  }

  const levelButton = event.target.closest("[data-set-level]");
  if (levelButton) {
    setExerciseLevel(levelButton.dataset.exerciseId, Number(levelButton.dataset.setLevel));
    return;
  }

  const strengthButton = event.target.closest("[data-complete-strength]");
  if (strengthButton) {
    toggleStrengthWorkout(strengthButton.dataset.completeStrength);
    return;
  }

  const simpleButton = event.target.closest("[data-toggle-simple]");
  if (simpleButton) {
    const ref = simpleButton.dataset.toggleSimple;
    const session = getSessionState(state.currentWeek, ref);
    session.done = !session.done;
    saveState();
    showToast(session.done ? "Sessão concluída. Bom trabalho!" : "Sessão reaberta.");
    render();
    return;
  }

  if (event.target.closest("[data-reset-progress]")) {
    const confirmed = window.confirm("Apagar todo o progresso, cargas e anotações salvas neste navegador?");
    if (confirmed) {
      state = { version: 1, planVersion: plan.meta.versao, currentWeek: 1, sessions: {} };
      weekSelect.value = "1";
      saveState();
      showToast("Progresso apagado.");
      render();
    }
  }
}

function handleAppInput(event) {
  const setInput = event.target.closest("[data-set-input]");
  if (setInput) {
    const workout = plan.treinos.find((item) => item.id === activeSession);
    if (!workout) return;
    const exercise = workout.exercicios.find((item) => item.id === setInput.dataset.exerciseId);
    const session = getSessionState(state.currentWeek, workout.id);
    const setTotal = plan.progressao.deload_semanas.includes(state.currentWeek)
      ? Math.min(2, exercise.series)
      : exercise.series;
    const sets = getExerciseSets(session, exercise.id, setTotal);
    sets[Number(setInput.dataset.setIndex)][setInput.dataset.setInput] = setInput.value;
    saveState();
    return;
  }

  const sessionInput = event.target.closest("[data-session-input]");
  if (sessionInput && activeSession) {
    const session = getSessionState(state.currentWeek, activeSession);
    session[sessionInput.dataset.sessionInput] = sessionInput.value;
    saveState();
  }
}

function toggleSet(exerciseId, setIndex) {
  const workout = plan.treinos.find((item) => item.id === activeSession);
  const exercise = workout.exercicios.find((item) => item.id === exerciseId);
  const session = getSessionState(state.currentWeek, workout.id);
  const setTotal = plan.progressao.deload_semanas.includes(state.currentWeek)
    ? Math.min(2, exercise.series)
    : exercise.series;
  const sets = getExerciseSets(session, exercise.id, setTotal);
  sets[setIndex].done = !sets[setIndex].done;
  session.done = isAllSetsDone(workout, state.currentWeek, session);
  saveState();
  render();
}

function setExerciseLevel(exerciseId, level) {
  const session = getSessionState(state.currentWeek, activeSession);
  session.levels[exerciseId] = level;
  saveState();
  render();
}

function toggleStrengthWorkout(workoutId) {
  const workout = plan.treinos.find((item) => item.id === workoutId);
  const session = getSessionState(state.currentWeek, workout.id);
  const currentlyComplete = isStrengthComplete(workout, state.currentWeek);
  const isDeload = plan.progressao.deload_semanas.includes(state.currentWeek);

  workout.exercicios.forEach((exercise) => {
    const total = isDeload ? Math.min(2, exercise.series) : exercise.series;
    getExerciseSets(session, exercise.id, total).forEach((set) => {
      set.done = !currentlyComplete;
    });
  });
  session.done = !currentlyComplete;
  saveState();
  showToast(currentlyComplete ? "Treino reaberto." : "Treino concluído. Excelente constância!");
  render();
}

function startTimer(seconds) {
  stopTimer(false);
  timerRemaining = seconds;
  timerDock.hidden = false;
  updateTimerDisplay();
  timerInterval = window.setInterval(() => {
    timerRemaining -= 1;
    updateTimerDisplay();
    if (timerRemaining <= 0) {
      stopTimer(false);
      showToast("Descanso concluído. Próxima série!");
      if ("vibrate" in navigator) navigator.vibrate([150, 80, 150]);
    }
  }, 1000);
}

function stopTimer(hide = true) {
  window.clearInterval(timerInterval);
  timerInterval = null;
  if (hide || timerRemaining <= 0) {
    timerDock.hidden = true;
    document.title = "Treino do Gabriel · 12 semanas";
  }
}

function updateTimerDisplay() {
  timerValue.textContent = formatDuration(Math.max(0, timerRemaining));
  document.title = timerRemaining > 0 ? `${formatDuration(timerRemaining)} · Descanso` : "Treino do Gabriel · 12 semanas";
}

function getSessionState(week, ref) {
  const key = `${week}:${ref}`;
  if (!state.sessions[key]) state.sessions[key] = { done: false, sets: {}, levels: {} };
  if (!state.sessions[key].sets) state.sessions[key].sets = {};
  if (!state.sessions[key].levels) state.sessions[key].levels = {};
  return state.sessions[key];
}

function getExerciseSets(session, exerciseId, total) {
  if (!session.sets[exerciseId]) session.sets[exerciseId] = [];
  while (session.sets[exerciseId].length < total) {
    session.sets[exerciseId].push({ done: false, load: "", reps: "" });
  }
  return session.sets[exerciseId].slice(0, total);
}

function isSessionComplete(ref, week) {
  if (ref === "descanso_ativo") return Boolean(getSessionState(week, ref).done);
  const workout = plan.treinos.find((item) => item.id === ref);
  if (workout) return isStrengthComplete(workout, week);
  return Boolean(getSessionState(week, ref).done);
}

function isStrengthComplete(workout, week) {
  const session = getSessionState(week, workout.id);
  return Boolean(session.done || isAllSetsDone(workout, week, session));
}

function isAllSetsDone(workout, week, session) {
  const isDeload = plan.progressao.deload_semanas.includes(week);
  return workout.exercicios.every((exercise) => {
    const total = isDeload ? Math.min(2, exercise.series) : exercise.series;
    const sets = getExerciseSets(session, exercise.id, total);
    return sets.length === total && sets.every((set) => set.done);
  });
}

function getStrengthSetCounts(workout, week) {
  const session = getSessionState(week, workout.id);
  const isDeload = plan.progressao.deload_semanas.includes(week);
  return workout.exercicios.reduce(
    (counts, exercise) => {
      const total = isDeload ? Math.min(2, exercise.series) : exercise.series;
      const sets = getExerciseSets(session, exercise.id, total);
      counts.total += total;
      counts.done += sets.filter((set) => set.done).length;
      return counts;
    },
    { total: 0, done: 0 },
  );
}

function getWeekStats(week) {
  const activeSessions = plan.divisao_semanal.filter((item) => item.tipo !== "descanso");
  const completed = activeSessions.filter((item) => isSessionComplete(item.ref, week)).length;
  return {
    completed,
    total: activeSessions.length,
    percent: Math.round((completed / activeSessions.length) * 100),
  };
}

function getScheduleItem(item, week) {
  if (item.tipo === "forca") {
    const workout = plan.treinos.find((candidate) => candidate.id === item.ref);
    return {
      type: "strength",
      typeLabel: "Força",
      title: workout.nome,
      subtitle: workout.foco,
    };
  }
  if (item.tipo === "corrida") {
    const session = getRunningSession(item.ref, week);
    return {
      type: "run",
      typeLabel: "Corrida",
      title: `Corrida ${item.ref.split("_")[1]}`,
      subtitle: session.descricao,
    };
  }
  return {
    type: "rest",
    typeLabel: "Recuperação",
    title: "Descanso ativo",
    subtitle: "Caminhada 30 min ou mobilidade",
  };
}

function getRunningSession(ref, week) {
  const targetWeek = plan.plano_corrida.fases
    .flatMap((phase) => phase.semanas)
    .find((item) => item.semana === week);
  return targetWeek?.sessoes.find((session) => session.slot === ref);
}

function getRunningPhase(week) {
  const phase = plan.plano_corrida.fases.find((item) => item.semanas.some((entry) => entry.semana === week));
  const shortName = phase.nome.split("—")[0].trim();
  return { ...phase, shortName };
}

function getNextIncomplete(week) {
  return plan.divisao_semanal.find(
    (item) => item.tipo !== "descanso" && !isSessionComplete(item.ref, week),
  );
}

function getTodayDay() {
  const jsDay = new Date().getDay();
  const index = jsDay === 0 ? 6 : jsDay - 1;
  return DAYS[index];
}

function getGreeting() {
  const hour = new Date().getHours();
  if (hour < 12) return "Bom dia";
  if (hour < 18) return "Boa tarde";
  return "Boa noite";
}

function getTodayMessage(item, week) {
  if (item.type === "rest") return "Hoje é dia de recuperar. Uma caminhada leve ou mobilidade já cumpre o papel.";
  if (item.type === "run") return `Hoje: ${item.subtitle}. Mantenha o ritmo proposto para a semana ${week}.`;
  return `Hoje: ${item.title}, com foco em ${item.subtitle.toLowerCase()}. Registre série por série no seu ritmo.`;
}

function getWeekEncouragement(stats) {
  if (stats.completed === 0) return "Comece pela primeira sessão disponível. O progresso aparece treino a treino.";
  if (stats.completed === stats.total) return "Semana completa. Recupere bem antes de avançar para a próxima.";
  return `Faltam ${stats.total - stats.completed} sessões para fechar a semana.`;
}

function formatDuration(seconds) {
  const minutes = Math.floor(seconds / 60);
  const remainder = seconds % 60;
  return `${String(minutes).padStart(2, "0")}:${String(remainder).padStart(2, "0")}`;
}

function formatGroup(group) {
  const labels = {
    peitoral: "Peitoral",
    quadriceps: "Quadríceps",
    posterior_coxa: "Posterior de coxa",
    costas: "Costas",
    ombros: "Ombros",
    biceps: "Bíceps",
    triceps: "Tríceps",
    bracos: "Braços",
    core: "Core",
    panturrilha: "Panturrilha",
  };
  return labels[group] || group;
}

function formatIntensity(intensity) {
  const labels = { facil: "Ritmo fácil", moderada: "Moderada", forte: "Forte", maxima: "Teste máximo" };
  return labels[intensity] || intensity;
}

function showToast(message) {
  window.clearTimeout(toastTimeout);
  toast.textContent = message;
  toast.hidden = false;
  toastTimeout = window.setTimeout(() => {
    toast.hidden = true;
  }, 3200);
}

function escapeHTML(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}
