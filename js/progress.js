// Сторінка «Мій прогрес» (#progress): зараховані теми, самостійність у тренуваннях, слабкі місця, час.
// Написана так, щоб дитина могла показати її батькам чи репетитору: короткі підсумки вгорі,
// подробиці нижче, пояснення термінів — у розгортці «Як читати цю сторінку».
import { TOPICS, GRADES, GRADE_COLORS } from './data/index.js';
import { TASK_BANKS, loadBank } from './data/tasks/index.js';
import { state, isLearned, getPracticeStats, taskOutcome, practiceTotals, isCardKnown } from './storage.js';
import { backupSectionHtml } from './backup.js';
import { fmtDate, fmtLongDuration, plural } from './format.js';
import { renderMath } from './renderers.js';

const $ = id => document.getElementById(id);
const MASTERY = 0.8; // той самий поріг, що й у practice.js

let banks = null; // { [topicId]: [завдання] } — завантажуються один раз, коли вперше відкрито сторінку

async function loadBanks() {
  if (banks) return banks;
  const entries = await Promise.all(Object.keys(TASK_BANKS).map(async id => {
    try {
      return [id, await loadBank(id)];
    } catch {
      return [id, null]; // немає з'єднання: покажемо те, що відомо з прогресу
    }
  }));
  const loaded = Object.fromEntries(entries);
  if (Object.values(loaded).every(Boolean)) banks = loaded;
  return loaded;
}

function cardIds() {
  return TOPICS.flatMap(t => t.flashcards.map((_, i) => `${t.id}_fc_${i}`));
}

/** Збирає всі показники сторінки з прогресу й баз завдань. */
function collect(loadedBanks) {
  const learned = TOPICS.filter(t => isLearned(t.id));
  const perfect = TOPICS.filter(t => state.quizScores[t.id] === t.quiz.length);

  const practice = Object.keys(TASK_BANKS).map(id => {
    const topic = TOPICS.find(t => t.id === id);
    const stats = getPracticeStats(id);
    const bank = loadedBanks[id];
    const ids = bank ? bank.map(t => t.id) : Object.keys(stats.seen);
    const count = o => ids.filter(tid => taskOutcome(stats, tid) === o).length;
    const totals = practiceTotals(stats);
    const lastSet = stats.sets[stats.sets.length - 1];
    return {
      topic,
      total: ids.length,
      known: !!bank,
      solo: count('solo'), retry: count('retry'), helped: count('helped'), unsolved: count('unsolved'),
      tried: ids.filter(tid => taskOutcome(stats, tid)).length,
      sets: totals.sets, seconds: totals.seconds,
      lastDate: lastSet?.date || 0
    };
  }).filter(p => p.topic);

  const tasksTotal = practice.reduce((n, p) => n + p.total, 0);
  const tasksSolo = practice.reduce((n, p) => n + p.solo, 0);
  const tasksTried = practice.reduce((n, p) => n + p.tried, 0);
  const seconds = practice.reduce((n, p) => n + p.seconds, 0);
  const sets = practice.reduce((n, p) => n + p.sets, 0);

  const allCards = cardIds();
  const cardsKnown = allCards.filter(isCardKnown).length;
  const cardsLearning = allCards.filter(id => state.fcKnown[id] === false).length;

  // Слабкі місця: що конкретно варто повторити, з посиланням туди, де це зробити.
  const weak = [];
  practice
    .filter(p => p.unsolved + p.helped > 0)
    .sort((a, b) => (b.unsolved + b.helped) - (a.unsolved + a.helped))
    .forEach(p => {
      const parts = [];
      if (p.unsolved) parts.push(`${p.unsolved} ${plural(p.unsolved, ['завдання', 'завдання', 'завдань'])} не розв’язано`);
      if (p.helped) parts.push(`${p.helped} — з підказкою`);
      weak.push({
        grade: p.topic.grade,
        title: p.topic.title,
        detail: `Тренування: ${parts.join(', ')}.`,
        link: `<a class="btn btn-outline btn-small" href="#${p.topic.id}-practice">Тренувати</a>`
      });
    });
  TOPICS
    .filter(t => state.quizScores[t.id] !== undefined && state.quizScores[t.id] < t.quiz.length)
    .forEach(t => weak.push({
      grade: t.grade,
      title: t.title,
      detail: `Міні-тест: найкращий результат ${state.quizScores[t.id]} з ${t.quiz.length}.`,
      link: `<a class="btn btn-outline btn-small" href="#${t.id}">Повторити тему</a>`
    }));
  if (cardsLearning) {
    weak.push({
      title: 'Картки з формулами',
      detail: `${cardsLearning} ${plural(cardsLearning, ['картка позначена', 'картки позначені', 'карток позначено'])} «Ще вчу».`,
      link: '<button class="btn btn-outline btn-small" data-action="cards-review">Повторити картки</button>'
    });
  }

  return { learned, perfect, practice, tasksTotal, tasksSolo, tasksTried, seconds, sets, allCards, cardsKnown, weak };
}

