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
      if (targetTabId === "tab-progress") renderProgressChart();
    });
  });
}

async function loadData() {
  try {
    const response = await fetch("./data.json");
    appData = await response.json();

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
  } catch (err) {
    console.error("Ошибка инициализации PWA:", err);
  }
}

function initDefaultProgress() {
  userProgress = {
    streak: 0,
    lastActivityDate: null,
    historyDates: [],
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
  const shortcutContainer = document.getElementById("active-challenges-shortcut");
  const shortcutList = document.getElementById("shortcut-list");
  
  // Очищаем все контейнеры перед новой отрисовкой
  container.innerHTML = "";
  shortcutList.innerHTML = "";
  shortcutContainer.style.display = "none";

  // === ЭТАП 1: ГЕНЕРАЦИЯ БЛОКА БЫСТРОГО ДОСТУПА ===
  let hasActiveShortcuts = false;

  appData.challenges.forEach((ch) => {
    const prog = userProgress[ch.id] || { currentDay: 1 };
    
    // Челлендж считается начатым, если день больше 1, но еще не превысил 30 дней
    if (prog.currentDay > 1 && prog.currentDay <= 30) {
      hasActiveShortcuts = true;
      
      const todayTarget = ch.days[String(prog.currentDay)];
      const isRest = todayTarget === "rest";

      let displayTarget = todayTarget;
      if (!isRest && String(todayTarget).includes("-")) {
        displayTarget = String(todayTarget).replace(/-/g, " - ") + ` ${ch.unit}`;
      } else if (!isRest) {
        displayTarget = `${todayTarget} ${ch.unit}`;
      } else {
        displayTarget = "День восстановления";
      }

      // Создаем компактную карточку для быстрого доступа
      const card = document.createElement("div");
      card.className = "card";
      card.style.borderColor = "var(--primary-color)"; // Выделяем рамку бирюзовым цветом
      card.style.background = "linear-gradient(145deg, #1f1f1f, #1a1a1a)";

      card.innerHTML = `
          <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 6px;">
            <h3 style="font-size: 15px; max-width: 70%; text-overflow: ellipsis; overflow: hidden; white-space: nowrap;">${ch.title}</h3>
            <span style="font-size: 11px; background: rgba(0, 221, 255, 0.1); color: var(--primary-color); padding: 2px 6px; border-radius: 4px; font-weight: bold;">
              День ${prog.currentDay}/30
            </span>
          </div>
          <p style="font-size: 13px; color: var(--text-muted); margin-bottom: 8px;">
            Цель на сегодня: <strong style="color: ${isRest ? "var(--success-color)" : "#fff"}">${displayTarget}</strong>
          </p>
          <button class="btn" style="padding: 8px 12px; font-size: 13px;" onclick="startWorkout('${ch.id}', ${prog.currentDay}, '${todayTarget}', '${ch.category}')">
              ${isRest ? "Пропустить отдых" : "Продолжить тренировку"}
          </button>
      `;
      shortcutList.appendChild(card);
    }
  });

  // Если нашли хотя бы один начатый челлендж — плавно показываем блок через GSAP
  if (hasActiveShortcuts) {
    shortcutContainer.style.display = "block";
    gsap.fromTo(shortcutContainer, { opacity: 0, y: -10 }, { opacity: 1, y: 0, duration: 0.3 });
  }

  // === ЭТАП 2: ГЕНЕРАЦИЯ ОСНОВНОГО АККОРДЕОНА КАТЕГОРИЙ ===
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
      const prog = userProgress[ch.id] || { currentDay: 1 };
      const card = document.createElement("div");
      card.className = "card";

      if (prog.currentDay > 30) {
        card.innerHTML = `<h3>${ch.title}</h3><p style="color:var(--success-color); font-weight:bold; margin-top:5px;">🏆 Челлендж полностью выполнен!</p>`;
      } else {
        const todayTarget = ch.days[String(prog.currentDay)];
        const isRest = todayTarget === "rest";

        let displayTarget = todayTarget;
        if (!isRest && String(todayTarget).includes("-")) {
          displayTarget = String(todayTarget).replace(/-/g, " - ") + ` ${ch.unit}`;
        } else if (!isRest) {
          displayTarget = `${todayTarget} ${ch.unit}`;
        } else {
          displayTarget = "День восстановления";
        }

        card.innerHTML = `
            <h3>${ch.title}</h3>
            <p>Прогресс: <strong>День ${prog.currentDay} из 30</strong></p>
            <p>Цель на сегодня: <strong style="color: ${isRest ? "var(--success-color)" : "var(--primary-color)"}">${displayTarget}</strong></p>
            <button class="btn" style="margin-top:10px;" onclick="startWorkout('${ch.id}', ${prog.currentDay}, '${todayTarget}', '${ch.category}')">
                ${isRest ? "Пропустить отдых" : "Начать"}
            </button>
        `;
      }
      content.appendChild(card);
    });

    // Анимированная логика аккордеона «один открытый таб»
    header.addEventListener("click", () => {
      const isOpen = content.classList.contains("open");
      const parentContainer = document.getElementById("workout-list");

      parentContainer.querySelectorAll('.category-content.open').forEach(openContent => {
        if (openContent !== content) {
          gsap.to(openContent, { height: 0, opacity: 0, duration: 0.3, ease: "power2.inOut" });
          openContent.classList.remove('open');
          openContent.previousElementSibling.classList.remove('open');
        }
      });

      if (!isOpen) {
        content.classList.add("open");
        header.classList.add("open");
        gsap.fromTo(content, 
          { height: 0, opacity: 0 },
          { height: "auto", opacity: 1, duration: 0.4, ease: "power2.out" }
        );
      } else {
        content.classList.remove("open");
        header.classList.remove("open");
        gsap.to(content, { height: 0, opacity: 0, duration: 0.3, ease: "power2.inOut" });
      }
    });

    wrapper.appendChild(header);
    wrapper.appendChild(content);
    container.appendChild(wrapper);
  });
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
  container.innerHTML =
    '<h4 style="margin: 20px 0 10px 0; font-size:14px; color:var(--text-muted);">Сбросить отдельные челленджи:</h4>';

  appData.challenges.forEach((ch) => {
    const row = document.createElement("div");
    row.className = "settings-sub-row";
    row.innerHTML = `
        <span>${ch.title}</span>
        <button class="btn btn-danger btn-sm" onclick="resetIndividualData('${ch.id}')">Сброс</button>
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

  tickComplex();

  activeTimerInterval = setInterval(() => {
    complexTimeLeft--;

    if (complexTimeLeft <= 3 && complexTimeLeft > 0) {
      playSystemBeep(350, 0.05);
    }

    if (complexTimeLeft <= 0) {
      if (complexStage === "work") {
        complexCurrentIndex++;

        if (complexCurrentIndex >= complexExercises.length) {
          clearInterval(activeTimerInterval);
          activeTimerInterval = null;
          playSystemBeep(900, 1.5);
          zone.innerHTML = `<div style="color:var(--success-color); font-size:26px; font-weight:bold;">Тренировка завершена! 🏆</div>`;
          return;
        }

        playSystemBeep(440, 0.5);
        complexStage = "rest";
        complexTimeLeft = isBoxing ? 60 : 10;
      } else {
        if (isBoxing) complexCurrentIndex++;

        if (complexCurrentIndex >= complexExercises.length) {
          clearInterval(activeTimerInterval);
          activeTimerInterval = null;
          playSystemBeep(900, 1.5);
          zone.innerHTML = `<div style="color:var(--success-color); font-size:26px; font-weight:bold;">Тренировка завершена! 🏆</div>`;
          return;
        }

        playSystemBeep(750, 0.5);
        complexStage = "work";
        complexTimeLeft = isBoxing ? 180 : 30;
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

  const zone = document.getElementById("modal-action-zone");
  if (zone) zone.innerHTML = "";

  complexExercises = [];

  document.getElementById("workout-modal").classList.remove("active");
  activeChallengeId = null;
  currentWorkoutDay = null;

  releaseWakeLock();
}

function exportProgress() {
  const dataStr =
    "data:text/json;charset=utf-8," +
    encodeURIComponent(JSON.stringify(userProgress, null, 2));
  const downloadAnchor = document.createElement("a");
  downloadAnchor.setAttribute("href", dataStr);
  downloadAnchor.setAttribute(
    "download",
    `fitness_backup_${new Date().toLocaleDateString("en-CA")}.json`,
  );
  document.body.appendChild(downloadAnchor);
  downloadAnchor.click();
  downloadAnchor.remove();
}

function importProgress(e) {
  const file = e.target.files[0];
  if (!file) return;

  const reader = new FileReader();
  reader.onload = function (evt) {
    try {
      const importedData = JSON.parse(evt.target.result);
      if (importedData && typeof importedData === "object") {
        userProgress = importedData;
        saveProgress();
        updateStreakCounter();
        renderWorkouts();
        if (
          document.getElementById("tab-progress").classList.contains("active")
        )
          renderProgressChart();
        alert("Прогресс успешно импортирован из резервной копии!");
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
    navigator.serviceWorker.controller.postMessage({
      action: "scheduleNotification",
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
