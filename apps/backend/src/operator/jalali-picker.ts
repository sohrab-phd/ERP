import { JALALI_LEAP_YEARS } from './jalali-profile.js';

export interface JalaliDate {
  year: number;
  month: number;
  day: number;
}

const firstYear = 1206;
const lastYear = 1498;
const leaps = new Set(JALALI_LEAP_YEARS);
const monthNames = [
  'فروردین',
  'اردیبهشت',
  'خرداد',
  'تیر',
  'مرداد',
  'شهریور',
  'مهر',
  'آبان',
  'آذر',
  'دی',
  'بهمن',
  'اسفند',
] as const;
const weekdayNames = ['شنبه', 'یکشنبه', 'دوشنبه', 'سه‌شنبه', 'چهارشنبه', 'پنجشنبه', 'جمعه'];
const weekdayShortNames = ['ش', 'ی', 'د', 'س', 'چ', 'پ', 'ج'];
const daysFromYearStart = (month: number) =>
  month <= 7 ? (month - 1) * 31 : 186 + (month - 7) * 30;
const yearStarts = [0];
for (let year = firstYear; year <= lastYear; year++)
  yearStarts.push(yearStarts.at(-1)! + (leaps.has(year) ? 366 : 365));

export function jalaliMonthLength(year: number, month: number): number {
  if (year < firstYear || year > lastYear || month < 1 || month > 12) return 0;
  return month <= 6 ? 31 : month <= 11 ? 30 : leaps.has(year) ? 30 : 29;
}

export function parseJalaliDate(value: string): JalaliDate | undefined {
  if (value.length !== 10 || !/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/u.test(value)) return;
  const year = Number(value.slice(0, 4));
  const month = Number(value.slice(5, 7));
  const day = Number(value.slice(8, 10));
  if (day >= 1 && day <= jalaliMonthLength(year, month)) return { year, month, day };
}

