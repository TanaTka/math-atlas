// Вкладка «Тренування»: 5 випадкових завдань із бази теми, перевірка відповідей, таймер,
// облік самостійності та пропозиція зарахувати тему.
//
// Результат кожного завдання (див. storage.recordTaskResult):
//   solo     — правильно з першої спроби, без розв'язку («самостійно»);
//   retry    — правильно після помилки, без розв'язку;
//   helped   — правильно після перегляду розв'язку;
//   unsolved — набір завершено без правильної відповіді.
// Тему пропонуємо зарахувати, коли за останньою спробою «самостійно» розв'язано ≥ 80% завдань бази.
import { hasPractice, loadBank } from './data/tasks/index.js';
import {
  getPracticeStats, recordTaskResult, recordPracticeSet, taskOutcome,
  getPref, setPref, isLearned, setLearned
} from './storage.js';
import { renderMath, updateStats, learnedButtonHtml } from './renderers.js';

const $ = id => document.getElementById(id);
const SET_SIZE = 5;
const LEVEL_PLAN = [1, 1, 2, 2, 3];   // бажаний розподіл складності в наборі
const MASTERY = 0.8;                  // частка завдань бази, розв'язаних самостійно, для зарахування теми
const LEVEL_NAMES = { 1: 'Легке', 2: 'Середнє', 3: 'Складне' };
const OUTCOMES = {
  solo:     { label: 'Самостійно', icon: '✅' },
  retry:    { label: 'З кількох спроб', icon: '🔁' },
  helped:   { label: 'З підказкою', icon: '💡' },
  unsolved: { label: 'Не розв’язано', icon: '❌' }
};
// Порядок вибору завдань: спершу нові, потім нерозв'язані, з підказкою, з кількох спроб, і лише потім самостійні.
const PICK_RANK = { undefined: 0, unsolved: 1, helped: 2, retry: 3, solo: 4 };

// Поточний набір: { topicId, bank, tasks: [item], seconds, finished }
// item: { task, perm, attempts, helped, done, outcome }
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
const same = (a, b) => Math.abs(a - b) < 1e-9;

function fmtTime(sec) {
  const m = Math.floor(sec / 60), s = sec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function fmtDuration(sec) {
  const m = Math.floor(sec / 60), s = sec % 60;
  return m ? `${m} хв ${s} с` : `${s} с`;
}

function pickTasks(bank, stats) {
  const rank = t => PICK_RANK[taskOutcome(stats, t.id)] ?? 0;
  const pool = shuffle(bank).sort((a, b) => rank(a) - rank(b)); // sort стабільний: усередині групи порядок випадковий
  const chosen = [];
  for (const level of LEVEL_PLAN) {
    const i = pool.findIndex(t => t.level === level);
    if (i >= 0) chosen.push(pool.splice(i, 1)[0]);
  }
  while (chosen.length < SET_SIZE && pool.length) chosen.push(pool.shift());
  return chosen.sort((a, b) => a.level - b.level);
}

/** Скільки завдань бази розв'язано самостійно за останньою спробою, і скільки треба для зарахування. */
function mastery(topicId, bank) {
  const stats = getPracticeStats(topicId);
  const solo = bank.filter(t => taskOutcome(stats, t.id) === 'solo').length;
  const need = Math.ceil(bank.length * MASTERY);
  return { solo, total: bank.length, need, reached: solo >= need, pct: Math.round((solo / bank.length) * 100) };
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
    <article class="task-card" id="task-${i}" data-task-id="${task.id}">
      <div class="task-meta">
        <span>Завдання ${i + 1}</span>
        <span class="badge level-${task.level}">${LEVEL_NAMES[task.level]}</span>
      </div>
      <div class="task-q">${task.q}</div>
      ${body}
      <div class="task-actions">
        ${task.type === 'input' ? `<button class="btn btn-primary" data-action="task-check" data-i="${i}">Перевірити</button>` : ''}
        <button class="btn btn-outline" id="task-${i}-help" data-action="task-giveup" data-i="${i}">💡 Показати розв’язок</button>
      </div>
      <div class="task-feedback hidden" id="task-${i}-fb" tabindex="-1" aria-live="polite"></div>
      <div class="task-solution hidden" id="task-${i}-sol"></div>
    </article>`;
}

function masteryHtml(m, topicId) {
  const learned = isLearned(topicId);
  const action = learned
    ? '<span class="mastery-done">✅ Тему зараховано</span>'
    : m.reached
      ? '<button class="btn btn-success" data-action="practice-credit">✅ Зарахувати тему</button>'
      : '';
  return `
    <div class="mastery">
      <div class="mastery-text">
        Самостійно розв’язано <strong>${m.solo} з ${m.total}</strong> завдань бази (${m.pct}%).
        ${m.reached ? 'Поріг 80% досягнуто!' : `Для зарахування теми потрібно ${m.need} (80%).`}
      </div>
      <div class="progress-bar-wrap" role="progressbar" aria-valuemin="0" aria-valuemax="${m.total}" aria-valuenow="${m.solo}" aria-label="Самостійно розв’язані завдання">
        <div class="progress-bar-fill" style="width:${Math.min(100, m.pct)}%"></div>
      </div>
      ${action}
    </div>`;
}

function renderSet() {
  const root = $('topic-practice');
  const m = mastery(current.topicId, current.bank);
  root.innerHTML = `
    <div class="practice-head">
      <div>
        <h2 id="practice-title" tabindex="-1">Тренування: ${current.tasks.length} завдань</h2>
        <p class="practice-sub">У базі ${current.bank.length} завдань, щоразу випадає новий набір. Можна помилятися й пробувати знову.</p>
      </div>
      <div class="timer-box">
        <span id="timer-value" class="timer" role="timer" aria-label="Витрачений час">${fmtTime(current.seconds)}</span>
        <button id="timer-toggle" class="btn btn-outline" data-action="timer-toggle"></button>
      </div>
    </div>
    <div id="mastery-box">${masteryHtml(m, current.topicId)}</div>
    <div class="practice-list">${current.tasks.map(taskHtml).join('')}</div>
    <div class="practice-finish" id="practice-finish">
      <button class="btn btn-outline" data-action="practice-finish">Завершити набір</button>
      <span class="practice-sub">Завдання без правильної відповіді будуть позначені як нерозв’язані.</span>
    </div>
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
    attempts: 0,     // кількість неправильних спроб
    helped: false,   // чи переглядав розв'язок
    done: false,
    outcome: null
  }));
  current = { topicId, bank, tasks, seconds: 0, finished: false };
  renderSet();
  startTimer();
}

