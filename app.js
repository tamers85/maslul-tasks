import { PRISONS, STATUS, PRIORITIES, DEFAULT_TYPES, CATALOG_URL, CATALOG_CHECKED, PREVIOUS_REPORT_URL } from './data.js';
import { today, uid, escapeHTML as h, prisonName, shortPrisonName, formatDate, formatTime, validateState, makeTask, transitionTask, addNote, filterTasks, isOverdue, makeBackup, parseBackup, parseEmployees, mergeEmployees, exportRows, makeCSV, MAX_IMPORT_BYTES } from './core.js';
import { openDatabase, readState, writeState } from './db.js';
import { makeXLSX } from './xlsx.js';

const $ = (selector, root = document) => root.querySelector(selector);
const paths = {
  tasks: '<rect x="5" y="4" width="14" height="17" rx="3"/><path d="M9 4V2h6v2M9 10h6M9 14h6M9 18h3"/>',
  archive: '<path d="M4 9v11h16V9M3 3h18v6H3zM9 13h6"/>',
  export: '<path d="M14 3H5v18h14V8l-5-5zM14 3v5h5M8 13h8M8 17h8"/>',
  settings: '<path d="m10 3-.7 2.3-2 .9L5 5.7 3 9l1.7 1.8v2.4L3 15l2 3.3 2.3-.5 2 .9.7 2.3h4l.7-2.3 2-.9 2.3.5 2-3.3-1.7-1.8v-2.4L21 9l-2-3.3-2.3.5-2-.9L14 3z"/><circle cx="12" cy="12" r="3"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  close: '<path d="m6 6 12 12M6 18 18 6"/>',
  search: '<circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 4.5 4.5"/>',
  filter: '<path d="M4 6h16M4 12h16M4 18h16"/><circle cx="8" cy="6" r="2" fill="currentColor"/><circle cx="15" cy="12" r="2" fill="currentColor"/><circle cx="10" cy="18" r="2" fill="currentColor"/>',
  pin: '<path d="M19 10c0 5-7 11-7 11S5 15 5 10a7 7 0 1 1 14 0z"/><circle cx="12" cy="10" r="2.5"/>',
  calendar: '<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M7 2v6M17 2v6M3 11h18M8 15h1M14 15h1"/>',
  user: '<circle cx="12" cy="7" r="4"/><path d="M4 21v-2a8 8 0 0 1 16 0v2"/>',
  check: '<path d="m5 12 4 4L19 6"/>',
  shield: '<path d="m12 3 8 3v6c0 5-8 9-8 9s-8-4-8-9V6zM8 12l3 3 5-6"/>',
  download: '<path d="M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5"/>',
  upload: '<path d="M12 16V4m-5 5 5-5 5 5M4 16v5h16v-5"/>',
  edit: '<path d="m15 4 5 5M4 20l5-1L21 7l-5-5L4 14z"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 6v6l4 2"/>',
  more: '<path d="M5 7h14M5 12h14M5 17h14"/>',
  alert: '<path d="m12 3 10 18H2zM12 9v5M12 17h.01"/>'
};
const icon = name => `<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths[name] || paths.tasks}</svg>`;
let db, state, busy = false, toastTimer, swRegistration, offlineReady = false, storagePersisted = null;
let page = ['tasks', 'archive', 'export', 'settings'].includes(location.hash.slice(1)) ? location.hash.slice(1) : 'tasks';
const listFilters = { q: '', prison: '', object: '', status: '', priority: '', lead: '', from: '', to: '', sort: 'date' };
const reportFilters = { ...listFilters };
let showFilters = false, exportScope = 'all', shown = 30;
let formRevision, originalForm = '', detailId = null;
const channel = 'BroadcastChannel' in window ? new BroadcastChannel('maslul-local-events') : null;

