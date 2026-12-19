// Точка входу: маршрутизація через адресу сторінки, фільтри, пошук, обробка подій.
//
// Адреси (лише простий #name — так вимагає сторінка на claude.ai):
//   (порожньо)   — список тем
//   #g8-roots    — сторінка теми (id теми)
//   #cards       — тренажер формул
import { renderTopicsGrid, renderTopicDetail, answerQuiz, updateStats, learnedButtonHtml } from './renderers.js';
import { getTopic, TOPICS } from './data/index.js';
import { toggleLearned } from './storage.js';
import { openTrainer, setFcFilter, shuffleFlashcards, rateCard, flipCard, focusCard } from './flashcards.js';

const $ = id => document.getElementById(id);
const BASE_TITLE = document.title;
const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

let currentFilter = 'all';
let currentView = null;     // 'list' | 'topic' | 'cards'
let listScrollY = 0;        // позиція прокрутки списку, щоб повернутися на те саме місце
let lastOpenedTopic = null; // щоб повернути фокус на картку, з якої відкрили тему

// ---------- Маршрутизація ----------

function currentRoute() {
  const hash = decodeURIComponent(location.hash.slice(1));
  if (hash === 'cards') return { view: 'cards' };
  if (hash && getTopic(hash)) return { view: 'topic', id: hash };
  return { view: 'list' };
}

function navigate(hash) {
  if (location.hash.slice(1) === hash) route();  // та сама адреса: лише перемалювати
  else location.hash = hash;                      // нова адреса: запис в історії, далі hashchange
}

function setActiveTab(tab) {
  for (const [id, name] of [['tab-cheats', 'cheats'], ['tab-cards', 'cards']]) {
    const el = $(id);
    el.classList.toggle('active', tab === name);
    if (tab === name) el.setAttribute('aria-current', 'page');
    else el.removeAttribute('aria-current');
  }
}

function showSection(name) {
  $('view-cheats').classList.toggle('hidden', name !== 'list');
  $('view-detail').classList.toggle('hidden', name !== 'topic');
  $('view-cards').classList.toggle('hidden', name !== 'cards');
}

function route() {
  const r = currentRoute();
  const from = currentView;
  if (from === 'list' && r.view !== 'list') listScrollY = window.scrollY;

  if (r.view === 'topic') {
    renderTopicDetail(r.id);
    lastOpenedTopic = r.id;
    setActiveTab('cheats');
    showSection('topic');
    document.title = `${getTopic(r.id).title} — MathAtlas`;
    window.scrollTo({ top: 0, behavior: reduceMotion.matches ? 'auto' : 'smooth' });
    $('topic-title')?.focus({ preventScroll: true });
  } else if (r.view === 'cards') {
    setActiveTab('cards');
    showSection('cards');
    document.title = `Тренажер формул — MathAtlas`;
    openTrainer();
    if (from !== null) focusCard();
  } else {
    setActiveTab('cheats');
    showSection('list');
    document.title = BASE_TITLE;
    refreshGrid();
    if (from === 'topic' || from === 'cards') {
      window.scrollTo(0, listScrollY);
      const card = lastOpenedTopic && document.querySelector(`.topic-link[href="#${lastOpenedTopic}"]`);
      card?.focus({ preventScroll: true });
    }
  }
  currentView = r.view;
}

// ---------- Список тем ----------

function refreshGrid() {
  renderTopicsGrid(currentFilter, $('search-input').value);
}

function setFilter(filter) {
  currentFilter = filter;
  document.querySelectorAll('#filter-pills .pill').forEach(p => {
    const on = p.dataset.filter === filter;
    p.classList.toggle('active', on);
    p.setAttribute('aria-pressed', String(on));
  });
  refreshGrid();
}

// ---------- Дії ----------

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
  setFcFilter(String(grade), { render: false });
  navigate('cards');
}

// Одна делегована обробка кліків замість inline onclick (у модулях функції не глобальні).
// Переходи між сторінками — звичайні посилання <a href="#...">, їм обробник не потрібен.
const actions = {
  'home': () => navigate(''),
  'tab': el => navigate(el.dataset.tab === 'cards' ? 'cards' : ''),
  'filter': el => setFilter(el.dataset.filter),
  'toggle-learned': el => onToggleLearned(el.dataset.id),
  'practice-cards': el => practiceCards(el.dataset.grade),
  'answer': el => answerQuiz(el.dataset.id, Number(el.dataset.q), Number(el.dataset.o)),
  'fc-filter': el => setFcFilter(el.dataset.fc),
  'fc-shuffle': () => shuffleFlashcards(),
  'fc-flip': () => flipCard(),
  'fc-rate': el => rateCard(el.dataset.cid, el.dataset.known === 'true')
};

document.addEventListener('click', e => {
  const el = e.target.closest('[data-action]');
  if (!el) return;
  const handler = actions[el.dataset.action];
  if (handler) handler(el);
});

// ---------- Клавіатура ----------

function isTyping(el) {
  return el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable);
}

document.addEventListener('keydown', e => {
  if (e.ctrlKey || e.metaKey || e.altKey) return;

  // Флешкартка у фокусі: Enter/Пробіл — перевернути, ← — «Ще вчу», → — «Знаю!»
  if (e.target.id === 'active-fc') {
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); flipCard(); return; }
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      e.preventDefault();
      rateCard(e.target.dataset.cid, e.key === 'ArrowRight');
      return;
    }
  }

  // Esc: зі сторінки теми — до списку; у полі пошуку — очистити пошук
  if (e.key === 'Escape') {
    if (e.target.id === 'search-input' && e.target.value) {
      e.target.value = '';
      refreshGrid();
    } else if (currentView === 'topic') {
      navigate('');
    }
    return;
  }

  // «/» — перейти до пошуку (як на багатьох сайтах)
  if (e.key === '/' && !isTyping(e.target)) {
    e.preventDefault();
    if (currentView !== 'list') navigate('');
    $('search-input').focus();
  }
});

// Ховаємо фільтри класів, для яких ще немає тем (з'являться самі, щойно теми додадуться).
const gradesWithTopics = new Set(TOPICS.map(t => String(t.grade)));
document.querySelectorAll('[data-filter], [data-fc]').forEach(p => {
  const g = p.dataset.filter ?? p.dataset.fc;
  if (/^\d+$/.test(g) && !gradesWithTopics.has(g)) p.hidden = true;
});

$('search-input').addEventListener('input', refreshGrid);
window.addEventListener('hashchange', route);
// Прокруткою керуємо самі: інакше під час «Назад»/«Вперед» браузер підставляє чужу позицію.
if ('scrollRestoration' in history) history.scrollRestoration = 'manual';

route();
