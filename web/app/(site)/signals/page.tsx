import { dataOf, loadFinding } from "@/lib/findings";
import { ChainView, SignalsView } from "@/components/views";

export default function Signals() {
  return (
    <>
      <h1>Señales: cuáles predicen algo y cuáles no</h1>
      <p>Precisión, recall, n y periodo de cada señal, nunca un promedio. Las descartadas se publican con su dato.</p>
      <SignalsView signals={dataOf(loadFinding("signals"))} />
      <h2>Lo que se ve en la cadena (Token-2022)</h2>
      <ChainView chain={dataOf(loadFinding("chain"))} />
    </>
  );
}
