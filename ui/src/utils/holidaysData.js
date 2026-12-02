/**
 * holidaysData.js
 * Company holidays are managed dynamically by HR / Admin via the Holidays directory.
 * Company Policy: Saturdays & Sundays are weekly offs.
 */

export const HOLIDAYS_DATABASE = [];

/**
 * Check if a given date is a weekend (Saturday or Sunday)
 */
export const isWeekend = (dateObj) => {
  const d = new Date(dateObj);
  const day = d.getDay();
  return day === 0 || day === 6; // 0 = Sunday, 6 = Saturday
};

/**
 * Get holiday entry for a specific date (YYYY-MM-DD) from HR/Admin managed holidays
 */
export const getHolidayForDate = (dateKey, customHolidays = []) => {
  return customHolidays.find(h => h.date === dateKey) || null;
};

/**
 * Check if a holiday creates a Long Weekend (3 or 4 continuous days off with Sat/Sun)
 */
export const getLongWeekendInfo = (dateKey) => {
  const d = new Date(dateKey + 'T00:00:00');
  const day = d.getDay(); // 0 = Sun, 1 = Mon, ..., 5 = Fri, 6 = Sat
  if (day === 1) {
    return '3-Day Long Weekend (Sat – Mon)';
  }
  if (day === 5) {
    return '3-Day Long Weekend (Fri – Sun)';
  }
  if (day === 4) {
    return 'Extended Weekend (Thu holiday before Fri–Sun)';
  }
  if (day === 2) {
    return 'Extended Weekend (Tue holiday after Sat–Mon)';
  }
  return null;
};
