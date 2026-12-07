import { api } from '@/lib/api';
import { authHeader } from '@/lib/api/visitor';

/** A startup as visitors see it (no contacts, no money figures). */
export interface PublicAwardStartup {
  id: string;
  name: string;
  usp: string;
  founders: string;
  department: string;
  institute: string;
  stage: string;
  achievements: string;
  links: string;
}

export const awardApi = {
  startups: async (slug: string) =>
    (await api.get<{ picks: number; startups: PublicAwardStartup[] }>(`/api/public/events/${slug}/award`)).data,
  myVote: async (slug: string, token: string) =>
    (await api.get<{ voted: boolean; startupIds?: string[] }>(`/api/public/events/${slug}/award/me`, { headers: authHeader(token) })).data,
  vote: async (slug: string, token: string, startupIds: string[]) =>
    (await api.post<{ voted: boolean; startupIds: string[] }>(`/api/public/events/${slug}/award/vote`, { startupIds }, { headers: authHeader(token) })).data,
  /** Admin: votes per startup and number of voters. */
  results: async () => (await api.get<{ voters: number; votes: Record<string, number> }>('/api/award-startups/results')).data,
};
