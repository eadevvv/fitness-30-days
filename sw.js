const CACHE_NAME = 'fitness-v1';
const ASSETS = [
  './',
  './index.html',
  './style.css',
  './app.js',
  // './chart.min.js',
  // './gsap.min.js',
  './data.json',
  './manifest.json'
];

// Установка воркера и предкеширование всех локальных ресурсов PWA
self.addEventListener('install', e => {
  e.waitUntil(
    caches.open(CACHE_NAME).then(cache => cache.addAll(ASSETS))
  );
});

// Активация и удаление устаревших версий кеша
self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys().then(keys => Promise.all(
      keys.map(key => { if (key !== CACHE_NAME) return caches.delete(key); })
    ))
  );
});

// Стратегия работы "Сначала Кеш, затем Сеть" для обеспечения полной автономности
self.addEventListener('fetch', e => {
  e.respondWith(
    caches.match(e.request).then(cachedResponse => {
      return cachedResponse || fetch(e.request);
    })
  );
});

// Прослушивание событий обхода засыпания воркера из основного приложения
self.addEventListener('message', e => {
  if (e.data && e.data.action === 'scheduleNotification') {
    // Чистим старые напоминания
    self.registration.getNotifications().then(notifications => {
      notifications.forEach(notification => notification.close());
    });

    // Считываем динамический интервал отсечки, присланный пользователем (в часах)
    const customHours = e.data.hours || 20; 
    const msInterval = customHours * 60 * 60 * 1000; // Переводим часы в миллисекунды

    const title = "Пора на тренировку! 💪";
    const options = {
      body: `Время пришло! Пора тренироваться. Не пропускайте дни! Вы настроили напоминания на интервал в ${customHours} час(ов).`,
      icon: "icon.png",
      badge: "icon.png",
      tag: "fitness-daily-reminder",
      renotify: true
    };

    if ('showTrigger' in Notification.prototype) {
      // Использование нативного планировщика ОС смартфона на базе выбранных миллисекунд
      options.showTrigger = new TimestampTrigger(Date.now() + msInterval);
      self.registration.showNotification(title, options);
    } else {
      // Резервный таймер для сред со слабой поддержкой Trigger API
      setTimeout(() => {
        self.registration.showNotification(title, options);
      }, msInterval);
    }
    console.log(`Напоминание взведено. Сработает через: ${customHours} ч.`);
  }
});


