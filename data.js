export const CATALOG_URL = 'https://www.gov.il/he/departments/PublicBodies/?OfficeId=c3f24c3b-9940-45c2-82a1-c4be2087bf99';
export const CATALOG_CHECKED = '2026-12-23';
const current = [
  ['eilat', 'בית מעצר אילת', 'דרום', []],
  ['hadarim', 'בית מעצר הדרים', 'מרכז', []],
  ['jerusalem', 'בית מעצר ירושלים', 'מרכז', ['מגרש הרוסים']],
  ['nitzan', 'בית מעצר ניצן מגן', 'מרכז', ['ניצן', 'מג״ן', 'מר״ש', 'מרכז רפואי שב״ס']],
  ['petah-tikva', 'בית מעצר פתח תקווה', 'מרכז', ['פתח תקוה']],
  ['kishon', 'בית מעצר קישון', 'צפון', ['ג׳למה', 'גליל', 'שלוחת עכו']],
  ['shikma', 'בית מעצר שקמה', 'דרום', ['אשקלון']],
  ['tel-aviv', 'בית מעצר תל אביב', 'מרכז', ['אבו כביר']],
  ['ofek', 'בית סוהר אופק', 'מרכז', []],
  ['ayalon', 'בית סוהר איילון', 'מרכז', []],
  ['ela', 'בית סוהר אלה', 'דרום', []],
  ['givon', 'בית סוהר גבעון', 'מרכז', []],
  ['gilboa', 'בית סוהר גלבוע', 'צפון', []],
  ['ganot', 'בית סוהר גנות', 'דרום', ['רמון', 'נפחא']],
  ['hasharon', 'בית סוהר השרון', 'מרכז', []],
  ['carmel', 'בית סוהר כרמל', 'צפון', ['עתלית']],
  ['lavi', 'בית סוהר לביא', 'דרום', ['קציעות']],
  ['megiddo', 'בית סוהר מגידו', 'צפון', []],
  ['neve-tirza', 'בית סוהר נווה תרצה', 'מרכז', ['נוה תרצה']],
  ['saharonim', 'בית סוהר סהרונים', 'דרום', []],
  ['ofer', 'בית סוהר עופר', 'מרכז', []],
  ['tzalmon', 'בית סוהר צלמון', 'צפון', []],
  ['rimonim', 'בית סוהר רימונים', 'מרכז', []],
  ['shita', 'בית סוהר שטה', 'צפון', ['שיטה']]
];
// These facilities appear in previous official IPS reports. Their current
// organizational status was not established by the current units directory.
const supplemental = [
  ['eshel', 'בית סוהר אשל', 'דרום', []],
  ['dekel', 'בית סוהר דקל', 'דרום', []],
  ['damon', 'בית סוהר דמון', 'צפון', []],
  ['hermon', 'בית סוהר חרמון', 'צפון', []],
  ['maasiyahu', 'בית סוהר מעשיהו', 'מרכז', []],
  ['ohalei-kedar', 'בית מעצר אוהלי קידר', 'דרום', ['אוהלי קדר', 'אהל קידר']]
];
export const PREVIOUS_REPORT_URL = 'https://www.gov.il/BlobFolder/generalpage/hofesh_meida/he/%D7%93%D7%95%D7%97%20%D7%A9%D7%A0%D7%AA%D7%99%202020.pdf';
export const PRISONS = [...current.map(row => [...row, false]), ...supplemental.map(row => [...row, true])]
  .map(([id, name, district, aliases, previousSource]) => ({ id, name, district, aliases, previousSource }))
  .sort((a, b) => a.name.localeCompare(b.name, 'he'));
export const STATUS = { new: 'חדשה', progress: 'בשלבי ביצוע', done: 'בוצע' };
export const PRIORITIES = { low: 'נמוכה', normal: 'רגילה', high: 'גבוהה', urgent: 'דחופה' };
export const DEFAULT_TYPES = ['ביקור', 'בדיקה', 'הדרכה', 'ישיבה', 'מעקב', 'אחר'];
