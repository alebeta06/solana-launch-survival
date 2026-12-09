import type { ReactNode } from "react";
import type { Meta } from "@/lib/schemas";
import { colorOf } from "@/lib/colors";
import { num } from "@/lib/format";
import { NO_DATA, FROZEN_BANNER, SYNTHETIC_BANNER } from "@/lib/strings";

export const NoData = ({ what }: { what?: string }) => (
  <p className="nodata">{what ? `${what}: ${NO_DATA}` : NO_DATA}</p>
);

const UTM = "utm_source=solana-launch-survival&utm_medium=referral";
export const GECKOTERMINAL_URL = `https://www.geckoterminal.com/?${UTM}`;
export const COINGECKO_API_URL = `https://www.coingecko.com/en/api?${UTM}`;

/**
 * CoinGecko attribution (brand.coingecko.com/resources/attribution-guide, read 2026-12-07): close to the data (above or below it),
 * minimal. Only rendered by DataBlock, so it always sits right below one block of CoinGecko data and never twice in one block.
 */
export const Attribution = () => (
  <p className="attribution">
    <a href={GECKOTERMINAL_URL} target="_blank" rel="noopener noreferrer">On-chain data provided by GeckoTerminal</a>
    {" · "}
    <a href={COINGECKO_API_URL} target="_blank" rel="noopener noreferrer">Powered by CoinGecko API</a>
  </p>
);

/** Source line of data that does NOT come from CoinGecko (the guide forbids attributing another source to them). */
export const RpcSource = () => <p className="source-rpc">Source: Solana RPC (Helius)</p>;

/**
 * One block of data with its source line right below it. source "coingecko" → the CoinGecko attribution; "rpc" → the Helius line;
 * "both" → each line (a block that mixes the two sources). Blocks are never nested.
 * rpcLineAbove: a "both" block that follows an "rpc" block directly; the RPC line just above covers it, so it is not repeated.
 */
export const DataBlock = ({ source, children, className, rpcLineAbove }:
  { source: "coingecko" | "rpc" | "both"; children: ReactNode; className?: string; rpcLineAbove?: boolean }) => (
  <section className={className ? `data-block ${className}` : "data-block"} data-source={source} data-rpc-line-above={rpcLineAbove && source === "both" ? "" : undefined}>
    {children}
    {source !== "coingecko" && !(rpcLineAbove && source === "both") && <RpcSource />}
    {source !== "rpc" && <Attribution />}
  </section>
);

/** Provenance line of a findings file: query, timestamp, n and generator. */
export const Provenance = ({ meta }: { meta: Meta }) => (
  <p className="provenance">
    Source: {meta.query} · n = {num(meta.n)} · generated {meta.generated_at} by <code>{meta.generator}</code>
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

/** Launchpad name with its fixed color swatch (the same color in every view). */
export const LaunchpadName = ({ name }: { name: string }) => (
  <span className="lp-name" data-launchpad={name} data-color={colorOf(name)}>
    <span className="swatch" style={{ background: colorOf(name) }} aria-hidden />{name}
  </span>
);

export const Legend = ({ names }: { names: string[] }) => (
  <ul className="legend" aria-label="Legend">{names.map((n) => <li key={n}><LaunchpadName name={n} /></li>)}</ul>
);

/** Big stat tile: value, label, and the n it is computed on. */
export const Stat = ({ value, label, sub }: { value: string; label: ReactNode; sub?: ReactNode }) => (
  <div className="stat">
    <div className="stat-value">{value}</div>
    <div className="stat-label">{label}</div>
    {sub && <div className="stat-sub">{sub}</div>}
  </div>
);

/** Tables never break cells: they scroll horizontally instead. */
export const TableWrap = ({ children }: { children: ReactNode }) => <div className="table-wrap">{children}</div>;
