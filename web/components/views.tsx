// Presentational views. Each receives a validated findings file or null; null (or a missing field) renders "sin dato".
// No figure is written here: every number is read from the data passed in.
import type { ChainFile, KmFile, NaiveFile, SignalsFile } from "@/lib/schemas";
import { hours, kOfN, num, pct, usd } from "@/lib/format";
import { Attribution, NoData, Provenance } from "./common";
import { CountChart, KmChart } from "./charts";

type Cells = NaiveFile["confusion_sets"][number]["rows"][number]["rule"];
const activityAlive = (c: Cells) => c.reserve_alive_activity_alive + c.reserve_dead_activity_alive;
const reserveAlive = (c: Cells) => c.reserve_alive_activity_alive + c.reserve_alive_activity_dead;
const mainVariant = (km: KmFile | null) => km?.variants.find((v) => v.main) ?? null;

// ---- Kaplan-Meier ------------------------------------------------------------------------------------------------
function HorizonTable({ lp, ci }: { lp: KmFile["variants"][number]["launchpads"][number]; ci: number | null }) {
  if (!lp.horizons.length) return <NoData what="horizontes" />;
  return (
    <table>
      <thead><tr><th>Horizonte</th><th>S(t)</th><th>IC {pct(ci, 0)}</th><th>En riesgo</th></tr></thead>
      <tbody>{lp.horizons.map((h) => (
        <tr key={h.horizon_h}><td>{hours(h.horizon_h)}</td><td>{pct(h.S)}</td>
          <td>{h.no_data ? num(null) : `${pct(h.ci_low)} – ${pct(h.ci_high)}`}</td><td>{num(h.n_at_risk)}</td></tr>
      ))}</tbody>
    </table>
  );
}

export function KmView({ km }: { km: KmFile | null }) {
  const v = mainVariant(km);
  if (!km || !v) return <NoData what="Curvas de supervivencia" />;
  const sens = km.variants.filter((x) => !x.main);
  const ciLevel = param(km, "ci_level");
  return (
    <div>
      <p>Hora sostenida: umbral de volumen en {hours(param(km, "sustain_window_h"))} = {usd(v.sustain_usd)} (variante principal).</p>
      <div className="grid">{v.launchpads.map((lp) => (
        <div className="card" key={lp.launchpad}>
          <KmChart title={lp.launchpad} points={lp.curve} />
          <p className="provenance">
            {lp.sampled ? `muestra (fracción ${pct(lp.sampling_fraction, 2)})` : "población completa"} · tokens {num(lp.n_tokens)} ·
            en KM {num(lp.n_in_km)} · sin información (fuera de KM) {num(lp.n_no_info)} · muertos en T = 0 {num(lp.n_dead_T0)}
          </p>
          <HorizonTable lp={lp} ci={ciLevel} />
        </div>
      ))}</div>
      {sens.map((s) => (
        <details key={s.sustain_usd}><summary>Sensibilidad: umbral {usd(s.sustain_usd)}</summary>
          {s.launchpads.map((lp) => <div key={lp.launchpad}><h4>{lp.launchpad}</h4><HorizonTable lp={lp} ci={ciLevel} /></div>)}
        </details>
      ))}
      <Provenance meta={km.meta} />
      <Attribution />
    </div>
  );
}

// ---- Signals -----------------------------------------------------------------------------------------------------
function SignalTable({ rows }: { rows: SignalsFile["signals"] }) {
  if (!rows.length) return <NoData />;
  return (
    <table>
      <thead><tr><th>Señal</th><th>Estado</th><th>Precisión</th><th>Recall</th><th>n</th><th>n+</th><th>Log-rank p</th>
        <th>Bonferroni</th><th>Horizonte</th><th>Periodo</th><th>Motivo</th></tr></thead>
      <tbody>{rows.map((s) => (
        <tr key={s.id}>
          <td>{s.label}</td><td>{s.status === "kept" ? "se mantiene" : "descartada"}</td><td>{pct(s.precision)}</td><td>{pct(s.recall)}</td>
          <td>{num(s.n)}</td><td>{num(s.n_positive)}</td><td>{num(s.logrank.p, 4)}</td>
          <td>{s.passes_bonferroni === null ? num(null) : s.passes_bonferroni ? "sí" : "no"}</td>
          <td>{hours(s.horizon_h)}</td><td>{s.period.from.slice(0, 10)} – {s.period.to.slice(0, 10)}</td><td>{s.discard_reason ?? ""}</td>
        </tr>
      ))}</tbody>
    </table>
  );
}

