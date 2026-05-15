let appData = { challenges: [] };
let userProgress = {};
let activeTimerInterval = null;
let activeChallengeId = null;
let currentWorkoutDay = null;
let chartInstance = null;
let wakeLockToken = null;

// Изолированное состояние HIIT таймера
let complexExercises = [];
let complexCurrentIndex = 0;
let complexStage = "work";
let complexTimeLeft = 0;

document.addEventListener("DOMContentLoaded", () => {
  initTabs();
  loadData();
  registerServiceWorker();

  // Привязка событий интерфейса
  document
    .getElementById("btn-finish-workout")
    .addEventListener("click", finishWorkout);
  document
    .getElementById("btn-cancel-workout")
    .addEventListener("click", cancelWorkout);
  document
    .getElementById("btn-reset-all")
    .addEventListener("click", resetAllData);
  document
    .getElementById("btn-notification")
    .addEventListener("click", requestNotificationPermission);

  // События бэкапа
  document
    .getElementById("btn-export")
    .addEventListener("click", exportProgress);
  document
    .getElementById("btn-trigger-import")
    .addEventListener("click", () =>
      document.getElementById("file-import").click(),
    );
  document
    .getElementById("file-import")
    .addEventListener("change", importProgress);

  gsap.set(".tab-content.active", { opacity: 1, y: 0 });
});

function initTabs() {
  document.querySelectorAll(".tab-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      const targetTabId = btn.getAttribute("data-tab");
      const targetTab = document.getElementById(targetTabId);

      // Если пользователь нажал на уже активный таб — ничего не делаем
      if (targetTab.classList.contains("active")) return;

      // 1. Убираем активный класс у кнопок навигации
      document
        .querySelectorAll(".tab-btn")
        .forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");

      // 2. Анимация исчезновения текущей активной вкладки (Fade Out)
      const currentActiveTab = document.querySelector(".tab-content.active");
      if (currentActiveTab) {
        gsap.to(currentActiveTab, {
          opacity: 0,
          y: 15,
          duration: 0.15,
          onComplete: () => {
            // Как только старая вкладка полностью исчезла — скрываем её через CSS
            currentActiveTab.classList.remove("active");

            // Сразу же готовим новую вкладку к анимации появления
            targetTab.classList.add("active");

            // 3. Анимация появления новой вкладки (Fade In)
            gsap.fromTo(
              targetTab,
              { opacity: 0, y: 15 },
              { opacity: 1, y: 0, duration: 0.25, ease: "power2.out" },
            );
          },
        });
      } else {
        // Страховочный вариант на случай, если активной вкладки не было
        targetTab.classList.add("active");
        gsap.to(targetTab, { opacity: 1, y: 0, duration: 0.25 });
      }

      // Обновляем заголовок страницы (убирая эмодзи регулярным выражением)
      document.getElementById("page-title").innerText = btn.innerText.replace(
        /[\uD800-\uDBFF][\uDC00-\uDFFF]\s*/g,
        "",
      );

      // Если переключились на прогресс — перерисовываем график
      if (targetTabId === "tab-progress") {
        renderProgressChart();
        renderActivityGrid(); // ДОБАВЛЕНИЕ: перерисовываем календарь
        renderAchievements(); // Инициализация ачивок
      }
    });
  });
}

async function loadData() {
  try {
    // Проверяем, есть ли кастомная локальная структура челленджей
    const localChallenges = localStorage.getItem("fitness_pwa_challenges");

    if (localChallenges) {
      appData.challenges = JSON.parse(localChallenges);
    } else {
      // Если локальной копии нет — качаем дефолтный data.json
      const response = await fetch("./data.json");
      appData = await response.json();
      localStorage.setItem(
        "fitness_pwa_challenges",
        JSON.stringify(appData.challenges),
      );
    }

    const stored = localStorage.getItem("fitness_pwa_progress");
    if (stored) {
      userProgress = JSON.parse(stored);
      appData.challenges.forEach((ch) => {
        if (!userProgress[ch.id]) {
          userProgress[ch.id] = { currentDay: 1, history: Array(30).fill(0) };
        }
      });
    } else {
      initDefaultProgress();
    }

    updateStreakCounter();
    renderWorkouts();
    renderInfoTab();
    renderSettingsResetList();
    initCrudEvents(); // Инициализация обработчиков конструктора
  } catch (err) {
    console.error("Ошибка инициализации PWA:", err);
  }
}

function initDefaultProgress() {
  if (!userProgress.favorites) userProgress.favorites = [];

  userProgress = {
    streak: 0,
    lastActivityDate: null,
    historyDates: [],
    voiceEnabled: true, // Голос включен по умолчанию
    reminderHours: 20, // Напоминание через 20 часов по умолчанию
  };
  appData.challenges.forEach((ch) => {
    userProgress[ch.id] = { currentDay: 1, history: Array(30).fill(0) };
  });

  if (typeof scheduleLocalNotification === "function") {
    scheduleLocalNotification();
  }

  saveProgress();
}

function saveProgress() {
  localStorage.setItem("fitness_pwa_progress", JSON.stringify(userProgress));
}

function updateStreakCounter() {
  if (!userProgress.historyDates || userProgress.historyDates.length === 0) {
    userProgress.streak = 0;
    document.getElementById("streak-counter").innerText = `🔥 0`;
    return;
  }

  const uniqueDates = [...new Set(userProgress.historyDates)].sort();
  const todayStr = new Date().toLocaleDateString("en-CA");

  let yesterday = new Date();
  yesterday.setDate(yesterday.getDate() - 1);
  const yesterdayStr = yesterday.toLocaleDateString("en-CA");

  const lastSavedDate = uniqueDates[uniqueDates.length - 1];
  if (lastSavedDate !== todayStr && lastSavedDate !== yesterdayStr) {
    userProgress.streak = 0;
    saveProgress();
    document.getElementById("streak-counter").innerText = `🔥 0`;
    return;
  }

  let currentStreak = 1;
  let checkDate = new Date(lastSavedDate);

  for (let i = uniqueDates.length - 2; i >= 0; i--) {
    checkDate.setDate(checkDate.getDate() - 1);
    const expectedStr = checkDate.toLocaleDateString("en-CA");
    if (uniqueDates[i] === expectedStr) {
      currentStreak++;
    } else {
      break;
    }
  }

  userProgress.streak = currentStreak;
  saveProgress();
  document.getElementById("streak-counter").innerText = `🔥 ${currentStreak}`;
}

