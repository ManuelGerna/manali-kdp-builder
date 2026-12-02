"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const bookIdPattern = /^\/libri\/([0-9a-f-]{36})(?:\/|$)/i;

const items = [
  { label: "Panoramica", suffix: "" },
  { label: "Contenuti", suffix: "/contenuti" },
  { label: "Design e impaginazione", suffix: "/impostazioni" },
];

export function WorkspaceNavigation() {
  const pathname = usePathname();
  const match = pathname.match(bookIdPattern);

  if (!match) return null;

  const base = `/libri/${match[1]}`;
  const isCurrent = (suffix: string) =>
    suffix === "" ? pathname === base : pathname === `${base}${suffix}` ||
      (suffix === "/impostazioni" && ["/stampa", "/copertina"].some(path => pathname === `${base}${path}`));

  return (
    <nav aria-label="Workspace del libro" className="book-workspace-nav">
      <div className="book-workspace-links">
        {items.map((item) => (
          <Link
            aria-current={isCurrent(item.suffix) ? "page" : undefined}
            className={isCurrent(item.suffix) ? "is-active" : ""}
            href={`${base}${item.suffix}`}
            key={item.label}
          >
            {item.label}
          </Link>
        ))}
      </div>
    </nav>
  );
}
