// Рендеринг: сітка тем, сторінка теми (7 блоків), зв'язки, SVG, міні-тест, KaTeX.
import { TOPICS, GRADES, GRADE_COLORS, getTopic } from './data/index.js';
import { state, isLearned, recordQuizScore } from './storage.js';
import { hasPractice } from './data/tasks/index.js';

const $ = id => document.getElementById(id);

/** Рендерить формули KaTeX усередині елемента. Якщо KaTeX не завантажився, текст лишається як є. */
export function renderMath(root = document.body) {
  if (typeof window.renderMathInElement !== 'function') return;
  window.renderMathInElement(root, {
    delimiters: [
      { left: '$$', right: '$$', display: true },
      { left: '$', right: '$', display: false }
    ],
    throwOnError: false
  });
}

export function updateStats() {
  const learnedCount = TOPICS.filter(t => isLearned(t.id)).length;
  const perfectCount = TOPICS.filter(t => state.quizScores[t.id] === t.quiz.length).length;
  $('stat-learned').textContent = learnedCount;
  $('stat-perfect').textContent = perfectCount;
  $('stat-total').textContent = TOPICS.length;
  $('stat-total-quiz').textContent = TOPICS.length;
  const pct = TOPICS.length ? Math.round((learnedCount / TOPICS.length) * 100) : 0;
  $('progress-fill').style.width = pct + '%';
}

function matchesFilter(t, filter) {
  if (filter === 'learned') return isLearned(t.id);
  if (filter === 'nmt') return !!t.inNmtSheet;
  if (GRADES.map(String).includes(filter)) return String(t.grade) === filter;
  return true;
}

function matchesQuery(t, q) {
  if (!q) return true;
  return t.title.toLowerCase().includes(q)
    || t.shortDesc.toLowerCase().includes(q)
    || t.subject.toLowerCase().includes(q)
    || t.keywords.some(k => k.toLowerCase().includes(q));
}

export function renderTopicsGrid(filter, query) {
  const q = query.trim().toLowerCase();
  const grid = $('topics-grid');
  const filtered = TOPICS.filter(t => matchesFilter(t, filter) && matchesQuery(t, q));

  updateStats();

  if (!filtered.length) {
    grid.innerHTML = `<div class="empty-state" style="grid-column:1/-1;">Нічого не знайдено. Спробуй змінити пошуковий запит або фільтр.</div>`;
    return;
  }

  grid.innerHTML = filtered.map(t => {
    const gc = GRADE_COLORS[t.grade];
    const score = state.quizScores[t.id];
    return `
      <article class="topic-card" style="--accent:${gc.color};--accent-bg:${gc.bg};">
        <div>
          <div class="card-badges">
            <span class="badge badge-grade">${t.grade} клас</span>
            <span class="badge badge-subj">${t.subject}</span>
            ${t.inNmtSheet ? '<span class="badge badge-nmt">📘 НМТ</span>' : '<span class="badge badge-memo">🧠 Напам’ять</span>'}
            ${isLearned(t.id) ? '<span class="badge badge-done">✅ Вивчено</span>' : ''}
          </div>
          <h3 style="margin-top:10px;"><a class="topic-link" href="#${t.id}">${t.title}</a></h3>
          <p>${t.shortDesc}</p>
        </div>
        <div class="card-footer">
          <span>${score !== undefined ? `Тест: ${score}/${t.quiz.length}` : `${t.quiz.length} ${questionsWord(t.quiz.length)}`}</span>
          <span aria-hidden="true">Відкрити →</span>
        </div>
      </article>
    `;
  }).join('');

  renderMath(grid);
}

/** Українське узгодження: 1 питання, 2–4 питання, 5+ питань. */
function questionsWord(n) {
  const mod10 = n % 10, mod100 = n % 100;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return 'питання';
  if (mod10 === 1 && mod100 !== 11) return 'питання';
  return 'питань';
}

function relatedButtons(ids, direction) {
  return (ids || []).map(id => {
    const rt = getTopic(id);
    if (!rt) return '';
    const label = direction === 'prev'
      ? `← ${rt.title} (${rt.grade} кл)`
      : `${rt.title} (${rt.grade} кл) →`;
    return `<a class="related-btn" href="#${rt.id}">${label}</a>`;
  }).join('');
}

export function learnedButtonHtml(learned) {
  return {
    className: 'btn ' + (learned ? 'btn-success' : 'btn-primary'),
    text: learned ? '✅ Тему вивчено' : 'Позначити як вивчену'
  };
}

// Відповіді поточного тесту: { topicId, answers: { [questionIndex]: boolean } }
let currentQuiz = { topicId: null, answers: {} };