// Нативная функция синтеза речи (работает офлайн на смартфонах)
function speakText(text) {
  if (!("speechSynthesis" in window)) return; // Проверка поддержки браузером

  if (userProgress.voiceEnabled === false) return;

  // Перед тем как сказать новое, принудительно прерываем прошлую затянувшуюся фразу
  window.speechSynthesis.cancel();

  const utterance = new SpeechSynthesisUtterance(text);
  utterance.lang = "ru-RU"; // Жестко выставляем русский языковой пакет
  utterance.rate = 1.0; // Скорость речи (1.0 — стандартная)
  utterance.pitch = 1.0; // Тональность голоса

  window.speechSynthesis.speak(utterance);
}

function playSystemBeep(frequency = 800, duration = 0.2) {
  try {
    const audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    const oscillator = audioCtx.createOscillator();
    const gainNode = audioCtx.createGain();

    oscillator.connect(gainNode);
    gainNode.connect(audioCtx.destination);

    oscillator.type = "sine";
    oscillator.frequency.setValueAtTime(frequency, audioCtx.currentTime);
    gainNode.gain.setValueAtTime(0.3, audioCtx.currentTime);
    gainNode.gain.exponentialRampToValueAtTime(
      0.001,
      audioCtx.currentTime + duration,
    );

    oscillator.start();
    oscillator.stop(audioCtx.currentTime + duration);
  } catch (e) {
    console.log("Аудио заблокировано до клика");
  }
}

async function requestWakeLock() {
  if ("wakeLock" in navigator) {
    try {
      wakeLockToken = await navigator.wakeLock.request("screen");
      console.log("Wake Lock активирован (экран не погаснет).");
    } catch (err) {
      console.warn(`Не удалось включить Wake Lock: ${err.message}`);
    }
  }
}

function releaseWakeLock() {
  if (wakeLockToken !== null) {
    wakeLockToken.release().then(() => {
      wakeLockToken = null;
      console.log("Wake Lock отключен.");
    });
  }
}

// Вспомогательный хелпер форматирования секунд в формат ММ:СС
function formatTime(sec) {
  let m = Math.floor(sec / 60);
  let s = sec % 60;
  return `${m}:${s < 10 ? "0" : ""}${s}`;
}

function renderWorkouts() {
  const container = document.getElementById("workout-list");
  const shortcutContainer = document.getElementById(
    "active-challenges-shortcut",
  );
  const shortcutList = document.getElementById("shortcut-list");
  const favSection = document.getElementById("favorites-challenges-section");
  const favList = document.getElementById("favorites-list");

  container.innerHTML = "";
  shortcutList.innerHTML = "";
  favList.innerHTML = "";
  shortcutContainer.style.display = "none";
  favSection.style.display = "none";

  if (!userProgress.favorites) userProgress.favorites = [];

  // Вспомогательная функция сборки карточки (DRY оптимизация)
  function createCardHTML(ch, isFavView = false) {
    const prog = userProgress[ch.id] || { currentDay: 1 };
    const isCompleted = prog.currentDay > 30;
    const todayTarget = isCompleted ? "" : ch.days[String(prog.currentDay)];
    const isRest = todayTarget === "rest";
    const isFav = userProgress.favorites.includes(ch.id);

    let displayTarget = todayTarget;
    if (!isCompleted && !isRest && String(todayTarget).includes("-")) {
      displayTarget = String(todayTarget).replace(/-/g, " - ") + ` ${ch.unit}`;
    } else if (!isCompleted && !isRest) {
      displayTarget = `${todayTarget} ${ch.unit}`;
    } else if (isRest) {
      displayTarget = "День восстановления";
    }

    const card = document.createElement("div");
    card.className = "card";
    if (isFavView) card.style.borderColor = "#ffcc00";

    card.innerHTML = `
      <div style="display: flex; justify-content: space-between; align-items: flex-start; margin-bottom: 6px;">
        <h3 style="font-size: 16px; max-width: 80%;">${ch.title}</h3>
        <button onclick="toggleFavorite('${ch.id}', event)" style="background:none; border:none; font-size:18px; cursor:pointer; padding:0 4px; outline:none;">
          ${isFav ? "⭐" : "☆"}
        </button>
      </div>
      ${
        isCompleted
          ? `<p style="color:var(--success-color); font-weight:bold;">🏆 Челлендж пройден!</p>`
          : `<p>Шаг: <strong>День ${prog.currentDay} из 30</strong></p>
         <p>Цель: <strong style="color: ${isRest ? "var(--success-color)" : "var(--primary-color)"}">${displayTarget}</strong></p>
         <button class="btn" style="margin-top:10px;" onclick="startWorkout('${ch.id}', ${prog.currentDay}, '${todayTarget}', '${ch.category}')">
           ${isRest ? "Пропустить отдых" : "Начать"}
         </button>`
      }
    `;
    return card;
  }

  // Рендеринг блока Избранного
  appData.challenges.forEach((ch) => {
    if (userProgress.favorites.includes(ch.id)) {
      favList.appendChild(createCardHTML(ch, true));
    }
    // Рендеринг блока Продолжающихся (кусок вашего прошлого кода)
    const prog = userProgress[ch.id] || { currentDay: 1 };
    if (
      prog.currentDay > 1 &&
      prog.currentDay <= 30 &&
      !userProgress.favorites.includes(ch.id)
    ) {
      shortcutContainer.style.display = "block";
      shortcutList.appendChild(createCardHTML(ch));
    }
  });

  if (userProgress.favorites.length > 0) {
    favSection.style.display = "block";
    gsap.fromTo(
      favSection,
      { opacity: 0, y: -10 },
      { opacity: 1, y: 0, duration: 0.3 },
    );
  }
  if (shortcutList.children.length > 0)
    shortcutContainer.style.display = "block";

  // === ЭТАП 2: ОСНОВНОЙ АККОРДЕОН (Группировка по ch.group) ===
  const groups = {};
  appData.challenges.forEach((ch) => {
    const groupName = ch.group || "Спорт";
    if (!groups[groupName]) groups[groupName] = [];
    groups[groupName].push(ch);
  });

  Object.keys(groups).forEach((groupName) => {
    const wrapper = document.createElement("div");
    wrapper.className = "category-wrapper";
    const header = document.createElement("button");
    header.className = "category-header";
    header.innerHTML = `<span>${groupName}</span><span class="category-arrow">▶</span>`;
    const content = document.createElement("div");
    content.className = "category-content";

    groups[groupName].forEach((ch) => {
      content.appendChild(createCardHTML(ch));
    });

    header.addEventListener("click", () => {
      const isOpen = content.classList.contains("open");
      const parentContainer = document.getElementById("workout-list");
      parentContainer
        .querySelectorAll(".category-content.open")
        .forEach((c) => {
          if (c !== content) {
            gsap.to(c, { height: 0, opacity: 0, duration: 0.3 });
            c.classList.remove("open");
            c.previousElementSibling.classList.remove("open");
          }
        });
      if (!isOpen) {
        content.classList.add("open");
        header.classList.add("open");
        gsap.fromTo(
          content,
          { height: 0, opacity: 0 },
          { height: "auto", opacity: 1, duration: 0.4 },
        );
      } else {
        content.classList.remove("open");
        header.classList.remove("open");
        gsap.to(content, { height: 0, opacity: 0, duration: 0.3 });
      }
    });
    wrapper.appendChild(header);
    wrapper.appendChild(content);
    container.appendChild(wrapper);
  });
}

