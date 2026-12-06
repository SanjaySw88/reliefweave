import type { ApiRequest, ApiResponse } from '../src/server/handlers/_lib/http.ts';
import { routeApiRequest } from '../src/server/router.ts';

export default async function handler(req: ApiRequest, res: ApiResponse): Promise<void> {
  try {
    await routeApiRequest(req, res);
  } catch {
    res.status(500).json({ error: 'Internal server error.' });
  }
}
