import { ref, shallowRef, triggerRef } from 'vue';
import type { Page } from '../api/types';

/** 只在查询仍有效且请求成功时提交页码。 */
export function usePagination<T>(fetchPage: (page: number) => Promise<Page<T>>, queryKey: () => string) {
  const rows = shallowRef<T[]>([]);
  const page = ref(1);
  const hasMore = ref(false);
  const loadingMore = ref(false);
  let generation = 0;

  async function load(next: number, ticket: number) {
    const key = queryKey();
    const result = await fetchPage(next);
    if (ticket !== generation || key !== queryKey()) return;
    rows.value = next === 1 ? result.items : [...rows.value, ...result.items];
    page.value = next;
    hasMore.value = rows.value.length < Number(result.total);
  }

  function reset() {
    hasMore.value = false;
    page.value = 1;
    return ++generation;
  }

  async function more() {
    if (loadingMore.value || !hasMore.value) return;
    loadingMore.value = true;
    const ticket = generation;
    try {
      await load(page.value + 1, ticket);
    } catch (error) {
      if (ticket === generation) throw error;
    } finally {
      loadingMore.value = false;
    }
  }

  return { rows, page, hasMore, loadingMore, reset, first: (ticket = reset()) => load(1, ticket),
    more, updateRows: () => triggerRef(rows) };
}