function tile(value, label, note = '') {
  return `<div class="stat-tile"><div class="stat-value">${value}</div><div class="stat-label">${label}</div>${note ? `<div class="stat-note">${note}</div>` : ''}</div>`;
}

function pct(a, b) {
  return b ? Math.round((a / b) * 100) : 0;
}

function practiceRow(p) {
  const need = Math.ceil(p.total * MASTERY);
  const credited = isLearned(p.topic.id);
  const status = !p.tried
    ? 'Ще не почато'
    : `Самостійно ${p.solo} з ${p.total} (${pct(p.solo, p.total)}%)${credited ? ' · ✅ тему зараховано' : p.solo >= need ? ' · поріг 80% досягнуто' : ` · для зарахування треба ${need}`}`;
  const gc = GRADE_COLORS[p.topic.grade];
  return `
    <li class="practice-row" style="--accent:${gc.color};">
      <div class="practice-row-head">
        <a href="#${p.topic.id}-practice">${p.topic.title}</a>
        <span class="practice-row-grade">${p.topic.grade} кл</span>
      </div>
      <div class="segbar" role="img" aria-label="Самостійно ${p.solo}, з кількох спроб ${p.retry}, з підказкою ${p.helped}, не розв’язано ${p.unsolved}, не пробував ${p.total - p.tried} із ${p.total}">
        ${['solo', 'retry', 'helped', 'unsolved'].map(k => p[k] ? `<span class="seg seg-${k}" style="width:${(p[k] / p.total) * 100}%"></span>` : '').join('')}
        ${p.total ? `<span class="seg-mark" style="left:${MASTERY * 100}%" aria-hidden="true"></span>` : ''}
      </div>
      <div class="practice-row-meta">${status}</div>
      ${p.sets ? `<div class="practice-row-meta">${p.sets} ${plural(p.sets, ['набір', 'набори', 'наборів'])} · ${fmtLongDuration(p.seconds)}${p.lastDate ? ` · востаннє ${fmtDate(p.lastDate)}` : ''}</div>` : ''}
    </li>`;
}

function topicsByGradeHtml(practice) {
  const practiceById = Object.fromEntries(practice.map(p => [p.topic.id, p]));
  return GRADES.filter(g => TOPICS.some(t => t.grade === g)).map(g => {
    const topics = TOPICS.filter(t => t.grade === g);
    const done = topics.filter(t => isLearned(t.id)).length;
    const gc = GRADE_COLORS[g];
    return `
      <div class="grade-group" style="--accent:${gc.color};--accent-bg:${gc.bg};">
        <h3 class="grade-head"><span>${g} клас</span><span class="grade-count">${done} з ${topics.length}</span></h3>
        <ul class="topic-status-list">
          ${topics.map(t => {
            const score = state.quizScores[t.id];
            const chip = isLearned(t.id)
              ? '<span class="status-chip status-done">✅ Зараховано</span>'
              : score !== undefined
                ? `<span class="status-chip">Тест ${score}/${t.quiz.length}</span>`
                : practiceById[t.id]?.tried
                  ? `<span class="status-chip">Тренування ${practiceById[t.id].solo}/${practiceById[t.id].total}</span>`
                  : '<span class="status-chip status-none">Не почато</span>';
            return `<li><a href="#${t.id}">${t.title}</a>${chip}</li>`;
          }).join('')}
        </ul>
      </div>`;
  }).join('');
}

function legendHtml() {
  return `
    <details class="block legend">
      <summary class="block-title">ℹ️ Як читати цю сторінку (для батьків і репетитора)</summary>
      <dl>
        <dt>Зараховано</dt><dd>Тему позначено вивченою: учень пройшов міні-тест на 100%, сам натиснув «Позначити як вивчену» або зарахував тему після тренування.</dd>
        <dt>Самостійно</dt><dd>Завдання розв’язано правильно з першої спроби, без перегляду розв’язку. Рахується остання спроба кожного завдання.</dd>
        <dt>З кількох спроб</dt><dd>Правильна відповідь після помилки, без розв’язку.</dd>
        <dt>З підказкою</dt><dd>Правильна відповідь після перегляду розв’язку.</dd>
        <dt>Не розв’язано</dt><dd>Набір завершено без правильної відповіді.</dd>
        <dt>Поріг 80%</dt><dd>Коли самостійно розв’язано 80% завдань теми, учень може зарахувати тему.</dd>
        <dt>Час</dt><dd>Лише час на вкладці «Тренування», коли вона відкрита на екрані. Читання теорії й тести не враховано.</dd>
      </dl>
      <p class="practice-sub">Це самоперевірка: учень може повторювати завдання, а прогрес зберігається на його пристрої. Для оцінювання потрібна окрема контрольна.</p>
    </details>`;
}

