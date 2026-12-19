// Об'єднання всіх класів у єдиний масив TOPICS.
import grade5 from './grade5.js';
import grade6 from './grade6.js';
import grade7 from './grade7.js';
import grade8 from './grade8.js';
import grade9 from './grade9.js';
import grade10 from './grade10.js';
import grade11 from './grade11.js';

export const TOPICS = [...grade5, ...grade6, ...grade7, ...grade8, ...grade9, ...grade10, ...grade11];

export const GRADES = [5, 6, 7, 8, 9, 10, 11];

export const GRADE_COLORS = {
  5: { color: '#0ea5e9', bg: '#e0f2fe' },
  6: { color: '#8b5cf6', bg: '#ede9fe' },
  7: { color: '#10b981', bg: '#d1fae5' },
  8: { color: '#f59e0b', bg: '#fef3c7' },
  9: { color: '#ef4444', bg: '#fee2e2' },
  10: { color: '#4f46e5', bg: '#e0e7ff' },
  11: { color: '#db2777', bg: '#fce7f3' }
};

export function getTopic(id) {
  return TOPICS.find(t => t.id === id);
}