// Переключатель состояния Избранного
function toggleFavorite(id, event) {
  event.stopPropagation(); // Исключаем срабатывание кликов по родительским блокам
  if (!userProgress.favorites) userProgress.favorites = [];

  const idx = userProgress.favorites.indexOf(id);
  if (idx === -1) {
    userProgress.favorites.push(id);
  } else {
    userProgress.favorites.splice(idx, 1);
  }
  saveProgress();
  renderWorkouts();
}

function renderInfoTab() {
  const container = document.getElementById("info-list");
  container.innerHTML = "";

  const infoGroups = {};
  appData.challenges.forEach((ch) => {
    const infoCatName = ch.group || "Спорт";
    if (!infoGroups[infoCatName]) infoGroups[infoCatName] = [];
    infoGroups[infoCatName].push(ch);
  });

  Object.keys(infoGroups).forEach((infoCatName) => {
    const wrapper = document.createElement("div");
    wrapper.className = "category-wrapper";

    const header = document.createElement("button");
    header.className = "category-header";
    header.innerHTML = `<span>${infoCatName}</span><span class="category-arrow">▶</span>`;

    const content = document.createElement("div");
    content.className = "category-content";

    infoGroups[infoCatName].forEach((ch) => {
      const card = document.createElement("div");
      card.className = "card";

      let exercisesHtml = "";
      if (ch.exercises && ch.exercises.length > 0) {
        exercisesHtml = `<div style="margin: 10px 0; padding: 10px; background: rgba(255,255,255,0.03); border-radius: 6px;">
            <strong style="font-size: 13px; color: var(--primary-color);">Состав тренировки:</strong>
            <ol style="margin-left: 18px; margin-top: 4px; font-size: 12px; color: #ccc; line-height: 1.4;">
                ${ch.exercises.map((ex) => `<li>${ex}</li>`).join("")}
            </ol>
        </div>`;
      }

      let tableRows = "";
      for (let i = 1; i <= 30; i += 5) {
        tableRows += "<tr>";
        for (let j = i; j < i + 5; j++) {
          let val = ch.days[String(j)];
          if (val === "rest") val = "☕";
          if (String(val).length > 9) {
            val = String(val)
              .split("-")
              .map((x) => x.trim())
              .join("-");
          }
          tableRows += `<td><strong>Дн ${j}</strong><br>${val}</td>`;
        }
        tableRows += "</tr>";
      }

      card.innerHTML = `
          <h3 style="color: #fff; font-size: 16px;">${ch.title}</h3>
          <p style="color:var(--text-muted); font-size:13px; margin: 4px 0 6px 0;">${ch.description}</p>
          ${exercisesHtml}
          <div class="info-table-container">
              <table class="info-table">
                  <tbody>${tableRows}</tbody>
              </table>
          </div>
      `;
      content.appendChild(card);
    });

    header.addEventListener("click", () => {
      const isOpen = content.classList.contains("open");
      const parentContainer = document.getElementById("info-list");

      // 1. Плавно ЗАКРЫВАЕМ все остальные открытые категории в разделе Инфо
      parentContainer
        .querySelectorAll(".category-content.open")
        .forEach((openContent) => {
          if (openContent !== content) {
            gsap.to(openContent, {
              height: 0,
              opacity: 0,
              duration: 0.3,
              ease: "power2.inOut",
            });
            openContent.classList.remove("open");
            openContent.previousElementSibling.classList.remove("open");
          }
        });

      // 2. Управляем текущей категорией в Инфо
      if (!isOpen) {
        content.classList.add("open");
        header.classList.add("open");

        gsap.fromTo(
          content,
          { height: 0, opacity: 0 },
          { height: "auto", opacity: 1, duration: 0.4, ease: "power2.out" },
        );
      } else {
        content.classList.remove("open");
        header.classList.remove("open");

        gsap.to(content, {
          height: 0,
          opacity: 0,
          duration: 0.3,
          ease: "power2.inOut",
        });
      }
    });

    wrapper.appendChild(header);
    wrapper.appendChild(content);
    container.appendChild(wrapper);
  });
}

function renderSettingsResetList() {
  const container = document.getElementById("reset-individual-list");
  if (!container) return;
  container.innerHTML =
    '<h4 style="margin: 20px 0 10px 0; font-size:14px; color:var(--text-muted);">Управление программами:</h4>';

  appData.challenges.forEach((ch) => {
    const row = document.createElement("div");
    row.className = "settings-sub-row";
    row.style.background = "rgba(255,255,255,0.02)";
    row.style.padding = "8px";
    row.style.borderRadius = "6px";
    row.style.marginBottom = "6px";
    row.style.display = "flex";
    row.style.alignItems = "center";
    row.style.justifyContent = "space-between";

    row.innerHTML = `
        <span style="font-size:13px; font-weight:bold; max-width:40%; text-overflow:ellipsis; overflow:hidden; white-space:nowrap;">${ch.title}</span>
        <div style="display:flex; gap:4px;">
            <button class="btn btn-sm" style="background:#444; color:#fff; padding:4px 8px; font-size:11px;" onclick="openCrudModal('${ch.id}')">📝</button>
            <button class="btn btn-sm" style="background:var(--primary-color); color:#000; padding:4px 8px; font-size:11px;" onclick="resetIndividualData('${ch.id}')">🔄</button>
            <button class="btn btn-sm btn-danger" style="padding:4px 8px; font-size:11px;" onclick="deleteChallenge('${ch.id}')">❌</button>
        </div>
    `;
    container.appendChild(row);
  });
}

