// Точка входу: маршрутизація через адресу сторінки, фільтри, пошук, обробка подій.
//
// Адреси (лише простий #name — так вимагає сторінка на claude.ai):
//   (порожньо)            — список тем
//   #g8-roots             — сторінка теми, вкладка «Теорія» (id теми)
//   #g7-systems-practice  — вкладка «Тренування» теми (якщо для теми є база завдань)
//   #cards                — картки з формулами
//   #progress             — сторінка «Мій прогрес» і резервна копія
import { renderTopicsGrid, renderTopicDetail, answerQuiz, updateStats, learnedButtonHtml } from './renderers.js';
import { getTopic, TOPICS } from './data/index.js';
import { toggleLearned } from './storage.js';
import { openTrainer, setFcFilter, shuffleFlashcards, rateCard, flipCard, focusCard } from './flashcards.js';
import { hasPractice } from './data/tasks/index.js';
import {
  startPractice, stopPractice, focusPractice, newPracticeSet, toggleTimer,
  answerChoice, checkInput, giveUp, finishSetEarly, creditTopic
} from './practice.js';
import { renderProgressPage, focusProgress } from './progress.js';
import {
  setOnProgressReplaced, onSaveFromProgress, pickBackupFile, confirmRestore, cancelRestore,
  undoLastRestore, renderBackupReminder, onSaveFromReminder, snoozeReminder, dismissReminder
} from './backup.js';

const $ = id => document.getElementById(id);
const BASE_TITLE = document.title;
const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

let currentFilter = 'all';
let currentView = null;     // 'list' | 'topic' | 'cards' | 'progress'
let listScrollY = 0;        // позиція прокрутки списку, щоб повернутися на те саме місце
let lastOpenedTopic = null; // щоб повернути фокус на картку, з якої відкрили тему
let renderedTopic = null;   // тема, сторінка якої зараз намальована (щоб не перемальовувати при зміні вкладки)

// ---------- Маршрутизація ----------

function currentRoute() {
  const hash = decodeURIComponent(location.hash.slice(1));
  if (hash === 'cards') return { view: 'cards' };
  if (hash === 'progress') return { view: 'progress' };
  if (hash.endsWith('-practice')) {
    const id = hash.slice(0, -'-practice'.length);
    if (getTopic(id) && hasPractice(id)) return { view: 'topic', id, tab: 'practice' };
  }
  if (hash && getTopic(hash)) return { view: 'topic', id: hash, tab: 'theory' };
  return { view: 'list' };
}

function navigate(hash) {
  if (location.hash.slice(1) === hash) route();  // та сама адреса: лише перемалювати
  else location.hash = hash;                      // нова адреса: запис в історії, далі hashchange
}

