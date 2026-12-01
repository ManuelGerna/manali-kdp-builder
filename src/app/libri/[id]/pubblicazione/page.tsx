import { PublishingWorkspace } from "@/components/publishing/publishing-workspace";

export default async function PublishingPage({ params, searchParams }: {
  params: Promise<{ id: string }>; searchParams: Promise<{ edizione?: string; nuova?: string }>;
}) {
  const [{ id }, query] = await Promise.all([params, searchParams]);
  return <PublishingWorkspace id={id} mode="publishing" publicationId={query.edizione} newPublication={query.nuova === "1"} />;
}