export function SignalsView({ signals }: { signals: SignalsFile | null }) {
  if (!signals) return <NoData what="Señales" />;
  const m = signals.multiple_testing;
  const lm = signals.meta.params.landmark_h;
  const landmark = typeof lm === "number" ? lm : null;
  return (
    <div>
      <p>Señales probadas: {num(m.signals_tested)} · α = {num(m.alpha, 2)} · umbral de Bonferroni = {num(m.bonferroni_threshold, 5)}</p>
      <h3>P1 · sobrevivir a la primera hora (solo lo conocido al crear el token)</h3>
      <SignalTable rows={signals.signals.filter((s) => s.question === "P1")} />
      <h3>P2 · entre los vivos en el landmark (+{hours(landmark)}), llegar a los horizontes largos (señales hasta el landmark)</h3>
      <SignalTable rows={signals.signals.filter((s) => s.question === "P2")} />
      <Provenance meta={signals.meta} />
      <Attribution />
    </div>
  );
}

/** Width of the megafilter windows, read from the data ("sin dato" if they differ). */
function windowH(rows: NaiveFile["megafilter_by_age"]): string {
  const w = [...new Set(rows.map((r) => Math.round((Date.parse(r.window_to) - Date.parse(r.window_from)) / 36e5 * 100) / 100))];
  return w.length === 1 ? hours(w[0]) : hours(null);
}

// ---- Obvious vs correct ------------------------------------------------------------------------------------------
export function MegafilterByAge({ naive }: { naive: NaiveFile | null }) {
  if (!naive || !naive.megafilter_by_age.length) return <NoData what="Megafilter por edad" />;
  const dexes = [...new Set(naive.megafilter_by_age.map((r) => r.dex))];
  return (
    <div className="grid">{dexes.map((d) => {
      const rows = naive.megafilter_by_age.filter((r) => r.dex === d).sort((a, b) => a.age_d - b.age_d);
      return (
        <div className="card" key={d}>
          <CountChart title={`${d}: pools listados de una ventana de ${windowH(rows)}, por edad`} points={rows.map((r) => ({ label: hours(r.age_d * 24), n: r.n }))} />
          <table><thead><tr><th>Edad</th><th>Pools listados</th></tr></thead>
            <tbody>{rows.map((r) => <tr key={r.age_d}><td>{hours(r.age_d * 24)}</td><td>{num(r.n)}</td></tr>)}</tbody></table>
        </div>
      );
    })}</div>
  );
}

