// Картки з формулами (3D-флешкартки): список карток, фільтри, перемішування, оцінка «Ще вчу» / «Знаю!».
import { TOPICS, GRADES, GRADE_COLORS } from './data/index.js';
import { state, isCardKnown, setCardKnown } from './storage.js';
import { renderMath } from './renderers.js';

const $ = id => document.getElementById(id);

let currentFilter = 'all';
let list = [];
let idx = 0;

function allCards() {
  return TOPICS.flatMap(t => t.flashcards.map((fc, i) => ({
    cid: `${t.id}_fc_${i}`, // формат id збігається з прототипом, щоб не втратити прогрес
    grade: t.grade,
    subject: t.subject,
    topicTitle: t.title,
    front: fc.front,
    back: fc.back,
    hint: fc.hint
  })));
}

function buildList() {
  list = allCards().filter(c => {
    if (currentFilter === 'review') return !isCardKnown(c.cid);
    if (GRADES.map(String).includes(currentFilter)) return String(c.grade) === currentFilter;
    return true;
  });
  idx = 0;
}

export function setFcFilter(filter, { render = true } = {}) {
  currentFilter = filter;
  document.querySelectorAll('#fc-filters .pill').forEach(p => {
    const on = p.dataset.fc === filter;
    p.classList.toggle('active', on);
    p.setAttribute('aria-pressed', String(on));
  });
  if (!render) return;
  buildList();
  renderFlashcard();
}

/** Перебудовує список із поточним фільтром (під час відкриття вкладки). */
export function openTrainer() {
  buildList();
  renderFlashcard();
}

export function shuffleFlashcards() {
  for (let i = list.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [list[i], list[j]] = [list[j], list[i]];
  }
  idx = 0;
  renderFlashcard();
}

export function renderFlashcard() {
  const container = $('fc-container');
  $('fc-known-count').textContent = Object.values(state.fcKnown).filter(Boolean).length;
  $('fc-total').textContent = list.length;

  if (!list.length) {
    $('fc-index').textContent = 0;
    container.innerHTML = `<div class="empty-state">У цій категорії немає карток (усе вивчено або змініть фільтр)!</div>`;
    return;
  }

  if (idx >= list.length) idx = 0;
  const c = list[idx];
  const gc = GRADE_COLORS[c.grade];
  $('fc-index').textContent = idx + 1;

  container.innerHTML = `
    <div class="fc-stage">
      <div class="fc-card" id="active-fc" data-action="fc-flip" data-cid="${c.cid}"
           role="button" tabindex="0" aria-pressed="false" aria-describedby="fc-keys">
        <div class="fc-face" id="fc-front">
          <div class="card-badges">
            <span class="badge" style="background:${gc.bg};color:${gc.color};">${c.grade} клас • ${c.subject}</span>
          </div>
          <h2 style="font-size:1.3rem;">${c.front}</h2>
          <p style="font-size:0.85rem;color:var(--text-muted);">Натисни на картку, щоб перевернути ↻</p>
        </div>
        <div class="fc-face fc-back" id="fc-back" aria-hidden="true">
          <div style="font-size:1.25rem;width:100%;">${c.back}</div>
          <p style="font-size:0.9rem;color:var(--text-muted);background:#fff;padding:8px 14px;border-radius:8px;border:1px solid var(--border);">💡 ${c.hint}</p>
        </div>
      </div>
    </div>
    <p class="fc-keys" id="fc-keys">Клавіатура: <kbd>Enter</kbd> — перевернути, <kbd>←</kbd> — ще вчу, <kbd>→</kbd> — знаю</p>
    <div class="fc-actions">
      <button class="btn btn-outline" data-action="fc-rate" data-cid="${c.cid}" data-known="false">🔄 Ще вчу</button>
      <button class="btn btn-success" data-action="fc-rate" data-cid="${c.cid}" data-known="true">✅ Знаю!</button>
    </div>
  `;
  renderMath(container);
}

export function flipCard() {
  const card = $('active-fc');
  if (!card) return;
  const flipped = card.classList.toggle('flipped');
  card.setAttribute('aria-pressed', String(flipped));
  // Невидимий бік не має читатися програмами екранного читання.
  $('fc-front').setAttribute('aria-hidden', String(flipped));
  $('fc-back').setAttribute('aria-hidden', String(!flipped));
}

/** Ставить фокус на поточну картку, якщо вона є. */
export function focusCard() {
  const card = $('active-fc');
  if (card) card.focus({ preventScroll: true });
}

export function rateCard(cid, known) {
  if (!list.length) return;
  setCardKnown(cid, known);
  idx = (idx + 1) % list.length;
  if (currentFilter === 'review' && known) buildList();
  // Після перемальовування кнопка, на якій був фокус, зникає: переводимо фокус на нову картку.
  const hadFocus = $('fc-container').contains(document.activeElement);
  renderFlashcard();
  if (hadFocus) focusCard();
}
