"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";

const LINKS = [
  ["/", "Overview"],
  ["/launchpads", "Launchpads"],
  ["/signals", "Signals"],
  ["/obvious-vs-correct", "Obvious vs correct"],
  ["/check", "Check a token"],
  ["/methodology", "Methodology"],
] as const;

export function Nav() {
  const path = usePathname();
  return (
    <nav className="site" aria-label="Main">
      <span className="brand">Solana launch survival</span>
      {LINKS.map(([href, text]) => {
        const active = href === "/" ? path === "/" : path?.startsWith(href);
        return <Link key={href} href={href} className={active ? "active" : undefined} aria-current={active ? "page" : undefined}>{text}</Link>;
      })}
    </nav>
  );
}
