/* ============================================================
 * Конфигурация Firebase — ПРОДУКТИВНЫЙ проект minichat-prod.
 *
 * Продуктивная копия приложения MiniChat (папка Documents\MiniChatProd).
 * Обновляется по требованию, версия фиксируется в versions.md.
 * Тестовая копия живёт в Documents\MiniGram (проект mim-42226).
 *
 * apiKey в клиентском коде — это нормально: это не секрет.
 * Доступ к данным ограничивают security rules (firestore.rules),
 * а не скрытие ключа.
 * ============================================================ */
var FIREBASE_CONFIG = {
  apiKey: "AIzaSyD3W8rBK-x_jeUwANOpLbMaO4ecsAC3-cM",
  authDomain: "minichat-prod.firebaseapp.com",
  projectId: "minichat-prod",
  messagingSenderId: "787097416824",
  appId: "1:787097416824:web:97ecbeb0a902885f1ce98d",
  // App Check (reCAPTCHA v3): ключ сайта из Firebase Console → App Check.
  // Пустая строка = App Check выключен (приложение работает как раньше).
  appCheckSiteKey: ""
};