/** Rule and "active now" (with revivals) always in the SAME table: the schema makes both required per row. */
export function ConfusionTables({ naive }: { naive: NaiveFile | null }) {
  if (!naive || !naive.confusion_sets.length) return <NoData what="Reserva frente a actividad" />;
  return (
    <div>{naive.confusion_sets.map((set) => (
      <div key={set.label}>
        <h3>{set.label} {set.population === "megafilter_tail" ? "(cola de megafilter, no la cohorte)" : "(cohorte)"}</h3>
        {set.rows.length ? (
          <table>
            <thead><tr><th>Launchpad</th><th>Reserva ≥</th><th>n</th><th>Vivos por reserva</th><th>Vivos por la regla</th>
              <th>Vivos por reserva y muertos por la regla</th><th>Activos ahora</th><th>Vivos por reserva e inactivos ahora</th><th>Con reviviscencias</th></tr></thead>
            <tbody>{set.rows.map((r) => (
              <tr key={`${r.launchpad}-${r.reserve_threshold_usd}`}>
                <td>{r.launchpad}</td><td>{usd(r.reserve_threshold_usd)}</td><td>{num(r.n)}</td>
                <td>{kOfN(reserveAlive(r.rule), r.n)}</td><td>{kOfN(activityAlive(r.rule), r.n)}</td>
                <td>{kOfN(r.rule.reserve_alive_activity_dead, r.n)}</td>
                <td>{kOfN(activityAlive(r.active_now), r.n)}</td><td>{kOfN(r.active_now.reserve_alive_activity_dead, r.n)}</td>
                <td>{kOfN(r.revivals.k, r.revivals.n)}</td>
              </tr>
            ))}</tbody>
          </table>
        ) : <NoData />}
        {set.no_info.length > 0 && <p className="provenance">Sin información (fuera de la matriz): {set.no_info.map((x) => `${x.launchpad} ${num(x.n)}`).join(" · ")}</p>}
      </div>
    ))}
    <Provenance meta={naive.meta} />
    <Attribution />
    </div>
  );
}

// ---- On-chain census (F1) ----------------------------------------------------------------------------------------
export function ChainView({ chain }: { chain: ChainFile | null }) {
  if (!chain) return <NoData what="Censo on-chain" />;
  return (
    <div>
      <table>
        <thead><tr><th>Launchpad</th><th>Mints</th><th>Token-2022</th><th>Mint/freeze activas</th><th>Comisión de transferencia &gt; 0</th>
          <th>Transfer hook</th><th>Permanent delegate</th><th>Mint close authority</th><th>Default account state</th></tr></thead>
        <tbody>{chain.per_launchpad.map((l) => (
          <tr key={l.launchpad}><td>{l.launchpad}</td><td>{num(l.n_mints)}</td><td>{kOfN(l.token2022, l.n_mints)}</td>
            <td>{kOfN(l.mint_or_freeze_active, l.n_mints)}</td><td>{kOfN(l.transfer_fee_gt0, l.n_mints)}</td>
            <td>{kOfN(l.transfer_hook, l.n_mints)}</td><td>{kOfN(l.permanent_delegate, l.n_mints)}</td>
            <td>{kOfN(l.mint_close_authority, l.n_mints)}</td><td>{kOfN(l.default_account_state, l.n_mints)}</td></tr>
        ))}</tbody>
      </table>
      <p>Contraste con CoinGecko: {kOfN(chain.contrast_b.revoked_onchain, chain.contrast_b.n)} con mint y freeze revocadas on-chain;
        CoinGecko da null en {kOfN(chain.contrast_b.coingecko_null, chain.contrast_b.n)}.</p>
      <p className="provenance">On-chain: RPC de Solana (Helius), slots {num(chain.slot_range.from)}–{num(chain.slot_range.to)}.</p>
      <Provenance meta={chain.meta} />
      <Attribution />
    </div>
  );
}