function startWorkout(id, day, target, category) {
  // КРИТИЧЕСКИЙ ФИКС: Перед запуском ЛЮБОЙ новой тренировки принудительно убиваем старые интервалы
  if (activeTimerInterval) {
    clearInterval(activeTimerInterval);
    activeTimerInterval = null;
  }

  activeChallengeId = id;
  currentWorkoutDay = day;

  if (target === "rest") {
    finishWorkout();
    return;
  }

  requestWakeLock();

  const modal = document.getElementById("workout-modal");
  const title = document.getElementById("modal-title");
  const dayLabel = document.getElementById("modal-day");
  const zone = document.getElementById("modal-action-zone");

  // Очищаем контейнер, убирая остатки верстки прошлых окон
  zone.innerHTML = "";

  const ch = appData.challenges.find((c) => c.id === id);
  title.innerText = ch.title;
  dayLabel.innerText = `День ${day}`;
  modal.classList.add("active");
  gsap.fromTo(
    "#workout-modal .modal-content",
    { scale: 0.8, opacity: 0 },
    { scale: 1, opacity: 1, duration: 0.3, ease: "back.out(1.5)" },
  );

  if (category === "repeats") {
    let displayHtml = "";

    if (target.includes("-")) {
      const sets = target.split("-");
      displayHtml = `
          <div style="font-size:38px; letter-spacing:2px; color:var(--primary-color); font-weight:bold; font-variant-numeric: tabular-nums;">
              ${sets.join(" - ")}
          </div>
          <div style="font-size:14px; color:var(--text-muted); margin-top:4px; margin-bottom:20px;">
              Выполните указанные подходы (в ${ch.unit}ах)
          </div>
      `;
    } else {
      displayHtml = `
          <div style="font-size:54px; font-weight:bold; font-variant-numeric: tabular-nums;">
              ${target}
          </div>
          <div style="font-size:16px; color:var(--text-muted); margin-bottom:20px;">
              ${ch.unit}
          </div>
      `;
    }

    if (
      ch.exercises &&
      Array.isArray(ch.exercises) &&
      ch.exercises.length > 0
    ) {
      displayHtml += `
          <div style="text-align:left; background:rgba(255,255,255,0.04); padding:12px; border-radius:8px; max-height:180px; overflow-y:auto; margin-bottom:15px; border:1px solid #333;">
              <span style="font-size:13px; color:var(--primary-color); font-weight:bold; display:block; margin-bottom:6px;">
                  План упражнений на эти подходы:
              </span>
              <ul style="margin-left:16px; font-size:12px; color:#ddd; line-height:1.4;">
                  ${ch.exercises.map((ex) => `<li style="margin-bottom:4px;">${ex}</li>`).join("")}
              </ul>
          </div>
      `;
    }

    if (id.includes("steps")) {
      displayHtml += `
      <button id="btn-start-pedometer" class="btn" style="background:#ff9500; color:#fff; margin-bottom:15px; font-size:13px;">
        🏃 Включить авто-подсчет шагов (В карман)
      </button>
      <div id="pedometer-status" style="font-size:12px; color:var(--text-muted); margin-bottom:10px; display:none;">
        Шагов зафиксировано: <strong id="pedometer-count" style="color:var(--primary-color);">0</strong>
      </div>
    `;
      // Вешаем событие после отрисовки zone.innerHTML
      setTimeout(() => {
        const btn = document.getElementById("btn-start-pedometer");
        if (btn) btn.onclick = () => startNativeStepTracker();
      }, 50);
    }

    zone.innerHTML = displayHtml;
  } else if (category === "timer") {
    runSimpleTimer(parseInt(target), zone);
  } else if (category === "complex_timer") {
    runComplexTimer(ch.exercises, zone);
  }
}

function runSimpleTimer(seconds, zone) {
  let timeLeft = seconds;
  zone.innerText = formatTime(timeLeft);

  activeTimerInterval = setInterval(() => {
    timeLeft--;
    if (timeLeft >= 0) zone.innerText = formatTime(timeLeft);

    if (timeLeft > 0 && timeLeft <= 3) {
      playSystemBeep(440, 0.05);
    }

    if (timeLeft === 0) {
      clearInterval(activeTimerInterval);
      activeTimerInterval = null;
      playSystemBeep(620, 0.8);
      zone.innerHTML = `<div style="color:var(--success-color); font-size:28px; font-weight:bold;">Время вышло!</div>`;
    }
  }, 1000);
}