export function renderTopicDetail(id) {
  const t = getTopic(id);
  if (!t) return false;
  const gc = GRADE_COLORS[t.grade];
  const learnedBtn = learnedButtonHtml(isLearned(t.id));
  const prevLinks = relatedButtons(t.related?.prev, 'prev');
  const nextLinks = relatedButtons(t.related?.next, 'next');
  const n = t.quiz.length;

  const detail = $('view-detail');
  detail.innerHTML = `
    <button class="back-btn" data-action="home">← До списку тем</button>

    <div class="detail-hero" style="--accent:${gc.color};--accent-bg:${gc.bg};">
      <div class="card-badges">
        <span class="badge badge-grade">${t.grade} клас</span>
        <span class="badge badge-subj">${t.subject}</span>
        ${t.inNmtSheet ? '<span class="badge badge-nmt">📘 Є в довіднику НМТ</span>' : '<span class="badge badge-memo">🧠 Вчити напам’ять</span>'}
      </div>
      <h1 id="topic-title" tabindex="-1">${t.title}</h1>
      <p style="color:var(--text-muted);font-size:1rem;">${t.shortDesc}</p>
      <div class="detail-actions">
        <button id="btn-mark-learned" class="${learnedBtn.className}" data-action="toggle-learned" data-id="${t.id}">${learnedBtn.text}</button>
        <button class="btn btn-outline" data-action="practice-cards" data-grade="${t.grade}">🃏 Тренувати картки ${t.grade} класу</button>
      </div>
    </div>

    ${hasPractice(t.id) ? `
    <nav class="topic-tabs" aria-label="Розділи теми">
      <a class="topic-tab" id="tab-theory" href="#${t.id}">📖 Теорія і тест</a>
      <a class="topic-tab" id="tab-practice" href="#${t.id}-practice">💪 Тренування</a>
    </nav>` : ''}

    <div id="topic-theory">
    <div class="block keywords-box">
      <div class="block-title">🏷️ 1. Ключові слова та позначення</div>
      <div class="keywords-list">
        ${t.keywords.map(k => `<span class="kw-chip">${k}</span>`).join('')}
      </div>
    </div>

    <div class="block">
      <div class="block-title">💡 2. Коротко</div>
      <p>${t.summary}</p>
      <div class="analogy-box"><strong>Уяви це так:</strong> ${t.analogy}</div>
    </div>

    <div class="block">
      <div class="block-title">📐 3. Структура й формули</div>
      ${t.formulas.map(f => `<div class="formula-item">${f}</div>`).join('')}
      ${t.svg ? `<div class="svg-wrap">${t.svg}</div>` : ''}
    </div>

    <div class="block">
      <div class="block-title">✍️ 4. Приклади з розв’язанням</div>
      ${t.examples.map((ex, i) => `
        <div class="example-card">
          <div class="example-task">Приклад ${i + 1}: ${ex.task}</div>
          <div>${ex.solution}</div>
        </div>
      `).join('')}
    </div>

    <div class="block">
      <div class="block-title">⚠️ 5. Типові помилки</div>
      ${t.mistakes.map(m => `
        <div class="mistake-row">
          <div class="mistake-wrong"><strong>❌ Неправильно:</strong><br>${m.wrong}</div>
          <div class="mistake-right"><strong>✅ Правильно:</strong><br>${m.right}</div>
        </div>
      `).join('')}
    </div>

    <div class="block">
      <div class="block-title">🧠 6. Щоб запам’ятати</div>
      <ul class="tips-list">
        ${t.tips.map(tip => `<li>${tip}</li>`).join('')}
      </ul>
    </div>

    ${(prevLinks || nextLinks) ? `
    <div class="block">
      <div class="block-title">🗺️ Зв’язки між темами</div>
      ${prevLinks ? `<div style="margin-bottom:10px;"><strong style="font-size:0.9rem;color:var(--text-muted);">Що повторити перед цією темою:</strong><div class="related-links">${prevLinks}</div></div>` : ''}
      ${nextLinks ? `<div><strong style="font-size:0.9rem;color:var(--text-muted);">Де знадобиться далі:</strong><div class="related-links">${nextLinks}</div></div>` : ''}
    </div>` : ''}

    <div class="block">
      <div class="block-title">🎯 7. Інтерактивний міні-тест (${n} ${questionsWord(n)})</div>
      <div class="quiz-grid" id="quiz-grid">
        ${t.quiz.map((qItem, qi) => `
          <div class="quiz-card" id="qcard-${qi}">
            <div class="quiz-q">${qi + 1}. ${qItem.q}</div>
            <div class="quiz-opts">
              ${qItem.options.map((opt, oi) => `
                <button class="quiz-opt" data-action="answer" data-id="${t.id}" data-q="${qi}" data-o="${oi}">${opt}</button>
              `).join('')}
            </div>
            <div class="quiz-expl hidden" id="qexpl-${qi}" tabindex="-1"></div>
          </div>
        `).join('')}
      </div>
    </div>
    </div>
    <div id="topic-practice" class="hidden"></div>
  `;

  currentQuiz = { topicId: t.id, answers: {} };
  renderMath(detail);
  return true;
}

export function answerQuiz(topicId, qi, oi) {
  const t = getTopic(topicId);
  if (!t || currentQuiz.topicId !== topicId) return;
  const qItem = t.quiz[qi];
  const card = $('qcard-' + qi);
  const buttons = card.querySelectorAll('.quiz-opt');
  if (buttons[0].disabled) return;

  const isCorrect = oi === qItem.correct;
  buttons.forEach((btn, idx) => {
    btn.disabled = true;
    if (idx === qItem.correct) btn.classList.add('correct');
    else if (idx === oi) btn.classList.add('wrong');
  });

  const expl = $('qexpl-' + qi);
  expl.innerHTML = (isCorrect ? '<strong>✅ Правильно!</strong> ' : '<strong>❌ Не зовсім.</strong> ') + qItem.explanation;
  expl.classList.remove('hidden');
  renderMath(expl);
  // Натиснута кнопка стає disabled і втрачає фокус: переводимо його на пояснення,
  // щоб наступний Tab вів до наступного питання, а не на початок сторінки.
  expl.focus({ preventScroll: true });

  currentQuiz.answers[qi] = isCorrect;
  if (Object.keys(currentQuiz.answers).length === t.quiz.length) {
    const score = Object.values(currentQuiz.answers).filter(Boolean).length;
    recordQuizScore(topicId, score, t.quiz.length);
    // У прототипі кнопка лишалася «Позначити як вивчену», хоча тема вже ставала вивченою.
    const btn = $('btn-mark-learned');
    if (btn) {
      const { className, text } = learnedButtonHtml(isLearned(topicId));
      btn.className = className;
      btn.textContent = text;
    }
    updateStats();
  }
}
