import { get } from './client';
import type { Course, Page } from './types';

export function listCourseOptions() {
  return get<Page<Course>>('/courses?pageSize=100');
}
