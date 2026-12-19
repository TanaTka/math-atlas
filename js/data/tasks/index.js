// Реєстр баз завдань для вкладки «Тренування».
// Кожна база — окремий модуль, який завантажується лише тоді, коли учень відкриває тренування теми.
// Щоб додати базу: створити файл <id теми>.js у цій теці й додати рядок нижче.
export const TASK_BANKS = {
  'g7-systems': () => import('./g7-systems.js'),
  'g7-parallel': () => import('./g7-parallel.js')
};

export function hasPractice(topicId) {
  return topicId in TASK_BANKS;
}

export async function loadBank(topicId) {
  const mod = await TASK_BANKS[topicId]();
  return mod.default;
}
