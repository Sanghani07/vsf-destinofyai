import OpenAI from 'openai';
import { env } from './env.js';
import { HttpError } from '../utils/httpError.js';

let client = null;

// Lazily creates the OpenAI client the first time an AI service calls it.
// Throws clearly if OPENAI_API_KEY isn't set.
export function getOpenAI() {
  if (client) return client;
  if (!env.OPENAI_API_KEY) {
    throw HttpError.server('OPENAI_API_KEY is not configured on the server');
  }
  client = new OpenAI({ apiKey: env.OPENAI_API_KEY });
  return client;
}

export const openaiModels = {
  vision: env.OPENAI_VISION_MODEL,
  chat: env.OPENAI_CHAT_MODEL,
};
