// Збереження прогресу в localStorage і резервна копія у файл.
// Ключ і формат збігаються з прототипом, тому прогрес користувачів зберігається.
// Увага: localStorage прив'язаний до сайту й браузера. Тестова сторінка на claude.ai, GitHub Pages,
// інший браузер чи пристрій мають окремий прогрес — перенести його можна лише файлом копії.
const STORAGE_KEY = 'mathatlas_progress_v1';
const PREV_KEY = 'mathatlas_progress_v1_prev';   // прогрес до останнього відновлення з файлу (для «Повернути як було»)
const BACKUP_META_KEY = 'mathatlas_backup_v1';   // коли востаннє збережено копію, відкладене нагадування

export const BACKUP_FORMAT = 1;
const DAY = 24 * 60 * 60 * 1000;
const REMIND_EVERY = 7 * DAY;   // нагадувати, якщо остання копія старша за тиждень і прогрес змінився
const SNOOZE = 3 * DAY;         // «Пізніше» ховає нагадування на 3 дні

function readJson(key) {
  try {
    return JSON.parse(localStorage.getItem(key) || 'null');
  } catch {
    return null;
  }
}

function writeJson(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

/** Чи працює сховище (у приватному режимі деяких браузерів або з блокуванням — ні). */
export const storageAvailable = (() => {
  try {
    const k = '__mathatlas_test__';
    localStorage.setItem(k, '1');
    localStorage.removeItem(k);
    return true;
  } catch {
    return false;
  }
})();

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
    prefs: saved.prefs || {},       // налаштування учня, напр. { timerVisible: true }
    updatedAt: saved.updatedAt || 0 // коли востаннє змінювався прогрес (мс); потрібне для нагадування про копію
  };
}

export const state = load();

/** touch=false — зміна налаштувань, а не прогресу: не впливає на нагадування про копію. */
function save(touch = true) {
  if (touch) state.updatedAt = Date.now();
  // Без сховища застосунок працює, але прогрес не переживе перезавантаження.
  writeJson(STORAGE_KEY, state);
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

/** Загальна кількість наборів і час тренувань теми (за весь час, а не лише за останні 20 наборів). */
export function practiceTotals(stats) {
  if (stats.totals) return stats.totals;
  // Прогрес, збережений до появи лічильників: рахуємо за наявними наборами.
  return {
    sets: stats.sets.length,
    seconds: stats.sets.reduce((sum, s) => sum + (s.seconds || 0), 0)
  };
}

/** Зберігає підсумок набору; тримаємо лише останні 20 спроб, а загальні лічильники — окремо. */
export function recordPracticeSet(topicId, result) {
  const entry = practiceEntry(topicId);
  const totals = practiceTotals(entry);
  entry.totals = { sets: totals.sets + 1, seconds: totals.seconds + (result.seconds || 0) };
  entry.sets = [...entry.sets, result].slice(-20);
  save();
}

export function getPref(key, fallback) {
  return key in state.prefs ? state.prefs[key] : fallback;
}

export function setPref(key, value) {
  state.prefs[key] = value;
  save(false);
}

// ---------- Резервна копія у файл ----------

/** Чи є що зберігати: зарахована тема, тест, оцінена картка або набір тренування. */
export function hasProgress(p = state) {
  return Object.values(p.learned).some(Boolean)
    || Object.keys(p.quizScores).length > 0
    || Object.keys(p.fcKnown).length > 0
    || Object.values(p.practice).some(e => Object.keys(e.seen || {}).length > 0);
}

/** Короткий підсумок прогресу (для порівняння «у файлі / зараз»). */
export function summarizeProgress(p = state) {
  const practice = Object.values(p.practice);
  return {
    learned: Object.values(p.learned).filter(Boolean).length,
    quizzes: Object.keys(p.quizScores).length,
    cardsKnown: Object.values(p.fcKnown).filter(Boolean).length,
    tasks: practice.reduce((n, e) => n + Object.keys(e.seen || {}).length, 0),
    sets: practice.reduce((n, e) => n + practiceTotals({ sets: [], ...e }).sets, 0),
    updatedAt: p.updatedAt || 0
  };
}

/** Дані файлу копії. Формат описано в CLAUDE.md (розділ про резервну копію). */
export function buildBackup() {
  const { learned, quizScores, fcKnown, practice, prefs, updatedAt } = state;
  return {
    app: 'MathAtlas',
    kind: 'progress-backup',
    format: BACKUP_FORMAT,
    exportedAt: new Date().toISOString(),
    progress: { learned, quizScores, fcKnown, practice, prefs, updatedAt }
  };
}

const ID_RE = /^[A-Za-z0-9_-]{1,80}$/;
const OUTCOME_VALUES = new Set(['solo', 'retry', 'helped', 'unsolved', 'ok', 'wrong']);
const isObj = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const isCount = v => Number.isInteger(v) && v >= 0 && v <= 1e9;

/** Залишає з об'єкта лише пари «правильний id → допустиме значення». */
function cleanMap(src, valueOk) {
  const out = {};
  if (!isObj(src)) return out;
  for (const [k, v] of Object.entries(src)) if (ID_RE.test(k) && valueOk(v)) out[k] = v;
  return out;
}

function cleanPractice(src) {
  const out = {};
  if (!isObj(src)) return out;
  for (const [topicId, e] of Object.entries(src)) {
    if (!ID_RE.test(topicId) || !isObj(e)) continue;
    const sets = (Array.isArray(e.sets) ? e.sets : [])
      .filter(s => isObj(s) && ['solo', 'retry', 'helped', 'unsolved', 'total', 'seconds', 'date']
        .every(k => s[k] === undefined || isCount(s[k]) || (k === 'date' && Number.isFinite(s[k]))))
      .slice(-20)
      .map(s => ({
        solo: s.solo || 0, retry: s.retry || 0, helped: s.helped || 0, unsolved: s.unsolved || 0,
        total: s.total || 0, seconds: s.seconds || 0, date: s.date || 0
      }));
    const entry = { seen: cleanMap(e.seen, v => OUTCOME_VALUES.has(v)), sets };
    if (isObj(e.totals) && isCount(e.totals.sets) && isCount(e.totals.seconds)) {
      entry.totals = { sets: e.totals.sets, seconds: e.totals.seconds };
    }
    out[topicId] = entry;
  }
  return out;
}

/**
 * Перевіряє текст файлу копії. Повертає { ok: true, progress, exportedAt } або { ok: false, error }.
 * Невідомі поля відкидаються, значення неправильного типу пропускаються.
 */
export function parseBackup(text) {
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    return { ok: false, error: 'Це не файл резервної копії MathAtlas: файл пошкоджений або має інший формат.' };
  }
  if (!isObj(data) || data.app !== 'MathAtlas' || data.kind !== 'progress-backup' || !isObj(data.progress)) {
    return { ok: false, error: 'Це не файл резервної копії MathAtlas. Обери файл, назва якого починається з «MathAtlas-progress».' };
  }
  if (!Number.isInteger(data.format) || data.format > BACKUP_FORMAT) {
    return { ok: false, error: 'Копію створено новішою версією MathAtlas. Онови сторінку й спробуй ще раз.' };
  }
  const p = data.progress;
  const progress = {
    learned: cleanMap(p.learned, v => typeof v === 'boolean'),
    quizScores: cleanMap(p.quizScores, v => isCount(v) && v <= 1000),
    fcKnown: cleanMap(p.fcKnown, v => typeof v === 'boolean'),
    practice: cleanPractice(p.practice),
    prefs: typeof p.prefs?.timerVisible === 'boolean' ? { timerVisible: p.prefs.timerVisible } : {},
    updatedAt: Number.isFinite(p.updatedAt) ? p.updatedAt : 0
  };
  const exportedAt = Date.parse(data.exportedAt);
  return { ok: true, progress, exportedAt: Number.isFinite(exportedAt) ? exportedAt : 0 };
}