function runComplexTimer(exercises, zone) {
  complexExercises = exercises ? [...exercises] : [];
  complexCurrentIndex = 0;
  complexStage = "work";

  const isBoxing = activeChallengeId === "shadow_boxing_advanced";
  complexTimeLeft = isBoxing ? 180 : 30;

  const tickComplex = () => {
    const currentEx =
      complexExercises[complexCurrentIndex] || "Финальное завершение";

    if (complexStage === "work") {
      const roundNumber = isBoxing
        ? Math.floor(complexCurrentIndex / 2) + 1
        : complexCurrentIndex + 1;
      const totalRounds = isBoxing
        ? Math.ceil(complexExercises.length / 2)
        : complexExercises.length;

      zone.innerHTML = `
          <div style="font-size:13px; color:var(--text-muted); margin-bottom:4px;">Раунд ${roundNumber} из ${totalRounds}</div>
          <div style="font-size:20px; font-weight:bold; line-height:1.2; margin-bottom:12px; min-height:54px;">${currentEx}</div>
          <div style="font-size:56px; color:var(--primary-color); font-variant-numeric: tabular-nums; font-weight:bold;">${formatTime(complexTimeLeft)}</div>
      `;
    } else {
      const nextExIndex = isBoxing
        ? complexCurrentIndex + 1
        : complexCurrentIndex;
      const nextExName =
        complexExercises[nextExIndex] || "Завершение комплекса";

      zone.innerHTML = `
          <div style="font-size:18px; color:var(--success-color); font-weight:bold; margin-bottom:6px;">ОТДЫХ</div>
          <div style="font-size:13px; color:var(--text-muted); margin-bottom:4px; max-width:90%; margin-left:auto; margin-right:auto; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">Далее: ${nextExName}</div>
          <div style="font-size:56px; color:var(--success-color); font-variant-numeric: tabular-nums; font-weight:bold;">${formatTime(complexTimeLeft)}</div>
      `;
    }
  };

  // Мгновенная отрисовка и ПЕРВОЕ голосовое приветствие при старте тренировки
  tickComplex();
  if (complexExercises[0]) {
    const startPhrase = isBoxing
      ? "Начало тренировки. Раунд один."
      : `Начинаем комплекс. Первое упражнение: ${complexExercises[0]}`;
    speakText(startPhrase);
  }

  if (activeTimerInterval) clearInterval(activeTimerInterval);

  activeTimerInterval = setInterval(() => {
    complexTimeLeft--;

    // === ГОЛОСОВОЙ И ЗВУКОВОЙ ОТСЧЕТ НА ПОСЛЕДНИХ СЕКУНДАХ ===
    if (complexTimeLeft <= 3 && complexTimeLeft > 0) {
      playSystemBeep(350, 0.05); // Пикаем звуком

      // Озвучиваем цифры голосом
      if (complexTimeLeft === 3) speakText("Три");
      if (complexTimeLeft === 2) speakText("Две");
      if (complexTimeLeft === 1) speakText("Одна");
    }

    if (complexTimeLeft <= 0) {
      if (complexStage === "work") {
        complexCurrentIndex++;

        if (complexCurrentIndex >= complexExercises.length) {
          clearInterval(activeTimerInterval);
          activeTimerInterval = null;
          playSystemBeep(900, 1.5);
          speakText("Поздравляю! Тренировка успешно завершена.");
          zone.innerHTML = `<div style="color:var(--success-color); font-size:26px; font-weight:bold;">Тренировка завершена! 🏆</div>`;
          return;
        }

        playSystemBeep(440, 0.5);
        complexStage = "rest";
        complexTimeLeft = isBoxing ? 60 : 10;

        // Объявляем отдых и озвучиваем, какое упражнение будет следующим
        const nextExIndex = isBoxing
          ? complexCurrentIndex + 1
          : complexCurrentIndex;
        const nextExName = complexExercises[nextExIndex] || "финал";
        speakText(`Отдых. Приготовиться к: ${nextExName}`);
      } else {
        if (isBoxing) complexCurrentIndex++;

        if (complexCurrentIndex >= complexExercises.length) {
          clearInterval(activeTimerInterval);
          activeTimerInterval = null;
          playSystemBeep(900, 1.5);
          speakText("Поздравляю! Тренировка завершена.");
          zone.innerHTML = `<div style="color:var(--success-color); font-size:26px; font-weight:bold;">Тренировка завершена! 🏆</div>`;
          return;
        }

        playSystemBeep(750, 0.5);
        complexStage = "work";
        complexTimeLeft = isBoxing ? 180 : 30;

        // Объявляем старт рабочего раунда и зачитываем его название
        const currentExName = complexExercises[complexCurrentIndex];
        const workPhrase = isBoxing
          ? `Раунд завершен. Начало следующего раунда.`
          : `Работаем! Упражнение: ${currentExName}`;
        speakText(workPhrase);
      }
    }
    tickComplex();
  }, 1000);
}

function finishWorkout() {
  if (activeTimerInterval) {
    clearInterval(activeTimerInterval);
    activeTimerInterval = null;
  }
  releaseWakeLock();

  if (activeChallengeId) {
    const ch = appData.challenges.find((c) => c.id === activeChallengeId);
    const dayIdx = currentWorkoutDay - 1;
    const rawTarget = ch.days[String(currentWorkoutDay)];

    let numericValue = 0;
    if (rawTarget === "rest") {
      numericValue = 1;
    } else if (String(rawTarget).includes("-")) {
      numericValue = rawTarget
        .split("-")
        .reduce((sum, curr) => sum + parseInt(curr || 0), 0);
    } else {
      numericValue = parseInt(rawTarget);
    }

    userProgress[activeChallengeId].history[dayIdx] = numericValue;
    userProgress[activeChallengeId].currentDay += 1;

    const todayStr = new Date().toLocaleDateString("en-CA");
    if (!userProgress.historyDates) userProgress.historyDates = [];
    userProgress.historyDates.push(todayStr);
    userProgress.lastActivityDate = todayStr;

    saveProgress();
    updateStreakCounter();
    renderWorkouts();

    if (typeof scheduleLocalNotification === "function") {
      scheduleLocalNotification();
    }
  }
  closeModal();
}

function cancelWorkout() {
  closeModal();
}

function closeModal() {
  if (activeTimerInterval) {
    clearInterval(activeTimerInterval);
    activeTimerInterval = null;
  }

  // Плавное уменьшение и затухание окна перед физическим скрытием
  gsap.to("#workout-modal .modal-content", {
    scale: 0.8,
    opacity: 0,
    duration: 0.2,
    onComplete: () => {
      const zone = document.getElementById("modal-action-zone");
      if (zone) zone.innerHTML = "";
      complexExercises = [];

      document.getElementById("workout-modal").classList.remove("active");
      activeChallengeId = null;
      currentWorkoutDay = null;
      releaseWakeLock();
    },
  });

  if ("speechSynthesis" in window) {
    window.speechSynthesis.cancel();
  }

  const zone = document.getElementById("modal-action-zone");
  if (zone) zone.innerHTML = "";

  complexExercises = [];

  document.getElementById("workout-modal").classList.remove("active");
  activeChallengeId = null;
  currentWorkoutDay = null;

  releaseWakeLock();
}

// Полный экспорт всех данных приложения (прогресс + настройки + кастомные челленджи)
function exportProgress() {
  // Собираем комплексный пакет данных
  const backupData = {
    progress: userProgress,
    challenges: appData.challenges,
  };

  const dataStr =
    "data:text/json;charset=utf-8," +
    encodeURIComponent(JSON.stringify(backupData, null, 2));
  const downloadAnchor = document.createElement("a");
  downloadAnchor.setAttribute("href", dataStr);

  // Формируем красивое имя файла с текущей датой
  const dateStr = new Date().toLocaleDateString("en-CA");
  downloadAnchor.setAttribute(
    "download",
    `fitness_total_backup_${dateStr}.json`,
  );

  document.body.appendChild(downloadAnchor);
  downloadAnchor.click();
  downloadAnchor.remove();
}

