import { PrintWorkspace } from "@/components/print/print-workspace";

export default async function BookCoverPage({ params, searchParams }: {
  params: Promise<{ id: string }>; searchParams: Promise<{ storico?: string }>;
}) {
  const [{ id }, { storico }] = await Promise.all([params, searchParams]);
  return <PrintWorkspace cover history={storico} id={id} />;
}
