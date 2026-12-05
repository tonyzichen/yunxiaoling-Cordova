import { post } from './client';
import type { AiResult, AssistantReceipt, AssistantTurn } from './types';

interface ExtractionInput {
  mode: string;
  sourceText?: string;
  imageId?: string;
  referenceDate: string;
  consent: boolean;
}

export const extractAssignment = (input: ExtractionInput) =>
  post<AiResult>('/ai/assignment-extractions', input);
export const sendAssistantTurn = (body: Record<string, unknown>) =>
  post<AssistantTurn>('/ai/assistant', body);
export const confirmAssistantDraft = (body: Record<string, unknown>, key: string) =>
  post<AssistantReceipt>('/ai/assistant/confirm', body, key);
