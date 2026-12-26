import { errorResponse } from '@/lib/api-response';

/**
 * Force-closing shifts from Night Audit has been disabled so shift closure is
 * performed only by the staff member who opened the shift or through Cash Management.
 */
export async function POST() {
  return errorResponse(
    'FORBIDDEN',
    'Force-closing shifts from Night Audit is disabled. Have the shift owner close it or use Cash Management.',
    403,
  );
}
