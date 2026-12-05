import type { ReactNode } from "react";
import type { Meta } from "@/lib/schemas";
import { NO_DATA, FROZEN_BANNER, SYNTHETIC_BANNER } from "@/lib/strings";

export const NoData = ({ what }: { what?: string }) => (
  <p className="nodata">{what ? `${what}: ${NO_DATA}` : NO_DATA}</p>
);

/** CoinGecko attribution (brand.coingecko.com/resources/attribution-guide): on-chain data via GeckoTerminal, close to the data. */
export const Attribution = () => (
  <p className="attribution">
    <a href="https://www.geckoterminal.com" target="_blank" rel="noopener noreferrer">On-chain data provided by GeckoTerminal</a>
    {" · "}
    <a href="https://www.coingecko.com/en/api/" target="_blank" rel="noopener noreferrer">Powered by CoinGecko API</a>
  </p>
);

/** Provenance line of a findings file: query, timestamp, n and generator. */
export const Provenance = ({ meta }: { meta: Meta }) => (
  <p className="provenance">
    Fuente: {meta.query} · n = {meta.n} · generado {meta.generated_at} por <code>{meta.generator}</code>
  </p>
);

export function Banners({ frozenAt, synthetic }: { frozenAt: string | null; synthetic: boolean }) {
  return (
    <>
      {synthetic && <div className="banner synthetic" role="alert">{SYNTHETIC_BANNER}</div>}
      {frozenAt && <div className="banner frozen" role="status">{FROZEN_BANNER} · {frozenAt}</div>}
    </>
  );
}

export const Section = ({ title, children }: { title: string; children: ReactNode }) => (
  <section><h2>{title}</h2>{children}</section>
);