// ---- Overview: the 3 main conclusions ----------------------------------------------------------------------------
export function OverviewView({ km, naive, signals }: { km: KmFile | null; naive: NaiveFile | null; signals: SignalsFile | null }) {
  const v = mainVariant(km);
  const cohort = naive?.confusion_sets.find((s) => s.population === "cohort") ?? null;
  const lowest = cohort ? Math.min(...cohort.rows.map((r) => r.reserve_threshold_usd)) : null;
  const kept = signals?.signals.filter((s) => s.status === "kept").length ?? null;
  return (
    <div className="grid">
      <div className="card">
        <h3>Cuántos sobreviven, por launchpad</h3>
        {v ? (
          <table><thead><tr><th>Launchpad</th>{v.launchpads[0]?.horizons.map((h) => <th key={h.horizon_h}>{hours(h.horizon_h)}</th>)}</tr></thead>
            <tbody>{v.launchpads.map((lp) => (
              <tr key={lp.launchpad}><td>{lp.launchpad}</td>{lp.horizons.map((h) => <td key={h.horizon_h}>{pct(h.S)}</td>)}</tr>
            ))}</tbody></table>
        ) : <NoData />}
      </div>
      <div className="card">
        <h3>La forma obvia frente a la correcta</h3>
        {cohort && cohort.rows.length ? (
          <ul>{cohort.rows.filter((r) => r.reserve_threshold_usd === lowest).map((r) => (
            <li key={r.launchpad}>{r.launchpad}: vivos por reserva {kOfN(reserveAlive(r.rule), r.n)} · por la regla {kOfN(activityAlive(r.rule), r.n)} ·
              activos ahora {kOfN(activityAlive(r.active_now), r.n)} · con reviviscencias {kOfN(r.revivals.k, r.revivals.n)}</li>
          ))}</ul>
        ) : <NoData />}
      </div>
      <div className="card">
        <h3>Qué señales predicen algo</h3>
        {signals ? <p>Se mantienen {kOfN(kept, signals.multiple_testing.signals_tested)} señales probadas; el resto se publica como descartado, con su dato.</p> : <NoData />}
      </div>
    </div>
  );
}

// ---- Methodology (values from the files' params; never typed here) -----------------------------------------------
function param(km: KmFile | null, k: string): number | null {
  const x = km?.meta.params[k];
  return typeof x === "number" ? x : null;
}

export function MethodologyView({ km, naive }: { km: KmFile | null; naive: NaiveFile | null }) {
  const v = mainVariant(km);
  return (
    <div>
      <h2>Definición de "vivo"</h2>
      <ul>
        <li>Hora activa: volumen ≥ {usd(param(km, "active_hour_usd"))}.</li>
        <li>Hora sostenida: hora activa y volumen de las {hours(param(km, "sustain_window_h"))} que acaban en ella ≥ {usd(v?.sustain_usd)}.</li>
        <li>Muerte: la primera hora sostenida que no va seguida de otra en las {hours(param(km, "quiet_h"))} siguientes. Las reviviscencias
          no cambian la hora de muerte: se publican aparte, junto a "activo ahora".</li>
        <li>Censura: un token sin esa ventana completa observada se censura en su última hora sostenida (margen de estabilidad:
          {" "}{hours(param(km, "margin_h"))}). Sin datos suficientes ("sin información") queda fuera de la curva y se cuenta aparte.</li>
        <li>Horizontes publicados: {v?.launchpads[0]?.horizons.map((h) => hours(h.horizon_h)).join(" · ") || num(null)}.
          Con menos de {num(param(km, "min_at_risk"))} tokens en riesgo, el punto se publica como "sin dato".</li>
      </ul>
      <h2>Por qué no hay "supervivencia a 30 días"</h2>
      <p>Megafilter deja de listar la mayoría de los pools al cabo de unos días: lo que queda a edades grandes no es la cohorte,
        sino lo que la API conserva. Pools listados de una misma ventana de creación, según la edad:</p>
      <MegafilterByAge naive={naive} />
      <h2>Lo que este estudio no puede decir</h2>
      <ul>
        <li>Por qué muere un token: medimos cuándo deja de operarse, no la causa.</li>
        <li>Nada sobre tokens anteriores a las cohortes seguidas: no se pueden reconstruir hacia atrás.</li>
        <li>La concentración de holders en el lanzamiento: CoinGecko no la da hacia atrás.</li>
        <li>Si el volumen es orgánico: el volumen de bots cuenta como actividad.</li>
        <li>pump-fun se estudia por muestra; los demás launchpads, enteros. Las cifras no se suman como si todo fuera muestra.</li>
        <li>Censurar en la última actividad acerca la censura al evento (posible censura informativa).</li>
      </ul>
    </div>
  );
}
