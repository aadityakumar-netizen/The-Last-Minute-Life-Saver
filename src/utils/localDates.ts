// Format wall-clock values without shifting them through UTC.
export function localDateTime(date = new Date()) {
  const shifted = new Date(date.getTime() - date.getTimezoneOffset()*60000);
  return shifted.toISOString().slice(0,16);
}
export const localDate = (date = new Date()) => localDateTime(date).slice(0,10);
export function completionCycle(date: string, frequency: "daily" | "weekly") {
  const day = Math.floor(Date.parse(date+"T00:00:00Z")/86400000);
  // Monday-to-Sunday weeks, anchored on Monday 1970-01-05.
  return frequency === "daily" ? day : Math.floor((day-4)/7);
}
export function habitStreak(dates: string[], frequency: "daily" | "weekly", today = localDate()) {
  const cycles = new Set(dates.map(d=>completionCycle(d,frequency)));
  let cycle = completionCycle(today,frequency);
  if (!cycles.has(cycle)) cycle--;
  let count=0;
  while(cycles.has(cycle)) { count++; cycle--; }
  return count;
}
