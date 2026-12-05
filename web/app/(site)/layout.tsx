import Link from "next/link";
import type { ReactNode } from "react";
import { datasetState } from "@/lib/findings";
import { Attribution, Banners } from "@/components/common";

export default function SiteLayout({ children }: { children: ReactNode }) {
  const state = datasetState();
  return (
    <>
      <Banners frozenAt={state.frozenAt} synthetic={state.synthetic} />
      <nav className="site" aria-label="Principal">
        <Link href="/"><strong>Solana launch survival</strong></Link>
        <Link href="/launchpads">Launchpads</Link>
        <Link href="/signals">Señales</Link>
        <Link href="/obvious-vs-correct">Obvia frente a correcta</Link>
        <Link href="/check">Comprobar un token</Link>
        <Link href="/methodology">Metodología</Link>
      </nav>
      <main>{children}</main>
      <footer className="site">
        <Attribution />
      </footer>
    </>
  );
}
