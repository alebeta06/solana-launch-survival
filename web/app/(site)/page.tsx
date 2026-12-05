import { dataOf, loadFinding } from "@/lib/findings";
import { OverviewView } from "@/components/views";
import { Attribution } from "@/components/common";

export default function Overview() {
  return (
    <>
      <div>
        <h1>How many tokens from each Solana launchpad are still alive?</h1>
        <p>Survival with censoring: a token launched a few days ago counts neither as dead nor as alive at horizons it has not reached yet.</p>
      </div>
      <OverviewView km={dataOf(loadFinding("km"))} naive={dataOf(loadFinding("naive"))} signals={dataOf(loadFinding("signals"))} />
      <Attribution />
    </>
  );
}
