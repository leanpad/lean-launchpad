"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";

const LINKS = [
  { href: "/launches", label: "Launches" },
  { href: "/create", label: "Create" },
];

/** The header's page links, as a pill group that marks the current page. */
export function NavLinks() {
  const path = usePathname();
  return (
    <nav className="navpills" aria-label="Pages">
      {LINKS.map((l) => {
        const on = path === l.href || (l.href === "/launches" && path.startsWith("/token/"));
        return <Link key={l.href} href={l.href} className={on ? "on" : ""} aria-current={on ? "page" : undefined}>{l.label}</Link>;
      })}
    </nav>
  );
}
