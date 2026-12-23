import { PRISONS, STATUS, PRIORITIES, DEFAULT_TYPES } from './data.js';

export const APP_ID = 'maslul-personal-tasks';
export const SCHEMA = 1;
export const MAX_IMPORT_BYTES = 20 * 1024 * 1024;
export const uid = () => crypto.randomUUID();
export const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
export const escapeHTML = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const prisonName = id => PRISONS.find(p => p.id === id)?.name || id;
export const shortPrisonName = id => prisonName(id).replace(/^בית (סוהר|מעצר) /, '');
export const formatDate = value => value ? new Intl.DateTimeFormat('he-IL', { day: '2-digit', month: '2-digit', year: 'numeric' }).format(new Date(`${value}T12:00:00`)) : 'טרם נקבע';
export const formatTime = value => new Intl.DateTimeFormat('he-IL', { dateStyle: 'short', timeStyle: 'short' }).format(new Date(value));
export const emptyState = () => ({ schemaVersion: SCHEMA, revision: 0, tasks: [], employees: [], types: [...DEFAULT_TYPES], lastBackupAt: null });

export function isDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const d = new Date(`${value}T12:00:00Z`);
  return Number.isFinite(d.getTime()) && d.toISOString().slice(0, 10) === value && value >= '1900-01-01' && value <= '2200-12-31';
}
const text = (value, label, max, required = true) => {
  if (typeof value !== 'string' || value.length > max || (required && !value.trim())) throw new Error(`${label}: יש להזין ערך תקין (עד ${max} תווים).`);
  return value.trim();
};
const timestamp = (value, label) => {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T/.test(value) || !Number.isFinite(Date.parse(value))) throw new Error(`${label}: תאריך לא תקין.`);
  return new Date(value).toISOString();
};
export function validateTask(raw, employees) {
  if (!raw || typeof raw !== 'object') throw new Error('רשומת משימה לא תקינה.');
  const task = {
    id: text(raw.id, 'מזהה משימה', 100),
    receivedDate: text(raw.receivedDate, 'תאריך קבלה', 10),
    startDate: text(raw.startDate, 'תאריך התחלה', 10),
    purpose: text(raw.purpose, 'מטרת הפעילות', 4000),
    object: text(raw.object, 'אובייקט', 200),
    prisonId: text(raw.prisonId, 'בית סוהר', 100),
    type: text(raw.type, 'סוג פעילות', 100),
    lead: text(raw.lead, 'מוביל פעילות', 100),
    deputy: text(raw.deputy ?? '', 'סגן מוביל', 100, false),
    priority: raw.priority, status: raw.status,
    createdAt: timestamp(raw.createdAt, 'מועד יצירה'),
    updatedAt: timestamp(raw.updatedAt, 'מועד עדכון'),
    completedAt: raw.completedAt == null ? null : timestamp(raw.completedAt, 'מועד השלמה')
  };
  if (!isDate(task.receivedDate) || !isDate(task.startDate)) throw new Error('תאריכי הקבלה וההתחלה אינם תקינים.');
  if (!PRISONS.some(p => p.id === task.prisonId)) throw new Error('יש לבחור בית סוהר מהרשימה.');
  if (!Object.hasOwn(PRIORITIES, task.priority) || !Object.hasOwn(STATUS, task.status)) throw new Error('עדיפות או סטטוס לא תקינים.');
  if (!employees.some(e => e.id === task.lead) || (task.deputy && !employees.some(e => e.id === task.deputy))) throw new Error('יש לבחור מוביל וסגן מתוך רשימת העובדים.');
  if (task.lead === task.deputy) throw new Error('המוביל וסגן המוביל צריכים להיות אנשים שונים.');
  if ((task.status === 'done') !== Boolean(task.completedAt)) throw new Error('סטטוס המשימה אינו תואם למועד ההשלמה.');
  if (!Array.isArray(raw.activities) || !raw.activities.length || raw.activities.length > 100) throw new Error('יש להזין לפחות מועד פעילות אחד (עד 100).');
  task.activities = raw.activities.map(a => {
    if (!a || !isDate(a.start) || !isDate(a.end) || a.end < a.start) throw new Error('מועדי הפעילות אינם תקינים: הסיום צריך להיות ביום ההתחלה או אחריו.');
    return { start: a.start, end: a.end };
  });
  if (!Array.isArray(raw.history) || !raw.history.length || raw.history.length > 10000) throw new Error('היסטוריית המשימה אינה תקינה.');
  task.history = raw.history.map(h => ({ id: text(h.id, 'מזהה תיעוד', 100), at: timestamp(h.at, 'מועד תיעוד'), kind: text(h.kind, 'סוג תיעוד', 50), text: text(h.text, 'תיעוד', 5000) }));
  return task;
}
export function validateState(raw) {
  if (!raw || raw.schemaVersion !== SCHEMA) throw new Error('גרסת קובץ הגיבוי אינה נתמכת.');
  if (!Array.isArray(raw.employees) || raw.employees.length > 2000 || !Array.isArray(raw.tasks) || raw.tasks.length > 20000) throw new Error('מבנה הגיבוי אינו תקין או גדול מדי.');
  const employees = raw.employees.map(e => ({ id: text(e?.id, 'מזהה עובד', 100), name: text(e?.name, 'שם עובד', 150), active: e.active !== false }));
  if (new Set(employees.map(e => e.id)).size !== employees.length) throw new Error('מזהי העובדים בגיבוי אינם ייחודיים.');
  const tasks = raw.tasks.map(t => validateTask(t, employees));
  if (new Set(tasks.map(t => t.id)).size !== tasks.length) throw new Error('מזהי המשימות בגיבוי אינם ייחודיים.');
  if (!Array.isArray(raw.types) || !raw.types.length || raw.types.length > 500) throw new Error('רשימת סוגי הפעילות אינה תקינה.');
  const types = [...new Set(raw.types.map(t => text(t, 'סוג פעילות', 100)))];
  const lastBackupAt = raw.lastBackupAt == null ? null : timestamp(raw.lastBackupAt, 'מועד גיבוי');
  return { schemaVersion: SCHEMA, revision: Number.isSafeInteger(raw.revision) && raw.revision >= 0 ? raw.revision : 0, employees, tasks, types, lastBackupAt };
}
export function makeTask(fields, employees, previous = null) {
  const now = new Date().toISOString();
  const history = previous ? [...previous.history] : [];
  const note = fields.note?.trim();
  if (!previous) history.push({ id: uid(), at: now, kind: 'created', text: 'המשימה נוצרה' });
  if (previous) {
    const labels = { receivedDate: 'תאריך קבלה', startDate: 'תאריך התחלה', purpose: 'מטרת פעילות', object: 'אובייקט', prisonId: 'בית סוהר', type: 'סוג פעילות', lead: 'מוביל', deputy: 'סגן מוביל', priority: 'עדיפות', activities: 'מועדי פעילות' };
    const display = (key, value) => {
      if (key === 'prisonId') return prisonName(value);
      if (key === 'priority') return PRIORITIES[value];
      if (key === 'lead' || key === 'deputy') return employees.find(e => e.id === value)?.name || 'ללא';
      if (key === 'activities') return value.map(a => `${a.start}–${a.end}`).join(', ');
      return value || 'ללא';
    };
    for (const key of Object.keys(labels)) if (JSON.stringify(previous[key]) !== JSON.stringify(fields[key])) history.push({ id: uid(), at: now, kind: 'edited', text: `${labels[key]}: ${display(key, previous[key])} ← ${display(key, fields[key])}` });
  }
  const status = fields.status || 'new';
  if ((!previous && status !== 'new') || (previous && previous.status !== status)) history.push({ id: uid(), at: now, kind: 'status', text: `סטטוס: ${STATUS[previous?.status || 'new']} ← ${STATUS[status]}` });
  if (note) history.push({ id: uid(), at: now, kind: 'note', text: note });
  return validateTask({ ...fields, id: previous?.id || uid(), createdAt: previous?.createdAt || now, updatedAt: now, completedAt: status === 'done' ? previous?.completedAt || now : null, status, history }, employees);
}
export function transitionTask(task, status, employees) {
  if (!Object.hasOwn(STATUS, status)) throw new Error('סטטוס לא תקין.');
  return makeTask({ ...task, status }, employees, task);
}
export function addNote(task, note, employees) {
  text(note, 'הערת התקדמות', 5000);
  return makeTask({ ...task, note }, employees, task);
}
const normalize = value => String(value || '').normalize('NFKC').toLocaleLowerCase('he').replace(/[״׳"']/g, '').trim();
export function filterTasks(tasks, filters = {}, scope = 'active', employees = []) {
  const q = normalize(filters.q);
  return tasks.filter(t => {
    if (scope === 'active' && t.status === 'done' || scope === 'archive' && t.status !== 'done') return false;
    if (filters.prison && t.prisonId !== filters.prison || filters.status && t.status !== filters.status || filters.priority && t.priority !== filters.priority || filters.lead && t.lead !== filters.lead) return false;
    if (filters.object && !normalize(t.object).includes(normalize(filters.object))) return false;
    if ((filters.from || filters.to) && !t.activities.some(a => a.end >= (filters.from || '1900-01-01') && a.start <= (filters.to || '2200-12-31'))) return false;
    if (q) {
      const prison = PRISONS.find(p => p.id === t.prisonId);
      const haystack = [t.object, t.purpose, t.type, prison?.name, ...(prison?.aliases || []), ...employees.filter(e => [t.lead, t.deputy].includes(e.id)).map(e => e.name)].join(' ');
      if (!normalize(haystack).includes(q)) return false;
    }
    return true;
  }).sort((a, b) => {
    if (filters.sort === 'updated') return b.updatedAt.localeCompare(a.updatedAt);
    if (filters.sort === 'priority') return ['urgent', 'high', 'normal', 'low'].indexOf(a.priority) - ['urgent', 'high', 'normal', 'low'].indexOf(b.priority) || b.updatedAt.localeCompare(a.updatedAt);
    return a.activities.reduce((min, x) => x.start < min ? x.start : min, '9999') .localeCompare(b.activities.reduce((min, x) => x.start < min ? x.start : min, '9999')) || b.updatedAt.localeCompare(a.updatedAt);
  });
}
export const isOverdue = (task, date = today()) => task.status !== 'done' && task.activities.every(a => a.end < date);
export function makeBackup(state) {
  return JSON.stringify({ app: APP_ID, schemaVersion: SCHEMA, exportedAt: new Date().toISOString(), data: validateState(state) }, null, 2);
}
export function parseBackup(content) {
  let data;
  try { data = JSON.parse(content); } catch { throw new Error('הקובץ אינו קובץ JSON תקין.'); }
  if (data.app !== APP_ID || data.schemaVersion !== SCHEMA) throw new Error('זה אינו קובץ גיבוי של מסלול, או שגרסתו אינה נתמכת.');
  return validateState(data.data);
}
export function parseEmployees(content) {
  let raw;
  try { raw = JSON.parse(content); } catch { throw new Error('יש לבחור קובץ JSON של רשימת עובדים או גיבוי מסידור העבודה.'); }
  if (raw.app === APP_ID) raw = raw.data;
  if (raw.payload) {
    const value = raw.payload['workSchedule.employeeNames.v1'];
    if (typeof value === 'string') raw = { employees: JSON.parse(value) };
  }
  const list = Array.isArray(raw) ? raw : raw.employees;
  if (!Array.isArray(list) || !list.length || list.length > 2000) throw new Error('לא נמצאה בקובץ רשימת עובדים תקינה.');
  const result = list.map(e => typeof e === 'string' ? { id: uid(), name: text(e, 'שם עובד', 150), active: true } : { id: text(e?.id || uid(), 'מזהה עובד', 100), name: text(e?.name, 'שם עובד', 150), active: e.active !== false });
  if (new Set(result.map(e => e.id)).size !== result.length) throw new Error('מזהי עובדים כפולים בקובץ.');
  return result;
}
export function mergeEmployees(existing, incoming) {
  const result = existing.map(e => ({ ...e }));
  for (const employee of incoming) {
    const match = result.find(e => e.id === employee.id) || result.find(e => normalize(e.name) === normalize(employee.name));
    if (match) Object.assign(match, { name: employee.name, active: employee.active });
    else result.push({ ...employee });
  }
  return result;
}
export function exportRows(tasks, employees) {
  const name = id => employees.find(e => e.id === id)?.name || '';
  return [
    ['מזהה משימה', 'תאריך קבלת פעילות', 'תאריך תחילת פעילות', 'מטרת הפעילות', 'אובייקט', 'ביס״ר', 'תאריכי פעילות', 'סוג פעילות', 'מוביל פעילות', 'סגן מוביל פעילות', 'עדיפות פעילות', 'סטטוס', 'תאריך השלמה', 'תאריך עדכון', 'תיעוד'],
    ...tasks.map(t => [t.id, t.receivedDate, t.startDate, t.purpose, t.object, prisonName(t.prisonId), t.activities.map(a => a.start === a.end ? a.start : `${a.start} – ${a.end}`).join('; '), t.type, name(t.lead), name(t.deputy), PRIORITIES[t.priority], STATUS[t.status], t.completedAt || '', t.updatedAt, t.history.map(h => `${h.at}: ${h.text}`).join('\n')])
  ];
}
export function makeCSV(rows) {
  const safe = value => {
    let s = String(value ?? '');
    if (/^[\s\uFEFF]*[=+@\-]/.test(s)) s = "'" + s;
    return '"' + s.replace(/"/g, '""') + '"';
  };
  return '\uFEFF' + rows.map(row => row.map(safe).join(',')).join('\r\n');
}
