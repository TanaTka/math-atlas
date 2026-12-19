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
    fcKnown: saved.fcKnown || {}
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
