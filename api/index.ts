import type { ApiRequest, ApiResponse } from '../src/server/handlers/_lib/http.js';
import { routeApiRequest } from '../src/server/router.js';

export default async function handler(req: ApiRequest, res: ApiResponse): Promise<void> {
  try {
    await routeApiRequest(req, res);
  } catch {
    res.status(500).json({ error: 'Internal server error.' });
  }
}
