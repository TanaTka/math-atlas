// Перевірка навчального контенту: структура тем і коректність усіх формул KaTeX.
// Запуск: npm run check (потрібен npm install для пакета katex).
import { TOPICS } from '../js/data/index.js';
import { TASK_BANKS } from '../js/data/tasks/index.js';

// KaTeX потрібен для повної перевірки формул. Без нього (до npm install) виконуються
// лише перевірки структури, керувальних символів і LaTeX-команд без слеша.
let katex = null;
try {
  katex = (await import('katex')).default;
} catch {
  console.warn('⚠ Пакет katex не встановлено (npm install) — синтаксис формул KaTeX не перевіряється.\n');
}

const errors = [];
const err = (topicId, path, msg) => errors.push(`[${topicId}] ${path}: ${msg}`);

// Розбиває рядок на формули так само, як auto-render: спершу $$...$$, потім $...$.
function extractMath(str) {
  const out = [];
  let rest = str.replace(/\$\$([\s\S]*?)\$\$/g, (_, tex) => { out.push({ tex, display: true }); return ' '; });
  rest = rest.replace(/\$([^$]*?)\$/g, (_, tex) => { out.push({ tex, display: false }); return ' '; });
  return { out, leftover: rest };
}

function checkString(topicId, path, str) {
  // Керувальні символи з'являються, коли JS «з'їв» одинарний слеш: '\f' у '\frac', '\t' у '\triangle'.
  if (/[\x00-\x08\x0B\x0C\x0E-\x1F]/.test(str)) {
    err(topicId, path, 'керувальний символ у тексті — ймовірно, одинарний «\\» у LaTeX (пишіть «\\\\»)');
  }
  const { out, leftover } = extractMath(str);
  if (leftover.includes('$')) err(topicId, path, 'непарна кількість символів $');
  for (const { tex, display } of out) {
    if (katex) try {
      katex.renderToString(tex, { displayMode: display, throwOnError: true, strict: 'error' });
    } catch (e) {
      err(topicId, path, `KaTeX: ${e.message.split('\n')[0]} → «${tex}»`);
    }
    // LaTeX-команда без слеша: 'frac{', 'sqrt{', 'cdot ' — слід з'їденого слеша.
    const bare = tex.match(/(^|[^\\a-zA-Z])(frac|sqrt|cdot|angle|triangle|alpha|beta|gamma|circ|quad|pm|neq|le|ge)(?![a-zA-Z])/);
    if (bare) err(topicId, path, `схоже на LaTeX-команду без «\\»: «${bare[2]}» у «${tex}»`);
  }
}

function walk(topicId, path, value) {
  if (typeof value === 'string') { if (path !== 'svg' && path !== 'id') checkString(topicId, path, value); return; }
  if (Array.isArray(value)) { value.forEach((v, i) => walk(topicId, `${path}[${i}]`, v)); return; }
  if (value && typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) walk(topicId, path ? `${path}.${k}` : k, v);
  }
}

const REQUIRED = ['id', 'grade', 'subject', 'title', 'shortDesc', 'keywords', 'summary', 'analogy',
  'formulas', 'examples', 'mistakes', 'tips', 'quiz', 'flashcards'];
const ids = new Set();

for (const t of TOPICS) {
  const id = t.id || '(без id)';
  for (const f of REQUIRED) if (t[f] === undefined) err(id, f, 'обов’язкове поле відсутнє');
  if (ids.has(id)) err(id, 'id', 'дубль id');
  ids.add(id);
  (t.quiz || []).forEach((q, i) => {
    if (!Array.isArray(q.options) || q.options.length < 2) err(id, `quiz[${i}]`, 'менше двох варіантів');
    else if (!Number.isInteger(q.correct) || q.correct < 0 || q.correct >= q.options.length) {
      err(id, `quiz[${i}].correct`, `індекс ${q.correct} поза межами варіантів`);
    }
  });
  walk(id, '', t);
}
for (const t of TOPICS) {
  for (const rid of [...(t.related?.prev || []), ...(t.related?.next || [])]) {
    if (!ids.has(rid)) err(t.id, 'related', `посилання на неіснуючу тему «${rid}»`);
  }
}

for (const t of TOPICS) {
  if (t.id.endsWith('-practice')) err(t.id, 'id', 'id теми не може закінчуватися на «-practice» (це адреса вкладки тренування)');
}

// ---------- Бази завдань для тренування ----------
let taskCount = 0;
for (const [topicId, load] of Object.entries(TASK_BANKS)) {
  const where = `tasks/${topicId}`;
  if (!ids.has(topicId)) err(where, 'TASK_BANKS', 'база для неіснуючої теми');
  const bank = (await load()).default;
  if (!Array.isArray(bank) || bank.length < 5) { err(where, '', 'у базі має бути щонайменше 5 завдань'); continue; }
  const taskIds = new Set();
  for (const task of bank) {
    const tid = `${where}#${task.id}`;
    taskCount++;
    if (!task.id || taskIds.has(task.id)) err(tid, 'id', 'відсутній або дубль id');
    taskIds.add(task.id);
    if (![1, 2, 3].includes(task.level)) err(tid, 'level', 'має бути 1, 2 або 3');
    if (typeof task.q !== 'string' || typeof task.solution !== 'string') err(tid, 'q/solution', 'обов’язкові поля');
    if (task.type === 'choice') {
      if (!Array.isArray(task.options) || task.options.length < 2) err(tid, 'options', 'менше двох варіантів');
      else if (!Number.isInteger(task.correct) || task.correct < 0 || task.correct >= task.options.length) err(tid, 'correct', 'індекс поза межами');
    } else if (task.type === 'input') {
      if (!Array.isArray(task.fields) || !task.fields.length) err(tid, 'fields', 'немає полів відповіді');
      else task.fields.forEach((f, i) => {
        if (!f.label || !Number.isFinite(f.answer)) err(tid, `fields[${i}]`, 'потрібні label і числова answer');
      });
    } else {
      err(tid, 'type', `невідомий тип «${task.type}» (choice або input)`);
    }
    walk(tid, '', { q: task.q, solution: task.solution, options: task.options });
  }
  for (const level of [1, 2, 3]) {
    if (!bank.some(x => x.level === level)) err(where, 'level', `немає жодного завдання рівня ${level}`);
  }
}

if (errors.length) {
  console.error(errors.join('\n'));
  console.error(`\n✗ Помилок: ${errors.length} (тем: ${TOPICS.length})`);
  process.exit(1);
}
console.log(katex
  ? `✓ Контент коректний: ${TOPICS.length} тем, ${taskCount} завдань для тренування, усі формули KaTeX рендеряться.`
  : `✓ Базові перевірки пройдено: ${TOPICS.length} тем, ${taskCount} завдань для тренування. Повна перевірка KaTeX — після npm install.`);
