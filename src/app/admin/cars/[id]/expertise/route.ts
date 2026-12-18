import { expertisePdfResponse } from '@/lib/server/expertise-pdf';
import { createClient } from '@/lib/supabase/server';

/**
 * GET /admin/cars/:id/expertise → our branded "Rapport d'expertise" (PDF),
 * rebuilt from the imported inspection report. Admins only here; approved
 * pros get the same PDF from /api/pro/expertise. ?download=1 saves it.
 */
export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return new Response('Unauthorized', { status: 401 });
  const { data: admin, error: adminError } = await supabase.rpc('is_admin');
  if (adminError ? adminError.code !== 'PGRST202' : admin !== true) {
    return new Response('Forbidden', { status: 403 });
  }
  return expertisePdfResponse(id, new URL(req.url).searchParams.has('download'));
}
