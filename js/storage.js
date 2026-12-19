// Збереження прогресу в localStorage.
// Ключ і формат збігаються з прототипом, тому прогрес користувачів зберігається.
const STORAGE_KEY = 'mathatlas_progress_v1';

function load() {
  let saved = {};
  try {
    saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}') || {};
  } catch {
    saved = {}; // приватний режим, заблоковане сховище або пошкоджені дані
  }
  return {
    learned: saved.learned || {},
    quizScores: saved.quizScores || {},
    fcKnown: saved.fcKnown || {},
    practice: saved.practice || {}, // { [topicId]: { seen: { [taskId]: результат }, sets: [...] } }
    prefs: saved.prefs || {}        // налаштування учня, напр. { timerVisible: true }
  };
}

export const state = load();

function save() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Без сховища застосунок працює, але прогрес не переживе перезавантаження.
  }
}

export function isLearned(topicId) {
  return !!state.learned[topicId];
}

export function toggleLearned(topicId) {
  state.learned[topicId] = !state.learned[topicId];
  save();
  return state.learned[topicId];
}

/** Зберігає найкращий результат тесту; за повністю правильний тест тема стає вивченою. */
export function recordQuizScore(topicId, score, total) {
  state.quizScores[topicId] = Math.max(state.quizScores[topicId] || 0, score);
  if (score === total) state.learned[topicId] = true;
  save();
}

export function setCardKnown(cardId, known) {
  state.fcKnown[cardId] = known;
  save();
}

export function isCardKnown(cardId) {
  return !!state.fcKnown[cardId];
}

// ---------- Тренування ----------

export function getPracticeStats(topicId) {
  return state.practice[topicId] || { seen: {}, sets: [] };
}

function practiceEntry(topicId) {
  if (!state.practice[topicId]) state.practice[topicId] = { seen: {}, sets: [] };
  return state.practice[topicId];
}

/**
 * Результат останньої спроби завдання:
 *   'solo'     — правильно з першої спроби, без розв'язку (самостійно);
 *   'retry'    — правильно після помилки, без розв'язку;
 *   'helped'   — правильно після перегляду розв'язку;
 *   'unsolved' — набір завершено без правильної відповіді.
 * Старі значення пілота ('ok'/'wrong') читаються як 'solo'/'unsolved' (див. taskOutcome).
 */
export function recordTaskResult(topicId, taskId, outcome) {
  practiceEntry(topicId).seen[taskId] = outcome;
  save();
}

export function taskOutcome(stats, taskId) {
  const v = stats.seen[taskId];
  return v === 'ok' ? 'solo' : v === 'wrong' ? 'unsolved' : v;
}

export function setLearned(topicId, learned) {
  state.learned[topicId] = learned;
  save();
}

/** Зберігає підсумок набору; тримаємо лише останні 20 спроб. */
export function recordPracticeSet(topicId, result) {
  const entry = practiceEntry(topicId);
  entry.sets = [...entry.sets, result].slice(-20);
  save();
}

export function getPref(key, fallback) {
  return key in state.prefs ? state.prefs[key] : fallback;
}

export function setPref(key, value) {
  state.prefs[key] = value;
  save();
}