function applyProgress(p) {
  for (const key of ['learned', 'quizScores', 'fcKnown', 'practice', 'prefs']) state[key] = p[key] || {};
  state.updatedAt = p.updatedAt || 0;
  writeJson(STORAGE_KEY, state);
}

/** Замінює поточний прогрес даними з файлу; попередній зберігає для «Повернути як було». */
export function replaceProgress(progress) {
  writeJson(PREV_KEY, { savedAt: Date.now(), progress: JSON.parse(JSON.stringify(state)) });
  applyProgress(progress);
  // Відновлений прогрес щойно був у файлі: нагадувати одразу не потрібно.
  writeJson(BACKUP_META_KEY, { ...backupMeta(), lastExportUpdatedAt: state.updatedAt });
}

export function canUndoRestore() {
  return isObj(readJson(PREV_KEY)?.progress);
}

/** Повертає прогрес, який був до останнього відновлення з файлу. */
export function undoRestore() {
  const prev = readJson(PREV_KEY);
  if (!isObj(prev?.progress)) return false;
  applyProgress(prev.progress);
  try { localStorage.removeItem(PREV_KEY); } catch { /* немає сховища */ }
  return true;
}

function backupMeta() {
  const m = readJson(BACKUP_META_KEY);
  return isObj(m) ? m : {};
}

/** Файл копії збережено: запам'ятовуємо час і стан прогресу на цей момент. */
export function markBackupSaved() {
  writeJson(BACKUP_META_KEY, { ...backupMeta(), lastExportAt: Date.now(), lastExportUpdatedAt: state.updatedAt, snoozeUntil: 0 });
}

export function snoozeBackupReminder() {
  writeJson(BACKUP_META_KEY, { ...backupMeta(), snoozeUntil: Date.now() + SNOOZE });
}

/**
 * Стан копії: коли збережено востаннє, чи змінився прогрес відтоді, і чи варто нагадати.
 * Нагадуємо, якщо є незбережений прогрес (зарахована тема або набір тренування) і копії ще немає
 * або вона старша за тиждень, а учень не відклав нагадування.
 */
export function backupStatus(now = Date.now()) {
  const m = backupMeta();
  const lastExportAt = m.lastExportAt || 0;
  const changedSince = hasProgress() && state.updatedAt > (m.lastExportUpdatedAt || 0);
  const s = summarizeProgress();
  const meaningful = s.learned > 0 || s.sets > 0;
  const due = !lastExportAt || now - lastExportAt > REMIND_EVERY;
  const snoozed = (m.snoozeUntil || 0) > now;
  return { lastExportAt, changedSince, remind: meaningful && changedSince && due && !snoozed };
}
