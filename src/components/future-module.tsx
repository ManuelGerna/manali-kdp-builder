import { AppShell } from "@/components/app-shell";
import { Card } from "@/components/ui/card";

export function FutureModule({
  title,
  description,
  eyebrow = "Modulo pianificato",
}: {
  title: string;
  description: string;
  eyebrow?: string;
}) {
  return (
    <AppShell description={description} eyebrow={eyebrow} title={title}>
      <Card className="future-module">
        <span className="future-module-icon" aria-hidden="true">◌</span>
        <div>
          <h2>In preparazione</h2>
          <p>
            Questo spazio è predisposto nella nuova workspace. I dati e le
            azioni arriveranno nei task successivi, senza dati simulati.
          </p>
        </div>
      </Card>
    </AppShell>
  );
}
