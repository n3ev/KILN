"use client";

import { Button } from "@kiln/ui";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { ThemeToggle } from "./theme-toggle";

export interface NavItem { href: string; label: string; count?: number; status?: string }
export interface NavGroup { title: string; items: NavItem[]; empty?: string }

/** The longest matching prefix wins, so /console/design does not also light /console. */
function activeHref(pathname: string, groups: NavGroup[]): string | undefined {
  return groups
    .flatMap((group) => group.items.map((item) => item.href))
    .filter((href) => pathname === href || pathname.startsWith(`${href}/`))
    .sort((a, b) => b.length - a.length)[0];
}

export function Sidebar({ surface, label, groups, session, canSignOut = false }: { surface: string; label: string; groups: NavGroup[]; session: { name: string; detail: string }; canSignOut?: boolean }) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const current = activeHref(pathname, groups);
  useEffect(() => setOpen(false), [pathname]);

  return (
    <aside className="k-sidebar">
      <div className="k-sidebar-top">
        <Link href="/" className="k-brand"><span className="k-brand-mark">KILN</span><span className="k-brand-sub">{surface}</span></Link>
        <Button size="sm" className="k-nav-summary" aria-expanded={open} aria-controls="k-navigation" onClick={() => setOpen((value) => !value)}>{open ? "Close menu" : "Menu"}</Button>
      </div>
      <div className="k-sidebar-body" id="k-navigation" data-open={open}>
        <nav className="k-nav" aria-label={label}>
          {groups.map((group) => (
            <div key={group.title} role="group" aria-label={group.title}>
              <div className="k-nav-group">{group.title}</div>
              {group.items.length === 0 && group.empty ? <span className="k-nav-empty">{group.empty}</span> : null}
              {group.items.map((item) => (
                <Link key={item.href} className="k-nav-link" href={item.href} aria-current={item.href === current ? "page" : undefined}>
                  <span>{item.label}</span>
                  {item.count ? <span className="k-nav-count" aria-hidden="true">{item.count}</span> : null}
                  {item.status ? <span className="k-nav-dot" data-status={item.status} title={item.status} aria-hidden="true" /> : null}
                </Link>
              ))}
            </div>
          ))}
        </nav>
        <div className="k-session">
          <div><span>{session.name}</span><span className="k-session-meta">{session.detail}</span>{canSignOut ? <form action="/api/auth/signout" method="post"><button className="k-sign-out" type="submit">Sign out</button></form> : null}</div>
          <ThemeToggle />
        </div>
      </div>
    </aside>
  );
}
