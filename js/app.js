// Точка входу: перемикання вкладок і сторінок, фільтри, пошук, обробка подій.
import { renderTopicsGrid, renderTopicDetail, answerQuiz, updateStats, learnedButtonHtml } from './renderers.js';
import { toggleLearned } from './storage.js';
import { openTrainer, setFcFilter, shuffleFlashcards, rateCard } from './flashcards.js';

const $ = id => document.getElementById(id);

let currentFilter = 'all';

function refreshGrid() {
  renderTopicsGrid(currentFilter, $('search-input').value);
}

function switchTab(tab) {
  $('tab-cheats').classList.toggle('active', tab === 'cheats');
  $('tab-cards').classList.toggle('active', tab === 'cards');
  $('view-detail').classList.add('hidden');
  $('view-cheats').classList.toggle('hidden', tab !== 'cheats');
  $('view-cards').classList.toggle('hidden', tab !== 'cards');
  if (tab === 'cards') openTrainer();
}

function showMainView() {
  switchTab('cheats');
  refreshGrid();
}

function setFilter(filter) {
  currentFilter = filter;
  document.querySelectorAll('#filter-pills .pill').forEach(p => {
    p.classList.toggle('active', p.dataset.filter === filter);
  });
  refreshGrid();
}

function openTopic(id) {
  if (!renderTopicDetail(id)) return;
  $('view-cheats').classList.add('hidden');
  $('view-cards').classList.add('hidden');
  $('view-detail').classList.remove('hidden');
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function onToggleLearned(id) {
  const learned = toggleLearned(id);
  const btn = $('btn-mark-learned');
  if (btn) {
    const { className, text } = learnedButtonHtml(learned);
    btn.className = className;
    btn.textContent = text;
  }
  updateStats();
}

function practiceCards(grade) {
  switchTab('cards');
  setFcFilter(String(grade));
}

// Одна делегована обробка кліків замість inline onclick (у модулях функції не глобальні).
const actions = {
  'home': () => showMainView(),
  'tab': el => switchTab(el.dataset.tab),
  'filter': el => setFilter(el.dataset.filter),
  'open-topic': el => openTopic(el.dataset.id),
  'toggle-learned': el => onToggleLearned(el.dataset.id),
  'practice-cards': el => practiceCards(el.dataset.grade),
  'answer': el => answerQuiz(el.dataset.id, Number(el.dataset.q), Number(el.dataset.o)),
  'fc-filter': el => setFcFilter(el.dataset.fc),
  'fc-shuffle': () => shuffleFlashcards(),
  'fc-flip': el => el.classList.toggle('flipped'),
  'fc-rate': el => rateCard(el.dataset.cid, el.dataset.known === 'true')
};

document.addEventListener('click', e => {
  const el = e.target.closest('[data-action]');
  if (!el) return;
  const handler = actions[el.dataset.action];
  if (handler) handler(el);
});

$('search-input').addEventListener('input', refreshGrid);

refreshGrid();
