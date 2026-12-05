import { dataOf, loadFinding } from "@/lib/findings";
import { KmView } from "@/components/views";

export default function Launchpads() {
  return (
    <>
      <div>
        <h1>Survival curves by launchpad</h1>
        <p>Kaplan-Meier with right censoring. Shaded bands are confidence intervals; hover for the values and tokens at risk.</p>
      </div>
      <KmView km={dataOf(loadFinding("km"))} />
    </>
  );
}