export function formatJalaliDate({ year, month, day }: JalaliDate): string {
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function dayOrdinal(date: JalaliDate): number {
  return yearStarts[date.year - firstYear]! + daysFromYearStart(date.month) + date.day - 1;
}

function dateAtOrdinal(ordinal: number): JalaliDate | undefined {
  if (ordinal < 0 || ordinal >= yearStarts.at(-1)!) return;
  const index = yearStarts.findIndex((start) => start > ordinal) - 1;
  const year = firstYear + index;
  let day = ordinal - yearStarts[index]! + 1;
  let month = 1;
  while (day > jalaliMonthLength(year, month)) day -= jalaliMonthLength(year, month++);
  return { year, month, day };
}

// Official University of Tehran calendar for 1405: Farvardin 1 was Saturday, 21 March 2026.
// Compute every shown weekday from the accepted leap profile and this single anchor.
const anchor = dayOrdinal({ year: 1405, month: 1, day: 1 });
export function jalaliWeekday(date: JalaliDate): number {
  return (((dayOrdinal(date) - anchor) % 7) + 7) % 7;
}

export function shiftJalaliDays(date: JalaliDate, days: number): JalaliDate | undefined {
  return dateAtOrdinal(dayOrdinal(date) + days);
}

export function shiftJalaliMonths(date: JalaliDate, months: number): JalaliDate | undefined {
  const offset = date.year * 12 + date.month - 1 + months;
  const year = Math.floor(offset / 12);
  const month = offset - year * 12 + 1;
  const length = jalaliMonthLength(year, month);
  if (length) return { year, month, day: Math.min(date.day, length) };
}

function todayInTehran(): JalaliDate {
  const parts = new Intl.DateTimeFormat('en-GB', {
    calendar: 'gregory',
    numberingSystem: 'latn',
    timeZone: 'Asia/Tehran',
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
  }).formatToParts();
  const read = (type: string) => Number(parts.find((item) => item.type === type)?.value);
  const elapsed =
    (Date.UTC(read('year'), read('month') - 1, read('day')) - Date.UTC(2026, 2, 21)) / 86400000;
  const view = Math.min(Math.max(anchor + elapsed, 0), yearStarts.at(-1)! - 1);
  return dateAtOrdinal(view)!;
}

const number = new Intl.NumberFormat('fa-IR', { useGrouping: false });
function make<K extends keyof HTMLElementTagNameMap>(tag: K, text?: string) {
  const element = document.createElement(tag);
  if (text !== undefined) element.textContent = text;
  return element;
}

function button(text: string) {
  const control = make('button', text);
  control.type = 'button';
  return control;
}

export function attachJalaliPicker(input: HTMLInputElement, container: HTMLElement, options: { representation?: 'gregorian' } = {}): void {
  container.className = (container.className + ' jalali-calendar-field').trim();
  input.spellcheck = false;
  // Keep the input writable to native form validation while preventing text entry.
  input.addEventListener('beforeinput', (event) => event.preventDefault());
  input.addEventListener('paste', (event) => event.preventDefault());
  input.addEventListener('drop', (event) => event.preventDefault());
  const gregorian = options.representation === 'gregorian';
  const base = Date.UTC(2026, 2, 21);
  const encode = (value: JalaliDate) => gregorian ? new Date(base + (dayOrdinal(value) - anchor) * 86400000).toISOString().slice(0, 10) : formatJalaliDate(value);
  const decode = (value: string): JalaliDate | undefined => {
    if (!gregorian) return parseJalaliDate(value);
    if (!/^\d{4}-\d{2}-\d{2}$/u.test(value)) return;
    const time = Date.parse(value + 'T00:00:00.000Z');
    if (!Number.isFinite(time) || new Date(time).toISOString().slice(0,10) !== value) return;
    return dateAtOrdinal(anchor + (time - base) / 86400000);
  };
  const trigger = button('▦');
  trigger.className = 'jalali-calendar-trigger';
  trigger.setAttribute('aria-label', 'باز کردن تقویم جلالی');
  trigger.setAttribute('aria-haspopup', 'dialog');
  trigger.setAttribute('aria-expanded', 'false');

  const dialog = make('dialog');
  dialog.className = 'jalali-calendar';
  dialog.id =
    input.id === 'receive-arrivalDateJalali'
      ? 'arrival-jalali-calendar'
      : `${input.id || 'date'}-jalali-calendar`;
  dialog.dir = 'rtl';
  dialog.setAttribute('aria-labelledby', `${dialog.id}-title`);
  trigger.setAttribute('aria-controls', dialog.id);
  const heading = make('h3', 'انتخاب تاریخ');
  heading.id = dialog.id + '-title';
  const header = make('div');
  header.className = 'jalali-calendar-heading';
  const close = button('بستن');
  close.addEventListener('click', () => dialog.close());
  header.append(heading, close);
  const navigation = make('div');
  navigation.className = 'jalali-calendar-navigation';
  const previous = button('›');
  previous.setAttribute('aria-label', 'ماه قبل');
  const next = button('‹');
  next.setAttribute('aria-label', 'ماه بعد');
  const month = make('select');
  month.id =
    dialog.id === 'arrival-jalali-calendar' ? 'jalali-calendar-month' : `${dialog.id}-month-select`;
  month.setAttribute('aria-label', 'ماه جلالی');
  for (const [index, name] of monthNames.entries()) {
    const option = make('option', name);
    option.value = String(index + 1);
    month.append(option);
  }
  const year = make('select');
  year.id =
    dialog.id === 'arrival-jalali-calendar' ? 'jalali-calendar-year' : `${dialog.id}-year-select`;
  year.setAttribute('aria-label', 'سال جلالی');
  for (let value = firstYear; value <= lastYear; value++) {
    const option = make('option', number.format(value));
    option.value = String(value);
    year.append(option);
  }
  navigation.append(previous, month, year, next);
  const currentMonth = make('p');
  currentMonth.className = 'jalali-calendar-current';
  currentMonth.id = dialog.id + '-month';
  currentMonth.setAttribute('aria-live', 'polite');

  const calendar = make('table');
  calendar.setAttribute('aria-labelledby', currentMonth.id);
  const calendarHead = make('thead');
  const weekdays = make('tr');
  weekdays.className = 'jalali-calendar-week';
  for (const [index, name] of weekdayNames.entries()) {
    const column = make('th');
    column.scope = 'col';
    column.setAttribute('aria-label', name);
    const full = make('span', name);
    full.className = 'jalali-calendar-weekday-full';
    full.setAttribute('aria-hidden', 'true');
    const abbreviation = make('span', weekdayShortNames[index]);
    abbreviation.className = 'jalali-calendar-weekday-short';
    abbreviation.setAttribute('aria-hidden', 'true');
    column.append(full, abbreviation);
    weekdays.append(column);
  }
  calendarHead.append(weekdays);
  const days = make('tbody');
  days.className = 'jalali-calendar-days';
  calendar.append(calendarHead, days);
  const today = button('امروز');
  today.addEventListener('click', () => {
    input.value = encode(todayInTehran());
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
    dialog.close();
  });
  dialog.append(header, navigation, currentMonth, calendar, today);
  if (!input.required) {
    const clear = button('پاک کردن تاریخ');
    clear.addEventListener('click', () => {
      input.value = '';
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.dispatchEvent(new Event('change', { bubbles: true }));
      dialog.close();
    });
    dialog.append(clear);
  }
  const wrapper = make('span');
  wrapper.className = 'jalali-calendar-control';
  input.before(wrapper);
  wrapper.append(input, trigger);
  container.append(dialog);

  let focused: JalaliDate, opener: HTMLElement, focusedButton: HTMLButtonElement;
  const step = (months: number) => {
    const target = shiftJalaliMonths(focused, months);
    if (!target) return;
    focused = target;
    render();
  };
  previous.addEventListener('click', () => step(-1));
  next.addEventListener('click', () => step(1));
  const jumpToMonth = () => {
    const targetYear = Number(year.value);
    const targetMonth = Number(month.value);
    focused = {
      year: targetYear,
      month: targetMonth,
      day: Math.min(focused.day, jalaliMonthLength(targetYear, targetMonth)),
    };
    render();
  };
  month.addEventListener('change', jumpToMonth);
  year.addEventListener('change', jumpToMonth);

  function render() {
    const { year: activeYear, month: activeMonth, day: activeDay } = focused;
    year.value = String(activeYear);
    month.value = String(activeMonth);
    previous.disabled = activeYear === firstYear && activeMonth === 1;
    next.disabled = activeYear === lastYear && activeMonth === 12;
    const title = `${monthNames[activeMonth - 1]} ${number.format(activeYear)}`;
    if (currentMonth.textContent !== title) currentMonth.textContent = title;
    const offset = jalaliWeekday({ year: activeYear, month: activeMonth, day: 1 });
    const length = jalaliMonthLength(activeYear, activeMonth);
    const rows: HTMLTableRowElement[] = [];
    for (let index = 0; index < 42; index++) {
      if (index % 7 === 0) rows.push(make('tr'));
      const cell = make('td');
      const day = index - offset + 1;
      if (day >= 1 && day <= length) {
        const date = formatJalaliDate({ year: activeYear, month: activeMonth, day });
        const control = button(number.format(day));
        control.className = 'jalali-calendar-day';
        control.dataset.date = date;
        control.setAttribute(
          'aria-label',
          `${weekdayNames[index % 7]} ${number.format(day)} ${title}`,
        );
        control.setAttribute('aria-pressed', String(input.value === encode({ year: activeYear, month: activeMonth, day })));
        control.tabIndex = day === activeDay ? 0 : -1;
        if (day === activeDay) focusedButton = control;
        control.addEventListener('click', () => {
          input.value = encode({ year: activeYear, month: activeMonth, day });
          input.dispatchEvent(new Event('input', { bubbles: true }));
          input.dispatchEvent(new Event('change', { bubbles: true }));
          dialog.close();
        });
        cell.append(control);
      }
      rows.at(-1)!.append(cell);
    }
    days.replaceChildren(...rows);
  }

  days.addEventListener('keydown', (event) => {
    const offset: Record<string, number> = {
      ArrowLeft: 1,
      ArrowRight: -1,
      ArrowUp: -7,
      ArrowDown: 7,
      Home: -jalaliWeekday(focused),
      End: 6 - jalaliWeekday(focused),
    };
    let target: JalaliDate | undefined;
    if (event.key === 'PageUp' || event.key === 'PageDown') {
      const distance = event.shiftKey ? 12 : 1;
      target = shiftJalaliMonths(focused, event.key === 'PageUp' ? -distance : distance);
    } else if (Object.hasOwn(offset, event.key))
      target = shiftJalaliDays(focused, offset[event.key]!);
    else return;
    event.preventDefault();
    if (!target) return;
    focused = target;
    render();
    focusedButton.focus();
  });

  function open(target: HTMLElement) {
    if (dialog.open || input.matches(':disabled')) return;
    opener = target;
    focused = decode(input.value) ?? todayInTehran();
    render();
    trigger.setAttribute('aria-expanded', 'true');
    dialog.showModal();
    focusedButton.focus();
  }
  trigger.addEventListener('click', () => open(trigger));
  input.addEventListener('click', () => open(input));
  input.addEventListener('keydown', (event) => {
    if (event.altKey && event.key === 'ArrowDown') {
      event.preventDefault();
      open(input);
    }
  });
  dialog.addEventListener('close', () => {
    trigger.setAttribute('aria-expanded', 'false');
    opener.focus();
  });
}
