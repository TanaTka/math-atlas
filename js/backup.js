// Резервна копія прогресу без сервера: зберегти у файл, відновити з файлу, нагадування.
//
// На тестовій сторінці claude.ai файл можна віддати лише через дозвіл сторінки `downloads`
// (window.claude.use('downloads')); на GitHub Pages і локально — звичайним завантаженням через <a download>.
import {
  buildBackup, parseBackup, replaceProgress, undoRestore, canUndoRestore, markBackupSaved,
  snoozeBackupReminder, backupStatus, summarizeProgress, hasProgress, storageAvailable
} from './storage.js';
import { fmtDate, fmtDateTime, isoDay, plural } from './format.js';

const $ = id => document.getElementById(id);
const MAX_FILE_BYTES = 1024 * 1024; // справжня копія важить кілька кілобайтів

let pending = null;          // перевірені дані з файлу, що чекають підтвердження: { progress, exportedAt, fileName }
let onReplaced = async () => {};   // що перемалювати після заміни прогресу (задає app.js); може повертати Promise

export function setOnProgressReplaced(fn) {
  onReplaced = fn;
}

// ---------- Збереження у файл ----------

const inClaude = typeof window.claude?.use === 'function';
let downloadsCap; // undefined — ще не відомо; null — недоступно
if (inClaude) {
  // Запитуємо заздалегідь, щоб під час натискання кнопки не чекати (браузер пам'ятає саме натискання).
  window.claude.use('downloads').then(d => { downloadsCap = d; }, () => { downloadsCap = null; });
}

async function getDownloads() {
  if (!inClaude) return null;
  if (downloadsCap !== undefined) return downloadsCap;
  const timeout = new Promise(resolve => setTimeout(() => resolve(null), 5000));
  return Promise.race([window.claude.use('downloads').catch(() => null), timeout]);
}

