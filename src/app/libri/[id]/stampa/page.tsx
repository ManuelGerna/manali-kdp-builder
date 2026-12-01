import { PrintWorkspace } from "@/components/print/print-workspace";

export default async function PrintPage({ params, searchParams }: {
  params: Promise<{ id: string }>; searchParams: Promise<{ storico?: string }>;
}) {
  const [{ id }, { storico }] = await Promise.all([params, searchParams]);
  return <PrintWorkspace history={storico} id={id} />;
}
