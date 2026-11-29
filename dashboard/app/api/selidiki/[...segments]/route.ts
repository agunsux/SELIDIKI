import { dispatch } from '@/lib/proxy';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 15;

type Context = { params: Promise<{ segments: string[] }> };
async function handler(req: Request, ctx: Context) {
  return dispatch(req, (await ctx.params).segments);
}
export { handler as GET, handler as POST, handler as PATCH };