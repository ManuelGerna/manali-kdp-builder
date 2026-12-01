import { BookFutureModule } from "@/components/book-future-module";
export default async function BookAnalyticsPage({ params }: { params: Promise<{ id: string }> }) { const { id } = await params; return <BookFutureModule bookId={id} title="Analytics" description="Dati commerciali e report KDP saranno disponibili nei task successivi." />; }
