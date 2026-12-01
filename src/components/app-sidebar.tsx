"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { LogoutButton } from "@/components/auth/logout-button";
import { ThemeToggle } from "@/components/theme-toggle";

const groups = [
  {
    label: "Studio editoriale",
    items: [
      ["▦", "Dashboard", "/dashboard"],
      ["▤", "Libri", "/libri"],
      ["◇", "Collane", "/collane"],
      ["↗", "Pubblicazioni", "/pubblicazioni"],
    ],
  },
  {
    label: "Business intelligence",
    items: [
      ["⌕", "Ricerca mercato", "/ricerca-mercato"],
      ["◔", "Analytics", "/analytics"],
      ["◎", "Marketing", "/marketing"],
      ["€", "Finanze", "/finanze"],
    ],
  },
] as const;

export function AppSidebar() {
  const pathname = usePathname();
  const [collapsed, setCollapsed] = useState(false);
  const [open, setOpen] = useState(false);
  const isActive = (href: string) =>
    href === "/libri" ? pathname.startsWith("/libri") : pathname === href;

  return (
    <>
      <button
        aria-label="Apri navigazione"
        className="mobile-nav-toggle"
        onClick={() => setOpen(true)}
        type="button"
      >
        ☰
      </button>
      {open ? <button aria-label="Chiudi navigazione" className="sidebar-backdrop" onClick={() => setOpen(false)} type="button" /> : null}
      <aside className={`app-sidebar ${collapsed ? "is-collapsed" : ""} ${open ? "is-open" : ""}`}>
        <div className="sidebar-brand-row">
          <Link className="brand-lockup" href="/dashboard" onClick={() => setOpen(false)}>
            <span className="brand-mark">KB</span>
            <span className="brand-text"><span className="brand-name">KDP Builder</span><span className="brand-domain">Manali Corporate</span></span>
          </Link>
          <button aria-label="Comprimi barra laterale" className="sidebar-collapse" onClick={() => setCollapsed(!collapsed)} type="button">‹</button>
        </div>
        <nav className="sidebar-nav" aria-label="Navigazione principale">
          {groups.map((group) => (
            <section className="sidebar-group" key={group.label}>
              <p>{group.label}</p>
              {group.items.map(([icon, label, href]) => (
                <Link aria-current={isActive(href) ? "page" : undefined} className={isActive(href) ? "is-active" : ""} href={href} key={href} onClick={() => setOpen(false)} title={label}>
                  <span aria-hidden="true" className="nav-icon">{icon}</span><span>{label}</span>
                </Link>
              ))}
            </section>
          ))}
        </nav>
        <div className="sidebar-system">
          <p>Sistema</p>
          <Link className={pathname === "/impostazioni" ? "is-active" : ""} href="/impostazioni"><span aria-hidden="true" className="nav-icon">⚙</span><span>Impostazioni</span></Link>
          <ThemeToggle compact />
          <LogoutButton />
        </div>
      </aside>
    </>
  );
}
