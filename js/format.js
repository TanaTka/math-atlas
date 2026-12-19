// Форматування для сторінки «Мій прогрес» і резервної копії: дати, тривалість, українські відмінки.

/** plural(5, ['тема', 'теми', 'тем']) → 'тем'. */
export function plural(n, [one, few, many]) {
  const mod10 = n % 10, mod100 = n % 100;
  if (mod10 === 1 && mod100 !== 11) return one;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return few;
  return many;
}

/** 19 грудня 2026 р. */
export function fmtDate(ms) {
  return new Date(ms).toLocaleDateString('uk-UA', { day: 'numeric', month: 'long', year: 'numeric' });
}

/** 19.12.2026, 14:05 */
export function fmtDateTime(ms) {
  return new Date(ms).toLocaleString('uk-UA', {
    day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit'
  });
}

/** 1 год 5 хв · 12 хв · 40 с */
export function fmtLongDuration(sec) {
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
  if (h) return `${h} год${m ? ` ${m} хв` : ''}`;
  if (m) return `${m} хв`;
  return `${s} с`;
}

/** Дата для назви файлу: 2026-12-19 (за місцевим часом). */
export function isoDay(ms = Date.now()) {
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
