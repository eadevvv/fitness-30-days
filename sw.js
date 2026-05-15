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
     // Имитация отправки push-уведомления через 20 часов автономно от состояния вкладок
     setTimeout(() => {
         self.registration.showNotification("Пора на тренировку! 💪", {
             body: "Ваши 30-дневные фитнес-челленджи ждут выполнения. Поддерживайте форму!",
             icon: "icon.png",
             badge: "icon.png"
         });
     }, 5000); 
  }
});
