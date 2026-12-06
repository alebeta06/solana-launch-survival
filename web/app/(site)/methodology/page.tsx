import { dataOf, loadFinding } from "@/lib/findings";
import { MethodologyView } from "@/components/views";

export default function Methodology() {
  return (
    <>
      <h1>Methodology and limits</h1>
      <MethodologyView km={dataOf(loadFinding("km"))} naive={dataOf(loadFinding("naive"))} signals={dataOf(loadFinding("signals"))} />
    </>
  );
}