function anchorDownload(filename, text) {
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

/** Зберігає файл копії. Повертає { ok, text } — текст повідомлення для учня. */
export async function saveBackupFile() {
  const filename = `MathAtlas-progress-${isoDay()}.json`;
  const text = JSON.stringify(buildBackup(), null, 2);
  const downloads = await getDownloads();
  if (downloads) {
    try {
      await downloads.save({ filename, data: text });
      markBackupSaved();
      return { ok: true, text: `Копію збережено у файл «${filename}». Зберігай його там, де не загубиш: на комп’ютері, у хмарі або надішли собі.` };
    } catch (err) {
      if (err?.code === 'declined') return { ok: false, text: 'Збереження скасовано. Прогрес не змінився.' };
      if (err?.code === 'rate_limited') return { ok: false, text: 'Зачекай кілька секунд і спробуй ще раз.' };
      if (err?.code === 'host_unavailable') {
        return { ok: false, text: 'Цей застосунок не вміє зберігати файли. Відкрий сторінку в браузері або на комп’ютері.' };
      }
      // Інші коди: спробуємо звичайне завантаження нижче.
    }
  }
  try {
    anchorDownload(filename, text);
  } catch {
    return { ok: false, text: 'Не вдалося зберегти файл у цьому браузері.' };
  }
  markBackupSaved();
  return { ok: true, text: `Файл «${filename}» має з’явитися в «Завантаженнях». Якщо його немає, спробуй інший браузер.` };
}

// ---------- Відновлення з файлу ----------

/** Відкриває вибір файлу. Поле вибору створюємо один раз і тримаємо поза перемальовуванням сторінки. */
export function pickBackupFile() {
  let input = $('backup-file');
  if (!input) {
    input = document.createElement('input');
    input.type = 'file';
    input.id = 'backup-file';
    input.accept = '.json,application/json';
    input.hidden = true;
    input.addEventListener('change', () => {
      const file = input.files?.[0];
      input.value = ''; // щоб той самий файл можна було обрати ще раз
      if (file) readBackupFile(file);
    });
    document.body.append(input);
  }
  input.click();
}

async function readBackupFile(file) {
  if (file.size > MAX_FILE_BYTES) return showRestoreError('Файл завеликий для копії MathAtlas. Перевір, чи це правильний файл.');
  let text;
  try {
    text = await file.text();
  } catch {
    return showRestoreError('Не вдалося прочитати файл.');
  }
  const result = parseBackup(text);
  if (!result.ok) return showRestoreError(result.error);
  if (!hasProgress(result.progress)) return showRestoreError('У цьому файлі немає прогресу: жодної теми, тесту чи завдання.');
  pending = { progress: result.progress, exportedAt: result.exportedAt, fileName: file.name };
  renderRestorePanel();
}

function summaryLine(s) {
  return [
    `${s.learned} ${plural(s.learned, ['тема зарахована', 'теми зараховані', 'тем зараховано'])}`,
    `${s.tasks} ${plural(s.tasks, ['завдання', 'завдання', 'завдань'])} у тренуванні`,
    `${s.cardsKnown} ${plural(s.cardsKnown, ['картка', 'картки', 'карток'])} «Знаю!»`
  ].join(' · ');
}

function renderRestorePanel() {
  const panel = $('restore-panel');
  if (!panel || !pending) return;
  const fromFile = summarizeProgress(pending.progress);
  const now = summarizeProgress();
  const currentEmpty = !hasProgress();
  const newer = !currentEmpty && now.updatedAt > fromFile.updatedAt;
  panel.innerHTML = `
    <h3 id="restore-title" tabindex="-1">Відновити прогрес із файлу?</h3>
    <dl class="restore-compare">
      <div><dt>У файлі${pending.exportedAt ? ` (копія від ${fmtDateTime(pending.exportedAt)})` : ''}</dt><dd>${summaryLine(fromFile)}</dd></div>
      <div><dt>Зараз у цьому браузері</dt><dd>${currentEmpty ? 'прогресу немає' : summaryLine(now)}</dd></div>
    </dl>
    ${currentEmpty ? '' : `<p class="restore-warning">⚠️ Поточний прогрес буде <strong>замінено</strong> даними з файлу, а не об’єднано з ними.
      ${newer ? 'Прогрес у браузері новіший за копію: після заміни останні результати зникнуть.' : ''}
      Одразу після заміни її можна скасувати кнопкою «Повернути як було».</p>`}
    <div class="backup-actions">
      <button class="btn btn-primary" data-action="restore-confirm">${currentEmpty ? 'Відновити' : 'Замінити прогрес'}</button>
      <button class="btn btn-outline" data-action="restore-cancel">Скасувати</button>
    </div>`;
  panel.classList.remove('hidden');
  $('restore-title').focus({ preventScroll: true });
  panel.scrollIntoView({ block: 'nearest' });
}

function showRestoreError(text) {
  pending = null;
  $('restore-panel')?.classList.add('hidden');
  showMessage(`❌ ${text}`, 'error');
}

function showMessage(html, kind = 'ok') {
  const msg = $('backup-msg');
  if (!msg) return;
  msg.innerHTML = html;
  msg.className = `backup-msg backup-msg-${kind}`;
  msg.focus({ preventScroll: true });
}

export async function confirmRestore() {
  if (!pending) return;
  const { progress, exportedAt } = pending;
  pending = null;
  replaceProgress(progress);
  await onReplaced(); // сторінка перемальовується асинхронно: повідомлення показуємо вже в новій
  showMessage(`✅ Прогрес відновлено${exportedAt ? ` з копії від ${fmtDate(exportedAt)}` : '.'}
    ${canUndoRestore() ? '<button class="btn btn-outline btn-small" data-action="restore-undo">↩️ Повернути як було</button>' : ''}`);
}

export function cancelRestore() {
  pending = null;
  $('restore-panel')?.classList.add('hidden');
  showMessage('Відновлення скасовано. Прогрес не змінився.');
}

export async function undoLastRestore() {
  if (!undoRestore()) return;
  await onReplaced();
  showMessage('↩️ Повернуто прогрес, який був до відновлення.');
}

// ---------- Блок на сторінці «Мій прогрес» ----------

export function backupSectionHtml() {
  const st = backupStatus();
  const status = st.lastExportAt
    ? `Остання копія: <strong>${fmtDate(st.lastExportAt)}</strong>.${st.changedSince ? ' Після неї прогрес змінився — варто зберегти нову.' : ' Відтоді нічого не змінилося.'}`
    : hasProgress() ? 'Копію ще не збережено.' : 'Копію ще не збережено. Вона знадобиться, щойно з’явиться прогрес.';
  return `
    <section class="block" aria-labelledby="backup-h">
      <h2 class="block-title" id="backup-h">💾 Резервна копія</h2>
      <p>Прогрес зберігається лише в цьому браузері. Якщо очистити історію, змінити браузер чи пристрій, він зникне.
        Збережи копію у файл — і зможеш відновити прогрес тут або перенести на інший пристрій.</p>
      ${storageAvailable ? '' : '<p class="restore-warning">⚠️ Браузер не дає зберігати дані (можливо, це приватний режим). Прогрес зникне, щойно закриєш сторінку, тож обов’язково збережи копію.</p>'}
      <p class="backup-status">${status}</p>
      <div class="backup-actions">
        <button class="btn btn-primary" data-action="backup-save">⬇️ Зберегти прогрес у файл</button>
        <button class="btn btn-outline" data-action="backup-restore">⬆️ Відновити з файлу</button>
      </div>
      <div id="backup-msg" class="backup-msg hidden" tabindex="-1" aria-live="polite"></div>
      <div id="restore-panel" class="restore-panel hidden" role="region" aria-labelledby="restore-title"></div>
    </section>`;
}

/** Натискання «Зберегти прогрес у файл» на сторінці прогресу. */
export async function onSaveFromProgress() {
  const res = await saveBackupFile();
  const status = document.querySelector('.backup-status');
  if (res.ok && status) status.innerHTML = `Остання копія: <strong>${fmtDate(Date.now())}</strong>. Відтоді нічого не змінилося.`;
  showMessage(`${res.ok ? '✅' : 'ℹ️'} ${res.text}`, res.ok ? 'ok' : 'info');
}

// ---------- Ненав'язливе нагадування на головній ----------

export function renderBackupReminder() {
  const box = $('backup-reminder');
  if (!box) return;
  const show = !storageAvailable ? hasProgress() : backupStatus().remind;
  box.classList.toggle('hidden', !show);
  if (!show) return;
  box.innerHTML = `
    <span class="reminder-text">💾 ${storageAvailable
      ? 'Прогрес зберігається лише в цьому браузері. Збережи копію у файл, щоб не втратити його.'
      : 'Браузер не зберігає прогрес: він зникне після закриття сторінки. Збережи копію у файл.'}</span>
    <span class="reminder-actions">
      <button class="btn btn-primary btn-small" data-action="backup-save-reminder">Зберегти копію</button>
      <button class="btn btn-outline btn-small" data-action="backup-snooze">Пізніше</button>
    </span>`;
}

export async function onSaveFromReminder() {
  const res = await saveBackupFile();
  const box = $('backup-reminder');
  if (!box) return;
  box.innerHTML = `<span class="reminder-text" tabindex="-1">${res.ok ? '✅' : 'ℹ️'} ${res.text}</span>
    <span class="reminder-actions"><button class="btn btn-outline btn-small" data-action="backup-dismiss">Зрозуміло</button></span>`;
  box.querySelector('.reminder-text').focus({ preventScroll: true });
}

export function snoozeReminder() {
  snoozeBackupReminder();
  $('backup-reminder')?.classList.add('hidden');
}

export function dismissReminder() {
  $('backup-reminder')?.classList.add('hidden');
}
