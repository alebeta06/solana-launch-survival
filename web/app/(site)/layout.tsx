import type { ReactNode } from "react";
import { datasetState } from "@/lib/findings";
import { Attribution, Banners } from "@/components/common";
import { Nav } from "@/components/Nav";

export default function SiteLayout({ children }: { children: ReactNode }) {
  const state = datasetState();
  return (
    <>
      <Banners frozenAt={state.frozenAt} synthetic={state.synthetic} />
      <header className="site-header"><Nav /></header>
      <main>{children}</main>
      <footer className="site">
        <Attribution />
      </footer>
    </>
  );
}
