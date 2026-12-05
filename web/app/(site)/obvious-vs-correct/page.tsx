import { dataOf, loadFinding } from "@/lib/findings";
import { ConfusionTables, MegafilterByAge } from "@/components/views";
import { Attribution } from "@/components/common";

export default function ObviousVsCorrect() {
  const naive = dataOf(loadFinding("naive"));
  return (
    <>
      <div>
        <h1>The obvious way vs the correct way</h1>
        <p>Same tokens, two definitions of "alive": the pool still has reserve, or someone is still trading it.</p>
      </div>
      <section>
        <h2>"Alive" by reserve vs "alive" by sustained activity</h2>
        <ConfusionTables naive={naive} />
      </section>
      <section>
        <h2>What megafilter lists, by age</h2>
        <MegafilterByAge naive={naive} />
        <Attribution />
      </section>
    </>
  );
}
