export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export function GET() {
  return Response.json((globalThis.__rteUploads ??= { n: 0, commits: [] }).commits);
}
