import { dataOf, loadFinding } from "@/lib/findings";
import { OverviewView } from "@/components/views";
import { Attribution } from "@/components/common";

export default function Overview() {
  return (
    <>
      <h1>¿Qué fracción de los tokens de cada launchpad sigue viva?</h1>
      <OverviewView km={dataOf(loadFinding("km"))} naive={dataOf(loadFinding("naive"))} signals={dataOf(loadFinding("signals"))} />
      <Attribution />
    </>
  );
}