export function newPracticeSet() {
  if (!current) return;
  newSet(current.topicId, current.bank);
  $('practice-title')?.focus({ preventScroll: true });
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

function answerText(task) {
  if (task.type === 'choice') return task.options[task.correct];
  return task.fields.map(f => `${f.label} = ${fmtNumber(f.answer)}${task.unit || ''}`).join(', ');
}

function showFeedback(i, html) {
  const fb = $(`task-${i}-fb`);
  fb.innerHTML = html;
  fb.classList.remove('hidden');
  renderMath(fb);
  return fb;
}

function showSolution(i) {
  const sol = $(`task-${i}-sol`);
  if (!sol.classList.contains('hidden')) return;
  sol.innerHTML = `<strong>Розв’язок:</strong> ${current.tasks[i].task.solution}`;
  sol.classList.remove('hidden');
  renderMath(sol);
}

/** Завдання розв'язано правильно: визначаємо результат і блокуємо картку. */
function completeTask(i) {
  const item = current.tasks[i];
  item.done = true;
  item.outcome = item.helped ? 'helped' : item.attempts > 0 ? 'retry' : 'solo';
  recordTaskResult(current.topicId, item.task.id, item.outcome);

  const card = $(`task-${i}`);
  card.classList.remove('is-wrong');
  card.classList.add(item.outcome === 'solo' ? 'is-correct' : 'is-assisted');
  card.querySelectorAll('button, input').forEach(el => { el.disabled = true; });

  const note = {
    solo: '<strong>✅ Правильно, самостійно!</strong>',
    retry: `<strong>✅ Правильно</strong> — з ${item.attempts + 1}-ї спроби.`,
    helped: '<strong>✅ Правильно</strong> — з підказкою. Спробуй наступного разу без розв’язку.'
  }[item.outcome];
  showFeedback(i, note).focus({ preventScroll: true });
  showSolution(i);

  $('mastery-box').innerHTML = masteryHtml(mastery(current.topicId, current.bank), current.topicId);
  if (current.tasks.every(t => t.done)) finishSet();
}

function wrongAttempt(i, extra = '') {
  const item = current.tasks[i];
  item.attempts++;
  $(`task-${i}`).classList.add('is-wrong');
  showFeedback(i, `<strong>❌ Неправильно.</strong> ${extra}Спробуй ще раз${item.helped ? '' : ' або подивись розв’язок'}.`);
}

export function answerChoice(i, pos) {
  const item = current?.tasks[i];
  if (!item || item.done || current.finished) return;
  const buttons = $(`task-${i}`).querySelectorAll('.quiz-opt');
  const correctPos = item.perm.indexOf(item.task.correct);
  if (pos === correctPos) {
    buttons[pos].classList.add('correct');
    completeTask(i);
  } else {
    // Неправильний варіант вимикаємо, решту лишаємо для наступної спроби.
    buttons[pos].classList.add('wrong');
    buttons[pos].disabled = true;
    wrongAttempt(i);
    buttons[[...buttons].findIndex(b => !b.disabled)]?.focus();
  }
}

export function checkInput(i) {
  const item = current?.tasks[i];
  if (!item || item.done || current.finished) return;
  const inputs = item.task.fields.map((_, fi) => $(`task-${i}-f${fi}`));
  const values = inputs.map(el => parseAnswer(el.value));
  const bad = values.findIndex(Number.isNaN);
  if (bad >= 0) {
    // Порожнє або нечислове поле не рахуємо як спробу: просимо виправити.
    showFeedback(i, 'Введи число в кожне поле (можна дріб: <code>1/2</code> або <code>0,5</code>).');
    inputs[bad].focus();
    return;
  }
  const okEach = item.task.fields.map((f, fi) => same(values[fi], f.answer));
  inputs.forEach((el, fi) => {
    el.classList.toggle('correct', okEach[fi]);
    el.classList.toggle('wrong', !okEach[fi]);
  });
  if (okEach.every(Boolean)) {
    completeTask(i);
  } else {
    const hint = okEach.length > 1 && okEach.some(Boolean) ? 'Частина відповіді правильна. ' : '';
    wrongAttempt(i, hint);
    inputs[okEach.indexOf(false)].select();
  }
}

/** Показує розв'язок, але не закриває завдання: відповідь можна ввести далі (результат — «з підказкою»). */
export function giveUp(i) {
  const item = current?.tasks[i];
  if (!item || item.done || current.finished) return;
  item.helped = true;
  showSolution(i);
  $(`task-${i}-help`).disabled = true;
  showFeedback(i, '💡 Розв’язок відкрито. Розберися в ньому й дай відповідь сам — завдання зарахується як розв’язане з підказкою.');
  const first = $(`task-${i}`).querySelector('.task-input:not(:disabled), .quiz-opt:not(:disabled)');
  first?.focus({ preventScroll: true });
}

/** Завершити набір достроково: завдання без правильної відповіді стають нерозв'язаними. */
export function finishSetEarly() {
  if (!current || current.finished) return;
  current.tasks.forEach((item, i) => {
    if (item.done) return;
    item.done = true;
    item.outcome = 'unsolved';
    recordTaskResult(current.topicId, item.task.id, 'unsolved');
    const card = $(`task-${i}`);
    card.classList.add('is-wrong');
    card.querySelectorAll('button, input').forEach(el => { el.disabled = true; });
    showFeedback(i, `<strong>❌ Не розв’язано.</strong> Відповідь: ${answerText(item.task)}.`);
    showSolution(i);
  });
  finishSet();
}

function finishSet() {
  current.finished = true;
  const count = o => current.tasks.filter(t => t.outcome === o).length;
  const result = {
    solo: count('solo'), retry: count('retry'), helped: count('helped'), unsolved: count('unsolved'),
    total: current.tasks.length, seconds: current.seconds, date: Date.now()
  };
  recordPracticeSet(current.topicId, result);

  const m = mastery(current.topicId, current.bank);
  $('mastery-box').innerHTML = masteryHtml(m, current.topicId);
  $('practice-finish').classList.add('hidden');

  const summary = $('practice-summary');
  summary.innerHTML = `
    <div>
      <p class="practice-score">Набір завершено за <strong>${fmtDuration(current.seconds)}</strong></p>
      <ul class="outcome-list">
        ${Object.entries(OUTCOMES).map(([key, o]) =>
          `<li class="outcome-${key}">${o.icon} ${o.label}: <strong>${result[key]}</strong></li>`).join('')}
      </ul>
      ${masteryHtml(m, current.topicId)}
    </div>
    <button class="btn btn-primary" data-action="practice-new">Ще ${SET_SIZE} завдань</button>
  `;
  summary.classList.remove('hidden');
  renderMath(summary);
  summary.focus({ preventScroll: true });
  summary.scrollIntoView({ block: 'nearest' });
}

/** Учень погоджується зарахувати тему (поріг 80% досягнуто). */
export function creditTopic() {
  if (!current) return;
  const m = mastery(current.topicId, current.bank);
  if (!m.reached) return;
  setLearned(current.topicId, true);
  const btn = $('btn-mark-learned');
  if (btn) {
    const { className, text } = learnedButtonHtml(true);
    btn.className = className;
    btn.textContent = text;
  }
  updateStats();
  // Оновлюємо всі блоки з прогресом (угорі й у підсумку).
  document.querySelectorAll('#topic-practice .mastery').forEach(el => {
    el.outerHTML = masteryHtml(m, current.topicId);
  });
}

// Enter у полі відповіді — перевірити завдання
document.addEventListener('keydown', e => {
  if (e.key === 'Enter' && e.target.classList?.contains('task-input')) {
    e.preventDefault();
    checkInput(Number(e.target.dataset.i));
  }
});
