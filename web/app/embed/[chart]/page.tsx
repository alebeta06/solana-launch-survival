// Embeddable charts: no navigation, with provenance and attribution (the data travels with its source).
import { notFound } from "next/navigation";
import { dataOf, datasetState, loadFinding } from "@/lib/findings";
import { Banners } from "@/components/common";
import { ConfusionTables, KmView, MegafilterByAge } from "@/components/views";
import { Attribution } from "@/components/common";

const CHARTS = ["km", "megafilter-by-age", "reserve-vs-activity"] as const;
type Chart = (typeof CHARTS)[number];

export const dynamicParams = false;
export function generateStaticParams() {
  return CHARTS.map((chart) => ({ chart }));
}

export default async function Embed({ params }: { params: Promise<{ chart: string }> }) {
  const { chart } = await params;
  if (!(CHARTS as readonly string[]).includes(chart)) notFound();
  const state = datasetState();
  const c = chart as Chart;
  return (
    <>
      <Banners frozenAt={state.frozenAt} synthetic={state.synthetic} />
      <main>
        {c === "km" && <KmView km={dataOf(loadFinding("km"))} />}
        {c === "megafilter-by-age" && <><MegafilterByAge naive={dataOf(loadFinding("naive"))} /><Attribution /></>}
        {c === "reserve-vs-activity" && <ConfusionTables naive={dataOf(loadFinding("naive"))} />}
      </main>
    </>
  );
}
