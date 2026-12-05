import { get } from './client';
import type { Page, Task } from './types';

export function listAssignments(search: string) {
  return get<Page<Task>>('/assignments?' + search);
}
