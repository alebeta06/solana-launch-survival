import { dataOf, loadFinding } from "@/lib/findings";
import { KmView } from "@/components/views";

export default function Launchpads() {
  return (
    <>
      <h1>Curvas de supervivencia por launchpad</h1>
      <p>Kaplan-Meier con censura por la derecha, intervalo de confianza y tokens en riesgo.</p>
      <KmView km={dataOf(loadFinding("km"))} />
    </>
  );
}