/** Малює сторінку «Мій прогрес». */
export async function renderProgressPage() {
  const root = $('view-progress');
  if (!root.innerHTML) root.innerHTML = '<p class="practice-sub" style="margin-top:20px;">Рахуємо прогрес…</p>';
  const loaded = await loadBanks();
  const d = collect(loaded);
  const noProgress = !d.learned.length && !d.sets && !Object.keys(state.quizScores).length && !Object.keys(state.fcKnown).length;
  const incomplete = d.practice.some(p => !p.known);

  root.innerHTML = `
    <div class="progress-hero">
      <h1 id="progress-title" tabindex="-1">📈 Мій прогрес</h1>
      <p class="practice-sub">Станом на ${fmtDate(Date.now())}</p>
    </div>

    ${noProgress ? `<div class="empty-state progress-empty">Тут з’явиться твій прогрес. Відкрий будь-яку тему, пройди міні-тест або тренування.
      <div style="margin-top:12px;"><a class="btn btn-primary" href="#">До списку тем</a></div></div>` : ''}

    <div class="stat-tiles">
      ${tile(`${d.learned.length}<small> з ${TOPICS.length}</small>`, 'тем зараховано', `тести на 100%: ${d.perfect.length}`)}
      ${tile(d.tasksTried ? `${pct(d.tasksSolo, d.tasksTotal)}%` : '—', 'завдань розв’язано самостійно', d.tasksTried ? `${d.tasksSolo} з ${d.tasksTotal} у тренуваннях` : `у тренуваннях ${d.tasksTotal} ${plural(d.tasksTotal, ['завдання', 'завдання', 'завдань'])}`)}
      ${tile(d.seconds ? fmtLongDuration(d.seconds) : '—', 'на тренуваннях', d.sets ? `${d.sets} ${plural(d.sets, ['набір', 'набори', 'наборів'])} завдань` : 'ще не було')}
      ${tile(`${d.cardsKnown}<small> з ${d.allCards.length}</small>`, 'карток «Знаю!»')}
    </div>

    ${noProgress ? '' : `
    <section class="block" aria-labelledby="weak-h">
      <h2 class="block-title" id="weak-h">🎯 Що варто підтягнути</h2>
      ${d.weak.length ? `<ul class="weak-list">${d.weak.map(w => `
        <li>
          <div><strong>${w.title}</strong>${w.grade ? ` <span class="practice-row-grade">${w.grade} кл</span>` : ''}<div class="practice-sub">${w.detail}</div></div>
          ${w.link}
        </li>`).join('')}</ul>`
        : '<p>Слабких місць не знайдено: усі розпочаті тести на 100%, а в тренуваннях немає нерозв’язаних завдань чи завдань з підказкою. 🎉</p>'}
    </section>`}

    <section class="block" aria-labelledby="practice-h">
      <h2 class="block-title" id="practice-h">💪 Тренування за темами</h2>
      <ul class="seg-legend" aria-hidden="true">
        <li><span class="seg seg-solo"></span>самостійно</li>
        <li><span class="seg seg-retry"></span>з кількох спроб</li>
        <li><span class="seg seg-helped"></span>з підказкою</li>
        <li><span class="seg seg-unsolved"></span>не розв’язано</li>
        <li><span class="seg-mark-sample"></span>поріг 80%</li>
      </ul>
      <ul class="practice-rows">${d.practice.map(practiceRow).join('')}</ul>
      ${incomplete ? '<p class="practice-sub">Не вдалося завантажити частину завдань, тому показано лише ті, що вже траплялися. Онови сторінку, коли з’явиться з’єднання.</p>' : ''}
    </section>

    <section class="block" aria-labelledby="topics-h">
      <h2 class="block-title" id="topics-h">📚 Теми за класами</h2>
      <div class="grade-groups">${topicsByGradeHtml(d.practice)}</div>
    </section>

    ${backupSectionHtml()}
    ${legendHtml()}
  `;
  renderMath(root);
}

export function focusProgress() {
  $('progress-title')?.focus({ preventScroll: true });
}
