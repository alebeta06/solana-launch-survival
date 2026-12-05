import { dataOf, loadFinding } from "@/lib/findings";
import { ConfusionTables, MegafilterByAge } from "@/components/views";
import { Attribution } from "@/components/common";
import { hours } from "@/lib/format";

export default function ObviousVsCorrect() {
  const naive = dataOf(loadFinding("naive"));
  const quietH = naive?.meta.params.quiet_h;
  return (
    <>
      <h1>La forma obvia frente a la forma correcta</h1>
      <h2>Lo que lista megafilter según la edad</h2>
      <MegafilterByAge naive={naive} />
      <Attribution />
      <h2>"Vivo" por reserva frente a "vivo" por actividad sostenida</h2>
      <p>La regla y "activo ahora" (alguna hora sostenida en las últimas {hours(typeof quietH === "number" ? quietH : null)} observadas), con las
        reviviscencias, siempre en la misma tabla.</p>
      <ConfusionTables naive={naive} />
    </>
  );
}
