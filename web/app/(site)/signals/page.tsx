import { dataOf, loadFinding } from "@/lib/findings";
import { ChainView, SignalsView } from "@/components/views";

export default function Signals() {
  return (
    <>
      <div>
        <h1>Signals: which ones predict survival, and which do not</h1>
        <p data-subtitle>S with and without each signal, its direction, n and period — never an average. Discarded signals are published with their figures.</p>
      </div>
      <SignalsView signals={dataOf(loadFinding("signals"))} />
      <section>
        <h2>What the chain shows (Token-2022)</h2>
        <ChainView chain={dataOf(loadFinding("chain"))} kmN={dataOf(loadFinding("km"))?.meta.n ?? null} />
      </section>
    </>
  );
}
