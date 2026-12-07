import { api } from '@/lib/api';

export interface AwardStartupInput {
  name: string;
  founders: string;
  department: string;
  institute: string;
  stage: string;
  usp: string;
  achievements: string;
  funding: string;
  revenue: string;
  links: string;
  email: string;
  phone: string;
}

export interface AwardStartup extends AwardStartupInput {
  id: string;
  order: number;
  createdAt: string;
}

export const awardStartupsApi = {
  list: async (): Promise<AwardStartup[]> => (await api.get<{ startups: AwardStartup[] }>('/api/award-startups')).data.startups,
  create: async (input: AwardStartupInput): Promise<AwardStartup> =>
    (await api.post<{ startup: AwardStartup }>('/api/award-startups', input)).data.startup,
  update: async (id: string, input: AwardStartupInput): Promise<AwardStartup> =>
    (await api.patch<{ startup: AwardStartup }>(`/api/award-startups/${id}`, input)).data.startup,
  remove: async (id: string): Promise<void> => {
    await api.delete(`/api/award-startups/${id}`);
  },
};