function setActiveTab(tab) {
  for (const [id, name] of [['tab-cheats', 'cheats'], ['tab-cards', 'cards'], ['tab-progress', 'progress']]) {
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
  $('view-progress').classList.toggle('hidden', name !== 'progress');
}

function route() {
  const r = currentRoute();
  const from = currentView;
  if (from === 'list' && r.view !== 'list') listScrollY = window.scrollY;

  if (r.view === 'topic') {
    const sameTopic = renderedTopic === r.id && from === 'topic';
    if (!sameTopic) {
      stopPractice();
      renderTopicDetail(r.id);
      renderedTopic = r.id;
    }
    lastOpenedTopic = r.id;
    setActiveTab('cheats');
    showSection('topic');
    showTopicTab(r.id, r.tab);
    const practice = r.tab === 'practice';
    document.title = `${getTopic(r.id).title}${practice ? ' — тренування' : ''} — MathAtlas`;
    if (!sameTopic && !practice) {
      window.scrollTo({ top: 0, behavior: reduceMotion.matches ? 'auto' : 'smooth' });
    } else if (sameTopic) {
      // Перемикання вкладок у межах теми: показуємо вкладки, якщо вони прокручені за верх екрана.
      const tabs = document.querySelector('.topic-tabs');
      if (tabs && tabs.getBoundingClientRect().top < 0) tabs.scrollIntoView({ block: 'start' });
    }
    if (practice) {
      startPractice(r.id).then(() => {
        // Пряме посилання на тренування: після завантаження завдань прокручуємо до вкладок
        // (раніше сторінка ще закоротка, щоб прокрутитися).
        if (!sameTopic) document.querySelector('.topic-tabs')?.scrollIntoView({ block: 'start' });
        focusPractice();
      });
    }
    else $('topic-title')?.focus({ preventScroll: true });
  } else if (r.view === 'cards') {
    setActiveTab('cards');
    showSection('cards');
    document.title = `Картки — MathAtlas`;
    openTrainer();
    if (from !== null) focusCard();
  } else if (r.view === 'progress') {
    setActiveTab('progress');
    showSection('progress');
    document.title = `Мій прогрес — MathAtlas`;
    if (from !== 'progress') window.scrollTo(0, 0);
    renderProgressPage().then(() => { if (from !== null && currentView === 'progress') focusProgress(); });
  } else {
    setActiveTab('cheats');
    showSection('list');
    document.title = BASE_TITLE;
    refreshGrid();
    if (from === 'topic' || from === 'cards' || from === 'progress') {
      window.scrollTo(0, listScrollY);
      const card = lastOpenedTopic && document.querySelector(`.topic-link[href="#${lastOpenedTopic}"]`);
      card?.focus({ preventScroll: true });
    }
  }
  if (r.view !== 'topic') {
    stopPractice();
    renderedTopic = null;
  }
  currentView = r.view;
}

function showTopicTab(id, tab) {
  if (!hasPractice(id)) return;
  $('topic-theory').classList.toggle('hidden', tab !== 'theory');
  $('topic-practice').classList.toggle('hidden', tab !== 'practice');
  for (const [elId, name] of [['tab-theory', 'theory'], ['tab-practice', 'practice']]) {
    const el = $(elId);
    if (tab === name) el.setAttribute('aria-current', 'page');
    else el.removeAttribute('aria-current');
  }
}

// ---------- Список тем ----------

function refreshGrid() {
  renderTopicsGrid(currentFilter, $('search-input').value);
  renderBackupReminder();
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

// Після відновлення з файлу (або скасування) перемальовуємо сторінку прогресу та лічильники.
setOnProgressReplaced(() => {
  updateStats();
  return currentView === 'progress' ? renderProgressPage() : undefined;
});

// Одна делегована обробка кліків замість inline onclick (у модулях функції не глобальні).
// Переходи між сторінками — звичайні посилання <a href="#...">, їм обробник не потрібен.
const actions = {
  'home': () => navigate(''),
  'tab': el => navigate({ cards: 'cards', progress: 'progress' }[el.dataset.tab] ?? ''),
  'filter': el => setFilter(el.dataset.filter),
  'toggle-learned': el => onToggleLearned(el.dataset.id),
  'practice-cards': el => practiceCards(el.dataset.grade),
  'cards-review': () => practiceCards('review'),
  'backup-save': () => onSaveFromProgress(),
  'backup-restore': () => pickBackupFile(),
  'restore-confirm': () => confirmRestore(),
  'restore-cancel': () => cancelRestore(),
  'restore-undo': () => undoLastRestore(),
  'backup-save-reminder': () => onSaveFromReminder(),
  'backup-snooze': () => snoozeReminder(),
  'backup-dismiss': () => dismissReminder(),
  'answer': el => answerQuiz(el.dataset.id, Number(el.dataset.q), Number(el.dataset.o)),
  'fc-filter': el => setFcFilter(el.dataset.fc),
  'fc-shuffle': () => shuffleFlashcards(),
  'fc-flip': () => flipCard(),
  'fc-rate': el => rateCard(el.dataset.cid, el.dataset.known === 'true'),
  'task-choice': el => answerChoice(Number(el.dataset.i), Number(el.dataset.o)),
  'task-check': el => checkInput(Number(el.dataset.i)),
  'task-giveup': el => giveUp(Number(el.dataset.i)),
  'practice-new': () => newPracticeSet(),
  'practice-finish': () => finishSetEarly(),
  'practice-credit': () => creditTopic(),
  'timer-toggle': () => toggleTimer()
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
    } else if (e.target.classList?.contains('task-input')) {
      e.target.blur(); // у полі відповіді Esc лише знімає фокус, щоб не загубити набір завдань
    } else if (currentView === 'topic' || currentView === 'progress') {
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

// Висота липкої шапки для scroll-padding-top (на телефоні шапка вища, бо вкладки переносяться).
const headerObserver = new ResizeObserver(([entry]) => {
  document.documentElement.style.setProperty('--header-h', `${Math.ceil(entry.target.offsetHeight)}px`);
});
headerObserver.observe(document.querySelector('header'));

$('search-input').addEventListener('input', refreshGrid);
window.addEventListener('hashchange', route);
// Прокруткою керуємо самі: інакше під час «Назад»/«Вперед» браузер підставляє чужу позицію.
if ('scrollRestoration' in history) history.scrollRestoration = 'manual';

route();
