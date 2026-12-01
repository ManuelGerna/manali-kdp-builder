import { PublishingWorkspace } from "@/components/publishing/publishing-workspace";

export default async function SeoPage({ params, searchParams }: {
  params: Promise<{ id: string }>; searchParams: Promise<{ analisi?: string }>;
}) {
  const [{ id }, { analisi }] = await Promise.all([params, searchParams]);
  return <PublishingWorkspace id={id} mode="seo" analysisId={analisi} />;
}
