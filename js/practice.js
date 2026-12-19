// Вкладка «Тренування»: 5 випадкових завдань із бази теми, перевірка відповідей, таймер.
import { hasPractice, loadBank } from './data/tasks/index.js';
import { getPracticeStats, recordTaskResult, recordPracticeSet, getPref, setPref } from './storage.js';
import { renderMath } from './renderers.js';

const $ = id => document.getElementById(id);
const SET_SIZE = 5;
const LEVEL_PLAN = [1, 1, 2, 2, 3];   // бажаний розподіл складності в наборі
const LEVEL_NAMES = { 1: 'Легке', 2: 'Середнє', 3: 'Складне' };

// Поточний набір: { topicId, bank, tasks: [{ task, perm, done, ok }], seconds, finished }
let current = null;
let timerId = null;

// ---------- Допоміжне ----------

function shuffle(arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** Розбирає відповідь учня: «-2», «−2», «0,5», «0.5», «1/2», «47°». Повертає число або NaN. */
export function parseAnswer(raw) {
  const s = String(raw).trim().replace(/\s+/g, '').replace(/[−–]/g, '-').replace(',', '.').replace(/°$/, '');
  const num = '-?\\d+(\\.\\d+)?';
  if (new RegExp(`^${num}/${num}$`).test(s)) {
    const [a, b] = s.split('/').map(Number);
    return b === 0 ? NaN : a / b;
  }
  return new RegExp(`^${num}$`).test(s) ? Number(s) : NaN;
}

const fmtNumber = n => String(n).replace('.', ',');

function fmtTime(sec) {
  const m = Math.floor(sec / 60), s = sec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function fmtDuration(sec) {
  const m = Math.floor(sec / 60), s = sec % 60;
  return m ? `${m} хв ${s} с` : `${s} с`;
}

/**
 * Обирає набір: спершу завдання, яких учень ще не бачив, потім ті, де помилявся, потім решту;
 * намагається дотриматися розподілу складності LEVEL_PLAN.
 */
function pickTasks(bank, stats) {
  const rank = t => (!(t.id in stats.seen) ? 0 : stats.seen[t.id] === 'wrong' ? 1 : 2);
  const pool = shuffle(bank).sort((a, b) => rank(a) - rank(b)); // sort стабільний: усередині групи порядок випадковий
  const chosen = [];
  for (const level of LEVEL_PLAN) {
    const i = pool.findIndex(t => t.level === level);
    if (i >= 0) chosen.push(pool.splice(i, 1)[0]);
  }
  while (chosen.length < SET_SIZE && pool.length) chosen.push(pool.shift());
  return chosen.sort((a, b) => a.level - b.level);
}

// ---------- Таймер ----------
// Час рахується лише тоді, коли вкладка тренування видима, а сторінка відкрита (не згорнута).

function practiceVisible() {
  const el = $('topic-practice');
  return el && !el.classList.contains('hidden') && !document.hidden;
}

function startTimer() {
  stopTimer();
  timerId = setInterval(() => {
    if (!current || current.finished || !practiceVisible()) return;
    current.seconds++;
    const el = $('timer-value');
    if (el) el.textContent = fmtTime(current.seconds);
  }, 1000);
}

function stopTimer() {
  if (timerId) clearInterval(timerId);
  timerId = null;
}

function applyTimerVisibility() {
  const visible = getPref('timerVisible', true);
  $('timer-value')?.classList.toggle('hidden', !visible);
  const btn = $('timer-toggle');
  if (btn) {
    btn.textContent = visible ? 'Сховати таймер' : '⏱ Показати таймер';
    btn.setAttribute('aria-pressed', String(visible));
  }
}

export function toggleTimer() {
  setPref('timerVisible', !getPref('timerVisible', true));
  applyTimerVisibility();
}

// ---------- Рендеринг ----------

function taskHtml(item, i) {
  const { task, perm } = item;
  const body = task.type === 'choice'
    ? `<div class="quiz-opts">${perm.map((orig, pos) =>
        `<button class="quiz-opt" data-action="task-choice" data-i="${i}" data-o="${pos}">${task.options[orig]}</button>`).join('')}</div>`
    : `<div class="task-fields">${task.fields.map((f, fi) => `
        <label class="task-field">
          <span>${f.label} =</span>
          <input class="task-input" id="task-${i}-f${fi}" type="text" inputmode="text" autocomplete="off" spellcheck="false" data-i="${i}">
          ${task.unit ? `<span>${task.unit}</span>` : ''}
        </label>`).join('')}
      </div>`;

  return `
    <article class="task-card" id="task-${i}">
      <div class="task-meta">
        <span>Завдання ${i + 1}</span>
        <span class="badge level-${task.level}">${LEVEL_NAMES[task.level]}</span>
      </div>
      <div class="task-q">${task.q}</div>
      ${body}
      <div class="task-actions">
        ${task.type === 'input' ? `<button class="btn btn-primary" data-action="task-check" data-i="${i}">Перевірити</button>` : ''}
        <button class="btn btn-outline" data-action="task-giveup" data-i="${i}">Показати розв’язок</button>
      </div>
      <div class="task-feedback hidden" id="task-${i}-fb" tabindex="-1"></div>
    </article>`;
}

function lastResultText(stats) {
  const last = stats.sets[stats.sets.length - 1];
  return last ? ` · Минулого разу: ${last.score} з ${last.total} за ${fmtDuration(last.seconds)}` : '';
}

function renderSet() {
  const root = $('topic-practice');
  const stats = getPracticeStats(current.topicId);
  root.innerHTML = `
    <div class="practice-head">
      <div>
        <h2 id="practice-title" tabindex="-1">Тренування: ${current.tasks.length} завдань</h2>
        <p class="practice-sub">У базі ${current.bank.length} завдань, щоразу випадає новий набір${lastResultText(stats)}</p>
      </div>
      <div class="timer-box">
        <span id="timer-value" class="timer" role="timer" aria-label="Витрачений час">${fmtTime(current.seconds)}</span>
        <button id="timer-toggle" class="btn btn-outline" data-action="timer-toggle"></button>
      </div>
    </div>
    <div class="practice-list">${current.tasks.map(taskHtml).join('')}</div>
    <div id="practice-summary" class="practice-summary hidden" tabindex="-1"></div>
  `;
  applyTimerVisibility();
  renderMath(root);
}

// ---------- Публічні функції ----------

/** Відкриває тренування теми. Якщо набір для цієї теми вже є, лишає його (і час) без змін. */
export async function startPractice(topicId) {
  if (!hasPractice(topicId)) return;
  if (current && current.topicId === topicId) return;
  const root = $('topic-practice');
  root.innerHTML = '<p class="practice-sub">Завантажуємо завдання…</p>';
  let bank;
  try {
    bank = await loadBank(topicId);
  } catch {
    root.innerHTML = '<div class="empty-state">Не вдалося завантажити завдання. Перевір з’єднання й онови сторінку.</div>';
    return;
  }
  newSet(topicId, bank);
}

function newSet(topicId, bank) {
  const tasks = pickTasks(bank, getPracticeStats(topicId)).map(task => ({
    task,
    // Для завдань із вибором перемішуємо варіанти: perm[позиція на екрані] = індекс у task.options
    perm: task.type === 'choice' ? shuffle(task.options.map((_, i) => i)) : null,
    done: false,
    ok: false
  }));
  current = { topicId, bank, tasks, seconds: 0, finished: false };
  renderSet();
  startTimer();
}

export function newPracticeSet() {
  if (!current) return;
  newSet(current.topicId, current.bank);
  $('practice-title')?.focus();
  $('practice-title')?.scrollIntoView({ block: 'start' });
}

/** Зупиняє тренування (під час виходу з теми). */
export function stopPractice() {
  stopTimer();
  current = null;
}

export function focusPractice() {
  $('practice-title')?.focus({ preventScroll: true });
}

function answerText(item) {
  const { task } = item;
  if (task.type === 'choice') return task.options[task.correct];
  return task.fields.map(f => `${f.label} = ${fmtNumber(f.answer)}${task.unit || ''}`).join(', ');
}

function finishTask(i, ok, { gaveUp = false } = {}) {
  const item = current.tasks[i];
  item.done = true;
  item.ok = ok;
  recordTaskResult(current.topicId, item.task.id, ok);

  const card = $(`task-${i}`);
  card.classList.add(ok ? 'is-correct' : 'is-wrong');
  card.querySelectorAll('button, input').forEach(el => { el.disabled = true; });

  const fb = $(`task-${i}-fb`);
  const verdict = ok
    ? '<strong>✅ Правильно!</strong>'
    : `<strong>${gaveUp ? '📖 Розв’язок.' : '❌ Неправильно.'}</strong> Відповідь: ${answerText(item)}.`;
  fb.innerHTML = `${verdict}<div class="task-solution">${item.task.solution}</div>`;
  fb.classList.remove('hidden');
  renderMath(fb);
  fb.focus({ preventScroll: true });

  if (current.tasks.every(t => t.done)) finishSet();
}

function finishSet() {
  current.finished = true;
  const score = current.tasks.filter(t => t.ok).length;
  const total = current.tasks.length;
  recordPracticeSet(current.topicId, { score, total, seconds: current.seconds, date: Date.now() });
  const summary = $('practice-summary');
  summary.innerHTML = `
    <p class="practice-score">Результат: <strong>${score} з ${total}</strong> · Час: <strong>${fmtDuration(current.seconds)}</strong></p>
    <button class="btn btn-primary" data-action="practice-new">Ще ${SET_SIZE} завдань</button>
  `;
  summary.classList.remove('hidden');
}

export function answerChoice(i, pos) {
  const item = current?.tasks[i];
  if (!item || item.done) return;
  const correctPos = item.perm.indexOf(item.task.correct);
  const buttons = $(`task-${i}`).querySelectorAll('.quiz-opt');
  buttons[correctPos].classList.add('correct');
  if (pos !== correctPos) buttons[pos].classList.add('wrong');
  finishTask(i, pos === correctPos);
}

export function checkInput(i) {
  const item = current?.tasks[i];
  if (!item || item.done) return;
  const inputs = item.task.fields.map((_, fi) => $(`task-${i}-f${fi}`));
  const values = inputs.map(el => parseAnswer(el.value));
  const fb = $(`task-${i}-fb`);
  const emptyOrBad = values.findIndex(Number.isNaN);
  if (emptyOrBad >= 0) {
    // Порожнє або нечислове поле не рахуємо як помилку: просимо виправити.
    fb.innerHTML = 'Введи число в кожне поле (можна дріб: <code>1/2</code> або <code>0,5</code>).';
    fb.classList.remove('hidden');
    inputs[emptyOrBad].focus();
    return;
  }
  const ok = item.task.fields.every((f, fi) => Math.abs(values[fi] - f.answer) < 1e-9);
  inputs.forEach((el, fi) => el.classList.add(Math.abs(values[fi] - item.task.fields[fi].answer) < 1e-9 ? 'correct' : 'wrong'));
  finishTask(i, ok);
}

export function giveUp(i) {
  const item = current?.tasks[i];
  if (!item || item.done) return;
  if (item.task.type === 'choice') {
    const buttons = $(`task-${i}`).querySelectorAll('.quiz-opt');
    buttons[item.perm.indexOf(item.task.correct)].classList.add('correct');
  }
  finishTask(i, false, { gaveUp: true });
}

// Enter у полі відповіді — перевірити завдання
document.addEventListener('keydown', e => {
  if (e.key === 'Enter' && e.target.classList?.contains('task-input')) {
    e.preventDefault();
    checkInput(Number(e.target.dataset.i));
  }
});