// Полный импорт и развертывание данных из резервной копии
function importProgress(e) {
  const file = e.target.files[0]; // Исправлено чтение файлового массива e.target.files
  if (!file) return;

  const reader = new FileReader();
  reader.onload = function (evt) {
    try {
      const importedPackage = JSON.parse(evt.target.result);

      // Валидация структуры резервной копии нового образца
      if (
        importedPackage &&
        typeof importedPackage === "object" &&
        importedPackage.progress
      ) {
        // 1. Восстанавливаем прогресс, серии и настройки
        userProgress = importedPackage.progress;
        saveProgress();

        // 2. Восстанавливаем кастомную структуру челленджей (если она есть в бэкапе)
        if (
          importedPackage.challenges &&
          Array.isArray(importedPackage.challenges)
        ) {
          appData.challenges = importedPackage.challenges;
          localStorage.setItem(
            "fitness_pwa_challenges",
            JSON.stringify(appData.challenges),
          );
        }

        // 3. Синхронизируем состояние элементов интерфейса (тумблеры и списки) с новыми данными
        const toggleVoice = document.getElementById("toggle-voice");
        const selectHours = document.getElementById("select-reminder-hours");
        if (toggleVoice && userProgress.voiceEnabled !== undefined)
          toggleVoice.checked = userProgress.voiceEnabled;
        if (selectHours && userProgress.reminderHours !== undefined)
          selectHours.value = userProgress.reminderHours;

        // 4. Полностью обновляем все вкладки приложения
        updateStreakCounter();
        renderWorkouts();
        renderInfoTab();
        renderSettingsResetList();

        if (
          document.getElementById("tab-progress").classList.contains("active")
        ) {
          renderProgressChart();
          if (typeof renderActivityGrid === "function") renderActivityGrid();
        }

        // Перепланируем напоминания на основе импортированного времени
        if (
          Notification.permission === "granted" &&
          typeof scheduleLocalNotification === "function"
        ) {
          scheduleLocalNotification();
        }

        alert("Полное восстановление из резервной копии выполнено успешно!");
      } else {
        alert("Файл некорректен или использует устаревший формат.");
      }
    } catch (err) {
      alert("Ошибка при чтении файла бэкапа. Проверьте валидность JSON.");
    }
  };
  reader.readAsText(file);
}

function resetAllData() {
  if (confirm("Удалить всю историю тренировок?")) {
    initDefaultProgress();
    renderWorkouts();
    updateStreakCounter();
    if (document.getElementById("tab-progress").classList.contains("active"))
      renderProgressChart();
    alert("Данные обнулены.");
  }
}

function resetIndividualData(id) {
  const ch = appData.challenges.find((c) => c.id === id);
  if (confirm(`Сбросить прогресс по тренировке "${ch.title}"?`)) {
    userProgress[id] = { currentDay: 1, history: Array(30).fill(0) };
    saveProgress();
    renderWorkouts();
    if (document.getElementById("tab-progress").classList.contains("active"))
      renderProgressChart();
    alert(`Челлендж "${ch.title}" очищен.`);
  }
}

function renderProgressChart() {
  const ctx = document.getElementById("progressChart").getContext("2d");
  if (chartInstance) chartInstance.destroy();

  const datasets = appData.challenges.map((ch, index) => {
    const colors = [
      "#0df",
      "#34c759",
      "#ff3b30",
      "#ffcc00",
      "#af52de",
      "#ff9500",
      "#5ac8fa",
      "#007aff",
      "#ff2d55",
      "#4cd964",
    ];
    return {
      label: ch.title,
      data: userProgress[ch.id]
        ? userProgress[ch.id].history
        : Array(30).fill(0),
      borderColor: colors[index % colors.length],
      stepped: true,
      fill: false,
      borderWidth: 2,
      pointRadius: 1,
    };
  });

  chartInstance = new Chart(ctx, {
    type: "line",
    data: {
      labels: Array.from({ length: 30 }, (_, i) => `${i + 1}`),
      datasets: datasets,
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      scales: {
        y: {
          grid: { color: "#2d2d2d" },
          ticks: { color: "#aaa", font: { size: 10 } },
        },
        x: {
          grid: { color: "#2d2d2d" },
          ticks: { color: "#aaa", font: { size: 10 } },
        },
      },
      plugins: {
        legend: {
          position: "bottom",
          labels: { color: "#fff", boxWidth: 8, font: { size: 10 } },
        },
      },
    },
  });
}

function requestNotificationPermission() {
  if (!("Notification" in window)) {
    alert("Этот браузер не поддерживает уведомления.");
    return;
  }
  Notification.requestPermission().then((permission) => {
    if (permission === "granted") {
      alert("Напоминания активны!");
      scheduleLocalNotification();
    }
  });
}

function scheduleLocalNotification() {
  if ("serviceWorker" in navigator && navigator.serviceWorker.controller) {
    const hours = userProgress.reminderHours || 20;
    navigator.serviceWorker.controller.postMessage({
      action: "scheduleNotification",
      hours: hours,
    });
  }
}

function registerServiceWorker() {
  if ("serviceWorker" in navigator) {
    navigator.serviceWorker
      .register("./sw.js")
      .then(() => console.log("Воркер запущен."))
      .catch((err) => console.error("Ошибка SW:", err));
  }
}

function renderActivityGrid() {
  const gridContainer = document.getElementById("activity-grid");
  const percentLabel = document.getElementById("grid-completion-percent");
  if (!gridContainer) return;

  gridContainer.innerHTML = "";
  let totalCompletedDays = 0;

  // Генерируем 30 квадратиков (по одному на каждый день)
  for (let day = 1; day <= 30; day++) {
    const cell = document.createElement("div");
    cell.className = "grid-day-cell";
    cell.innerHTML = `<span style="font-size:8px; opacity:0.5; block; margin-bottom:1px;">ДН</span><strong>${day}</strong>`;

    let isDayFinishedAnywhere = false;
    let isDayRestEverywhere = true;
    let isCurrentlyActiveDay = false;

    // Проверяем статус этого конкретного дня по всем челленджам в базе данных
    appData.challenges.forEach((ch) => {
      const prog = userProgress[ch.id] || {
        currentDay: 1,
        history: Array(30).fill(0),
      };
      const dayIdx = day - 1;
      const dayTarget = ch.days[String(day)];

      // 1. Проверяем, зафиксировано ли выполнение в истории (значение > 0)
      if (prog.history[dayIdx] > 0) {
        isDayFinishedAnywhere = true;
      }

      // 2. Проверяем, является ли день плановым днем отдыха
      if (dayTarget !== "rest") {
        isDayRestEverywhere = false;
      }

      // 3. Проверяем, является ли этот день текущим шагом для начатого челленджа
      if (prog.currentDay === day && prog.currentDay <= 30) {
        isCurrentlyActiveDay = true;
      }
    });

    // Присваиваем классы стилей на основе вычисленного статуса
    if (isDayFinishedAnywhere) {
      cell.classList.add("completed");
      totalCompletedDays++;
    } else if (isDayRestEverywhere) {
      cell.classList.add("rest-day");
    } else if (isCurrentlyActiveDay) {
      cell.classList.add("active-day");
    }

    gridContainer.appendChild(cell);
  }

  // Рассчитываем и выводим общий процент выполнения программы
  const completionPercent = Math.round((totalCompletedDays / 30) * 100);
  if (percentLabel) percentLabel.innerText = `${completionPercent}%`;

  // Добавляем красивую микро-анимацию появления сетки через GSAP
  gsap.fromTo(
    ".grid-day-cell",
    { scale: 0.7, opacity: 0 },
    { scale: 1, opacity: 1, duration: 0.25, stagger: 0.01, ease: "power1.out" },
  );
}

