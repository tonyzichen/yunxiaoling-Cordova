import { ref } from 'vue';
import { token } from '../api/client';
import { getPlanningGrid, type WeeklyGrid } from '../api/planning';
import { dateKey } from '../utils/time';

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

export function usePlanningWeek() {
  const table = ref<WeeklyGrid>();
  let selectedWeek = '';
  let generation = 0;

  async function refresh() {
    const ticket = ++generation;
    const account = token();
    const week = selectedWeek;
    const result = await getPlanningGrid(week);
    if (ticket === generation && account === token()) table.value = result;
  }

  async function shift(direction: number) {
    const week = table.value?.weekStart;
    if (!week) return;
    selectedWeek = dateKey(Date.parse(week + 'T00:00:00+08:00') + direction * WEEK_MS);
    return refresh();
  }

  function reset() {
    generation++;
    selectedWeek = '';
    table.value = undefined;
  }

  return { table, refresh, shift, reset };
}