function toast(message, error = false) {
  const el = $('#toast'); clearTimeout(toastTimer); el.textContent = message;
  el.className = `toast show${error ? ' error' : ''}`;
  toastTimer = setTimeout(() => el.classList.remove('show'), error ? 8000 : 4500);
}
function fatal(err) {
  $('#main').innerHTML = `<section class="empty"><div class="empty-symbol">${icon('alert')}</div><h1>לא הצלחנו לפתוח את האחסון</h1><p>${h(err.message)}<br>נסה לפתוח ב־Safari רגיל, ובדוק שיש מקום פנוי במכשיר. נתונים קיימים לא יוחלפו.</p><button class="button primary" data-action="reload">נסה שוב</button></section>`;
}
async function commit(next, revision = state.revision) {
  if (busy) return false;
  busy = true;
  document.querySelectorAll('[data-save]').forEach(b => b.disabled = true);
  try {
    state = await writeState(db, next, revision);
    channel?.postMessage({ revision: state.revision });
    return true;
  } catch (err) {
    toast(err.message || 'השמירה נכשלה. הנתונים לא שונו.', true);
    return false;
  } finally {
    busy = false;
    document.querySelectorAll('[data-save]').forEach(b => b.disabled = false);
  }
}
function nav() {
  $('#navigation').innerHTML = [['tasks', 'משימות'], ['archive', 'ארכיון'], ['export', 'דוחות'], ['settings', 'הגדרות']].map(([id, label]) => `<a href="#${id}" class="nav-item ${page === id ? 'active' : ''}"${page === id ? ' aria-current="page"' : ''}>${icon(id)}<span>${label}</span></a>`).join('');
  document.title = `מסלול · ${{ tasks: 'המשימות שלי', archive: 'ארכיון', export: 'דוחות וייצוא', settings: 'הגדרות וגיבוי' }[page]}`;
}
function hero(title, subtitle, action = '') {
  const date = new Intl.DateTimeFormat('he-IL', { weekday: 'long', day: 'numeric', month: 'long' }).format(new Date());
  return `<section class="hero"><div><div class="eyebrow">${h(date)}</div><h1>${title}</h1><p>${subtitle}</p></div>${action}</section>`;
}
function backupNotice() {
  const since = state.lastBackupAt ? Date.now() - Date.parse(state.lastBackupAt) : Infinity;
  if (!state.tasks.length || since < 7 * 86400000) return '';
  return `<aside class="notice warning">${icon('shield')}<p>${state.lastBackupAt ? 'עבר יותר משבוע מאז יצירת הגיבוי האחרון.' : 'המשימות שמורות כאן במכשיר. זה זמן טוב ליצור גיבוי ראשון.'}</p><button class="button secondary" data-action="backup">גיבוי עכשיו</button></aside>`;
}
function employeeOptions(selected = '', blank = 'בחר עובד', includeInactive = false) {
  return `<option value="">${blank}</option>` + state.employees.filter(e => includeInactive || e.active || e.id === selected).sort((a, b) => a.name.localeCompare(b.name, 'he')).map(e => `<option value="${h(e.id)}"${selected === e.id ? ' selected' : ''}>${h(e.name)}${e.active ? '' : ' (לא פעיל)'}</option>`).join('');
}
function prisonOptions(selected = '') {
  return `<option value="">כל בתי הסוהר</option>` + PRISONS.map(p => `<option value="${p.id}"${selected === p.id ? ' selected' : ''}>${h(p.name)}</option>`).join('');
}
function filtersMarkup(f, id, report = false) {
  return `<section class="filters" aria-label="סינון משימות"><form id="${id}" class="filter-grid">
    <label class="field"><span>בית סוהר</span><select name="prison">${prisonOptions(f.prison)}</select></label>
    <label class="field"><span>אובייקט</span><input name="object" value="${h(f.object)}" placeholder="שם האובייקט" maxlength="200"></label>
    <label class="field"><span>שלב ביצוע</span><select name="status"><option value="">כל השלבים</option>${Object.entries(STATUS).map(([key, label]) => `<option value="${key}"${f.status === key ? ' selected' : ''}>${label}</option>`).join('')}</select></label>
    <label class="field"><span>עדיפות</span><select name="priority"><option value="">כל העדיפויות</option>${Object.entries(PRIORITIES).map(([key, label]) => `<option value="${key}"${f.priority === key ? ' selected' : ''}>${label}</option>`).join('')}</select></label>
    <label class="field"><span>מוביל פעילות</span><select name="lead">${employeeOptions(f.lead, 'כל העובדים', true)}</select></label>
    <label class="field"><span>פעילות מתאריך</span><input name="from" type="date" value="${h(f.from)}"></label>
    <label class="field"><span>פעילות עד תאריך</span><input name="to" type="date" value="${h(f.to)}"></label>
  </form><div class="filter-footer"><span class="hint">${report ? 'הקובץ יכלול רק את התוצאות המסוננות.' : 'הסינון חל על התצוגה הנוכחית.'}</span><button class="button soft" data-action="reset-filters" data-target="${report ? 'report' : 'list'}">ניקוי סינון</button></div><p id="${id}-error" class="form-error" role="alert"></p></section>`;
}
function renderList() {
  const active = state.tasks.filter(t => t.status !== 'done');
  const archive = page === 'archive';
  const counts = { all: active.length, new: active.filter(t => t.status === 'new').length, progress: active.filter(t => t.status === 'progress').length, overdue: active.filter(t => isOverdue(t)).length };
  const filterCount = Object.entries(listFilters).filter(([k, v]) => k !== 'sort' && k !== 'q' && v).length;
  $('#main').innerHTML = hero(archive ? 'כל מה שכבר הושלם' : 'המשימות שלי', archive ? 'כל הפעילויות שבוצעו, עם התיעוד המלא.' : 'כל הפעילויות, התאריכים והעדיפויות. במקום אחד.', `<button class="button primary" data-action="new">${icon('plus')}משימה חדשה</button>`) +
    (archive ? '' : `<section class="stats" aria-label="תמונת מצב"><button class="stat ${!listFilters.status ? 'current' : ''}" data-action="stat" data-status=""><span>משימות פתוחות</span><strong>${counts.all}</strong></button><button class="stat ${listFilters.status === 'new' ? 'current' : ''}" data-action="stat" data-status="new"><span>חדשות</span><strong>${counts.new}</strong></button><button class="stat ${listFilters.status === 'progress' ? 'current' : ''}" data-action="stat" data-status="progress"><span>בשלבי ביצוע</span><strong>${counts.progress}</strong></button><div class="stat overdue"><span>מועד שחלף</span><strong>${counts.overdue}</strong></div></section>`) + backupNotice() +
    (!state.employees.length ? `<aside class="notice">${icon('user')}<p>מתחילים בהוספת העובדים. אפשר לייבא את הרשימה ממערכת סידור העבודה.</p><a class="button secondary" href="#settings">הוספת עובדים</a></aside>` : '') +
    `<div class="toolbar"><label class="search">${icon('search')}<input id="search" type="search" placeholder="חיפוש אובייקט, פעילות או בית סוהר" aria-label="חיפוש משימות" value="${h(listFilters.q)}"></label><button class="button secondary" data-action="toggle-filters" aria-expanded="${showFilters}" aria-controls="list-filter-panel">${icon('filter')}סינון${filterCount ? ` (${filterCount})` : ''}</button></div><div id="list-filter-panel"${showFilters ? '' : ' hidden'}>${filtersMarkup(listFilters, 'list-filters')}</div>
    <div class="section-title"><div><h2>${archive ? 'ארכיון הפעילויות' : 'הפעילויות שלך'}</h2><p id="result-count" aria-live="polite"></p></div><label><span class="hidden">מיון משימות</span><select id="sort" aria-label="מיון משימות"><option value="date"${listFilters.sort === 'date' ? ' selected' : ''}>לפי מועד פעילות</option><option value="priority"${listFilters.sort === 'priority' ? ' selected' : ''}>לפי עדיפות</option><option value="updated"${listFilters.sort === 'updated' ? ' selected' : ''}>עודכנו לאחרונה</option></select></label></div><section id="task-list" class="task-list" aria-label="רשימת משימות"></section><div id="pagination" class="pagination"></div>`;
  bindFilters('list-filters', listFilters, updateList);
  $('#search').addEventListener('input', event => { listFilters.q = event.target.value; shown = 30; updateList(); });
  $('#sort').addEventListener('change', event => { listFilters.sort = event.target.value; updateList(); });
  updateList();
}
function taskCard(t) {
  const lead = state.employees.find(e => e.id === t.lead)?.name || '';
  const dates = [...t.activities].sort((a, b) => a.start.localeCompare(b.start));
  const d = dates[0];
  const range = d.start === d.end ? formatDate(d.start) : `${formatDate(d.start)} – ${formatDate(d.end)}`;
  const extra = dates.length > 1 ? ` · ועוד ${dates.length - 1}` : '';
  return `<article class="task-card ${t.priority} ${t.status}"><div class="card-head"><span class="badge ${t.status}">${STATUS[t.status]}</span><span class="badge ${t.priority}">עדיפות ${PRIORITIES[t.priority]}</span></div><button class="card-open" data-action="detail" data-id="${h(t.id)}" aria-label="פתיחת משימה: ${h(t.object)}"><h3>${h(t.object)}</h3><p class="purpose">${h(t.purpose)}</p></button><div class="card-meta"><span>${icon('pin')}${h(shortPrisonName(t.prisonId))}</span><span>${icon('calendar')}<bdi>${h(range)}</bdi>${extra}</span><span>${icon('user')}${h(lead)}</span></div><div class="card-footer"><span class="${isOverdue(t) ? 'due' : 'kind'}">${isOverdue(t) ? 'מועד הפעילות חלף' : h(t.type)}</span>${t.status === 'done' ? `<button class="button soft" data-action="reopen" data-id="${h(t.id)}">פתיחה מחדש</button>` : `<button class="button soft" data-action="status" data-id="${h(t.id)}" data-status="${t.status === 'new' ? 'progress' : 'done'}">${icon(t.status === 'new' ? 'clock' : 'check')}${t.status === 'new' ? 'התחלת טיפול' : 'סיום והעברה לארכיון'}</button>`}</div></article>`;
}
function updateList() {
  const tasks = filterTasks(state.tasks, listFilters, page === 'archive' ? 'archive' : 'active', state.employees);
  $('#result-count').textContent = `${tasks.length} ${tasks.length === 1 ? 'משימה' : 'משימות'}`;
  const anyFilter = Object.entries(listFilters).some(([key, value]) => key !== 'sort' && value);
  $('#task-list').innerHTML = tasks.length ? tasks.slice(0, shown).map(taskCard).join('') : `<div class="empty"><div class="empty-symbol">${icon(page === 'archive' ? 'archive' : anyFilter ? 'search' : 'tasks')}</div><h2>${anyFilter ? 'לא נמצאו משימות שמתאימות לחיפוש' : page === 'archive' ? 'כאן יישמר כל מה שהשלמת' : 'מקום מסודר לכל פעילות'}</h2><p>${anyFilter ? 'אפשר לשנות את הסינון או לנקות אותו ולנסות שוב.' : page === 'archive' ? 'משימה שתסומן ״בוצע״ תועבר לכאן אוטומטית, יחד עם כל התיעוד שלה.' : 'הוסף את המשימה הראשונה שלך, וקבל תמונה ברורה של מה שצריך לקדם.'}</p><button class="button ${anyFilter ? 'secondary' : 'primary'}" data-action="${anyFilter ? 'clear-all' : 'new'}">${anyFilter ? 'ניקוי החיפוש והסינון' : icon('plus') + 'הוספת משימה'}</button></div>`;
  $('#pagination').innerHTML = tasks.length > shown ? `<button class="button secondary" data-action="load-more">הצגת משימות נוספות (${tasks.length - shown})</button>` : '';
}
function bindFilters(id, filters, callback) {
  const form = $(`#${id}`);
  form.addEventListener('submit', e => e.preventDefault());
  form.addEventListener('input', () => {
    for (const [key, value] of new FormData(form)) filters[key] = value;
    const invalid = filters.from && filters.to && filters.from > filters.to;
    $(`#${id}-error`).textContent = invalid ? 'תאריך הסיום צריך להיות ביום ההתחלה או אחריו.' : '';
    shown = 30; callback();
  });
}
function renderReports() {
  $('#main').innerHTML = hero('דוחות וייצוא', 'המידע שצריך, בדיוק לפי הבחירה שלך.') +
    `<section class="panel"><h2>${icon('filter')}מה לכלול בדוח?</h2><p>בחר מאגר וסינון. כל פרטי המשימות והתיעוד ייכללו בקובץ.</p><div class="export-scope" role="group" aria-label="מאגר הדוח">${[['all', 'הכול'], ['active', 'משימות פעילות'], ['archive', 'ארכיון']].map(([id, label]) => `<button data-action="export-scope" data-scope="${id}" class="${exportScope === id ? 'active' : ''}" aria-pressed="${exportScope === id}">${label}</button>`).join('')}</div>${filtersMarkup(reportFilters, 'report-filters', true)}</section>
    <section class="panel"><div class="report-summary"><div><strong id="export-count">0</strong><p>משימות ייכללו בקובץ</p></div>${icon('export')}</div><div class="buttons"><button class="button primary" data-action="export-xlsx">${icon('download')}הפקת Excel</button><button class="button secondary" data-action="export-csv">הפקת CSV</button></div><p class="privacy-note">${icon('shield')}הקובץ נוצר במכשיר. נתוני המשימות אינם נשלחים לשרת.</p><div id="report-preview"></div></section>`;
  bindFilters('report-filters', reportFilters, updateReports); updateReports();
}
function updateReports() {
  const invalid = reportFilters.from && reportFilters.to && reportFilters.from > reportFilters.to;
  const tasks = invalid ? [] : filterTasks(state.tasks, reportFilters, exportScope, state.employees);
  $('#export-count').textContent = tasks.length;
  document.querySelectorAll('[data-action^="export-"]').forEach(b => { if (b.dataset.action !== 'export-scope') b.disabled = !tasks.length; });
  $('#report-preview').innerHTML = tasks.slice(0, 5).map(t => `<div class="report-preview"><div><strong>${h(t.object)}</strong><br><small>${h(prisonName(t.prisonId))}</small></div><span class="badge ${t.status}">${STATUS[t.status]}</span></div>`).join('') + (tasks.length > 5 ? `<p class="hint">ועוד ${tasks.length - 5} משימות בקובץ</p>` : '');
}
function renderSettings() {
  const active = state.tasks.filter(t => t.status !== 'done').length;
  $('#main').innerHTML = hero('המרחב האישי שלי', 'גיבוי, עובדים והגדרות. השליטה נשארת אצלך.') +
    `<div class="panels"><section class="panel full-width"><h2>${icon('shield')}הנתונים שלי</h2><p>המידע שמור בדפדפן במכשיר הזה בלבד. צור גיבוי ושמור עותק ב״קבצים״, כדי שתוכל לשחזר אותו בעת הצורך.</p><div class="info-grid"><div><span>משימות פעילות</span><strong>${active}</strong></div><div><span>בארכיון</span><strong>${state.tasks.length - active}</strong></div><div><span>עובדים פעילים</span><strong>${state.employees.filter(e => e.active).length}</strong></div></div><div class="buttons"><button class="button primary" data-action="backup">${icon('download')}יצירת גיבוי מלא</button><button class="button secondary" data-action="restore">${icon('upload')}שחזור מגיבוי</button></div><input class="file-input" type="file" id="restore-file" accept=".json,application/json"><p class="backup-date">גיבוי אחרון שנוצר: ${state.lastBackupAt ? h(formatTime(state.lastBackupAt)) : 'עדיין לא נוצר גיבוי'}</p><p class="hint">קובץ הגיבוי כולל עובדים, משימות ותיעוד מלא. שמור אותו במקום פרטי. יצירת קובץ אינה אישור שהוא נשמר — יש להשלים את השמירה בחלון השיתוף.</p></section>
    <section class="panel"><h2>${icon('user')}רשימת העובדים</h2><p>אותה רשימה משמשת לבחירת מוביל הפעילות וסגנו. אפשר לייבא קובץ עובדים או גיבוי ממערכת סידור העבודה.</p><button class="button secondary" data-action="import-employees">${icon('upload')}ייבוא עובדים</button><input class="file-input" type="file" id="employees-file" accept=".json,application/json"><p class="hint">הייבוא מעדכן ומוסיף עובדים, ושומר שיוכים קיימים.</p><form id="add-employee" class="inline-form"><label class="hidden" for="employee-name">שם עובד חדש</label><input id="employee-name" name="name" placeholder="שם עובד חדש" required maxlength="150"><button class="button soft" type="submit" data-save>הוספה</button></form><ul class="settings-list">${state.employees.length ? [...state.employees].sort((a, b) => a.name.localeCompare(b.name, 'he')).map(e => `<li><div><span class="employee-name">${h(e.name)}</span>${e.active ? '' : '<span class="employee-status"> · לא פעיל</span>'}</div><div><button class="button" data-action="rename-employee" data-id="${h(e.id)}" aria-label="עריכת ${h(e.name)}">${icon('edit')}</button><button class="button soft" data-action="toggle-employee" data-id="${h(e.id)}">${e.active ? 'השבתה' : 'הפעלה'}</button></div></li>`).join('') : '<li class="muted">טרם נוספו עובדים</li>'}</ul></section>
    <div><section class="panel"><h2>${icon('tasks')}סוגי פעילות</h2><p>רשימה אישית שאפשר להרחיב לפי הצורך.</p><form id="add-type" class="inline-form"><label class="hidden" for="type-name">סוג פעילות חדש</label><input id="type-name" name="name" placeholder="סוג פעילות חדש" required maxlength="100"><button class="button soft" type="submit" data-save>הוספה</button></form><ul class="settings-list">${state.types.map(t => `<li>${h(t)}</li>`).join('')}</ul></section>
    <section class="panel"><h2>${icon('download')}התקנה ועבודה מקומית</h2><ol><li>פתח את הקישור ב־Safari באייפון.</li><li>לחץ על שיתוף ובחר ״הוסף למסך הבית״. אם מופיע ״פתח כיישום אינטרנט״, הפעל אותו.</li><li>פתח את מסלול מהסמל החדש בזמן שיש אינטרנט, והמתן להודעת המוכנות.</li><li>ייבא את העובדים ובדוק שהמערכת נפתחת גם במצב טיסה.</li></ol><p id="offline-status" class="hint">${offlineStatusText()}</p><button class="button secondary" data-action="persist">בקשת שמירת נתונים מתמשכת</button><p id="persist-status" class="hint">${persistStatusText()}</p><button class="button soft" data-action="update-app">בדיקת עדכונים והפעלה</button><p class="hint">כדי לחזור לאותו מידע, השתמש תמיד באותו סמל ובאותה כתובת. לא מומלץ לעבוד בגלישה פרטית.</p></section></div>
    <section class="panel full-width"><h2>${icon('pin')}רשימת מתקני הכליאה</h2><div class="source-list"><p>${PRISONS.length} רשומות ממקורות רשמיים. נבדק ב־${formatDate(CATALOG_CHECKED)}. החיפוש מזהה גם שמות קודמים, למשל רמון ונפחא תחת גנות וקציעות תחת לביא.</p><a href="${CATALOG_URL}" target="_blank" rel="noopener noreferrer">קטלוג היחידות באתר שב״ס</a><p>24 שמות מופיעים בקטלוג שנבדק. שישה מתקנים נוספים מופיעים בדוחות רשמיים קודמים; מעמדם העדכני לא אומת בקטלוג: אשל, דקל, דמון, חרמון, מעשיהו ואוהלי קידר.</p><a href="${PREVIOUS_REPORT_URL}" target="_blank" rel="noopener noreferrer">דוח שב״ס — מקור משלים</a><details><summary>הצגת רשימת המתקנים</summary><ul>${PRISONS.map(p => `<li>${h(p.name)}${p.aliases.length ? ` · ${h(p.aliases.join(', '))}` : ''}${p.previousSource ? ' (מקור משלים)' : ''}</li>`).join('')}</ul></details></div></section></div><p class="privacy-note">${icon('shield')}מסלול 1.0 · אין סנכרון ענן, פרסומות או שירותי מעקב. קבצים שתייצא יישמרו במקום שתבחר.</p>`;
  $('#add-employee').addEventListener('submit', async event => {
    event.preventDefault(); const name = new FormData(event.target).get('name').trim();
    if (!name) return;
    if (state.employees.some(e => e.name === name)) return toast('העובד כבר קיים ברשימה.', true);
    if (await commit({ ...state, employees: [...state.employees, { id: uid(), name, active: true }] })) { render(); toast('העובד נוסף'); }
  });
  $('#add-type').addEventListener('submit', async event => {
    event.preventDefault(); const name = new FormData(event.target).get('name').trim();
    if (!name) return;
    if (state.types.includes(name)) return toast('סוג הפעילות כבר קיים.', true);
    if (await commit({ ...state, types: [...state.types, name] })) { render(); toast('סוג הפעילות נוסף'); }
  });
  $('#restore-file').addEventListener('change', event => handleRestore(event.target.files[0]));
  $('#employees-file').addEventListener('change', event => handleEmployeeImport(event.target.files[0]));
}
const offlineStatusText = () => offlineReady ? 'המערכת מוכנה לעבודה ללא אינטרנט במכשיר הזה.' : 'ההכנה לעבודה ללא אינטרנט עדיין לא הושלמה. נדרש חיבור ראשוני לכתובת מאובטחת.';
const persistStatusText = () => storagePersisted === true ? 'שמירה מתמשכת אושרה. עדיין מומלץ ליצור גיבוי.' : storagePersisted === false ? 'שמירה מתמשכת לא אושרה. הנתונים נשמרים מקומית, אך ייתכן פינוי בידי הדפדפן. הקפד על גיבוי.' : 'אפשר לבקש מהדפדפן להגן על האחסון מפינוי אוטומטי. מחיקה ידנית של נתוני האתר עדיין תמחק את המידע.';
function render() {
  if (!state) return;
  nav();
  if (page === 'tasks' || page === 'archive') renderList();
  else if (page === 'export') renderReports();
  else renderSettings();
}
function activityRow(a, index) {
  return `<div class="date-row"><label class="field"><span>מתאריך</span><input name="activity-start" type="date" value="${h(a.start)}" required min="1900-01-01" max="2200-12-31" aria-label="מועד ${index + 1}: מתאריך"></label><label class="field"><span>עד תאריך</span><input name="activity-end" type="date" value="${h(a.end)}" required min="1900-01-01" max="2200-12-31" aria-label="מועד ${index + 1}: עד תאריך"></label><button type="button" class="icon-button" data-action="remove-date" aria-label="הסרת מועד ${index + 1}">${icon('close')}</button></div>`;
}
function formSnapshot() { const form = $('#task-form'); return form ? JSON.stringify([...new FormData(form)]) : ''; }
async function closeTaskForm() {
  if (formSnapshot() !== originalForm && !await confirmDialog('לסגור את הטופס?', 'יש בטופס שינויים שטרם נשמרו.', 'סגירה ללא שמירה', true)) return;
  $('#task-dialog').close();
}
function openTaskForm(id) {
  if (busy) return;
  const t = id ? state.tasks.find(t => t.id === id) : null;
  if (id && !t) return;
  if ($('#detail-dialog').open) $('#detail-dialog').close();
  const blank = { receivedDate: today(), startDate: today(), purpose: '', object: '', prisonId: '', type: state.types[0] || DEFAULT_TYPES[0], activities: [{ start: today(), end: today() }], lead: '', deputy: '', priority: 'normal', status: 'new' };
  const fields = t || blank;
  formRevision = state.revision;
  $('#task-dialog-content').innerHTML = `<div class="sheet-header"><div><h2>${t ? 'עריכת משימה' : 'משימה חדשה'}</h2><p>כל הפרטים לפעילות מסודרת</p></div><button class="icon-button" data-action="close-form" aria-label="סגירת הטופס">${icon('close')}</button></div><form id="task-form" data-id="${h(t?.id || '')}"><div class="sheet-body"><p class="required-note">השדות נדרשים, למעט סגן מוביל והערת תיעוד.</p><p id="task-error" class="form-error" role="alert" tabindex="-1"></p>${!state.employees.some(e => e.active) ? '<div class="notice warning"><p>יש להוסיף או לייבא עובדים בהגדרות לפני שמירת המשימה.</p></div>' : ''}
    <fieldset class="form-section"><legend>פרטי הפעילות</legend><div class="form-grid"><label class="field wide"><span>מטרת הפעילות</span><textarea name="purpose" placeholder="מה צריך לבצע ומה התוצאה הרצויה?" maxlength="4000" required>${h(fields.purpose)}</textarea></label><label class="field wide"><span>אובייקט</span><input name="object" list="objects" placeholder="שם הגוף, האתר או הנושא" maxlength="200" value="${h(fields.object)}" required><datalist id="objects">${[...new Set(state.tasks.map(t => t.object))].map(o => `<option value="${h(o)}"></option>`).join('')}</datalist></label><label class="field wide"><span>ביס״ר</span><select name="prisonId" required>${prisonOptions(fields.prisonId).replace('כל בתי הסוהר', 'בחר בית סוהר')}</select><small id="prison-note"></small></label><label class="field"><span>סוג פעילות</span><select name="type" required>${[...new Set([...state.types, fields.type])].map(type => `<option${fields.type === type ? ' selected' : ''}>${h(type)}</option>`).join('')}</select></label><label class="field"><span>עדיפות פעילות</span><select name="priority">${Object.entries(PRIORITIES).map(([id, label]) => `<option value="${id}"${fields.priority === id ? ' selected' : ''}>${label}</option>`).join('')}</select></label></div></fieldset>
    <fieldset class="form-section"><legend>תאריכים ומועדים</legend><div class="form-grid"><label class="field"><span>תאריך קבלת פעילות</span><input name="receivedDate" type="date" value="${fields.receivedDate}" required min="1900-01-01" max="2200-12-31"></label><label class="field"><span>תאריך תחילת פעילות</span><input name="startDate" type="date" value="${fields.startDate}" required min="1900-01-01" max="2200-12-31"></label><div class="wide"><span class="field-label">תאריכי פעילות</span><div id="activity-rows">${fields.activities.map(activityRow).join('')}</div><button type="button" class="button secondary" data-action="add-date">${icon('plus')}הוספת מועד נוסף</button><p class="hint">לפעילות ביום אחד, בחר אותו תאריך בהתחלה ובסיום.</p></div></div></fieldset>
    <fieldset class="form-section"><legend>אחריות ומעקב</legend><div class="form-grid"><label class="field"><span>מוביל פעילות</span><select name="lead" required>${employeeOptions(fields.lead)}</select></label><label class="field"><span>סגן מוביל פעילות</span><select name="deputy">${employeeOptions(fields.deputy, 'ללא סגן')}</select></label><label class="field wide"><span>שלב הטיפול</span><select name="status">${Object.entries(STATUS).map(([id, label]) => `<option value="${id}"${fields.status === id ? ' selected' : ''}>${label}${id === 'done' ? ' · העברה לארכיון' : ''}</option>`).join('')}</select></label><label class="field wide"><span>הערת תיעוד (רשות)</span><textarea name="note" placeholder="עדכון, החלטה או הצעד הבא" maxlength="5000"></textarea></label></div></fieldset></div><div class="sheet-actions"><button type="submit" class="button primary" data-save>${icon('check')}שמירת משימה</button><button type="button" class="button secondary" data-action="close-form">ביטול</button></div></form>`;
  const prisonSelect = $('#task-form [name=prisonId]');
  const searchLabel = document.createElement('label');
  searchLabel.className = 'field wide';
  searchLabel.innerHTML = '<span>חיפוש בית סוהר</span><input type="search" id="prison-search" placeholder="חיפוש לפי שם נוכחי או קודם" autocomplete="off">';
  prisonSelect.closest('label').before(searchLabel);
  $('#prison-search').addEventListener('input', event => {
    const normalize = value => value.toLocaleLowerCase('he').replace(/[״׳"']/g, '');
    const query = normalize(event.target.value.trim());
    const selected = prisonSelect.value;
    const matches = PRISONS.filter(p => p.id === selected || normalize([p.name, ...p.aliases].join(' ')).includes(query));
    prisonSelect.innerHTML = '<option value="">בחר בית סוהר</option>' + matches.map(p => `<option value="${p.id}"${selected === p.id ? ' selected' : ''}>${h(p.name)}</option>`).join('');
  });
  $('#activity-rows').addEventListener('change', event => {
    if (event.target.name === 'activity-start') {
      const end = event.target.closest('.date-row').querySelector('[name=activity-end]');
      if (!end.value || end.value < event.target.value) end.value = event.target.value;
    }
  });
  const note = () => { const p = PRISONS.find(p => p.id === prisonSelect.value); $('#prison-note').textContent = p?.previousSource ? 'מתקן ממקור רשמי קודם; מעמדו העדכני לא אומת בקטלוג היחידות.' : p?.aliases.length ? `שמות נוספים: ${p.aliases.join(', ')}` : ''; };
  $('#task-form [name=prisonId]').addEventListener('change', note); note();
  $('#task-form').addEventListener('submit', saveTaskForm);
  originalForm = formSnapshot();
  $('#task-dialog').showModal(); $('#task-dialog').scrollTop = 0;
}
async function saveTaskForm(event) {
  event.preventDefault();
  if (busy) return;
  const form = event.target, values = new FormData(form), id = form.dataset.id;
  const previous = id ? state.tasks.find(t => t.id === id) : null;
  try {
    const fields = Object.fromEntries(values);
    const starts = values.getAll('activity-start'), ends = values.getAll('activity-end');
    fields.activities = starts.map((start, i) => ({ start, end: ends[i] }));
    const task = makeTask(fields, state.employees, previous);
    if (task.status === 'done' && previous?.status !== 'done' && !await confirmDialog('להשלים את המשימה?', 'המשימה תסומן ״בוצע״ ותועבר לארכיון עם כל התיעוד שלה.', 'השלמה והעברה לארכיון')) return;
    const next = { ...state, tasks: id ? state.tasks.map(t => t.id === id ? task : t) : [...state.tasks, task] };
    if (await commit(next, formRevision)) { $('#task-dialog').close(); render(); toast(task.status === 'done' ? 'המשימה הושלמה ונשמרה בארכיון' : 'המשימה נשמרה במכשיר'); }
  } catch (err) { $('#task-error').textContent = err.message; $('#task-error').focus(); }
}
function openDetail(id) {
  const task = state.tasks.find(t => t.id === id); if (!task) return;
  detailId = id;
  const name = id => state.employees.find(e => e.id === id)?.name || 'לא הוגדר';
  $('#detail-dialog-content').innerHTML = `<div class="sheet-header"><div><span class="badge ${task.status}">${STATUS[task.status]}</span><p>${h(prisonName(task.prisonId))}</p></div><button class="icon-button" data-action="close-detail" aria-label="סגירת פרטי המשימה">${icon('close')}</button></div><div class="sheet-body"><h2 class="detail-title">${h(task.object)}</h2><p class="detail-purpose">${h(task.purpose)}</p><dl class="details-grid"><div><dt>מוביל פעילות</dt><dd>${h(name(task.lead))}</dd></div><div><dt>סגן מוביל</dt><dd>${task.deputy ? h(name(task.deputy)) : 'ללא סגן'}</dd></div><div><dt>תאריך קבלת פעילות</dt><dd>${formatDate(task.receivedDate)}</dd></div><div><dt>תאריך תחילת פעילות</dt><dd>${formatDate(task.startDate)}</dd></div><div><dt>סוג פעילות</dt><dd>${h(task.type)}</dd></div><div><dt>עדיפות</dt><dd><span class="badge ${task.priority}">${PRIORITIES[task.priority]}</span></dd></div><div class="full-width"><dt>תאריכי פעילות</dt><dd>${task.activities.map(a => `<div><bdi>${formatDate(a.start)}${a.end !== a.start ? ` – ${formatDate(a.end)}` : ''}</bdi></div>`).join('')}</dd></div>${task.completedAt ? `<div class="full-width"><dt>הושלמה בתאריך</dt><dd>${formatTime(task.completedAt)}</dd></div>` : ''}</dl><h3>שלב הטיפול</h3><div class="detail-status">${Object.entries(STATUS).map(([status, label]) => `<button class="button secondary ${task.status === status ? 'selected' : ''}" data-action="status" data-id="${h(task.id)}" data-status="${status}" aria-pressed="${task.status === status}">${label}</button>`).join('')}</div><h3>תיעוד והתקדמות</h3><form id="note-form"><label class="hidden" for="note-text">הערת התקדמות</label><textarea id="note-text" name="note" placeholder="מה התקדם? הוסף עדכון למשימה…" maxlength="5000" required></textarea><button class="button soft" type="submit" data-save>הוספת עדכון</button></form><ol class="timeline">${[...task.history].reverse().map(entry => `<li><time datetime="${h(entry.at)}">${h(formatTime(entry.at))}</time><p>${h(entry.text)}</p></li>`).join('')}</ol></div><div class="sheet-actions"><button class="button primary" data-action="edit" data-id="${h(id)}">${icon('edit')}עריכת פרטים</button><button class="button secondary" data-action="close-detail">סגירה</button></div>`;
  $('#note-form').addEventListener('submit', async event => {
    event.preventDefault();
    try { const updated = addNote(state.tasks.find(t => t.id === id), new FormData(event.target).get('note'), state.employees); if (await commit({ ...state, tasks: state.tasks.map(t => t.id === id ? updated : t) })) { render(); openDetail(id); toast('העדכון נוסף לתיעוד'); } } catch (err) { toast(err.message, true); }
  });
  if (!$('#detail-dialog').open) { $('#detail-dialog').showModal(); $('#detail-dialog').scrollTop = 0; }
}
function confirmDialog(title, message, label = 'אישור', danger = false) {
  return new Promise(resolve => {
    const dialog = $('#confirm-dialog');
    $('#confirm-dialog-content').innerHTML = `<h2>${h(title)}</h2><p>${h(message)}</p><div class="buttons"><button id="confirm-yes" class="button ${danger ? 'danger' : 'primary'}">${h(label)}</button><button id="confirm-no" class="button secondary" autofocus>ביטול</button></div>`;
    const done = value => { dialog.close(); dialog.removeEventListener('cancel', cancel); resolve(value); };
    const cancel = event => { event.preventDefault(); done(false); };
    $('#confirm-yes').onclick = () => done(true); $('#confirm-no').onclick = () => done(false);
    dialog.addEventListener('cancel', cancel); dialog.showModal();
  });
}
async function changeStatus(id, status) {
  if (busy) return;
  const task = state.tasks.find(t => t.id === id); if (!task || task.status === status) return;
  const revision = state.revision;
  if (status === 'done' && !await confirmDialog('הפעילות הסתיימה?', 'המשימה תסומן ״בוצע״ ותועבר לארכיון. כל הפרטים והעדכונים יישמרו.', 'השלמה והעברה לארכיון')) return;
  if (task.status === 'done' && !await confirmDialog('לפתוח את המשימה מחדש?', 'המשימה תחזור לרשימת המשימות הפעילות. התיעוד הקודם יישמר.', 'פתיחה מחדש')) return;
  const updated = transitionTask(task, status, state.employees);
  if (await commit({ ...state, tasks: state.tasks.map(t => t.id === id ? updated : t) }, revision)) {
    render(); if ($('#detail-dialog').open) openDetail(id);
    toast(status === 'done' ? 'הושלם. התיעוד עבר לארכיון' : 'שלב הטיפול עודכן');
  }
}
async function saveFile(content, filename, mime) {
  const file = new File([content], filename, { type: mime });
  if (navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file], title: filename }); return true; }
    catch (err) { if (err.name === 'AbortError') return false; /* fall through to download */ }
  }
  const url = URL.createObjectURL(file), anchor = document.createElement('a');
  anchor.href = url; anchor.download = filename; document.body.append(anchor); anchor.click(); anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
  return true;
}
async function backup() {
  if (busy) return false;
  const revision = state.revision;
  const at = new Date().toISOString();
  const next = { ...state, lastBackupAt: at };
  const saved = await saveFile(makeBackup(next), `maslul-backup-${today()}-${at.slice(11, 19).replace(/:/g, '')}.json`, 'application/json');
  if (!saved) return false;
  if (await commit(next, revision)) { render(); toast('קובץ הגיבוי נוצר. יש להשלים את שמירתו ב״קבצים״'); return true; }
  return false;
}
async function readFile(file) {
  if (!file) return null;
  if (file.size > MAX_IMPORT_BYTES) throw new Error('הקובץ גדול מדי. הגודל המרבי הוא 20MB.');
  return file.text();
}
async function handleRestore(file) {
  try {
    const content = await readFile(file); if (content === null) return;
    const incoming = parseBackup(content);
    const revision = state.revision;
    const message = `בקובץ: ${incoming.tasks.length} משימות ו־${incoming.employees.length} עובדים.\nהשחזור יחליף את כל הנתונים המקומיים במידע שבקובץ.\n${state.tasks.length || state.employees.length ? 'לפני ההחלפה ייפתח חלון לשמירת גיבוי של המידע הקיים. שמור אותו לפני שתמשיך.' : 'לא קיימים נתונים מקומיים להחלפה.'}`;
    if (!await confirmDialog('שחזור גיבוי מלא', message, 'המשך לשחזור', true)) return;
    if (state.tasks.length || state.employees.length) {
      if (!await saveFile(makeBackup(state), `maslul-before-restore-${today()}.json`, 'application/json')) return;
      if (!await confirmDialog('הגיבוי הקיים נשמר?', 'ודא ששמרת את קובץ הגיבוי של המידע הקיים. כעת ניתן להחליף את הנתונים.', 'שחזור והחלפת הנתונים', true)) return;
    }
    if (await commit(incoming, revision)) { render(); toast('הגיבוי שוחזר בהצלחה'); }
  } catch (err) { toast(`השחזור לא בוצע: ${err.message}`, true); }
  finally { const el = $('#restore-file'); if (el) el.value = ''; }
}
async function handleEmployeeImport(file) {
  try {
    const content = await readFile(file); if (content === null) return;
    const incoming = parseEmployees(content), revision = state.revision;
    if (!await confirmDialog('ייבוא רשימת עובדים', `נמצאו ${incoming.length} עובדים. שמות וסטטוס פעילות של עובדים קיימים יעודכנו, ועובדים חדשים יתווספו. משימות קיימות לא יימחקו.`, 'ייבוא עובדים')) return;
    if (await commit({ ...state, employees: mergeEmployees(state.employees, incoming) }, revision)) { render(); toast('רשימת העובדים עודכנה במכשיר'); }
  } catch (err) { toast(`הייבוא לא בוצע: ${err.message}`, true); }
  finally { const el = $('#employees-file'); if (el) el.value = ''; }
}
async function exportReport(type) {
  if (reportFilters.from && reportFilters.to && reportFilters.from > reportFilters.to) return toast('טווח התאריכים אינו תקין.', true);
  const tasks = filterTasks(state.tasks, reportFilters, exportScope, state.employees);
  if (!tasks.length) return toast('אין משימות לייצוא לפי הסינון הנוכחי.');
  const rows = exportRows(tasks, state.employees);
  const file = type === 'xlsx' ? makeXLSX(rows) : makeCSV(rows);
  if (await saveFile(file, `maslul-report-${today()}.${type}`, type === 'xlsx' ? 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' : 'text/csv;charset=utf-8')) toast(`נוצר דוח עם ${tasks.length} משימות`);
}
async function renameEmployee(id) {
  const employee = state.employees.find(e => e.id === id); if (!employee) return;
  const revision = state.revision;
  const dialog = $('#confirm-dialog');
  $('#confirm-dialog-content').innerHTML = `<h2>עריכת שם עובד</h2><form id="rename-form"><label class="field"><span>שם מלא</span><input name="name" value="${h(employee.name)}" maxlength="150" required></label><p class="hint">השם יעודכן גם בתצוגת המשימות המשויכות לעובד.</p><div class="buttons"><button class="button primary" type="submit" data-save>שמירה</button><button type="button" id="rename-cancel" class="button secondary">ביטול</button></div></form>`;
  $('#rename-cancel').onclick = () => dialog.close();
  $('#rename-form').onsubmit = async event => {
    event.preventDefault(); const name = new FormData(event.target).get('name').trim(); if (!name) return;
    if (state.employees.some(e => e.id !== id && e.name === name)) return toast('קיים עובד נוסף בשם הזה.', true);
    if (await commit({ ...state, employees: state.employees.map(e => e.id === id ? { ...e, name } : e) }, revision)) { dialog.close(); render(); toast('שם העובד עודכן'); }
  };
  dialog.showModal();
}
async function initializeOffline() {
  if (!('serviceWorker' in navigator) || !window.isSecureContext) return;
  try {
    swRegistration = await navigator.serviceWorker.getRegistration('./');
    try { swRegistration = await navigator.serviceWorker.register('./sw.js', { scope: './', updateViaCache: 'none' }); }
    catch (err) { if (!swRegistration?.active) throw err; }
    await navigator.serviceWorker.ready;
    const cacheNames = await caches.keys();
    offlineReady = cacheNames.some(name => name.startsWith('maslul-shell-'));
    if (offlineReady) toast('מסלול מוכן לעבודה ללא אינטרנט');
    if ($('#offline-status')) $('#offline-status').textContent = offlineStatusText();
    swRegistration.addEventListener('updatefound', () => {
      const installing = swRegistration.installing;
      installing?.addEventListener('statechange', () => { if (installing.state === 'installed' && navigator.serviceWorker.controller) { toast('עדכון מוכן. אפשר להפעיל אותו דרך ההגדרות.'); if (page === 'settings') renderSettings(); } });
    });
    if (navigator.storage?.persisted) storagePersisted = await navigator.storage.persisted();
    if ($('#persist-status')) $('#persist-status').textContent = persistStatusText();
  } catch { toast('ההכנה לעבודה ללא אינטרנט לא הושלמה. התחבר לאינטרנט ופתח מחדש.', true); }
}

document.addEventListener('click', async event => {
  const button = event.target.closest('[data-action]'); if (!button || button.disabled) return;
  const { action, id, status } = button.dataset;
  try {
    if (action === 'reload') location.reload();
    else if (action === 'new') openTaskForm();
    else if (action === 'edit') openTaskForm(id);
    else if (action === 'detail') openDetail(id);
    else if (action === 'close-detail') $('#detail-dialog').close();
    else if (action === 'close-form') await closeTaskForm();
    else if (action === 'status' || action === 'reopen') await changeStatus(id, status || 'progress');
    else if (action === 'toggle-filters') { showFilters = !showFilters; $('#list-filter-panel').hidden = !showFilters; button.setAttribute('aria-expanded', String(showFilters)); }
    else if (action === 'reset-filters') { const filters = button.dataset.target === 'report' ? reportFilters : listFilters; for (const key of Object.keys(filters)) if (key !== 'sort') filters[key] = ''; render(); }
    else if (action === 'clear-all') { for (const key of Object.keys(listFilters)) if (key !== 'sort') listFilters[key] = ''; render(); }
    else if (action === 'stat') { listFilters.status = status; render(); }
    else if (action === 'load-more') { shown += 30; updateList(); }
    else if (action === 'add-date') { const rows = $('#activity-rows'); if (rows.children.length >= 100) return toast('אפשר להוסיף עד 100 מועדים.', true); rows.insertAdjacentHTML('beforeend', activityRow({ start: today(), end: today() }, rows.children.length)); }
    else if (action === 'remove-date') { if ($('#activity-rows').children.length > 1) button.closest('.date-row').remove(); else toast('יש להשאיר לפחות מועד פעילות אחד.'); }
    else if (action === 'backup') await backup();
    else if (action === 'restore') $('#restore-file').click();
    else if (action === 'import-employees') $('#employees-file').click();
    else if (action === 'rename-employee') await renameEmployee(id);
    else if (action === 'toggle-employee') { const employees = state.employees.map(e => e.id === id ? { ...e, active: !e.active } : e); if (await commit({ ...state, employees })) { render(); toast('סטטוס העובד עודכן. שיוכים קיימים נשמרו.'); } }
    else if (action === 'export-scope') { exportScope = button.dataset.scope; renderReports(); }
    else if (action === 'export-xlsx' || action === 'export-csv') await exportReport(action.slice(7));
    else if (action === 'persist') { storagePersisted = navigator.storage?.persist ? await navigator.storage.persist() : false; $('#persist-status').textContent = persistStatusText(); }
    else if (action === 'update-app') {
      if (swRegistration?.waiting) { if (!await confirmDialog('להפעיל עדכון?', 'הנתונים המקומיים יישמרו והמערכת תיפתח מחדש.', 'הפעלת עדכון')) return; navigator.serviceWorker.addEventListener('controllerchange', () => location.reload(), { once: true }); swRegistration.waiting.postMessage({ type: 'ACTIVATE_UPDATE' }); }
      else { await swRegistration?.update(); toast('בוצעה בדיקת עדכונים.'); }
    }
  } catch (err) { toast(err.message || 'הפעולה לא הושלמה.', true); }
});
$('#task-dialog').addEventListener('cancel', event => { event.preventDefault(); closeTaskForm(); });
window.addEventListener('beforeunload', event => { if ($('#task-dialog').open && formSnapshot() !== originalForm) { event.preventDefault(); event.returnValue = ''; } });
window.addEventListener('hashchange', () => {
  const requested = location.hash.slice(1);
  if (!['tasks', 'archive', 'export', 'settings'].includes(requested)) return;
  page = requested; listFilters.status = ''; shown = 30; render(); window.scrollTo(0, 0);
});
async function refreshFromDisk() {
  if (!db || busy) return;
  try {
    const latest = await readState(db);
    if (latest.revision === state.revision) return;
    if ($('#task-dialog').open || $('#detail-dialog').open || $('#confirm-dialog').open) { toast('המידע עודכן בחלון אחר. סגור את הטופס ופתח מחדש כדי לעבוד עם הגרסה העדכנית.', true); return; }
    state = latest; render();
  } catch (err) { toast(err.message, true); }
}
channel?.addEventListener('message', refreshFromDisk);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') refreshFromDisk(); });
$('#task-dialog').addEventListener('close', refreshFromDisk);
$('#detail-dialog').addEventListener('close', () => { detailId = null; refreshFromDisk(); });
try { db = await openDatabase(); state = await readState(db); render(); initializeOffline(); } catch (err) { fatal(err); }