// Считывание сохраненного состояния настроек и установка в элементы UI
const toggleVoice = document.getElementById("toggle-voice");
const selectHours = document.getElementById("select-reminder-hours");

if (userProgress.voiceEnabled !== undefined)
  toggleVoice.checked = userProgress.voiceEnabled;
if (userProgress.reminderHours !== undefined)
  selectHours.value = userProgress.reminderHours;

// Вешаем обработчики изменений
toggleVoice.addEventListener("change", (e) => {
  userProgress.voiceEnabled = e.target.checked;
  saveProgress();
});

selectHours.addEventListener("change", (e) => {
  userProgress.reminderHours = parseInt(e.target.value);
  saveProgress();
  // Перепланируем напоминание по новому тарифу времени
  if (Notification.permission === "granted") scheduleLocalNotification();
});

// Инициализация событий формы конструктора челленджей
function initCrudEvents() {
  document.getElementById("btn-create-challenge").onclick = () =>
    openCrudModal(null);
  document.getElementById("btn-crud-close").onclick = closeCrudModal;
  document.getElementById("btn-crud-save").onclick = saveChallenge;

  document.getElementById("btn-crud-autofill").onclick = () => {
    const val = document.getElementById("crud-auto-value").value || "10";
    for (let i = 1; i <= 30; i++) {
      const input = document.getElementById(`crud-day-${i}`);
      if (input) input.value = i % 4 === 0 ? "rest" : val; // Каждые 4 дня ставим отдых автоматикой
    }
  };
}

// Открытие модалки (null — для создания, string id — для редактирования)
function openCrudModal(id) {
  const modal = document.getElementById("challenge-crud-modal");
  const daysContainer = document.getElementById("crud-days-inputs");

  // Генерируем 30 полей ввода для дней, если они не были созданы ранее
  daysContainer.innerHTML = "";
  for (let i = 1; i <= 30; i++) {
    daysContainer.innerHTML += `
      <div style="font-size:10px; color:#aaa; text-align:center;">
        ${i}<input type="text" id="crud-day-${i}" value="10" style="width:100%; background:#222; color:#fff; border:1px solid #444; padding:2px; text-align:center; border-radius:3px; font-size:11px;">
      </div>
    `;
  }

  if (!id) {
    // Режим создания
    document.getElementById("crud-modal-title").innerText = "Новый челлендж";
    document.getElementById("crud-challenge-id").value = "";
    document.getElementById("crud-title").value = "";
    document.getElementById("crud-group").value = "🤸 Мои челленджи";
    document.getElementById("crud-desc").value = "";
    document.getElementById("crud-category").value = "repeats";
    document.getElementById("crud-unit").value = "раз";
    document.getElementById("crud-exercises").value = "";
  } else {
    // Режим редактирования
    const ch = appData.challenges.find((c) => c.id === id);
    if (!ch) return;

    document.getElementById("crud-modal-title").innerText = "Редактирование";
    document.getElementById("crud-challenge-id").value = ch.id;
    document.getElementById("crud-title").value = ch.title;
    document.getElementById("crud-group").value = ch.group || "Спорт";
    document.getElementById("crud-desc").value = ch.description || "";
    document.getElementById("crud-category").value = ch.category;
    document.getElementById("crud-unit").value = ch.unit;
    document.getElementById("crud-exercises").value = ch.exercises
      ? ch.exercises.join(", ")
      : "";

    for (let i = 1; i <= 30; i++) {
      document.getElementById(`crud-day-${i}`).value =
        ch.days[String(i)] || "10";
    }
  }

  modal.classList.add("active");
  gsap.fromTo(
    "#challenge-crud-modal .modal-content",
    { scale: 0.8, opacity: 0 },
    { scale: 1, opacity: 1, duration: 0.25 },
  );
}

function closeCrudModal() {
  document.getElementById("challenge-crud-modal").classList.remove("active");
}

// Сохранение изменений (Инсерт или Апдейт)
function saveChallenge() {
  const id = document.getElementById("crud-challenge-id").value;
  const title = document.getElementById("crud-title").value.trim();
  const group = document.getElementById("crud-group").value.trim() || "Спорт";
  const desc = document.getElementById("crud-desc").value.trim();
  const category = document.getElementById("crud-category").value;
  const unit = document.getElementById("crud-unit").value.trim() || "раз";
  const exRaw = document.getElementById("crud-exercises").value;

  if (!title) {
    alert("Введите название челленджа!");
    return;
  }

  const exercises = exRaw
    ? exRaw
        .split(",")
        .map((e) => e.trim())
        .filter((e) => e.length > 0)
    : [];

  const days = {};
  for (let i = 1; i <= 30; i++) {
    days[String(i)] =
      document.getElementById(`crud-day-${i}`).value.trim() || "10";
  }

  if (!id) {
    // Генерация нового уникального ID
    const newId = "custom_" + Date.now();
    const newChallenge = {
      id: newId,
      title,
      group,
      description: desc,
      category,
      unit,
      exercises,
      days,
    };
    appData.challenges.push(newChallenge);
    userProgress[newId] = { currentDay: 1, history: Array(30).fill(0) };
  } else {
    // Обновление существующего
    const ch = appData.challenges.find((c) => c.id === id);
    if (ch) {
      ch.title = title;
      ch.group = group;
      ch.description = desc;
      ch.category = category;
      ch.unit = unit;
      ch.exercises = exercises;
      ch.days = days;
    }
  }

  // Сохраняем измененную структуру челленджей и прогресс в кэш устройства
  localStorage.setItem(
    "fitness_pwa_challenges",
    JSON.stringify(appData.challenges),
  );
  saveProgress();

  renderWorkouts();
  renderInfoTab();
  renderSettingsResetList();
  closeCrudModal();
  alert("Челлендж успешно сохранен!");
}

