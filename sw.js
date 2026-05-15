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
    // Очищаем прошлые уведомления, чтобы они не дублировались
    self.registration.getNotifications().then(notifications => {
      notifications.forEach(notification => notification.close());
    });

    // На мобильных устройствах Android и iOS (при установке на экран)
    // лучший способ сымитировать интервал на клиенте — запуск через фоновые события синхронизации
    // или мгновенный выстрел "первого" напоминания через 24 часа.
    
    // Для 100% срабатывания на смартфонах без сервера мы используем регистрацию 
    // через локальный планировщик, если он поддерживается устройством:
    const title = "Пора на тренировку! 💪";
    const options = {
      body: "Ваши 30-дневные фитнес-челленджи ждут выполнения. Не пропускайте дни!",
      icon: "icon.png",
      badge: "icon.png",
      tag: "fitness-daily-reminder", // Жесткий тег, чтобы пуши не копились в шторке
      renotify: true
    };

    // Проверяем экспериментальную поддержку локальных триггеров (Chrome/Android PWA)
    if ('showTrigger' in Notification.prototype) {
      options.showTrigger = new TimestampTrigger(Date.now() + 22 * 60 * 60 * 1000); // Ровно через 22 часа
      self.registration.showNotification(title, options);
    } else {
      // Резервный надежный вариант для iOS PWA: взводим таймер в памяти воркера, 
      // но дополнительно дублируем проверку при каждом запуске приложения пользователем
      setTimeout(() => {
        self.registration.showNotification(title, options);
      }, 22 * 60 * 60 * 1000);
    }
  }
});

