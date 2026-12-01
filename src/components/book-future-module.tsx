import Link from "next/link";
import { AppShell } from "@/components/app-shell";
import { Card } from "@/components/ui/card";

export function BookFutureModule({ bookId, title, description }: { bookId: string; title: string; description: string }) {
  return <AppShell actions={<Link className="secondary-button" href={`/libri/${bookId}`}>Torna alla panoramica</Link>} description={description} eyebrow="Workspace editoriale" title={title}><Card className="future-module"><span aria-hidden="true" className="future-module-icon">◌</span><div><h2>In preparazione</h2><p>Questa sezione è predisposta nella workspace ma non introduce ancora azioni, dati o stati non verificabili.</p></div></Card></AppShell>;
}