// Удаление челленджа из базы
function deleteChallenge(id) {
  const ch = appData.challenges.find((c) => c.id === id);
  if (!ch) return;

  if (
    confirm(
      `Вы действительно хотите навсегда УДАЛИТЬ челлендж "${ch.title}" и всю его историю?`,
    )
  ) {
    // Удаляем из структуры челленджей
    appData.challenges = appData.challenges.filter((c) => c.id !== id);
    localStorage.setItem(
      "fitness_pwa_challenges",
      JSON.stringify(appData.challenges),
    );

    // Чистим логи прогресса по этому ID
    if (userProgress[id]) delete userProgress[id];
    saveProgress();

    renderWorkouts();
    renderInfoTab();
    renderSettingsResetList();
    alert("Челлендж удален.");
  }
}

const AC_LIST = [
  {
    id: "first_step",
    icon: "🌱",
    title: "Первый шаг",
    desc: "Завершите 1-й день любого челленджа",
  },
  {
    id: "iron_week",
    icon: "🛡️",
    title: "Железная неделя",
    desc: "Удерживайте серию активности от 7 дней",
  },
  {
    id: "halfway",
    icon: "⚡",
    title: "Экватор",
    desc: "Дойдите до 15-го дня в любой программе",
  },
  {
    id: "conqueror",
    icon: "👑",
    title: "Триумфатор",
    desc: "Полностью пройдите хотя бы 1 челлендж",
  },
  {
    id: "creator",
    icon: "🛠️",
    title: "Инженер",
    desc: "Создайте свой кастомный челлендж",
  },
];

function renderAchievements() {
  const container = document.getElementById("achievements-list");
  if (!container) return;
  container.innerHTML = "";

  // Проверки условий
  let hasFirstStep = false;
  let hasHalfway = false;
  let hasConqueror = false;
  let hasCreator = appData.challenges.some((c) => c.id.startsWith("custom_"));

  appData.challenges.forEach((ch) => {
    const prog = userProgress[ch.id] || {
      currentDay: 1,
      history: Array(30).fill(0),
    };
    if (prog.currentDay > 1) hasFirstStep = true;
    if (prog.currentDay >= 15) hasHalfway = true;
    if (prog.currentDay > 30) hasConqueror = true;
  });

  const unlockedIds = [];
  if (hasFirstStep) unlockedIds.push("first_step");
  if (userProgress.streak >= 7) unlockedIds.push("iron_week");
  if (hasHalfway) unlockedIds.push("halfway");
  if (hasConqueror) unlockedIds.push("conqueror");
  if (hasCreator) unlockedIds.push("creator");

  AC_LIST.forEach((ac) => {
    const isUnlocked = unlockedIds.includes(ac.id);
    const card = document.createElement("div");
    card.className = `badge-card ${isUnlocked ? "unlocked" : ""}`;
    card.innerHTML = `
      <span class="badge-icon">${ac.icon}</span>
      <span class="badge-title">${ac.title}</span>
      <span class="badge-desc">${ac.desc}</span>
    `;
    container.appendChild(card);
  });

  gsap.fromTo(
    ".badge-card.unlocked",
    { scale: 0.8, rotateY: 90 },
    {
      scale: 1,
      rotateY: 0,
      duration: 0.4,
      stagger: 0.05,
      ease: "back.out(1.2)",
    },
  );
}

let sensorInstance = null;
let stepCount = 0;
let lastMagnitude = 0;
let isStepCooldown = false;

function startNativeStepTracker() {
  const statusDiv = document.getElementById("pedometer-status");
  const countLabel = document.getElementById("pedometer-count");
  const btn = document.getElementById("btn-start-pedometer");

  if (!("LinearAccelerationSensor" in window)) {
    alert(
      "Ваш смартфон или браузер не поддерживает прямое чтение датчиков ускорения. Используйте ручной ввод.",
    );
    return;
  }

  // Запрашиваем права на работу с датчиками движения (требование современных ОС)
  Promise.all([navigator.permissions.query({ name: "accelerometer" })]).then(
    (results) => {
      if (results[0].state === "denied") {
        alert(
          "Доступ к датчикам движения заблокирован в настройках конфиденциальности.",
        );
        return;
      }

      stepCount = 0;
      statusDiv.style.display = "block";
      btn.innerText = "🛑 Остановить шагомер";
      btn.style.background = "var(--danger-color)";

      // Переопределяем кнопку на остановку трекера при повторном клике
      btn.onclick = () => stopNativeStepTracker();

      // Запускаем сенсор с частотой обновления 60 Гц
      sensorInstance = new LinearAccelerationSensor({ frequency: 60 });

      sensorInstance.addEventListener("reading", () => {
        // Вычисляем векторную величину ускорения (магнитуду) по трем осям X, Y, Z
        const accX = sensorInstance.x;
        const accY = sensorInstance.y;
        const accZ = sensorInstance.z;
        const magnitude = Math.sqrt(accX * accX + accY * accY + accZ * accZ);

        // Алгоритм Пикового порога: всплеск ускорения больше 11.5 м/с² распознается как шаг
        if (
          magnitude > 11.5 &&
          !isStepCooldown &&
          magnitude - lastMagnitude > 2
        ) {
          stepCount++;
          if (countLabel) countLabel.innerText = stepCount;

          // Включаем виброотклик смартфона (0.05 сек) на каждый зафиксированный шаг для фидбека
          if ("vibrate" in navigator) navigator.vibrate(50);

          // Коллдаун 350мс, чтобы исключить ложные двойные срабатывания при одном шаге
          isStepCooldown = true;
          setTimeout(() => {
            isStepCooldown = false;
          }, 350);
        }
        lastMagnitude = magnitude;
      });

      sensorInstance.addEventListener("error", (event) => {
        console.error(`Ошибка сенсора: ${event.error.name}`);
      });

      sensorInstance.start();
      speakText("Шагомер активирован. Положите телефон в карман.");
    },
  );
}

function stopNativeStepTracker() {
  if (sensorInstance) {
    sensorInstance.stop();
    sensorInstance = null;
  }
  const btn = document.getElementById("btn-start-pedometer");
  if (btn) {
    btn.innerText = "🏃 Включить авто-подсчет шагов (В карман)";
    btn.style.background = "#ff9500";
    btn.onclick = () => startNativeStepTracker();
  }
  speakText(`Шагомер остановлен. Зафиксировано ${stepCount} шагов.`);
}

// Интегрируем авто-сброс сенсора в общую функцию closeModal
const originalCloseModal = closeModal;
closeModal = function () {
  stopNativeStepTracker(); // Глушим сенсоры, чтобы они не высаживали батарею в фоне
  if (typeof originalCloseModal === "function") originalCloseModal();
};
