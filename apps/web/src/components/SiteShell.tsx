"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";

const NAV_LINKS = [
  { href: "/", label: "Overview" },
  { href: "/controls", label: "Controls" },
  { href: "/system-requirements", label: "Requirements" },
  { href: "/docs", label: "Architecture" },
  { href: "/credits", label: "Credits" },
];

export function SiteShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const [menuOpen, setMenuOpen] = useState(false);

  return (
    <div className="flex min-h-screen flex-col bg-[#141614] text-[#f3efe6]">
      <header className="sticky top-0 z-40 border-b border-[#f3efe6]/12 bg-[#141614]/95">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-5 py-3.5">
          <Link
            href="/"
            className="flex items-baseline gap-2.5 text-[#f3efe6] hover:text-[#d4923a]"
          >
            <span className="font-editorial text-xl font-medium tracking-tight">PROJECT H-12</span>
            <span className="hidden font-mono-tabular text-[11px] uppercase tracking-wider text-[#b8b2a6] sm:inline">
              Sector H-12, Islamabad
            </span>
          </Link>

          <nav aria-label="Primary Navigation" className="hidden items-center gap-6 md:flex">
            {NAV_LINKS.map((item) => {
              const active = pathname === item.href;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  aria-current={active ? "page" : undefined}
                  className={`text-sm transition ${
                    active ? "font-semibold text-[#f3efe6]" : "text-[#c8c2b6] hover:text-[#f3efe6]"
                  }`}
                >
                  {item.label}
                </Link>
              );
            })}
            <Link
              href="/play"
              className="rounded bg-[#d4923a] px-4 py-2 text-sm font-semibold text-[#141614] transition hover:bg-[#e3a34e]"
            >
              Launch Sector H-12
            </Link>
          </nav>

          <div className="flex items-center gap-2 md:hidden">
            <Link
              href="/play"
              className="rounded bg-[#d4923a] px-3.5 py-2.5 text-xs font-semibold text-[#141614]"
            >
              Play Now
            </Link>
            <button
              type="button"
              aria-expanded={menuOpen}
              aria-label="Toggle site navigation"
              onClick={() => setMenuOpen((v) => !v)}
              className="min-h-[44px] min-w-[44px] rounded border border-[#f3efe6]/20 px-3 text-xs font-medium text-[#f3efe6]"
            >
              {menuOpen ? "Close" : "Menu"}
            </button>
          </div>
        </div>

        {menuOpen && (
          <nav
            aria-label="Mobile Navigation"
            className="border-t border-[#f3efe6]/12 bg-[#181b18] px-5 py-3 md:hidden"
          >
            <ul className="flex flex-col gap-1">
              {NAV_LINKS.map((item) => (
                <li key={item.href}>
                  <Link
                    href={item.href}
                    onClick={() => setMenuOpen(false)}
                    className="block rounded py-2.5 text-sm text-[#e4ddd0] hover:text-[#d4923a]"
                  >
                    {item.label}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
        )}
      </header>

      <main className="flex-1">{children}</main>

      <footer className="border-t border-[#f3efe6]/12 bg-[#101210] py-10 text-sm text-[#b8b2a6]">
        <div className="mx-auto grid max-w-6xl grid-cols-1 gap-8 px-5 md:grid-cols-12">
          <div className="space-y-2 md:col-span-7">
            <p className="font-editorial text-lg text-[#f3efe6]">PROJECT H-12</p>
            <p className="max-w-xl text-xs leading-relaxed text-[#b8b2a6]">
              PROJECT H-12 is an independent, unofficial fictional open-world browser game inspired
              by the public architecture, tree-lined avenues, and Margalla Hills horizon of Sector
              H-12 in Islamabad. It is not affiliated with or endorsed by NUST or Rockstar Games.
            </p>
            <p className="text-xs text-[#9c968a]">
              Base road and campus outline inspiration derived offline from OpenStreetMap data:{" "}
              <a
                href="https://www.openstreetmap.org/copyright"
                target="_blank"
                rel="noreferrer"
                className="underline hover:text-[#f3efe6]"
              >
                © OpenStreetMap contributors (ODbL 1.0)
              </a>
              .
            </p>
          </div>

          <div className="flex flex-wrap gap-x-6 gap-y-2 text-xs md:col-span-5 md:justify-end md:self-end">
            <Link href="/play" className="text-[#f3efe6] hover:text-[#d4923a]">
              Play in Browser
            </Link>
            <Link href="/controls" className="hover:text-[#f3efe6]">
              Controls
            </Link>
            <Link href="/system-requirements" className="hover:text-[#f3efe6]">
              System Requirements
            </Link>
            <Link href="/docs" className="hover:text-[#f3efe6]">
              Documentation
            </Link>
            <Link href="/changelog" className="hover:text-[#f3efe6]">
              Changelog
            </Link>
            <Link href="/privacy" className="hover:text-[#f3efe6]">
              Privacy
            </Link>
            <Link href="/credits" className="hover:text-[#f3efe6]">
              Credits
            </Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
